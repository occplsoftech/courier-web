import { amountInWords } from './consignment-print.util';

/** One Delivery Challan (owner's format, 2026-11-30): consignor, consignee, goods, value, signatory. */
export interface DeliveryChallanData {
  /** DC ID: the shipment's AWB. */
  dcId: string;
  /** Booking date, ISO yyyy-MM-dd. */
  date: string;
  fromCity: string | null;
  destination: string | null;
  consignorName: string;
  consignorAddress: string | null;
  consignorCity: string | null;
  consignorPincode: string | null;
  consignorPhone: string | null;
  consigneeName: string;
  consigneeAddress: string | null;
  consigneeCity: string | null;
  consigneePincode: string | null;
  consigneePhone: string | null;
  /** What the parcel holds (item names). */
  description: string | null;
  quantity: number;
  /** Value of the goods (declared / invoice value). */
  amount: number;
}

const esc = (s: string | null | undefined): string =>
  (s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** dd/MM/yyyy, as the challan prints it. */
export function challanDate(iso: string): string {
  const [y, m, d] = (iso ?? '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/** "CITY - PINCODE", whichever parts exist. */
function cityLine(city: string | null, pincode: string | null): string {
  return [city, pincode].filter((v) => !!v).join(' - ');
}

/** The challan amount as printed: one decimal place at least (100 → "100.0", 99.5 → "99.5", 10.25 → "10.25"). */
export function challanAmount(n: number): string {
  const v = Math.round((n || 0) * 100) / 100;
  return Number.isInteger(v) ? v.toFixed(1) : String(v);
}

/** "ONE HUNDRED ONLY" — the total in words, upper case. */
export function challanAmountWords(n: number): string {
  return amountInWords(n || 0).toUpperCase();
}

export function renderDeliveryChallanHtml(d: DeliveryChallanData, autoPrint = true): string {
  const up = (s: string | null | undefined) => esc((s ?? '').toUpperCase());
  const consignor = [
    up(d.consignorName),
    d.consignorAddress ? up(d.consignorAddress) : '',
    up(cityLine(d.consignorCity, d.consignorPincode)),
    d.consignorPhone ? `PHONE NO: ${esc(d.consignorPhone)}` : ''
  ].filter((l) => !!l).map((l) => `<div>${l}</div>`).join('');
  const consignee = [
    up(d.consigneeName),
    d.consigneeAddress ? up(d.consigneeAddress) : '',
    up(cityLine(d.consigneeCity, d.consigneePincode)),
    d.consigneePhone ? `PHONE NO: ${esc(d.consigneePhone)}` : ''
  ].filter((l) => !!l).map((l) => `<div>${l}</div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Delivery Challan ${esc(d.dcId)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0 1px; font-family: Arial, Helvetica, sans-serif; color: #222; }
    h1 { text-align: center; font-size: 20px; margin: 4mm 0 8mm; letter-spacing: .3px; }
    table { width: 100%; border-collapse: collapse; }
    td, th { border: 1px solid #000; vertical-align: top; }
    .party { padding: 3mm 3mm 4mm; font-size: 11px; line-height: 1.75; }
    .party b { display: block; font-size: 11px; }
    .party div { padding-left: 3mm; }
    .meta { padding: 3mm; font-size: 11px; font-weight: 700; height: 12mm; }
    .consignee { height: 58mm; }
    .goods th { font-size: 14px; padding: 5mm 4mm; text-align: center; }
    .goods th.l { text-align: left; }
    .goods td { font-size: 14px; font-weight: 700; height: 66mm; }
    .goods .desc { position: relative; padding: 0; }
    .goods .nfs { position: absolute; left: 0; top: 1mm; font-size: 13px; }
    .goods .what { position: absolute; left: 0; right: 0; top: 18mm; text-align: center; }
    .goods .c { text-align: center; vertical-align: middle; }
    .total td { font-size: 15px; font-weight: 700; padding: 5mm 4mm; height: auto; }
    .total .c { text-align: center; }
    .sign { text-align: right; font-size: 18px; font-weight: 700; margin-top: 28mm; padding-right: 8mm; page-break-inside: avoid; }
  </style></head><body>
  <h1>DELIVERY CHALLAN</h1>
  <table>
    <tr>
      <td class="party" rowspan="3" style="width:67%"><b>CONSIGNOR:</b>${consignor}</td>
      <td class="meta">DC ID: ${esc(d.dcId)}</td>
    </tr>
    <tr><td class="meta">DATE: ${esc(challanDate(d.date))}</td></tr>
    <tr><td class="meta" style="height:16mm">FROM - ${up(d.fromCity)}</td></tr>
    <tr>
      <td class="party consignee"><b>CONSIGNEE:</b>${consignee}</td>
      <td class="meta">DESTINATION - ${up(d.destination)}</td>
    </tr>
  </table>
  <table class="goods">
    <tr><th class="l" style="width:61%">DESCRIPTION</th><th style="width:19.5%">QUANTITY</th><th>AMOUNT</th></tr>
    <tr>
      <td class="desc"><span class="nfs">NOT FOR SALE</span><span class="what">${esc(d.description ?? '')}</span></td>
      <td class="c">${d.quantity}</td>
      <td class="c">${challanAmount(d.amount)}</td>
    </tr>
  </table>
  <table class="goods total">
    <tr><td style="width:80.5%">TOTAL AMOUNT - ${esc(challanAmountWords(d.amount))}</td><td class="c">${challanAmount(d.amount)}</td></tr>
  </table>
  <div class="sign">For Authorized Signatory</div>
  ${autoPrint ? '<script>window.onload=function(){window.focus();window.print();}</script>' : ''}
  </body></html>`;
}

/** Prints the challan through a hidden iframe (same popup-blocker-safe way as the other prints). */
export function printDeliveryChallan(d: DeliveryChallanData): void {
  const iframe = document.createElement('iframe');
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(iframe);
  const cleanup = () => { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); };
  iframe.contentWindow?.addEventListener('afterprint', cleanup);
  setTimeout(cleanup, 15_000);
  const doc = iframe.contentWindow?.document;
  if (!doc) { cleanup(); return; }
  doc.open();
  doc.write(renderDeliveryChallanHtml(d));
  doc.close();
}
