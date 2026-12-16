import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { INVOICE_STATUS_LABELS, InvoiceSummary } from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { BusinessBillingService } from './business-billing.service';

export type ReportKind = 'proforma' | 'final';

/**
 * Proforma invoice report and final invoice report, kept apart. Rows run in series order — final invoices by financial year
 * and running number (cancelled ones stay in their place so the series has no gaps), proformas by their PF number — with
 * the customer, GSTIN, taxable value, CGST / SGST / IGST, round-off, grand total and payment position. Exported as CSV.
 */
@Component({
  selector: 'app-billing-reports',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe, UiButton, UiCard, UiInput, UiSelect],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Invoice reports</h1>
          <p class="text-caption">{{ kind() === 'final' ? 'Final tax invoices in series order' : 'Proforma invoices waiting to be made final' }} — {{ rows().length }} shown.</p></div>
        <div class="page__actions">
          <app-button variant="stroked" (pressed)="back()">Back</app-button>
          <app-button icon="download" [disabled]="!rows().length" (pressed)="export()">Export CSV</app-button>
        </div>
      </header>

      <div class="tabs" role="tablist">
        <button type="button" role="tab" [class.on]="kind() === 'proforma'" [attr.aria-selected]="kind() === 'proforma'" (click)="show('proforma')">Proforma invoice report</button>
        <button type="button" role="tab" [class.on]="kind() === 'final'" [attr.aria-selected]="kind() === 'final'" (click)="show('final')">Final invoice report</button>
      </div>

      <div class="filters">
        <app-select [control]="customer" label="Customer" [options]="customerOpts()" [allowEmpty]="true" emptyLabel="All customers" placeholder="All customers" />
        <app-input [control]="from" label="Invoice date from" type="date" />
        <app-input [control]="to" label="Invoice date to" type="date" />
        <app-select [control]="cancelled" label="Cancelled" [options]="cancelledOpts" />
      </div>

      <app-card>
        @if (loading()) { <p class="empty">Loading…</p> }
        @else if (!rows().length) { <p class="empty">No {{ kind() === 'final' ? 'final invoices' : 'proforma invoices' }} for these filters.</p> }
        @else {
          <div class="tw"><table class="t">
            <thead><tr>
              <th>#</th>
              @if (kind() === 'final') { <th>Invoice no.</th> } <th>{{ kind() === 'final' ? 'Proforma no.' : 'Proforma no.' }}</th>
              <th>Date</th><th>Customer A/C</th><th>Customer</th><th>GSTIN</th><th>Place of supply</th><th>Period</th>
              <th class="n">Bookings</th><th class="n">Weight</th><th class="n">Taxable</th><th class="n">CGST</th><th class="n">SGST</th>
              <th class="n">IGST</th><th class="n">Total GST</th><th class="n">Other ch.</th><th class="n">Round off</th><th class="n">Grand total</th>
              @if (kind() === 'final') { <th>Due date</th><th class="n">Received</th><th class="n">Balance</th> }
              @else { <th>To be invoice no.</th> }
              <th>Status</th>
            </tr></thead>
            <tbody>
              @for (r of rows(); track r.id; let n = $index) {
                <tr [class.x]="r.status === 'CANCELLED'" (click)="open(r)">
                  <td>{{ n + 1 }}</td>
                  @if (kind() === 'final') { <td><strong>{{ r.invoiceNumber }}</strong></td> }
                  <td>{{ r.proformaNumber || (kind() === 'proforma' ? r.invoiceNumber : '—') }}</td>
                  <td>{{ r.invoiceDate | date: 'dd-MM-yyyy' }}</td>
                  <td>{{ r.customerCode || '—' }}</td><td>{{ r.customerName || '—' }}</td><td>{{ r.customerGstNumber || '—' }}</td>
                  <td>{{ r.supplyState || '—' }}</td>
                  <td>{{ r.periodFrom | date: 'dd-MM-yy' }} – {{ r.periodTo | date: 'dd-MM-yy' }}</td>
                  <td class="n">{{ r.shipmentsCount }}</td><td class="n">{{ r.totalWeight | number: '1.0-3' }}</td>
                  <td class="n">{{ taxable(r) | number: '1.2-2' }}</td>
                  <td class="n">{{ (r.cgstAmount ?? 0) | number: '1.2-2' }}</td><td class="n">{{ (r.sgstAmount ?? 0) | number: '1.2-2' }}</td>
                  <td class="n">{{ (r.igstAmount ?? 0) | number: '1.2-2' }}</td><td class="n">{{ (r.gstAmount ?? 0) | number: '1.2-2' }}</td>
                  <td class="n">{{ (r.expenseAmount ?? 0) | number: '1.2-2' }}</td><td class="n">{{ (r.roundOff ?? 0) | number: '1.2-2' }}</td>
                  <td class="n"><strong>{{ r.totalAmount | number: '1.2-2' }}</strong></td>
                  @if (kind() === 'final') {
                    <td>{{ r.dueDate | date: 'dd-MM-yyyy' }}</td>
                    <td class="n">{{ r.prepaidAmount + r.amountPaid | number: '1.2-2' }}</td>
                    <td class="n" [class.due]="r.balance > 0 && r.status !== 'CANCELLED'">{{ r.balance | number: '1.2-2' }}</td>
                  } @else { <td>{{ r.plannedInvoiceNumber || 'Next in series' }}</td> }
                  <td>{{ statusLabel(r) }}</td>
                </tr>
              }
            </tbody>
            <tfoot><tr>
              <td [attr.colspan]="kind() === 'final' ? 9 : 8">Total (excluding cancelled)</td>
              <td class="n">{{ sum('shipmentsCount') }}</td><td class="n">{{ sum('totalWeight') | number: '1.0-3' }}</td>
              <td class="n">{{ taxableTotal() | number: '1.2-2' }}</td>
              <td class="n">{{ sum('cgstAmount') | number: '1.2-2' }}</td><td class="n">{{ sum('sgstAmount') | number: '1.2-2' }}</td>
              <td class="n">{{ sum('igstAmount') | number: '1.2-2' }}</td><td class="n">{{ sum('gstAmount') | number: '1.2-2' }}</td>
              <td class="n">{{ sum('expenseAmount') | number: '1.2-2' }}</td><td class="n">{{ sum('roundOff') | number: '1.2-2' }}</td>
              <td class="n">{{ sum('totalAmount') | number: '1.2-2' }}</td>
              @if (kind() === 'final') { <td></td><td class="n">{{ received() | number: '1.2-2' }}</td><td class="n">{{ sum('balance') | number: '1.2-2' }}</td> }
              @else { <td></td> }
              <td></td>
            </tr></tfoot>
          </table></div>
        }
      </app-card>
    </div>
  `,
  styles: [`
    .tabs { display:flex; gap:8px; margin-bottom:16px; flex-wrap:wrap; }
    .tabs button { border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); border-radius:999px;
      padding:8px 16px; font:600 15px var(--font-sans); cursor:pointer; }
    .tabs button.on { background:var(--brand-700); border-color:var(--brand-700); color:#fff; }
    .filters { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; margin:0 0 16px; }
    app-card { display:block; }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:20px; margin:0; }
    .tw { overflow-x:auto; } .t { width:100%; border-collapse:collapse; font:400 14px var(--font-sans); white-space:nowrap; }
    .t th { text-align:left; font:600 12px var(--font-sans); color:var(--content-muted); text-transform:uppercase; letter-spacing:.04em; padding:8px; border-bottom:1px solid var(--surface-border); }
    .t td { padding:8px; border-bottom:1px solid var(--surface-border); } .t .n { text-align:right; }
    .t tbody tr { cursor:pointer; } .t tbody tr:hover { background:var(--surface-muted); }
    .t tfoot td { font-weight:700; border-top:2px solid var(--surface-border); border-bottom:0; }
    .x td { color:var(--content-muted); text-decoration:line-through; } .x td:last-child { text-decoration:none; }
    .due { color:var(--danger); font-weight:700; }
    @media (max-width:860px){ .filters { grid-template-columns:1fr; } }
  `]
})
export class BillingReports implements OnInit {
  private readonly billing = inject(BusinessBillingService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly kind = signal<ReportKind>(this.route.snapshot.queryParamMap.get('type') === 'final' ? 'final' : 'proforma');
  private readonly all = signal<InvoiceSummary[]>([]);
  protected readonly loading = signal(true);
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly cancelledOpts: SelectOption[] = [{ value: 'show', label: 'Show' }, { value: 'hide', label: 'Hide' }];
  protected readonly customer = new FormControl<string>('', { nonNullable: true });
  protected readonly from = new FormControl<string>('', { nonNullable: true });
  protected readonly to = new FormControl<string>('', { nonNullable: true });
  protected readonly cancelled = new FormControl<string>('show', { nonNullable: true });
  private readonly showCancelled = signal(true);

  /** In series order: oldest first, as the invoices were numbered. */
  protected readonly rows = computed(() => {
    const list = this.all().filter((r) => this.showCancelled() || r.status !== 'CANCELLED');
    return [...list].sort(this.kind() === 'final' ? finalOrder : proformaOrder);
  });
  private readonly live = computed(() => this.rows().filter((r) => r.status !== 'CANCELLED'));
  protected readonly taxableTotal = computed(() => round2(this.live().reduce((s, r) => s + this.taxable(r), 0)));
  protected readonly received = computed(() => round2(this.live().reduce((s, r) => s + r.prepaidAmount + r.amountPaid, 0)));

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Billing', route: '/business-customer/billing' }, { label: 'Invoice reports' }]);
    this.customers.businessCustomers().subscribe((p) =>
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))));
    [this.customer, this.from, this.to].forEach((c) => c.valueChanges.subscribe(() => this.load()));
    this.cancelled.valueChanges.subscribe((v) => this.showCancelled.set(v !== 'hide'));
    this.load();
  }

  protected show(kind: ReportKind): void {
    if (kind === this.kind()) return;
    this.kind.set(kind);
    this.router.navigate([], { relativeTo: this.route, queryParams: { type: kind }, replaceUrl: true });
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.billing.invoices({
      customerId: this.customer.value || undefined, approval: this.kind() === 'final' ? 'APPROVED' : 'PENDING_APPROVAL',
      from: this.from.value || undefined, to: this.to.value || undefined
    }).subscribe({ next: (r) => { this.all.set(r ?? []); this.loading.set(false); }, error: () => { this.all.set([]); this.loading.set(false); } });
  }

  /** Taxable value; for invoices raised before the GST split, the total less GST and other charges. */
  protected taxable(r: InvoiceSummary): number {
    if (r.taxableAmount != null) return Number(r.taxableAmount);
    return Math.max(0, Number(r.totalAmount) - Number(r.gstAmount ?? 0) - Number(r.expenseAmount ?? 0));
  }

  protected sum(key: keyof InvoiceSummary): number {
    return round2(this.live().reduce((s, r) => s + (Number(r[key]) || 0), 0));
  }

  protected statusLabel(r: InvoiceSummary): string {
    if (r.status === 'CANCELLED') return 'Cancelled';
    return this.kind() === 'final' ? INVOICE_STATUS_LABELS[r.status] : 'Proforma';
  }

  protected open(r: InvoiceSummary): void { this.router.navigate(['/business-customer/billing', r.id]); }
  protected back(): void { this.router.navigate(['/business-customer/billing']); }

  protected export(): void {
    const finalReport = this.kind() === 'final';
    const header = [
      'Sr', ...(finalReport ? ['Invoice No'] : []), 'Proforma No', 'Invoice Date', 'Customer A/C', 'Customer', 'GSTIN',
      'Place of Supply', 'Period From', 'Period To', 'Bookings', 'Weight (kg)', 'Taxable Amount', 'CGST', 'SGST', 'IGST',
      'Total GST', 'Other Charges (no GST)', 'Round Off', 'Grand Total',
      ...(finalReport ? ['Due Date', 'Received', 'Balance', 'Payment Status'] : ['To Be Invoice No', 'Status'])
    ];
    const rows = this.rows().map((r, n) => [
      n + 1, ...(finalReport ? [r.invoiceNumber] : []), r.proformaNumber || (finalReport ? '' : r.invoiceNumber), r.invoiceDate,
      r.customerCode, r.customerName, r.customerGstNumber, r.supplyState, r.periodFrom, r.periodTo, r.shipmentsCount,
      r.totalWeight, this.taxable(r), r.cgstAmount ?? 0, r.sgstAmount ?? 0, r.igstAmount ?? 0, r.gstAmount ?? 0,
      r.expenseAmount ?? 0, r.roundOff ?? 0, r.totalAmount,
      ...(finalReport ? [r.dueDate, r.prepaidAmount + r.amountPaid, r.balance, this.statusLabel(r)]
        : [r.plannedInvoiceNumber || 'Next in series', this.statusLabel(r)])
    ]);
    const first = finalReport ? 11 : 10;
    // Totals for the money columns; cancelled invoices are listed (the series stays whole) but count as zero.
    const numeric = Array.from({ length: 10 }, (_, k) => first + k).concat(finalReport ? [first + 11, first + 12] : []);
    const counted = rows.map((row, n) => this.rows()[n].status === 'CANCELLED'
      ? row.map((v, k) => (numeric.includes(k) ? 0 : v)) : row);
    downloadCsv(`${finalReport ? 'final-invoice' : 'proforma-invoice'}-report-${new Date().toISOString().slice(0, 10)}.csv`,
      header, counted, numeric);
  }
}

function round2(n: number): number { return Math.round(n * 100) / 100; }

/** Final invoices by financial year and running number; older numbers (before the series) by date and number. */
export function finalOrder(a: InvoiceSummary, b: InvoiceSummary): number {
  const sa = seriesKey(a.invoiceNumber), sb = seriesKey(b.invoiceNumber);
  if (sa && sb) return sa.fy === sb.fy ? sa.no - sb.no : sa.fy.localeCompare(sb.fy);
  if (sa || sb) return sa ? 1 : -1;
  return a.invoiceDate === b.invoiceDate ? a.invoiceNumber.localeCompare(b.invoiceNumber) : a.invoiceDate.localeCompare(b.invoiceDate);
}

export function proformaOrder(a: InvoiceSummary, b: InvoiceSummary): number {
  return (a.proformaNumber || a.invoiceNumber).localeCompare(b.proformaNumber || b.invoiceNumber, undefined, { numeric: true });
}

function seriesKey(n: string): { fy: string; no: number } | null {
  const m = /^(\d{4}-\d{2})\/[A-Z]{3}\/(\d+)$/i.exec(n ?? '');
  return m ? { fy: m[1], no: Number(m[2]) } : null;
}
