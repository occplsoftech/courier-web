import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { Invoice } from '@core/models/customer-invoice.model';
import { eInvoiceDifferences, parsePortalJson, parseQrText, portalDate, qrPath, readEInvoiceFile, readSignedQr } from './e-invoice';

const IRN = 'a5c12dca80e743321740b001fd70953e8738d109865d28ba4013750f2046f229';
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** Made-up data in the portal's shape and length. */
export const signed = (over: Record<string, unknown> = {}) => [
  b64(JSON.stringify({ alg: 'RS256', kid: 'EDC57DE1358B300BA9F79340A6696831F3C85047', typ: 'JWT', x5t: '7cV94TWLMAup95NAqmloMfPIUEc' })),
  b64(JSON.stringify({ data: JSON.stringify({ SellerGstin: '27AAAAA0000A1Z5', BuyerGstin: '27BBBBB1111B1Z5', DocNo: '2026-27/DEC/005', DocTyp: 'INV',
    DocDt: '05/12/2026', TotInvVal: 1180, ItemCnt: 1, MainHsnCode: '996812', Irn: IRN, IrnDt: '2026-12-05 14:23:00', ...over }), iss: 'NIC' })),
  'x'.repeat(342)].join('.');
const row = (over: Record<string, unknown> = {}, qr: Record<string, unknown> = {}) =>
  ({ AckNo: 112010036563310, AckDt: '2026-12-06 10:00:00', Irn: IRN, SignedInvoice: 'a.b.c', SignedQRCode: signed(qr), Status: 'ACT', ...over });
const inv = (over: Record<string, unknown> = {}) => ({ totalAmount: 1180, customer: { gstNumber: '27BBBBB1111B1Z5' }, issuer: { gstNumber: '27aaaaa0000a1z5' }, ...over }) as unknown as Invoice;

describe('the portal\'s JSON file', () => {
  const want = { irn: IRN, ackNo: '112010036563310', ackDate: '2026-12-06', signedQr: signed() };
  it('reads one invoice, a list, or either inside "Data" as text', () => {
    for (const f of [row(), [row()], { Status: 1, Data: JSON.stringify(row()) }, { data: { result: [row()] } }]) {
      expect(parsePortalJson(JSON.stringify(f), 'anything')).toEqual(want);
    }
    expect(parsePortalJson('\uFEFF' + JSON.stringify(row()), '')).toEqual(want);
  });

  it('picks this invoice out of several, and says so when it is not there', () => {
    const file = JSON.stringify([row({ AckNo: 1 }, { DocNo: '2026-27/DEC/004' }), row({ AckNo: 2 })]);
    expect(parsePortalJson(file, '2026-27/dec/005').ackNo).toBe('2');
    expect(() => parsePortalJson(file, '2026-27/DEC/009')).toThrow('2 invoices and none of them is 2026-27/DEC/009');
  });

  it('refuses other files', () => {
    expect(() => parsePortalJson('hello', '')).toThrow('could not be read');
    expect(() => parsePortalJson('[{"DocDtls":{"No":"1"}}]', '')).toThrow('no signed QR code');
    expect(() => parsePortalJson(JSON.stringify(row({ SignedQRCode: 'https://example.com' })), '')).toThrow('no signed QR code');
  });

  it('refuses a PDF with what to do instead', async () => {
    await expect(readEInvoiceFile(new File(['x'], 'inv.PDF'), '')).rejects.toThrow('screenshot');
  });
});

describe('the QR code', () => {
  it('gives the IRN and its date but no Ack No.; other QR codes are refused', () => {
    expect(parseQrText(` ${signed()}\n`)).toEqual({ irn: IRN, ackNo: null, ackDate: '2026-12-05', signedQr: signed() });
    expect(() => parseQrText('upi://pay?pa=x')).toThrow('not from the e-invoice portal');
    expect(readSignedQr('a.b.c')).toBeNull();
    expect(readSignedQr(null)).toBeNull();
  });

  it('draws a code that scans back to exactly the signed text', () => {
    const q = qrPath(signed())!;
    const k = 4, w = q.size * k, px = new Uint8ClampedArray(w * w * 4).fill(255);
    for (const m of q.d.matchAll(/M(\d+) (\d+)h(\d+)v1/g)) {
      const [x, y, n] = [+m[1], +m[2], +m[3]];
      for (let r = y * k; r < (y + 1) * k; r++) for (let c = x * k; c < (x + n) * k; c++) px.fill(0, (r * w + c) * 4, (r * w + c) * 4 + 3);
    }
    expect(jsQR(px, w, w)?.data).toBe(signed());
  });

  it('draws nothing without a text or when it cannot fit', () => {
    expect(qrPath(null)).toBeNull();
    expect(qrPath('x'.repeat(4000))).toBeNull();
  });
});

describe('eInvoiceDifferences', () => {
  it('is empty when the e-invoice matches', () => {
    expect(eInvoiceDifferences(signed(), inv(), '2026-27/dec/005', '2026-12-05')).toEqual([]);
    expect(eInvoiceDifferences(null, inv(), 'x', null)).toEqual([]);
  });

  it('names the number, date, total and GSTINs that differ', () => {
    const d = eInvoiceDifferences(signed(), inv({ totalAmount: 1200, customer: { gstNumber: '29X' }, issuer: { gstNumber: '29Y' } }), '2026-27/DEC/006', '2026-12-07');
    expect(d).toHaveLength(5);
    expect(d[1]).toBe('invoice date is 05-12-2026 on the e-invoice, 07-12-2026 here');
    expect(d[2]).toBe('total is ₹1180.00 on the e-invoice, ₹1200.00 here');
  });
});

it('portalDate reads both of the portal\'s formats', () => {
  expect([portalDate('2026-12-05 14:23:00'), portalDate('05/12/2026'), portalDate('05-12-2026'), portalDate('soon'), portalDate(null)])
    .toEqual(['2026-12-05', '2026-12-05', '2026-12-05', null, null]);
});
