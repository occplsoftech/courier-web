import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { map } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { INVOICE_STATUS_LABELS, InvoiceSummary } from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { BusinessBillingService } from './business-billing.service';
import { ReportDates, ReportFilters, ReportStat, ReportStats, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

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
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe, UiButton, UiSelect, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Invoice reports</h1>
          <p class="text-caption">{{ kind() === 'final' ? 'Final tax invoices in series order' : 'Proforma invoices waiting to be made final' }}</p></div>
        <div class="page__actions">
          <app-button variant="stroked" (pressed)="back()">Back</app-button>
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <div class="tabs" role="tablist">
        <button type="button" role="tab" [class.on]="kind() === 'proforma'" [attr.aria-selected]="kind() === 'proforma'" (click)="show('proforma')">Proforma invoice report</button>
        <button type="button" role="tab" [class.on]="kind() === 'final'" [attr.aria-selected]="kind() === 'final'" (click)="show('final')">Final invoice report</button>
      </div>

      <app-report-filters [dates]="dates" dateLabel="Invoice date" [dirty]="!!customerId() || !showCancelled() || grid.filterCount() > 0"
                          (changed)="load()" (cleared)="reset()">
        <app-select class="pick" [control]="customer" label="Customer" [options]="customerOpts()" [allowEmpty]="true" emptyLabel="All customers" placeholder="All customers" />
        <app-select [control]="cancelled" label="Cancelled" [options]="cancelledOpts" />
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Invoice report" noun="invoice(s)" [caption]="'Invoice date: ' + dates.label() + '. Cancelled invoices are listed but not totalled.'"
                        [emptyTitle]="kind() === 'final' ? 'No final invoices' : 'No proforma invoices'" emptyHint="Pick another date range or customer."
                        [clickable]="true" [faded]="isCancelled" (rowClick)="open($event)">
        <ng-template #row let-r>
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
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .tabs { display:flex; gap:8px; margin-bottom:16px; flex-wrap:wrap; }
    .tabs button { border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); border-radius:999px;
      padding:8px 16px; font:600 15px var(--font-sans); cursor:pointer; }
    .tabs button.on { background:var(--brand-700); border-color:var(--brand-700); color:#fff; }
    .n { text-align:right; }
    .pick { flex:1 1 220px; max-width:340px; }
    .due { color:var(--danger); font-weight:700; }
  `]
})
export class BillingReports implements OnInit {
  private readonly billing = inject(BusinessBillingService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly kind = signal<ReportKind>(this.route.snapshot.queryParamMap.get('type') === 'final' ? 'final' : 'proforma');
  protected readonly data = new ReportRows<InvoiceSummary>();
  protected readonly dates = new ReportDates('all');
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly cancelledOpts: SelectOption[] = [{ value: 'show', label: 'Show' }, { value: 'hide', label: 'Hide' }];
  protected readonly customer = new FormControl<string>('', { nonNullable: true });
  protected readonly cancelled = new FormControl<string>('show', { nonNullable: true });
  protected readonly customerId = signal('');
  protected readonly showCancelled = signal(true);
  protected readonly isCancelled = (r: InvoiceSummary): boolean => r.status === 'CANCELLED';

  /** In series order: oldest first, as the invoices were numbered. */
  protected readonly rows = computed(() => {
    const list = this.data.rows().filter((r) => this.showCancelled() || r.status !== 'CANCELLED');
    return [...list].sort(this.kind() === 'final' ? finalOrder : proformaOrder);
  });

  private readonly columns = computed<ReportColumn<InvoiceSummary>[]>(() => {
    const final = this.kind() === 'final';
    const money = (key: string, header: string, value?: (r: InvoiceSummary) => number): ReportColumn<InvoiceSummary> =>
      ({ key, header, type: 'money', total: true, value: value ?? ((r) => Number(r[key as keyof InvoiceSummary]) || 0) });
    return [
      ...(final ? [{ key: 'invoiceNumber', header: 'Invoice No.' }] : []),
      { key: 'proformaNumber', header: 'Proforma No.', value: (r) => r.proformaNumber || (final ? '' : r.invoiceNumber) },
      { key: 'invoiceDate', header: 'Date', type: 'date' },
      { key: 'customerCode', header: 'Customer A/C' },
      { key: 'customerName', header: 'Customer' },
      { key: 'customerGstNumber', header: 'GSTIN' },
      { key: 'supplyState', header: 'Place of supply' },
      { key: 'periodFrom', header: 'Period', type: 'date' },
      { key: 'periodTo', header: 'Period to', type: 'date', exportOnly: true },
      { key: 'shipmentsCount', header: 'Bookings', type: 'int', total: true },
      { key: 'totalWeight', header: 'Weight', type: 'number', total: true },
      money('taxable', 'Taxable', (r) => this.taxable(r)), money('cgstAmount', 'CGST'), money('sgstAmount', 'SGST'), money('igstAmount', 'IGST'),
      money('gstAmount', 'Total GST'), money('expenseAmount', 'Other ch.'), money('roundOff', 'Round off'), money('totalAmount', 'Grand total'),
      ...(final
        ? [{ key: 'dueDate', header: 'Due date', type: 'date' as const },
          money('received', 'Received', (r) => round2(r.prepaidAmount + r.amountPaid)), money('balance', 'Balance')]
        : [{ key: 'plannedInvoiceNumber', header: 'To be invoice no.', value: (r: InvoiceSummary) => r.plannedInvoiceNumber || 'Next in series' }]),
      { key: 'status', header: 'Status', value: (r) => this.statusLabel(r) }
    ];
  });
  /** Cancelled invoices stay in their place so the series has no gaps, but count for nothing. */
  protected readonly grid = reportGrid<InvoiceSummary>(() => this.columns(), () => this.rows(), { footer: true, counted: (r) => !this.isCancelled(r) });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'receipt_long', label: 'Invoices', value: String(this.grid.shown().filter((r) => !this.isCancelled(r)).length) },
    { icon: 'request_quote', label: 'Taxable', value: rupees(this.grid.sum('taxable')) },
    { icon: 'percent', label: 'Total GST', value: rupees(this.grid.sum('gstAmount')) },
    { icon: 'currency_rupee', label: 'Grand total', value: rupees(this.grid.sum('totalAmount')) },
    ...(this.kind() === 'final' ? [{ icon: 'pending_actions', label: 'Balance', value: rupees(this.grid.sum('balance')) }] : [])
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Billing', route: '/business-customer/billing' }, { label: 'Invoice reports' }]);
    this.customers.businessCustomers().subscribe((p) =>
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))));
    this.customer.valueChanges.subscribe((v) => { this.customerId.set(v || ''); this.load(); });
    this.cancelled.valueChanges.subscribe((v) => this.showCancelled.set(v !== 'hide'));
    this.load();
  }

  protected show(kind: ReportKind): void {
    if (kind === this.kind()) return;
    this.kind.set(kind);
    this.grid.clearFilters();
    this.router.navigate([], { relativeTo: this.route, queryParams: { type: kind }, replaceUrl: true });
    this.load();
  }

  protected load(): void {
    this.data.load(this.billing.invoices({
      customerId: this.customerId() || undefined, approval: this.kind() === 'final' ? 'APPROVED' : 'PENDING_APPROVAL',
      from: this.dates.from() || undefined, to: this.dates.to() || undefined
    }).pipe(map((r) => r ?? [])));
  }

  protected reset(): void {
    this.customer.setValue('', { emitEvent: false });
    this.customerId.set('');
    this.cancelled.setValue('show');
    this.grid.clearFilters();
    this.load();
  }

  /** Taxable value; for invoices raised before the GST split, the total less GST and other charges. */
  protected taxable(r: InvoiceSummary): number {
    if (r.taxableAmount != null) return Number(r.taxableAmount);
    return Math.max(0, Number(r.totalAmount) - Number(r.gstAmount ?? 0) - Number(r.expenseAmount ?? 0));
  }

  protected statusLabel(r: InvoiceSummary): string {
    if (r.status === 'CANCELLED') return 'Cancelled';
    return this.kind() === 'final' ? INVOICE_STATUS_LABELS[r.status] : 'Proforma';
  }

  protected open(r: InvoiceSummary): void { this.router.navigate(['/business-customer/billing', r.id]); }
  protected back(): void { this.router.navigate(['/business-customer/billing']); }

  protected exportCsv(): void { this.grid.export(`${this.kind() === 'final' ? 'final-invoice' : 'proforma-invoice'}-report`); }
}

function round2(n: number): number { return Math.round(n * 100) / 100; }

/** Final invoices by financial year and running number; older numbers (before the series) by date and number. */
export function finalOrder(a: InvoiceSummary, b: InvoiceSummary): number {
  const sa = seriesKey(a.invoiceNumber), sb = seriesKey(b.invoiceNumber);
  if (sa && sb) return sa.fy !== sb.fy ? sa.fy.localeCompare(sb.fy) : sa.month !== sb.month ? sa.month - sb.month : sa.no - sb.no;
  if (sa || sb) return sa ? 1 : -1;
  return a.invoiceDate === b.invoiceDate ? a.invoiceNumber.localeCompare(b.invoiceNumber) : a.invoiceDate.localeCompare(b.invoiceDate);
}

export function proformaOrder(a: InvoiceSummary, b: InvoiceSummary): number {
  return (a.proformaNumber || a.invoiceNumber).localeCompare(b.proformaNumber || b.invoiceNumber, undefined, { numeric: true });
}

/** The financial year's months in order: the number starts again at 1 every month (2026-27/DEC/158, then 2026-27/JAN/001). */
const FY_MONTHS = ['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'];

function seriesKey(n: string): { fy: string; month: number; no: number } | null {
  const m = /^(\d{4}-\d{2})\/([A-Z]{3})\/(\d+)$/i.exec(n ?? '');
  return m ? { fy: m[1], month: FY_MONTHS.indexOf(m[2].toUpperCase()), no: Number(m[3]) } : null;
}
