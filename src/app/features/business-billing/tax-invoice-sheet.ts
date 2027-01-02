import { reportCity } from '@shared/utils/report-city';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Invoice, InvoiceLine, InvoiceLineCharges } from '@core/models/customer-invoice.model';
import { amountInWords } from './amount-in-words';
import { qrPath } from './e-invoice';
import { properCase } from './proper-case';

/** One row of the summary of freight. */
interface TaxRow { label: string; amount: number; strong?: boolean; }

/** The per-shipment charge columns on page 2, in print order (IS011). */
const CHARGE_COLUMNS: { key: keyof InvoiceLineCharges; label: string }[] = [
  { key: 'freight', label: 'Freight' }, { key: 'docket', label: 'Docket' }, { key: 'mathadi', label: 'Mathadi' },
  { key: 'packing', label: 'Packing' }, { key: 'fuel', label: 'Fuel Surcharge' }, { key: 'fov', label: 'FOV' },
  { key: 'oda', label: 'ODA' }, { key: 'other', label: 'Other' }
];

/**
 * The business customer's tax invoice in the company's format (the owner's sample 2026-27/DEC/104):
 * page 1 — company and customer details, invoice no. / date / service period / credit period / due date, PO, SAC, place of
 * supply, bank details, the summary of freight with CGST + SGST or IGST, round-off, grand total in words, signatures;
 * page 2 — one row per shipment (date, shipment no., consignee, from city, destination, weight, mode, the charge breakup — freight,
 * docket, mathadi, packing, fuel surcharge, FOV, ODA, other; columns that are zero on every line are left out — and the
 * total) and the terms. A proforma prints "PROFORMA INVOICE"; while editable a shipment number
 * or ✎ edits the line's booking and charges in a small form (`edit`, IS015) and ✕ takes a shipment off it (`remove`).
 * Neither prints. Labels are in title case, dates dd-MM-yyyy, and a state, city or mode saved in capitals prints as "Maharashtra";
 * names and addresses print exactly as saved. The company stamp (Invoice settings) prints above the signature.
 */
