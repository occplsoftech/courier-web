import { CashBill } from '@core/models/cash-bill.model';
import { reportCity } from '@shared/utils/report-city';
import { amountInWords } from '@features/business-billing/amount-in-words';

/** More shipments than this do not fit twice on an A4 page: each copy then starts on its own page. */
const FIT = 5;

const COPIES = ['Original for Recipient', 'Duplicate for Supplier'] as const;

const esc = (s: string | null | undefined): string =>
  (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
const money = (v: number): string => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('-');
const pct = (v: number): string => String(Math.round(v * 100) / 100);

/** "TAX INVOICE" only when GST was charged; a booking without GST gets a plain bill. */
export function billTitle(b: CashBill): string {
  return b.cgstAmount + b.sgstAmount + b.igstAmount > 0 ? 'TAX INVOICE' : 'CASH BILL';
}

function copy(b: CashBill, logo: string | null, label: string): string {
  const co = b.issuer;
  const row = (k: string, v: number, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><td>${esc(k)}</td><td class="r">${money(v)}</td></tr>`;
  const kv = (k: string, v: string | null | undefined) => `<tr><td class="k">${k}</td><td>${esc(v || '—')}</td></tr>`;
  const tax = b.igstAmount
    ? row(`IGST @ ${pct(b.gstPercent)}%`, b.igstAmount)
    : b.cgstAmount ? row(`SGST @ ${pct(b.gstPercent / 2)}%`, b.sgstAmount) + row(`CGST @ ${pct(b.gstPercent / 2)}%`, b.cgstAmount) : '';
  const contact = [co.phone ? `Tel: ${co.phone}` : '', co.email ?? '', co.website ?? ''].filter(Boolean).join(' | ');
  const several = b.shipments.length > 1;
  const ships = b.shipments.map((s) => `
      <tr><td><b>${esc(s.shipmentNumber)}</b></td><td>${day(s.bookingDate)}</td><td>${esc(s.fromCity || '—')}</td><td>${esc(reportCity(s) || '—')}</td>
        <td>${esc(s.receiverName)}</td><td>${s.numberOfPackages}</td><td>${s.chargeableWeight} kg</td>${several ? `<td class="r">${money(s.amount)}</td>` : ''}</tr>`).join('');
  return `
  <section class="bill${b.shipments.length > FIT ? ' bill--long' : ''}">
    <div class="head">
      <div class="brand">${logo ? `<img src="${esc(logo)}" alt="">` : ''}
        <div><div class="name">${esc(co.name)}</div><div>${esc(co.address)}</div>
          ${co.gstNumber ? `<div><b>GSTIN: ${esc(co.gstNumber)}</b></div>` : ''}${co.panNumber ? `<div>PAN: ${esc(co.panNumber)}</div>` : ''}</div>
      </div>
      <div class="ttl"><div class="t">${billTitle(b)}</div><div>${esc(label)}</div></div>
    </div>
    <div class="two">
      <div class="cust"><b>Bill to</b><div class="name2">${esc(b.customerName)}</div>
        ${b.customerAddress ? `<div>${esc(b.customerAddress)}</div>` : ''}
        ${b.customerMobile && !b.customerMobile.replace(/\D/g, '').endsWith('9999999999') ? `<div>Mobile: ${esc(b.customerMobile)}</div>` : ''}
        ${b.customerGstin ? `<div><b>GSTIN: ${esc(b.customerGstin)}</b></div>` : ''}</div>
      <table class="kv">
        ${kv('Bill No.', b.billNumber)}${kv('Bill Date', day(b.billDate))}
        ${kv('Place of Supply', [b.supplyStateCode, b.supplyState].filter(Boolean).join(' '))}
        ${kv('SAC', `${co.sacCode} (${co.serviceDescription})`)}${kv('Payment', 'Cash / Paid')}${kv('Reverse Charge', 'No')}
      </table>
    </div>
    <table class="ship">
      <thead><tr><th>Shipment No.</th><th>Booked On</th><th>From</th><th>To</th><th>Consignee</th><th>Pcs</th><th>Weight</th>${several ? '<th class="r">Amount ₹</th>' : ''}</tr></thead>
      <tbody>${ships}</tbody>
    </table>
    <div class="two two--sum">
      <div class="left"><div><b>Rupees:</b> ${esc(amountInWords(b.totalAmount))}</div>
        <div class="sign"><b>For ${esc(co.name)}</b>${co.stampDataUrl ? `<img src="${esc(co.stampDataUrl)}" alt="">` : '<span class="gap"></span>'}
          <span>Authorised Signature</span></div></div>
      <table class="sum">
        ${b.lines.map((l) => row(l.label, l.amount)).join('')}
        ${row('Taxable Amount', b.taxableAmount, 'st')}${tax}
        ${b.nonTaxableAmount ? row('Charges without GST', b.nonTaxableAmount) : ''}
        ${b.roundOff ? row('Round Off', b.roundOff) : ''}
        ${row('Total ₹', b.totalAmount, 'gt')}
      </table>
    </div>
    <div class="foot">${esc(contact)}</div>
  </section>`;
}

/** Both copies on one A4 page (a long list of shipments: each on its own pages). Every value is HTML-escaped. */
export function renderCashBillHtml(b: CashBill, logo: string | null, autoPrint = true): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(b.billNumber)}</title><style>
    @page { size: A4; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font: 11.5px/1.35 Calibri, Arial, Helvetica, sans-serif; color: #000; background: #fff; }
    .bill { border: 1px solid #000; min-height: 134mm; margin-bottom: 6mm; display: flex; flex-direction: column; page-break-inside: avoid; }
    .bill:last-of-type { margin-bottom: 0; }
    .bill--long { display: block; page-break-inside: auto; } .bill--long + .bill--long { page-break-before: always; }
    .bill--long .two, .ship tr { page-break-inside: avoid; }
    .head { display: flex; justify-content: space-between; gap: 10px; padding: 6px 8px; border-bottom: 1px solid #000; }
    .brand { display: flex; gap: 8px; } .brand img { max-height: 16mm; max-width: 34mm; object-fit: contain; }
    .name { font-size: 16px; font-weight: 700; } .name2 { font-size: 13px; font-weight: 700; }
    .ttl { text-align: right; white-space: nowrap; } .ttl .t { font-size: 17px; font-weight: 700; }
    .two { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid #000; }
    .two--sum { flex: 1; }
    .cust, .left { padding: 5px 8px; overflow-wrap: anywhere; }
    .left { display: flex; flex-direction: column; justify-content: space-between; gap: 8px; }
    .sign { display: flex; flex-direction: column; align-items: flex-start; } .sign img { max-height: 18mm; max-width: 36mm; }
    .gap { height: 12mm; }
    table { border-collapse: collapse; width: 100%; }
    .kv, .sum { border-left: 1px solid #000; }
    .kv td, .sum td { padding: 2px 8px; } .kv .k { width: 30mm; font-weight: 700; }
    .sum { align-self: start; } .sum .st td { border-top: 1px solid #000; font-weight: 700; }
    .sum .gt td { border-top: 1px solid #000; border-bottom: 1px solid #000; font-size: 14px; font-weight: 700; }
    .ship th, .ship td { border-bottom: 1px solid #000; padding: 3px 6px; text-align: left; vertical-align: top; }
    .ship th + th, .ship td + td { border-left: 1px solid #000; }
    .r { text-align: right; white-space: nowrap; }
    .foot { padding: 3px 8px; text-align: center; font-size: 10px; }
  </style></head><body>${COPIES.map((l) => copy(b, logo, l)).join('')}${
    autoPrint ? '<script>window.onload=function(){window.focus();window.print();}</script>' : ''}</body></html>`;
}

/** Prints through a hidden iframe (same popup-blocker-safe way as the other prints). */
export function printCashBill(b: CashBill, logo: string | null): void {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(iframe);
  const cleanup = () => iframe.remove();
  iframe.contentWindow?.addEventListener('afterprint', cleanup);
  setTimeout(cleanup, 15_000);
  const doc = iframe.contentWindow?.document;
  if (!doc) { cleanup(); return; }
  doc.open(); doc.write(renderCashBillHtml(b, logo)); doc.close();
}
