import { IntlShipment } from './international.service';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const inr = (n: number) => '₹' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The booking receipt (A4, one page): shipment, consigner, consignee, boxes and charges. */
export function intlReceiptHtml(s: IntlShipment, company: string | null): string {
  const row = (l: string, v: unknown) => v === null || v === undefined || v === '' ? '' : `<tr><th>${esc(l)}</th><td>${esc(v)}</td></tr>`;
  const money = (l: string, v: number, strong = false) => v ? `<tr${strong ? ' class="b"' : ''}><th>${esc(l)}</th><td>${inr(v)}</td></tr>` : '';
  const boxes = (s.packages ?? []).map((p) => `<tr><td>${p.lineNo}</td><td>${p.boxes}</td><td>${p.weightPerBox}</td><td>${p.actualWeight}</td>
      <td>${p.lengthCm ? `${p.lengthCm} × ${p.widthCm} × ${p.heightCm}` : '—'}</td><td>${p.chargeableWeight}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(s.awbNo)}</title><style>
    body{font:13px/1.4 Arial,sans-serif;margin:24px;color:#111} h1{font-size:18px;margin:0} h2{font-size:14px;margin:14px 0 6px;border-bottom:1px solid #999}
    .top{display:flex;justify-content:space-between;align-items:flex-start} .awb{font:700 20px monospace}
    .cols{display:grid;grid-template-columns:1fr 1fr;gap:16px} table{width:100%;border-collapse:collapse}
    th{text-align:left;font-weight:600;color:#444;width:40%;padding:2px 4px;vertical-align:top} td{padding:2px 4px}
    .box th,.box td{border:1px solid #bbb;padding:4px;width:auto;text-align:center} .b th,.b td{font-weight:700;font-size:15px;border-top:1px solid #333}
    .cx{color:#b00;font-weight:700} @media print{body{margin:10mm}}
  </style></head><body>
  <div class="top"><div><h1>${esc(company ?? '')}</h1><div>International ${s.direction === 'EXPORT' ? 'Export' : 'Import'} · ${esc(s.bookingDate)}</div>
    ${s.status === 'CANCELLED' ? `<div class="cx">CANCELLED — ${esc(s.cancelReason)}</div>` : ''}</div>
    <div style="text-align:right"><div>Airway No</div><div class="awb">${esc(s.awbNo)}</div><div>${esc(s.courierName)}${s.forwarder ? ' · ' + esc(s.forwarder) : ''}</div></div></div>
  <div class="cols">
    <div><h2>Consigner</h2><table>${row('Name', s.consignerName)}${row('Contact', s.consignerContact)}${row('Address', s.consignerAddress)}
      ${row('City / State', [s.consignerCity, s.consignerState, s.consignerPincode].filter(Boolean).join(', '))}${row(s.kycType ?? 'KYC', s.kycNumber)}</table></div>
    <div><h2>Consignee</h2><table>${row('Name', s.consigneeName)}${row('Company', s.consigneeCompany)}${row('Address', s.consigneeAddress)}
      ${row('City / Zip', [s.consigneeCity, s.consigneeZipcode].filter(Boolean).join(' '))}${row('Country', s.countryName)}
      ${row('Contact', s.consigneeContact)}${row('Email', s.consigneeEmail)}</table></div>
  </div>
  <h2>Shipment</h2><table>${row('Product', s.product === 'DOCUMENT' ? 'Document' : 'Non-document')}${row('Description', s.description)}
    ${row('Forward No', s.forwardNo)}${row('Bill type', s.billType === 'CASH' ? 'Cash' : 'Credit')}</table>
  ${boxes ? `<h2>Boxes</h2><table class="box"><tr><th>#</th><th>Boxes</th><th>Wt / box (kg)</th><th>Actual (kg)</th><th>L × W × H (cm)</th><th>Chargeable (kg)</th></tr>${boxes}
    <tr><td></td><td><b>${s.totalBoxes}</b></td><td></td><td><b>${s.actualWeight}</b></td><td></td><td><b>${s.chargeableWeight}</b></td></tr></table>` : ''}
  <h2>Charges</h2><table style="max-width:360px;margin-left:auto">
    ${money('Freight', s.freight)}${money('Destination', s.destination)}${money('ESS', s.ess)}${money('Transport', s.transport)}
    ${money('Clearance', s.clearance)}${money('Other', s.other)}${money('Total', s.total)}
    ${s.fuelAmount ? `<tr><th>Fuel ${s.fuelPercent}%</th><td>${inr(s.fuelAmount)}</td></tr>` : ''}${money('Sub total', s.subTotal)}
    ${money('CGST', s.cgst)}${money('SGST', s.sgst)}${money('IGST', s.igst)}${money('Grand total', s.grandTotal, true)}
    ${row('Paid by', s.payBy.replace('_', ' '))}${row('Ref no', s.refNo)}</table>
  </body></html>`;
}

/** Opens the receipt in a new window and prints it. */
export function printIntlReceipt(s: IntlShipment, company: string | null): void {
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) return;
  w.document.open();
  w.document.write(intlReceiptHtml(s, company));
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}