@Component({
  selector: 'app-tax-invoice-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe],
  template: `
    @let i = invoice();
    @let co = i.issuer;
    <section class="ti-page">
      <table class="ti-grid ti-top">
        <tr>
          <td class="ti-logo" rowspan="4">
            @if (logo()) { <img [src]="logo()" alt="" /> } @else { <strong class="ti-logo__name">{{ co?.name }}</strong> }
          </td>
          <td class="ti-co" rowspan="4">
            <strong>{{ co?.name }}</strong>
            @if (co?.address) { <div><b>Address :</b> {{ co?.address }}</div> }
            @if (co?.gstNumber) { <div class="ti-gst"><b>GSTIN : {{ co?.gstNumber }}</b></div> }
          </td>
          <th>State</th><td>{{ proper(co?.state) || '—' }}</td>
        </tr>
        <tr><th>State Code</th><td>{{ co?.stateCode || '—' }}</td></tr>
        <tr><th>PAN No.</th><td>{{ co?.panNumber || '—' }}</td></tr>
        <tr><th>MSME Reg. No.</th><td>{{ co?.msmeRegNo || '—' }}</td></tr>
      </table>

      <h2 class="ti-title">{{ i.proforma ? 'PROFORMA INVOICE' : 'TAX INVOICE' }}</h2>

      <table class="ti-grid ti-parties">
        <tr>
          <td class="ti-cust" rowspan="5">
            <b>Customer Name &amp; Address :</b>
            <div class="ti-cust__name">{{ i.customer.name }}</div>
            @if (i.customer.billingAddress) { <div><b>Address :</b> {{ i.customer.billingAddress }}</div> }
            @if (i.customer.gstNumber) { <div><b>GSTIN : {{ i.customer.gstNumber }}</b></div> }
          </td>
          <td><b>Customer A/C No. :</b> {{ i.customer.code || '—' }}</td>
          <td><b>PO No. :</b> {{ i.poNumber || '' }}</td>
          <td><b>PO Date :</b> {{ i.poDate ? (i.poDate | date: 'dd-MM-yyyy') : '' }}</td>
        </tr>
        <tr>
          <td><b>{{ i.proforma ? 'Proforma No.' : 'Invoice No.' }} :</b> {{ i.invoiceNumber }}</td>
          <td><b>RCM Applicable :</b> No</td>
          <td rowspan="4"><b>Vendor Code :</b> {{ i.vendorCode || '' }}</td>
        </tr>
        <tr>
          <td><b>Invoice Date :</b> {{ i.invoiceDate | date: 'dd-MM-yyyy' }}</td>
          <td><b>SAC/HSN Code :</b> {{ co?.sacCode || '996812' }}</td>
        </tr>
        <tr>
          <td><b>Service Period :</b><br />{{ i.periodFrom | date: 'dd-MM-yyyy' }} to {{ i.periodTo | date: 'dd-MM-yyyy' }}</td>
          <td><b>Description of Service :</b><br />{{ co?.serviceDescription || 'Courier and Logistics' }}</td>
        </tr>
        <tr>
          <td><b>Credit Period :</b> {{ i.creditDays ?? 0 }} {{ i.creditDays === 1 ? 'Day' : 'Days' }}<br /><b>Due Date :</b> {{ (i.dueDate || i.invoiceDate) | date: 'dd-MM-yyyy' }}</td>
          <td><b>State Code :</b> {{ i.tax?.supplyStateCode || '—' }}<br /><b>Place of Supply :</b> {{ proper(i.tax?.supplyState || i.customer.billingState) || '—' }}</td>
        </tr>
      </table>

      <table class="ti-grid">
        <tr><td colspan="2" class="ti-irn"><b>IRN No. :</b> {{ i.irn || '' }}</td></tr>
        <tr><td class="ti-half"><b>Ack No. :</b> {{ i.ackNo || '' }}</td>
          <td class="ti-half"><b>Ack Date :</b> {{ i.ackDate ? (i.ackDate | date: 'dd-MM-yyyy') : '' }}</td></tr>
      </table>

      <table class="ti-grid ti-summary">
        <tr><th class="ti-half ti-h">Summary (Booking Consignment)</th><th class="ti-half ti-h">Summary of Freight</th></tr>
        <tr>
          <td class="ti-bank">
            @if (qr(); as q) {
              <figure class="ti-qr">
                <svg [attr.viewBox]="'0 0 ' + q.size + ' ' + q.size" shape-rendering="crispEdges" role="img" aria-label="e-Invoice QR code"><path [attr.d]="q.d" /></svg>
                <figcaption>e-Invoice QR Code</figcaption>
              </figure>
            }
            <div class="ti-sub">{{ i.shipmentsCount }} {{ i.shipmentsCount === 1 ? 'Consignment' : 'Consignments' }}</div>
            <b>Bank Details :</b>
            <div><b>A/C No. :</b> {{ co?.bankAccountNo || '—' }}</div>
            <div><b>IFSC Code :</b> {{ co?.bankIfsc || '—' }}</div>
            <div><b>Bank Name :</b> {{ co?.bankName || '—' }}</div>
            <div><b>Branch Name :</b> {{ co?.bankBranch || '—' }}</div>
            @if (co?.gstNumber) { <div class="ti-gst"><b>GSTIN : {{ co?.gstNumber }}</b></div> }
          </td>
          <td class="ti-freight">
            <div class="ti-fc">Final Charges</div>
            <table class="ti-rows">
              @for (r of rows(); track r.label) {
                <tr [class.ti-strong]="r.strong"><td>{{ r.label }}</td><td class="n">{{ r.amount | number: '1.2-2' }}</td></tr>
              }
              <tr class="ti-grand"><td>Grand Total</td><td class="n">{{ i.totalAmount | number: '1.2-2' }}</td></tr>
            </table>
          </td>
        </tr>
        <tr><td colspan="2" class="ti-words"><b>Rupees :</b> {{ words() }}</td></tr>
      </table>

      <table class="ti-grid ti-sign">
        <tr>
          <td>
            <b>Registered Office :</b>
            <div><b>{{ co?.name }}</b></div>
            @if (co?.address) { <div><b>Address :</b> {{ co?.address }}</div> }
          </td>
          <td class="ti-c"><b>Receiver's Seal &amp; Signature</b></td>
          <td class="ti-c"><div class="ti-auth"><b>For {{ co?.name }} :</b>
            @if (co?.stampDataUrl) { <img class="ti-stamp" [src]="co?.stampDataUrl" alt="Company stamp" /> }
            <span>Authorised Signature</span></div></td>
        </tr>
        <tr><td colspan="3" class="ti-c ti-contact">
          @if (co?.phone) { <b>Tel. No. :</b> {{ co?.phone }} }
          @if (co?.email) { | <b>Email ID :</b> {{ co?.email }} }
          @if (co?.website) { | <b>Website :</b> {{ co?.website }} }
        </td></tr>
      </table>
    </section>

    <section class="ti-page ti-page--lines">
      <table class="ti-grid ti-lines" [class.ti-lines--wide]="chargeCols().length > 0">
        <thead>
          <tr class="ti-lines__head"><th colspan="4">{{ i.invoiceNumber }}</th><th [attr.colspan]="6 + chargeCols().length">{{ co?.name }}</th>
            @if (editable()) { <th class="ti-x"></th> }</tr>
          <tr><th>Sr. No.</th><th>Date</th><th>Shipment No.</th><th>Consignee</th><th>From City</th><th>Destination</th><th class="n">Weight (kg)</th><th>Mode</th>
            @for (c of chargeCols(); track c.key) { <th class="n">{{ c.label }}</th> }
            <th class="n">{{ chargeCols().length ? 'Total' : 'Freight Charges' }}</th><th class="n">Sub Total</th>
            @if (editable()) { <th class="ti-x"></th> }</tr>
        </thead>
        <tbody>
          @for (l of i.lines; track l.id; let n = $index) {
            <tr>
              <td>{{ n + 1 }}</td>
              <td class="ti-date">{{ l.bookingDate | date: 'dd-MM-yyyy' }}</td>
              <td>
                @if (editable()) {
                  <button type="button" class="ti-link" (click)="edit.emit(l)"
                     title="Edit this shipment's charges and booking; the proforma follows the change">{{ l.shipmentNumber }}</button>
                } @else { {{ l.shipmentNumber }} }
              </td>
              <td>{{ l.consignee || '' }}@if (l.expenseAmount) { <div class="ti-note">+ ₹{{ l.expenseAmount | number: '1.2-2' }}@if (l.expenseNote) { ({{ l.expenseNote }})}</div> }</td>
              <td>{{ proper(l.originCity) }}</td>
              <td>{{ destination(l) }}</td>
              <td class="n">{{ l.actualWeight | number: '1.0-3' }}</td>
              <td>{{ mode(l) }}</td>
              @for (c of chargeCols(); track c.key) {
                <td class="n">@if (l.charges) { {{ charge(l, c.key) | number: '1.2-2' }} }</td>
              }
              <td class="n">{{ freight(l) | number: '1.2-2' }}</td>
              <td class="n">{{ freight(l) + (l.expenseAmount || 0) | number: '1.2-2' }}</td>
              @if (editable()) {
                <td class="ti-x"><span class="ti-acts">
                  <button type="button" class="ti-pen" (click)="edit.emit(l)"
                    [attr.aria-label]="'Edit the booking of ' + l.shipmentNumber" title="Edit this booking (consignee, destination, weight, pieces, charges)">✎</button>
                  @if (removable()) {
                    <button type="button" class="ti-x__btn" (click)="remove.emit(l)"
                      [attr.aria-label]="'Remove ' + l.shipmentNumber + ' from this proforma'" title="Remove from this proforma">✕</button>
                  }
                </span></td>
              }
            </tr>
          }
        </tbody>
        <tfoot>
          <tr><td colspan="6" class="ti-c">Total</td><td class="n">{{ i.totalWeight | number: '1.0-3' }}</td><td></td>
            @for (c of chargeCols(); track c.key) { <td class="n">{{ chargeTotal(c.key) | number: '1.2-2' }}</td> }
            <td class="n">{{ freightTotal() | number: '1.2-2' }}</td><td class="n">{{ freightTotal() + expenses() | number: '1.2-2' }}</td>
            @if (editable()) { <td class="ti-x"></td> }</tr>
        </tfoot>
      </table>
      <div class="ti-terms">
        <b>Terms &amp; Conditions :</b>
        <ol>@for (t of terms(); track $index) { <li>{{ t }}</li> }</ol>
      </div>
    </section>
  `,
  styles: [`
    :host { display:block; color:#111; background:#fff; font:400 12px Arial, Helvetica, sans-serif; }
    .ti-page { border:1.5px solid #222; margin:0 auto 16px; max-width:900px; }
    .ti-grid { width:100%; border-collapse:collapse; }
    .ti-grid td, .ti-grid th { border:1px solid #bbb; padding:6px 8px; vertical-align:top; text-align:left; }
    .ti-grid th { font-weight:700; }
    .ti-top .ti-logo { width:22%; text-align:center; vertical-align:middle; }
    .ti-top .ti-logo img { max-width:160px; max-height:80px; object-fit:contain; }
    .ti-logo__name { font-size:18px; }
    .ti-top .ti-co { width:34%; } .ti-top .ti-co strong { display:block; font-size:13px; margin-bottom:4px; }
    .ti-top th { width:20%; font-size:11px; }
    .ti-title { text-align:center; margin:0; padding:10px 0; font:700 20px Arial, sans-serif; letter-spacing:.02em; border-bottom:1px solid #bbb; }
    .ti-parties td { width:25%; } .ti-parties .ti-cust { width:25%; } .ti-cust__name { font-weight:700; margin:12px 0 4px; }
    .ti-half { width:50%; } .ti-irn { overflow-wrap:anywhere; }
    .ti-h { text-align:center !important; font-size:15px; padding:12px !important; }
    .ti-qr { float:right; width:42mm; margin:0 0 4px 8px; text-align:center; } .ti-qr svg { display:block; width:42mm; height:42mm; background:#fff; }
    .ti-qr figcaption { font-size:10px; font-weight:700; }
    .ti-bank div { margin-top:2px; } .ti-sub { color:#555; margin-bottom:10px; }
    .ti-freight { padding:0 !important; } .ti-fc { text-align:center; font-weight:700; font-size:13px; padding:8px; border-bottom:1px solid #bbb; }
    .ti-rows { width:100%; border-collapse:collapse; }
    .ti-rows td { border:0 !important; border-bottom:1px solid #ddd !important; padding:5px 8px; }
    .ti-strong td { font-weight:700; }
    .ti-grand td { font-weight:700; font-size:15px; border-bottom:0 !important; padding-top:8px; }
    .n { text-align:right !important; }
    .ti-c { text-align:center !important; }
    .ti-words { padding:12px 8px !important; }
    .ti-co .ti-gst, .ti-bank .ti-gst { margin-top:8px; font-size:13px; }
    .ti-sign td { width:33%; height:120px; } .ti-sign .ti-contact { height:auto; padding:12px !important; }
    /* The flex box sits inside the cell: display:flex on the td itself takes it out of the table layout. */
    .ti-auth { display:flex; flex-direction:column; justify-content:space-between; min-height:108px; }
    .ti-lines { font-size:11.5px; } .ti-lines__head th { font-size:14px; padding:8px !important; }
    .ti-lines tfoot td { font-weight:700; border-top:2px solid #222; }
    .ti-date { white-space:nowrap; }
    .ti-note { font-size:10.5px; color:#555; }
    .ti-lines--wide { font-size:10px; } .ti-lines--wide td, .ti-lines--wide th { padding:4px 4px; }
    .ti-stamp { display:block; margin:6px auto; max-width:140px; max-height:80px; object-fit:contain; }
    .ti-x { width:28px; text-align:center !important; }
    .ti-acts { display:inline-flex; gap:2px; white-space:nowrap; }
    .ti-pen { border:0; background:none; color:#1a56db; font-size:14px; line-height:1; cursor:pointer; padding:2px 4px; border-radius:4px; }
    .ti-pen:hover, .ti-pen:focus-visible { background:#e1effe; }
    .ti-x__btn { border:0; background:none; color:#b42318; font-size:14px; line-height:1; cursor:pointer; padding:2px 4px; border-radius:4px; }
    .ti-x__btn:hover, .ti-x__btn:focus-visible { background:#fee4e2; }
    .ti-link { border:0; padding:0; background:none; cursor:pointer; font:inherit; color:#1a56db; font-weight:600; text-decoration:underline; }
    .ti-terms { padding:10px 12px; } .ti-terms ol { margin:8px 0 0; padding-left:20px; font-size:11px; } .ti-terms li { margin:3px 0; }
    @media print {
      :host { font-size:11px; }
      .ti-page { border-width:1px; margin:0; max-width:none; }
      .ti-page--lines { break-before:page; page-break-before:always; }
      .ti-link { color:inherit; text-decoration:none; font-weight:400; }
      .ti-lines thead { display:table-header-group; }
      .ti-lines tfoot { display:table-row-group; } /* the total once, after the last shipment, not on every page */
      .ti-lines tr { break-inside:avoid; }
      .ti-lines--wide { font-size:8px; } .ti-lines--wide td, .ti-lines--wide th { padding:3px 2px; }
      .ti-x { display:none; }
    }
  `]
})
export class TaxInvoiceSheet {
  readonly invoice = input.required<Invoice>();
  readonly logo = input<string | null>(null);
  /** Shipment numbers and ✎ edit the line's booking and charges (proformas). */
  readonly editable = input(false);
  /** ✕ on a line: take that shipment off the proforma (the parent confirms and calls the backend). */
  readonly remove = output<InvoiceLine>();
  /** ✎ on a line (IS015): edit that booking from the proforma (the parent opens the form and calls the backend). */
  readonly edit = output<InvoiceLine>();

