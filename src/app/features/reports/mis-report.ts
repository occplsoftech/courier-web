import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { MasterDataService } from '@features/masters/master-data.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { MisColumn, MisQuery, MisReportKind, MisReportService, MisTable } from './mis-report.service';
import { todayIst } from './user-performance-report';

const TABS: { kind: MisReportKind; label: string; hint: string }[] = [
  { kind: 'MIS', label: 'MIS', hint: 'One line per shipment: customer, consignee, mode, pay mode, bill generated, amount, e-way bill and forwarding.' },
  { kind: 'ACCOUNT', label: 'Account MIS', hint: 'Every charge head, fuel, CGST / SGST / IGST and grand total, with the invoice number.' },
  { kind: 'SHIPMENT', label: 'Shipment Report', hint: 'Pickup and delivery details, parcels, dimensions, delivery person and outscan date.' }
];

/** First day of the current month (IST), yyyy-MM-dd. */
export function monthStartIst(now: Date = new Date()): string {
  return todayIst(now).slice(0, 8) + '01';
}

/**
 * MIS Reports (`reports/mis`): the company's MIS workbook — MIS, Account MIS and Shipment Report — for any booking-date
 * range, a page at a time on screen and the whole range as Excel with the workbook's own column headings. A branch user
 * sees their own branch's shipments (the backend decides); the company admin picks any branch or all of them.
 */
