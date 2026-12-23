import { ConsignmentPrintData, qrSvg } from './consignment-print.util';

/**
 * The booking print (owner's MASTER_COPY layout, 2026-11-28): three copies of the consignment note on one A4 page —
 * Consignor, Consignee and Office copy. Each copy: logo (and, on the first, the company's address, e-mail and GSTIN),
 * the Consignment Note box (origin, destination, mode of payment), booking date, AWB with its QR code, consignor and
 * consignee (name, contact, complete address) with the mode of delivery, the terms, contents / pieces / chargeable
 * weight, the payment mode and amount (Cash and To Pay only), and the customer-care line.
 */
export const COPY_LABELS = ['Consignor Copy', 'Consignee Copy', 'Office Copy'] as const;

const esc = (s: string | null | undefined): string =>
  (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Paid bookings print as "Cash" (owner: cash = paid); To Be Billed as "Credit". */
export function paymentLabel(modeLabel: string): 'Cash' | 'To Pay' | 'Credit' | 'COD' | string {
  const m = modeLabel.toUpperCase();
  if (m.includes('(PAID)') || m === 'PAID') return 'Cash';
  if (m.includes('(TO_PAY)') || m.includes('TO PAY') || m === 'TO_PAY') return 'To Pay';
  if (m.includes('(TBB)') || m.includes('TO BE BILLED') || m.includes('CREDIT')) return 'Credit';
  if (m.includes('(COD)') || m.includes('CASH ON DELIVERY')) return 'COD';
  return modeLabel;
}

/** The items' descriptions for CONTENTS, leaving out the placeholder "Package"; null when nothing is left. */
export function itemsText(names: Array<string | null | undefined>): string | null {
  const real = [...new Set(names.map((n) => (n ?? '').trim()).filter((n) => n && n.toLowerCase() !== 'package'))];
  return real.length ? real.join(', ') : null;
}

/** What the booking costs, as the other prints add it up. */
export function totalAmount(d: ConsignmentPrintData): number {
  return d.charges.netAmount + d.otherCharges + (d.doorDeliveryCharge ?? 0) + (d.toPayCharge ?? 0) + (d.codCharge ?? 0);
}

/** The amount printed in the bottom row: only Cash and To Pay bookings show one (owner). */
export function printedAmount(d: ConsignmentPrintData): number | null {
  const p = paymentLabel(d.paymentModeLabel);
  return p === 'Cash' || p === 'To Pay' ? totalAmount(d) : null;
}

/** "02/02/26" from an ISO date (or date-time). */
export function bookingDateShort(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : iso ?? '';
}

/** "5 Kg", "2.5 Kg", "0.75 Kg" — the chargeable weight, always (owner). */
export function weightText(kg: number): string {
  const v = Math.round((kg || 0) * 1000) / 1000;
  return `${v % 1 === 0 ? v.toFixed(0) : String(v)} Kg`;
}

/** First word of the company name: "OCCPL COURIER" → "OCCPL" (the note's title and the terms). */
function shortName(companyName: string): string {
  return (companyName || '').trim().split(/\s+/)[0] || 'Company';
}

function copy(d: ConsignmentPrintData, label: string, first: boolean, qr: string): string {
  const brand = shortName(d.companyName);
  const pay = paymentLabel(d.paymentModeLabel);
  const amount = printedAmount(d);
  const delivery = d.deliveryType === 'DOOR' ? 'Door Delivery' : 'Office Delivery';
  const origin = d.originLabel || d.bookingBranchLabel || '—';
  const dest = d.destinationLabel || d.deliveryBranchLabel || '—';
  const logo = d.companyLogo
    ? `<img class="logo" src="${esc(d.companyLogo)}" alt="${esc(d.companyName)}">`
    : `<div class="wordmark">${esc(d.companyName)}</div>`;
  const company = first ? `<div class="co">
        ${d.companyAddress ? `<div>${esc(d.companyAddress)}</div>` : ''}
        ${d.companyEmail ? `<div><u>${esc(d.companyEmail)}</u></div>` : ''}
        ${d.companyWebsite ? `<div>${esc(d.companyWebsite)}</div>` : ''}
        ${d.companyGst ? `<div><b>GSTN-${esc(d.companyGst)}</b></div>` : ''}
      </div>` : '<div class="co co--blank"></div>';
  const care = [d.companyContact ? `Customer Care- ${esc(d.companyContact)}` : '', d.companyEmail ? `Email- ${esc(d.companyEmail)}` : '',
    d.companyWebsite ? `Web- ${esc(d.companyWebsite)}` : '']
    .filter(Boolean).join(' ');
  const party = (name: string, contact: string, address: string) => `
        <div class="pname">${esc(name)}</div>
        <div><b>Contact No</b> ${esc(contact)}</div>
        <div class="addr">${esc(address)}</div>`;
  return `
  <section class="note">
    <div class="tag">${esc(label)}</div>
    <div class="top">
      <div class="brand">${logo}${company}</div>
      <table class="cn">
        <tr><th colspan="2">${esc(brand)} CONSIGNMENT NOTE</th></tr>
        <tr><td class="k">ORIGIN</td><td>${esc(origin)}</td></tr>
        <tr><td class="k">DEST.</td><td>${esc(dest)}</td></tr>
        <tr><td class="k">Mode of payment</td><td>${esc(pay)}${d.returnPickup ? ' · <b>REVERSE</b>' : ''}</td></tr>
      </table>
      <div class="awb">
        <div class="awb__t">
          <div class="bk"><b>BK DATE</b> - ${esc(bookingDateShort(d.bookingDate))}</div>
          <div class="no">${esc(d.shipmentNumber || d.trackingNumber)}</div>
        </div>
        <div class="qr">${qr}</div>
      </div>
    </div>
    <div class="parties">
      <div class="party"><div class="ph">CONSIGNOR NAME -</div>${party(d.senderName, d.senderContact, d.senderAddress)}</div>
      <div class="party"><div class="ph">CONSIGNEE NAME - <span class="mode">${esc(delivery)}</span></div>${party(d.receiverName, d.receiverContact, d.receiverAddress)}</div>
    </div>
    <div class="bottom">
      <div class="terms">
        This is non-negotiable and not subject to any change in the Terms &amp; Conditions. The consignment must not contain any
        goods or documents that are prohibited under the law during transit. ${esc(brand)} will not be held responsible for any
        damage or delay in delivery due to fire, accident, riot, strike, war, water damage, natural calamities, or any such
        incident beyond our control. The liability of ${esc(brand)} for any loss or damage shall be limited to a maximum of
        &#8377;100 only. Insurance coverage is available on payment of the applicable charges.
        <div class="care">${care}</div>
      </div>
      <table class="goods">
        <tr><th>CONTENTS</th><th>PIECES</th><th>WEIGHT</th></tr>
        <tr class="g"><td>${esc(d.contents || d.packageTypeLabel)}</td><td class="c">${d.numberOfPackages}</td><td class="r">${esc(weightText(d.chargeableWeight))}</td></tr>
        <tr class="pay"><td><b>${esc(pay)}</b></td><td colspan="2" class="r">${amount !== null ? `<b>Amount &#8377; ${amount.toFixed(2)}</b>` : d.collectAmount ? `<b>Collect &#8377; ${d.collectAmount.toFixed(2)}</b>` : ''}</td></tr>
      </table>
    </div>
  </section>`;
}

/** The whole printable page: the three copies on one A4 sheet. */
export function renderConsignmentNoteHtml(d: ConsignmentPrintData, autoPrint = true): string {
  const qr = qrSvg(d.shipmentNumber || d.trackingNumber);
  const copies = COPY_LABELS.map((label, i) => copy(d, label, i === 0, qr)).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Consignment Note ${esc(d.shipmentNumber || d.trackingNumber)}</title><style>
    @page { size: A4; margin: 6mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Calibri, Arial, Helvetica, sans-serif; color: #000; font-size: 13px; }
    .note { position: relative; border: 1px solid #000; height: 93mm; margin-bottom: 1.5mm; display: flex; flex-direction: column;
      page-break-inside: avoid; }
    .tag { position: absolute; top: -1px; right: -1px; background: #000; color: #fff; font-size: 10.5px; font-weight: 700;
      padding: 1px 7px; letter-spacing: .3px; }
    .top { display: grid; grid-template-columns: 1fr 56mm 62mm; border-bottom: 1px solid #000; min-height: 27mm; }
    .brand { display: flex; gap: 6px; align-items: flex-start; padding: 4px 6px; }
    .logo { max-height: 16mm; max-width: 30mm; object-fit: contain; }
    .wordmark { font-size: 20px; font-weight: 800; color: #c0151d; }
    .co { border: 1px solid #000; padding: 2px 4px; font-size: 10px; line-height: 1.25; max-width: 50mm; }
    .co--blank { border: 0; }
    .cn { border-collapse: collapse; width: 100%; border-left: 1px solid #000; }
    .cn th { font-size: 12.5px; text-align: left; padding: 2px 4px; border-bottom: 1px solid #000; }
    .cn td { border-bottom: 1px solid #000; padding: 2px 4px; font-size: 14px; }
    .cn td.k { width: 19mm; font-size: 10.5px; font-weight: 700; border-right: 1px solid #000; }
    .cn tr:last-child td { border-bottom: 0; }
    .awb { border-left: 1px solid #000; padding: 16px 5px 3px; display: flex; gap: 4px; align-items: center; justify-content: space-between; }
    .awb__t { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .bk { font-size: 13px; }
    .no { font-size: 20px; font-weight: 800; letter-spacing: .5px; word-break: break-all; }
    .qr { flex: none; width: 21mm; height: 21mm; }
    .qr svg { width: 100%; height: 100%; display: block; }
    .parties { display: grid; grid-template-columns: 1fr 1fr; flex: 1; border-bottom: 1px solid #000; min-height: 0; }
    .party { padding: 2px 6px; font-size: 14px; line-height: 1.3; overflow: hidden; }
    .party + .party { border-left: 1px solid #000; }
    .ph { font-weight: 700; font-size: 13.5px; border-bottom: 1px solid #000; margin: 0 -6px 2px; padding: 0 6px 1px; }
    .mode { float: right; font-weight: 700; color: #c0151d; }
    .pname { font-weight: 700; }
    .addr { white-space: pre-line; }
    .bottom { display: grid; grid-template-columns: 1fr 1fr; min-height: 24mm; }
    .terms { font-size: 9px; line-height: 1.25; padding: 2px 6px; text-align: justify; display: flex; flex-direction: column; }
    .care { margin-top: auto; padding-top: 2px; border-top: 1px solid #000; font-weight: 700; font-size: 10px; text-align: left; }
    .goods { border-collapse: collapse; width: 100%; border-left: 1px solid #000; }
    .goods th { font-size: 13px; border-bottom: 1px solid #000; padding: 2px 4px; }
    .goods th + th, .goods td + td { border-left: 1px solid #000; }
    .goods td { padding: 2px 4px; font-size: 14px; vertical-align: top; }
    .goods tr.g td { height: 10mm; }
    .goods tr.pay td { border-top: 1px solid #000; }
    .c { text-align: center; } .r { text-align: right; }
  </style></head><body>${copies}${autoPrint ? '<script>window.onload=function(){window.focus();window.print();}</script>' : ''}</body></html>`;
}

/** Prints the three copies through a hidden iframe (same popup-blocker-safe way as the other prints). */
export function printConsignmentNote(d: ConsignmentPrintData): void {
  const html = renderConsignmentNoteHtml(d);
  const iframe = document.createElement('iframe');
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(iframe);
  const cleanup = () => { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); };
  iframe.contentWindow?.addEventListener('afterprint', cleanup);
  setTimeout(cleanup, 15_000);
  const doc = iframe.contentWindow?.document;
  if (!doc) { cleanup(); return; }
  doc.open();
  doc.write(html);
  doc.close();
}