  /** ✕ shows on an editable proforma with more than one shipment (the last one cannot be removed: cancel instead). */
  protected readonly removable = computed(() => this.editable() && this.invoice().lines.length > 1);

  /** The charge columns that carry a non-zero amount on at least one line. */
  protected readonly chargeCols = computed(() => CHARGE_COLUMNS.filter((c) =>
    this.invoice().lines.some((l) => Number(l.charges?.[c.key] ?? 0) !== 0)));

  /** The e-invoice QR code, drawn from the portal's signed text. */
  protected readonly qr = computed(() => qrPath(this.invoice().signedQr));

  protected readonly proper = properCase;

  /** The service type; for a laptop booking (saved as "LAPTOP-SURFACE") with the package type before it: "Laptop + Surface". */
  protected mode(l: InvoiceLine): string { return properCase(l.mode?.replace(/^LAPTOP-/i, 'LAPTOP + ')); }

  protected charge(l: InvoiceLine, key: keyof InvoiceLineCharges): number { return Number(l.charges?.[key] ?? 0); }

  protected chargeTotal(key: keyof InvoiceLineCharges): number {
    return round2(this.invoice().lines.reduce((s, l) => s + this.charge(l, key), 0));
  }

  /**
   * The city alone: a booking saves "area, city" ("HATTE GALLI, LATUR"). An international one saves "city, country" and is
   * printed whole: its pincode is a foreign ZIP or the country (a 6-digit ZIP, as in Singapore, reads as Indian: country only).
   */
  protected destination(l: InvoiceLine): string {
    const international = !/^\d{6}$/.test(l.destinationPincode ?? '');
    return properCase(reportCity({ toCity: l.destinationCity, international })) || l.destinationPincode || '';
  }