@Component({
  selector: 'app-mis-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, UiButton],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">MIS Reports</h1>
          <p class="text-caption">{{ hint() }}</p>
        </div>
        <div class="page__actions">
          <app-button variant="stroked" icon="download" [disabled]="exporting() || !table()?.totalElements" (pressed)="download()">
            {{ exporting() ? 'Preparing…' : 'Export Excel' }}</app-button>
        </div>
      </header>

      <nav class="tabs" role="tablist">
        @for (t of tabs; track t.kind) {
          <button role="tab" [class.on]="kind() === t.kind" [attr.aria-selected]="kind() === t.kind" (click)="pick(t.kind)">{{ t.label }}</button>
        }
      </nav>

      <div class="filters">
        <label class="dfld">From <input type="date" aria-label="From" [value]="from()" [max]="to()" (change)="onDate('from', $event)" /></label>
        <label class="dfld">To <input type="date" aria-label="To" [value]="to()" [min]="from()" (change)="onDate('to', $event)" /></label>
        @if (companyWide) {
          <label class="dfld">Branch
            <select aria-label="Branch" [value]="branchId() ?? ''" (change)="onBranch($event)">
              <option value="">All branches</option>
              @for (b of branches(); track b.value) { <option [value]="b.value">{{ b.label }}</option> }
            </select>
          </label>
        }
        <label class="dfld">Business customer
          <select aria-label="Business customer" [value]="customerId() ?? ''" (change)="onCustomer($event)">
            <option value="">All customers</option>
            @for (c of customers(); track c.value) { <option [value]="c.value">{{ c.label }}</option> }
          </select>
        </label>
        <label class="chk"><input type="checkbox" aria-label="Include cancelled" [checked]="includeCancelled()" (change)="onCancelled($event)" /> Include cancelled</label>
      </div>

      <p class="text-caption count">
        @if (loading()) { Loading… } @else if (table(); as t) { {{ t.totalElements }} shipment(s) booked {{ from() }} to {{ to() }} }
      </p>

      <div class="tbl app-scroll">
        <table [attr.aria-label]="label()">
          <thead>
            <tr>@for (c of columns(); track c.key) { <th [class.num]="isNum(c)">{{ c.header }}</th> }</tr>
          </thead>
          <tbody>
            @if (!loading() && !rows().length) {
              <tr><td [attr.colspan]="columns().length || 1" class="muted center">No shipments booked on these days.</td></tr>
            }
            @for (r of rows(); track $index) {
              <tr>@for (c of columns(); track c.key) { <td [class.num]="isNum(c)">{{ cell(r, c) }}</td> }</tr>
            }
          </tbody>
        </table>
      </div>

      @if ((table()?.totalPages ?? 0) > 1) {
        <div class="pager">
          <app-button variant="stroked" icon="chevron_left" [disabled]="page() === 0" (pressed)="go(page() - 1)">Previous</app-button>
          <span>Page {{ page() + 1 }} of {{ table()!.totalPages }}</span>
          <app-button variant="stroked" icon="chevron_right" [disabled]="page() + 1 >= table()!.totalPages" (pressed)="go(page() + 1)">Next</app-button>
        </div>
      }
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 12px; }
    .page__head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
    .tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--color-border, #e5e7eb); }
    .tabs button { background: none; border: 0; padding: 8px 14px; cursor: pointer; border-bottom: 2px solid transparent; font: inherit; }
    .tabs button.on { border-bottom-color: var(--color-primary, #2563eb); font-weight: 600; }
    .filters { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
    .dfld { display: flex; flex-direction: column; font-size: 12px; gap: 4px; }
    .dfld input, .dfld select { height: 34px; padding: 0 8px; min-width: 150px; }
    .chk { display: flex; gap: 6px; align-items: center; font-size: 13px; height: 34px; }
    .tbl { overflow: auto; max-height: 65vh; border: 1px solid var(--color-border, #e5e7eb); border-radius: 8px; }
    table { border-collapse: collapse; font-size: 12px; white-space: nowrap; }
    th, td { padding: 6px 10px; border-bottom: 1px solid var(--color-border, #eef0f3); text-align: left; }
    th { position: sticky; top: 0; background: var(--color-surface-2, #f8fafc); z-index: 1; }
    .num { text-align: right; }
    .muted { color: var(--color-text-muted, #6b7280); }
    .center { text-align: center; padding: 24px; }
    .pager { display: flex; gap: 12px; align-items: center; justify-content: flex-end; }
  `]
})
export class MisReport implements OnInit {
  private readonly svc = inject(MisReportService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly masters = inject(MasterDataService);
  private readonly businessCustomers = inject(BusinessCustomerService);
  private readonly auth = inject(AuthService);

  protected readonly tabs = TABS;
  /** The company admin and finance pick any branch; everyone else is held to their own branch by the backend. */
  protected readonly companyWide = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER, AppRole.ACCOUNTS]);

  readonly kind = signal<MisReportKind>('MIS');
  readonly from = signal(monthStartIst());
  readonly to = signal(todayIst());
  readonly branchId = signal<string | null>(null);
  readonly customerId = signal<string | null>(null);
  readonly includeCancelled = signal(false);
  readonly page = signal(0);
  readonly size = 50;

  readonly table = signal<MisTable | null>(null);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly branches = signal<SelectOption[]>([]);
  readonly customers = signal<SelectOption[]>([]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'MIS Reports' }]);
    if (this.companyWide) this.masters.options('branches').subscribe((o) => this.branches.set(o));
    this.businessCustomers.businessCustomers().subscribe({
      next: (p) => this.customers.set(p.content.map((c) => ({ value: c.id, label: c.displayName || c.customerCode }))),
      error: () => this.customers.set([])
    });
    this.load();
  }

  hint(): string { return TABS.find((t) => t.kind === this.kind())!.hint; }
  label(): string { return TABS.find((t) => t.kind === this.kind())!.label; }
  columns(): MisColumn[] { return this.table()?.columns ?? []; }
  rows(): MisTable['rows'] { return this.table()?.rows ?? []; }
  isNum(c: MisColumn): boolean { return c.type === 'money' || c.type === 'number' || c.type === 'int'; }

  cell(r: MisTable['rows'][number], c: MisColumn): string {
    const v = r[c.key];
    if (v === null || v === undefined || v === '') return '—';
    if (c.type === 'money') return Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (c.type === 'date') { const [y, m, d] = String(v).slice(0, 10).split('-'); return `${d}-${m}-${y}`; }
    return String(v);
  }

  pick(kind: MisReportKind): void {
    if (kind === this.kind()) return;
    this.kind.set(kind);
    this.table.set(null);
    this.reload();
  }

  onDate(which: 'from' | 'to', e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    if (!v) return;
    (which === 'from' ? this.from : this.to).set(v);
    this.reload();
  }

  onBranch(e: Event): void { this.branchId.set((e.target as HTMLSelectElement).value || null); this.reload(); }
  onCustomer(e: Event): void { this.customerId.set((e.target as HTMLSelectElement).value || null); this.reload(); }
  onCancelled(e: Event): void { this.includeCancelled.set((e.target as HTMLInputElement).checked); this.reload(); }
  go(page: number): void { this.page.set(page); this.load(); }

  private reload(): void { this.page.set(0); this.load(); }

  private query(): MisQuery {
    return { from: this.from(), to: this.to(), branchId: this.branchId(), businessCustomerId: this.customerId(),
      includeCancelled: this.includeCancelled() };
  }

  private load(): void {
    this.loading.set(true);
    this.svc.page(this.kind(), this.query(), this.page(), this.size).subscribe({
      next: (t) => { this.table.set(t); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  download(): void {
    this.exporting.set(true);
    const kind = this.kind();
    this.svc.export(kind, this.query()).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${kind.toLowerCase()}-mis-${this.from()}-to-${this.to()}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exporting.set(false);
      },
      error: () => {
        this.exporting.set(false);
        this.notify.error('The Excel file could not be made. Try a shorter date range or one branch.');
      }
    });
  }
}
