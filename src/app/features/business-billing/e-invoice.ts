import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import { Invoice } from '@core/models/customer-invoice.model';

/** The most text the server keeps for a signed QR (a QR code holds a little more). */
const MAX_QR = 2900;
const SIGNED = /^[0-9A-Za-z_-]+\.[0-9A-Za-z_-]+\.[0-9A-Za-z_-]+$/;

/** What the e-invoice portal gave for an invoice: read from its JSON file, or (without the Ack No.) from its QR code. */
export interface EInvoice { irn: string; ackNo: string | null; ackDate: string | null; signedQr: string; }

/** The invoice details signed inside the QR code. Read to compare them with the invoice, not to prove the signature. */
export interface SignedQrData {
  irn: string; irnDate: string | null; docNo: string; docDate: string | null; total: number | null;
  sellerGstin: string; buyerGstin: string;
}

const text = (v: unknown): string => (v == null ? '' : String(v).trim());

/** "2026-12-05 14:23:00" or "05/12/2026" (or with dashes) as 2026-12-05. */
export function portalDate(v: unknown): string | null {
  const s = text(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})/.exec(s);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : null;
}

/** Reads the signed QR text; null when it is not an e-invoice's (another QR code, a cut-off text). */
export function readSignedQr(signed: string | null | undefined): SignedQrData | null {
  const s = text(signed);
  if (s.length > MAX_QR || !SIGNED.test(s)) return null;
  try {
    const part = s.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(part), (c) => c.charCodeAt(0));
    const outer = JSON.parse(new TextDecoder().decode(bytes)) as { data?: unknown };
    const d = (typeof outer.data === 'string' ? JSON.parse(outer.data) : outer.data) as Record<string, unknown> | null;
    if (!d || !text(d['Irn'])) return null;
    const total = Number(d['TotInvVal']);
    return {
      irn: text(d['Irn']), irnDate: portalDate(d['IrnDt']), docNo: text(d['DocNo']), docDate: portalDate(d['DocDt']),
      total: d['TotInvVal'] == null || !Number.isFinite(total) ? null : total,
      sellerGstin: text(d['SellerGstin']), buyerGstin: text(d['BuyerGstin'])
    };
  } catch {
    return null;
  }
}

/** Every object in the portal's file that carries a signed QR: one invoice, a list of them, or either as text inside "Data". */
function entries(node: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 5 || node == null) return [];
  if (typeof node === 'string') {
    if (!/^\s*[[{]/.test(node)) return [];
    try { return entries(JSON.parse(node), depth + 1); } catch { return []; }
  }
  if (Array.isArray(node)) return node.flatMap((n) => entries(n, depth + 1));
  if (typeof node !== 'object') return [];
  const o = node as Record<string, unknown>;
  return typeof o['SignedQRCode'] === 'string' ? [o] : Object.values(o).flatMap((v) => entries(v, depth + 1));
}

/** The portal's JSON file. One with several invoices gives the one whose number is `invoiceNumber`. Throws what to tell the user. */
export function parsePortalJson(json: string, invoiceNumber: string): EInvoice {
  let root: unknown;
  try { root = JSON.parse(json.replace(/^\uFEFF/, '')); } catch { throw new Error('This file could not be read. Choose the JSON file downloaded from the e-invoice portal.'); }
  const found = entries(root).map((o) => ({ o, qr: readSignedQr(text(o['SignedQRCode'])) })).filter((x) => x.qr);
  if (!found.length) throw new Error('This file has no signed QR code. Choose the file the portal gives after the IRN is generated, not the one you uploaded to it.');
  const hit = found.length === 1 ? found[0] : found.find((x) => sameNumber(x.qr!.docNo, invoiceNumber));
  if (!hit) throw new Error(`This file has ${found.length} invoices and none of them is ${invoiceNumber || 'this one'}.`);
  return {
    irn: hit.qr!.irn, ackNo: text(hit.o['AckNo']) || null, ackDate: portalDate(hit.o['AckDt']) ?? hit.qr!.irnDate,
    signedQr: text(hit.o['SignedQRCode'])
  };
}

/** What a scanned QR code gives; it does not carry the Ack No. */
export function parseQrText(value: string): EInvoice {
  const qr = readSignedQr(value);
  if (!qr) throw new Error('This QR code is not from the e-invoice portal.');
  return { irn: qr.irn, ackNo: null, ackDate: qr.irnDate, signedQr: value.trim() };
}

/** The text of the QR code in a picture (a screenshot or photo), or null. Tried at a few sizes: these codes are dense. */
export async function readQrImage(file: File): Promise<string | null> {
  const img = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const longest = Math.max(img.width, img.height);
  for (const scale of [1, 2, 1.5, 0.5]) {
    if (longest * scale > 4000 && scale > 1) continue;
    const k = Math.min(scale, 4000 / longest);
    canvas.width = Math.max(1, Math.round(img.width * k));
    canvas.height = Math.max(1, Math.round(img.height * k));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const hit = jsQR(px.data, px.width, px.height);
    if (hit?.data) return hit.data;
  }
  return null;
}

/** The chosen file, JSON or picture. Throws what to tell the user. */
export async function readEInvoiceFile(file: File, invoiceNumber: string): Promise<EInvoice> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    throw new Error('A PDF cannot be read here. Choose the JSON file from the portal, or a screenshot of the QR code in the PDF.');
  }
  if (!file.type.startsWith('image/')) return parsePortalJson(await file.text(), invoiceNumber);
  let value: string | null;
  try { value = await readQrImage(file); } catch { throw new Error('This picture could not be opened.'); }
  if (!value) throw new Error('No QR code could be read in this picture. Take a larger, sharper one of the QR code only, or choose the JSON file.');
  return parseQrText(value);
}