  /** The freight charge before GST on a line; derived for invoices raised before it was stored. */
  protected freight(l: InvoiceLine): number {
    if (l.taxableAmount != null) return Number(l.taxableAmount);
    return Math.max(0, Number(l.amount) - Number(l.gstAmount || 0) - Number(l.expenseAmount || 0));
  }

  protected readonly freightTotal = computed(() => round2(this.invoice().lines.reduce((s, l) => s + this.freight(l), 0)));
  protected readonly expenses = computed(() => round2(this.invoice().lines.reduce((s, l) => s + Number(l.expenseAmount || 0), 0)));

  /** The summary of freight: taxable value, then CGST, SGST and IGST (the owner's order) at the invoice's rate, additional charges, round-off. */
  protected readonly rows = computed<TaxRow[]>(() => {
    const i = this.invoice();
    const t = i.tax;
    const taxable = t?.taxableAmount != null ? Number(t.taxableAmount) : this.freightTotal();
    const rows: TaxRow[] = [
      { label: 'Total Freight Amount', amount: taxable },
      { label: 'Total', amount: taxable, strong: true },
      { label: 'Sub Total (Taxable Amount)', amount: taxable, strong: true }
    ];
    if (t?.taxableAmount != null) {
      const pct = Number(t.gstPercent ?? 0);
      const half = pct / 2;
      rows.push(
        { label: `CGST @ ${fmt(half)}%`, amount: Number(t.cgstAmount ?? 0) },
        { label: `SGST @ ${fmt(half)}%`, amount: Number(t.sgstAmount ?? 0) },
        { label: `IGST @ ${fmt(pct)}%`, amount: Number(t.igstAmount ?? 0) },
        { label: 'Total GST', amount: Number(t.gstAmount ?? 0) });
      if (Number(t.expenseAmount ?? 0) > 0) rows.push({ label: 'Additional Charges (No GST)', amount: Number(t.expenseAmount) });
      rows.push({ label: 'Round Off', amount: Number(t.roundOff ?? 0) });
    } else {
      // Raised before GST was worked out on the invoice: the bookings' own GST, and their additional charges.
      rows.push({ label: 'GST (As Booked)', amount: Number(i.gstAmount ?? 0) });
      if (this.expenses() > 0) rows.push({ label: 'Additional Charges (No GST)', amount: this.expenses() });
    }
    return rows;
  });

  protected readonly words = computed(() => amountInWords(Number(this.invoice().totalAmount)));
  protected readonly terms = computed(() => this.invoice().issuer?.terms ?? []);
}

function round2(n: number): number { return Math.round(n * 100) / 100; }
function fmt(n: number): string { return Number.isInteger(n) ? String(n) : n.toFixed(1); }