const sameNumber = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * Where the signed e-invoice differs from this invoice: number, date, total or GSTINs. The portal signed those values, so
 * a difference means the wrong file or an invoice changed since.
 */
export function eInvoiceDifferences(signedQr: string | null | undefined, inv: Invoice, number: string, date: string | null): string[] {
  const qr = readSignedQr(signedQr);
  if (!qr) return [];
  const out: string[] = [];
  if (qr.docNo && !sameNumber(qr.docNo, number)) out.push(`invoice no. is ${qr.docNo} on the e-invoice, ${number || 'not set'} here`);
  if (qr.docDate && date && qr.docDate !== date) out.push(`invoice date is ${dmy(qr.docDate)} on the e-invoice, ${dmy(date)} here`);
  if (qr.total != null && Math.abs(qr.total - Number(inv.totalAmount)) >= 0.01) out.push(`total is ₹${qr.total.toFixed(2)} on the e-invoice, ₹${Number(inv.totalAmount).toFixed(2)} here`);
  const buyer = inv.customer.gstNumber, seller = inv.issuer?.gstNumber;
  if (qr.buyerGstin && buyer && !sameNumber(qr.buyerGstin, buyer)) out.push(`customer GSTIN is ${qr.buyerGstin} on the e-invoice, ${buyer} here`);
  if (qr.sellerGstin && seller && !sameNumber(qr.sellerGstin, seller)) out.push(`our GSTIN is ${qr.sellerGstin} on the e-invoice, ${seller} here`);
  return out;
}

const dmy = (iso: string): string => iso.split('-').reverse().join('-');

/** The QR code as one SVG path on a `size` × `size` grid, with the white border scanners need. Null when it cannot be drawn. */
export function qrPath(value: string | null | undefined): { size: number; d: string } | null {
  const s = text(value);
  if (!s) return null;
  try {
    const qr = qrcode(0, 'L');   // the text is long: the lowest correction level keeps the squares large enough to scan
    qr.addData(s);
    qr.make();
    const n = qr.getModuleCount(), quiet = 4;
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!qr.isDark(r, c)) continue;
        let w = 1;
        while (c + w < n && qr.isDark(r, c + w)) w++;
        d += `M${c + quiet} ${r + quiet}h${w}v1h-${w}z`;
        c += w;
      }
    }
    return { size: n + 2 * quiet, d };
  } catch {
    return null;
  }
}
