import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { Page } from '@core/models/page.model';
import { ShipmentStatus } from '@core/models/shipment.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { SelectOption, UiSelect } from '@shared/components/ui-select/ui-select';
import { MasterDataService } from '@features/masters/master-data.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { ShipmentStatusBadge } from '../shipment/components/shipment-status-badge';
import { MisColumnFilterButton } from './mis-column-filter';
import { UnbilledBillBar } from './unbilled-bill-bar';
import { Billable, MisColumn, MisColumnFilter, MisQuery, MisReportKind, MisReportService, MisTable } from './mis-report.service';
import { todayIst } from './user-performance-report';

interface ReportTab { kind: MisReportKind; label: string; icon: string; hint: string; columns: number; }

const TABS: ReportTab[] = [
  { kind: 'MIS', label: 'MIS', icon: 'table_rows', columns: 22,
    hint: 'One line per shipment — customer, consignee with full address and district, mode, pay mode, bill, amount, e-way bill, forwarding.' },
  { kind: 'ACCOUNT', label: 'Account MIS', icon: 'account_balance', columns: 49,
    hint: 'Every charge head, fuel, CGST / SGST / IGST and grand total, with the invoice number.' },
  { kind: 'SHIPMENT', label: 'Shipment Report', icon: 'local_shipping', columns: 35,
    hint: 'Pickup and delivery, parcels and sizes, delivery person and outscan date.' },
  { kind: 'NEW_ACCOUNT', label: 'New Account MIS', icon: 'account_balance_wallet', columns: 60,
    hint: 'Booking, delivery, weights and sizes, every charge head, GST and grand total on one line.' },
  { kind: 'NEW_BOOKING', label: 'New Shipment Booking', icon: 'assignment', columns: 34,
    hint: 'Sender and receiver, branches, delivery person, status, amounts to collect and billing weight.' },
  { kind: 'UNBILLED', label: 'Unbilled Shipments', icon: 'pending_actions', columns: 51,
    hint: 'The Account MIS of business customers\' shipments that are not on an invoice yet. Tick shipments and generate the proforma.' }
];

type Preset = 'today' | 'yesterday' | 'last7' | 'month' | 'lastMonth' | 'year';
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'today', label: 'Today' }, { id: 'yesterday', label: 'Yesterday' }, { id: 'last7', label: 'Last 7 days' },
  { id: 'month', label: 'This month' }, { id: 'lastMonth', label: 'Last month' }
];
const YEAR: { id: Preset; label: string } = { id: 'year', label: 'Last 12 months' };

/** First day of the current month (IST), yyyy-MM-dd. */
export function monthStartIst(now: Date = new Date()): string {
  return todayIst(now).slice(0, 8) + '01';
}

/** yyyy-MM-dd plus n days (calendar arithmetic, no time zone involved). */
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The From–To range a preset stands for, counted from `today` (IST). */
export function presetRange(p: Preset, today: string): { from: string; to: string } {
  switch (p) {
    case 'today': return { from: today, to: today };
    case 'yesterday': { const y = addDays(today, -1); return { from: y, to: y }; }
    case 'last7': return { from: addDays(today, -6), to: today };
    case 'month': return { from: today.slice(0, 8) + '01', to: today };
    case 'year': return { from: addDays(today, -364), to: today };
    case 'lastMonth': {
      const end = addDays(today.slice(0, 8) + '01', -1);
      return { from: end.slice(0, 8) + '01', to: end };
    }
  }
}

/** Columns that identify the row and stay in view while the table scrolls sideways. */
const KEY_COLUMNS = new Set(['awbNo', 'awb', 'orderId']);

/**
 * The MIS menu (`mis/mis`, `mis/account`, `mis/shipment`, `mis/new-account`, `mis/new-booking`): one sheet of the company's MIS workbook per entry, for any booking-date
 * range, a page at a time on screen and the whole range as Excel with the workbook's own column headings. A branch user
 * sees their own branch's shipments (the backend decides); the company admin, finance and accounts pick any branch.
 */
@Component({
  selector: 'app-mis-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, MatIconModule, UiButton, UiPagination, UiSelect, ShipmentStatusBadge, MisColumnFilterButton, UnbilledBillBar],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">{{ current().label }}</h1>
          <p class="text-caption">{{ current().hint }} Shipments booked {{ companyWide ? 'across the company' : 'at your branch' }}.</p>
        </div>
        <div class="page__actions">
          @if (canRecalculate) {
            <app-button variant="stroked" icon="price_change" (pressed)="recalculate()" data-mis-recalculate>Recalculate charges</app-button>
          }
          <app-button icon="download" [loading]="exporting()" [disabled]="!table()?.totalElements" (pressed)="download()">
            Export to Excel</app-button>
        </div>
      </header>

      <section class="app-card filters" aria-label="Filters">
        <div class="presets">
          @for (p of presetChoices; track p.id) {
            <button type="button" class="chip" [class.chip--on]="preset() === p.id" (click)="applyPreset(p.id)">{{ p.label }}</button>
          }
        </div>
        <div class="filters__row">
          <label class="fld"><span class="fld__label">From</span>
            <input class="clay-inset fld__input" type="date" aria-label="From" [value]="from()" [max]="to()" (change)="onDate('from', $event)" /></label>
          <label class="fld"><span class="fld__label">To</span>
            <input class="clay-inset fld__input" type="date" aria-label="To" [value]="to()" [min]="from()" [max]="today" (change)="onDate('to', $event)" /></label>
          @if (companyWide) {
            <div class="fld fld--wide" data-mis-branch>
              <app-select label="Branch" [control]="branchCtrl" [options]="branches()" [allowEmpty]="true" emptyLabel="All branches"
                          placeholder="All branches" />
            </div>
          }
          <div class="fld fld--wide" data-mis-customer>
            <app-select label="Business customer" [control]="customerCtrl" [options]="customers()" [allowEmpty]="true"
                        emptyLabel="All customers" placeholder="All customers" />
          </div>
          @if (!unbilled) {
            <label class="toggle">
              <input type="checkbox" aria-label="Include cancelled" [checked]="includeCancelled()" (change)="onCancelled($event)" />
              <span>Include cancelled</span>
            </label>
          }
          @if (filtered()) {
            <button type="button" class="reset" (click)="reset()"><mat-icon>restart_alt</mat-icon> Reset</button>
          }
        </div>
      </section>

      @if (problem(); as msg) {
        <div class="problem" role="alert"><mat-icon>error_outline</mat-icon><span>{{ msg }}</span></div>
      }

      <div class="stats" aria-label="Totals">
        <div class="stat"><span class="stat__icon"><mat-icon>inventory_2</mat-icon></span>
          <span><span class="stat__l">Shipments</span><span class="stat__v">{{ sum()?.shipments ?? '—' }}</span></span></div>
        <div class="stat"><span class="stat__icon"><mat-icon>scale</mat-icon></span>
          <span><span class="stat__l">Chargeable weight</span>
            <span class="stat__v">{{ sum() ? (sum()!.weight | number: '1.0-3') + ' kg' : '—' }}</span></span></div>
        <div class="stat"><span class="stat__icon"><mat-icon>currency_rupee</mat-icon></span>
          <span><span class="stat__l">Grand total</span>
            <span class="stat__v">{{ sum() ? '₹' + (sum()!.amount | number: '1.2-2') : '—' }}</span></span></div>
        <div class="stat"><span class="stat__icon"><mat-icon>receipt_long</mat-icon></span>
          <span><span class="stat__l">GST</span>
            <span class="stat__v">{{ sum() ? '₹' + (sum()!.gst | number: '1.2-2') : '—' }}</span></span></div>
      </div>

      <section class="app-card grid">
        <div class="grid__head">
          <div>
            <h2 class="text-h3">{{ table()?.totalElements ?? 0 }} shipment(s)</h2>
            <p class="text-caption">Booked {{ rangeLabel() }} · {{ current().columns }} columns</p>
          </div>
          @if (columnFilterCount(); as n) {
            <button type="button" class="reset reset--cols" data-clear-columns (click)="clearColumnFilters()">
              <mat-icon>filter_alt_off</mat-icon> Clear {{ n }} column filter{{ n > 1 ? 's' : '' }}</button>
          }
          <label class="size">Rows
            <select aria-label="Rows per page" [value]="size()" (change)="onSize($event)">
              @for (n of sizes; track n) { <option [value]="n" [selected]="n === size()">{{ n }}</option> }
            </select>
          </label>
        </div>

        @if (canBill) {
          <app-unbilled-bill-bar [billable]="billable()" [ticked]="ticked()" (tickedChange)="ticked.set($event)" (billed)="load()" />
        }

        <div class="tbl app-scroll" [class.tbl--busy]="loading() && rows().length">
          <table [attr.aria-label]="current().label">
            <thead>
              <tr>@if (canBill) {
                <th class="tick"><input type="checkbox" aria-label="Select this page" [checked]="pageTicked()" [disabled]="!pageIds().length"
                                        (change)="tickPage($event)" /></th>
              }@for (c of columns(); track c.key) {
                <th [class.num]="isNum(c)" [class.key]="isKey(c)">{{ c.header }}@if (filterable(c)) {
                  <app-mis-column-filter [column]="c" [filter]="columnFilters()[c.key] ?? null" [load]="valuesOf(c)" [format]="valueText(c)"
                                         (changed)="onColumnFilter(c, $event)" />
                }</th>
              }</tr>
            </thead>
            <tbody>
              @if (loading() && !rows().length) {
                @for (i of skeleton; track i) {
                  <tr class="sk">@for (c of skeletonCols(); track $index) { <td><span class="sk__bar"></span></td> }</tr>
                }
              }
              @for (r of rows(); track $index) {
                <tr>@if (canBill) {
                  <td class="tick">
                    @if (r['ratePending']) { <span class="pending" title="Add the rate and recalculate before billing">Rate pending</span> }
                    @else { <input type="checkbox" [attr.aria-label]="'Select ' + r['awb']" [checked]="isTicked(r)" [disabled]="!canTick(r)" (change)="tick(r, $event)" /> }
                  </td>
                }@for (c of columns(); track c.key) {
                  <td [class.num]="isNum(c)" [class.key]="isKey(c)" [class.wrap]="isAddress(c)" [class.muted]="r[c.key] == null" [attr.title]="long(r, c)">
                    @if (c.key === 'status' && r[c.key]) { <app-shipment-status-badge [status]="status(r)" /> }
                    @else { {{ cell(r, c) }} }
                  </td>
                }</tr>
              }
            </tbody>
          </table>
          @if (!loading() && !rows().length) {
            <div class="empty">
              <mat-icon>inbox</mat-icon>
              <strong>No shipments booked {{ rangeLabel() }}</strong>
              <span class="text-caption">{{ columnFilterCount() ? 'Nothing matches the column filters.' : 'Pick another date range, branch or customer.' }}</span>
            </div>
          }
        </div>

        @if (pageInfo().totalElements > 0) { <app-pagination [page]="pageInfo()" (pageChange)="go($event)" /> }
      </section>
    </div>
  `,
  styles: [`
    .filters { padding:16px 18px; display:flex; flex-direction:column; gap:14px; }
    .presets { display:flex; gap:8px; flex-wrap:wrap; }
    .chip { font:600 13px var(--font-sans); padding:6px 14px; border-radius:999px; cursor:pointer;
      border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); }
    .chip:hover { border-color:var(--brand-400); }
    .chip--on { background:var(--brand-600); border-color:var(--brand-600); color:#fff; }
    .filters__row { display:flex; gap:14px; flex-wrap:wrap; align-items:flex-end; }
    .fld { display:flex; flex-direction:column; gap:6px; min-width:160px; }
    .fld--wide { flex:1 1 220px; max-width:340px; }
    .fld__label { font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld__input { height:44px; padding:0 12px; border:0; font:500 15px var(--font-sans); color:var(--content-fg); }
    .toggle { display:flex; gap:8px; align-items:center; height:44px; font:500 15px var(--font-sans); cursor:pointer; }
    .toggle input { width:18px; height:18px; accent-color:var(--brand-600); }
    .reset { display:flex; gap:4px; align-items:center; height:44px; border:0; background:none; cursor:pointer;
      font:600 14px var(--font-sans); color:var(--brand-600); }
    .reset mat-icon { font-size:18px; width:18px; height:18px; }

    .reset--cols { height:34px; margin-left:auto; }

    .problem { display:flex; gap:10px; align-items:center; padding:12px 16px; border-radius:var(--r-card);
      background:var(--danger-subtle, #fdecef); color:var(--danger-strong, #9b1c31); font:600 15px var(--font-sans); }
    .stats { display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; }
    .stat { display:flex; gap:12px; align-items:center; padding:14px 18px; background:var(--surface);
      border:1px solid var(--surface-border); border-radius:var(--r-card); box-shadow:var(--shadow-clay-sm); }
    .stat > span:last-child { display:flex; flex-direction:column; gap:2px; }
    .stat__icon { display:grid; place-items:center; width:42px; height:42px; border-radius:12px; background:var(--brand-50); color:var(--brand-600); }
    .stat__l { font:500 14px var(--font-sans); color:var(--content-muted); }
    .stat__v { font:700 22px var(--font-sans); color:var(--content-fg); }

    .grid { padding:16px 18px 6px; display:flex; flex-direction:column; gap:12px; min-width:0; }
    .grid__head { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; }
    .size { display:flex; gap:8px; align-items:center; font:500 14px var(--font-sans); color:var(--content-muted); }
    .size select { height:34px; padding:0 8px; border-radius:10px; border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); }
    .tbl { overflow:auto; max-height:62vh; border:1px solid var(--surface-border); border-radius:12px; position:relative; transition:opacity .15s ease; }
    .tbl--busy { opacity:.55; }
    table { border-collapse:separate; border-spacing:0; width:max-content; min-width:100%; font:400 14px var(--font-sans); }
    th, td { padding:10px 14px; white-space:nowrap; border-bottom:1px solid var(--surface-border); max-width:280px;
      overflow:hidden; text-overflow:ellipsis; text-align:left; }
    /* Addresses are shown in full: they wrap onto more lines instead of being cut off. */
    td.wrap { white-space:normal; min-width:240px; max-width:380px; overflow:visible; text-overflow:clip; line-height:1.35; }
    th { position:sticky; top:0; z-index:2; background:var(--surface-muted); font:700 12px var(--font-sans);
      text-transform:uppercase; letter-spacing:.04em; color:var(--content-muted); }
    tbody tr:nth-child(even) td { background:color-mix(in srgb, var(--surface-muted) 45%, var(--surface)); }
    tbody tr:hover td { background:var(--brand-50); }
    td { background:var(--surface); color:var(--content-fg); }
    .key { position:sticky; left:0; z-index:1; font:600 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color:var(--brand-600);
      box-shadow:1px 0 0 var(--surface-border); }
    th.key { z-index:3; font:700 12px var(--font-sans); color:var(--content-muted); }
    .tick { text-align:center; } .tick input { width:18px; height:18px; accent-color:var(--brand-600); vertical-align:middle; }
    .pending { font:600 12px var(--font-sans); color:#9a5b00; }
    .num { text-align:right; font-variant-numeric:tabular-nums; }
    .muted { color:var(--content-muted); }
    .sk__bar { display:block; height:12px; width:90px; border-radius:6px; background:var(--surface-muted); animation:pulse 1.2s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity:.4; } }
    .empty { display:flex; flex-direction:column; align-items:center; gap:6px; padding:40px 16px; color:var(--content-muted); }
    .empty mat-icon { font-size:40px; width:40px; height:40px; color:var(--brand-400); }
    .empty strong { color:var(--content-fg); font:600 16px var(--font-sans); }
    @media (prefers-reduced-motion: reduce) { .sk__bar { animation:none; } .tbl { transition:none; } }
  `]
})
export class MisReport implements OnInit {
  private readonly svc = inject(MisReportService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly masters = inject(MasterDataService);
  private readonly businessCustomers = inject(BusinessCustomerService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly presets = PRESETS;
  protected readonly sizes = [25, 50, 100, 200];
  protected readonly skeleton = [0, 1, 2, 3, 4, 5];
  protected readonly today = todayIst();
  /** The company admin and finance pick any branch (as on User Performance); everyone else is held to their own branch by the backend. */
  protected readonly companyWide = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER]);

  /** Pricing credit bookings again is the company admin's (the server refuses anyone else). */
  protected readonly canRecalculate = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);

  readonly branchCtrl = new FormControl<string | null>(null);
  readonly customerCtrl = new FormControl<string | null>(null);

  /** Which sheet this menu entry shows: the route's `misReport` (MIS by default). */
  readonly kind = signal<MisReportKind>((this.route.snapshot.data['misReport'] as MisReportKind) ?? 'MIS');
  /** Business Customer → Unbilled Shipments: the account sheet, with ticks to bill from. */
  protected readonly unbilled = this.kind() === 'UNBILLED';
  protected readonly canBill = this.unbilled && inject(PermissionService)
    .canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_CREATE'] });
  /** Unbilled shipments may be old: that report also offers, and opens on, the longest range the server takes. */
  protected readonly presetChoices = this.unbilled ? [...this.presets, YEAR] : this.presets;
  private readonly firstPreset: Preset = this.unbilled ? 'year' : 'month';
  /** Every shipment the filters leave that can be billed (all pages), and the ones ticked. */
  readonly billable = signal<Billable[]>([]);
  readonly ticked = signal<ReadonlySet<string>>(new Set());
  private readonly billableIds = computed(() => new Set(this.billable().map((b) => b.shipmentId)));
  readonly pageIds = computed(() => this.rows().map((r) => String(r['shipmentId'])).filter((id) => this.billableIds().has(id)));
  readonly pageTicked = computed(() => this.pageIds().length > 0 && this.pageIds().every((id) => this.ticked().has(id)));

  readonly from = signal(this.unbilled ? presetRange('year', this.today).from : monthStartIst());
  readonly to = signal(this.today);
  readonly preset = signal<Preset | null>(this.firstPreset);
  readonly branchId = signal<string | null>(null);
  readonly customerId = signal<string | null>(null);
  readonly includeCancelled = signal(false);
  /** The filters set on the headings, by column key. */
  readonly columnFilters = signal<Partial<Record<string, MisColumnFilter>>>({});
  readonly columnFilterCount = computed(() => Object.keys(this.columnFilters()).length);
  /** Whether the headings carry filters: the Shipment Report's do. */
  /** Every heading filters, as in Excel, in all three sheets; SrNo is only the row's place. */
  filterable(c: MisColumn): boolean { return c.key !== 'srNo'; }
  readonly page = signal(0);
  readonly size = signal(50);

  readonly table = signal<MisTable | null>(null);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  /** Why the last load or export failed, in the server's words (e.g. more than a year chosen). */
  readonly problem = signal<string | null>(null);
  readonly branches = signal<SelectOption[]>([]);
  readonly customers = signal<SelectOption[]>([]);

  readonly current = computed(() => TABS.find((t) => t.kind === this.kind())!);
  /** Address columns (Full Address, Sender / Receiver / Pickup / Delivery Address): shown in full, wrapping. */
  protected isAddress(c: MisColumn): boolean { return /address/i.test(c.key); }
  readonly columns = computed<MisColumn[]>(() => this.table()?.columns ?? []);
  readonly rows = computed(() => this.table()?.rows ?? []);
  readonly sum = computed(() => this.table()?.summary ?? null);
  readonly skeletonCols = computed(() => Array.from({ length: Math.min(this.current().columns, 10) }));
  readonly filtered = computed(() => !!this.branchId() || !!this.customerId() || this.includeCancelled() || this.preset() !== this.firstPreset
    || this.columnFilterCount() > 0);
  readonly pageInfo = computed<Page<unknown>>(() => {
    const t = this.table();
    const totalPages = t?.totalPages ?? 0;
    return { content: [], page: this.page(), size: this.size(), totalElements: t?.totalElements ?? 0, totalPages,
      first: this.page() === 0, last: this.page() + 1 >= totalPages, hasNext: this.page() + 1 < totalPages };
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: this.unbilled ? 'Business Customer' : 'MIS' }, { label: this.current().label }]);
    if (this.companyWide) this.masters.options('branches').subscribe((o) => this.branches.set(o));
    this.businessCustomers.businessCustomers().subscribe({
      next: (p) => this.customers.set(p.content.map((c) => ({ value: c.id, label: c.displayName || c.customerCode }))),
      error: () => this.customers.set([])
    });
    this.branchCtrl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((v) => { this.branchId.set(v || null); this.reload(); });
    this.customerCtrl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((v) => { this.customerId.set(v || null); this.reload(); });
    this.load();
  }

  isNum(c: MisColumn): boolean { return c.type === 'money' || c.type === 'number' || c.type === 'int'; }
  isKey(c: MisColumn): boolean { return KEY_COLUMNS.has(c.key); }
  status(r: MisTable['rows'][number]): ShipmentStatus { return r['status'] as ShipmentStatus; }

  rangeLabel(): string {
    const f = fmt(this.from()), t = fmt(this.to());
    return f === t ? `on ${f}` : `${f} to ${t}`;
  }

  cell(r: MisTable['rows'][number], c: MisColumn): string {
    const v = r[c.key];
    if (v === null || v === undefined || v === '') return '—';
    if (c.type === 'money') return '₹' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (c.type === 'number') return Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 });
    if (c.type === 'date') return fmt(String(v));
    return String(v);
  }

  /** The full text as a tooltip where a long cell is cut short. */
  long(r: MisTable['rows'][number], c: MisColumn): string | null {
    const v = r[c.key];
    return typeof v === 'string' && v.length > 30 ? v : null;
  }

  applyPreset(p: Preset): void {
    const r = presetRange(p, this.today);
    this.preset.set(p);
    this.from.set(r.from);
    this.to.set(r.to);
    this.reload();
  }

  onDate(which: 'from' | 'to', e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    if (!v) return;
    (which === 'from' ? this.from : this.to).set(v);
    this.preset.set(null);
    this.reload();
  }

  onColumnFilter(c: MisColumn, f: MisColumnFilter | null): void {
    const { [c.key]: _, ...rest } = this.columnFilters();
    this.columnFilters.set(f ? { ...rest, [c.key]: f } : rest);
    this.reload();
  }

  clearColumnFilters(): void { this.columnFilters.set({}); this.reload(); }

  valuesOf(c: MisColumn) { return (contains: string) => this.svc.values(this.kind(), this.query(), c.key, contains); }

  /** A value of the column's filter list, written as the cells are (a date and time is listed by its day). */
  valueText(c: MisColumn) { return (v: string) => (c.type === 'datetime' ? fmt(v) : this.cell({ [c.key]: v }, c)); }

  onCancelled(e: Event): void { this.includeCancelled.set((e.target as HTMLInputElement).checked); this.reload(); }
  onSize(e: Event): void { this.size.set(Number((e.target as HTMLSelectElement).value)); this.reload(); }
  go(page: number): void { this.page.set(page); this.load(false); }

  canTick(r: MisTable['rows'][number]): boolean { return this.billableIds().has(String(r['shipmentId'])); }
  isTicked(r: MisTable['rows'][number]): boolean { return this.ticked().has(String(r['shipmentId'])); }
  tick(r: MisTable['rows'][number], e: Event): void { this.setTicked([String(r['shipmentId'])], (e.target as HTMLInputElement).checked); }
  tickPage(e: Event): void { this.setTicked(this.pageIds(), (e.target as HTMLInputElement).checked); }
  private setTicked(ids: string[], on: boolean): void {
    const next = new Set(this.ticked());
    ids.forEach((id) => on ? next.add(id) : next.delete(id));
    this.ticked.set(next);
  }

  reset(): void {
    this.includeCancelled.set(false);
    this.branchCtrl.setValue(null, { emitEvent: false });
    this.customerCtrl.setValue(null, { emitEvent: false });
    this.branchId.set(null);
    this.customerId.set(null);
    this.columnFilters.set({});
    this.applyPreset(this.firstPreset);
  }

  /** Recalculate Charges with this report's dates, and its customer when one is chosen. */
  protected recalculate(): void {
    this.router.navigate(['/business-customer/recalculate-charges'],
      { queryParams: { customerId: this.customerId() || null, from: this.from(), to: this.to() } });
  }

  private reload(): void { this.page.set(0); this.load(); }

  private billableRequest = 0;

  /** The ticks go with the list they were made on: a changed filter never leaves a hidden shipment ticked. */
  private loadBillable(): void {
    const request = ++this.billableRequest;
    this.billable.set([]);
    this.ticked.set(new Set());
    this.svc.billable(this.query()).subscribe({
      next: (b) => { if (request === this.billableRequest) this.billable.set(b ?? []); },
      error: () => { if (request === this.billableRequest) this.notify.error('Could not load which shipments can be billed. Reload the page.'); }
    });
  }

  private query(): MisQuery {
    return { from: this.from(), to: this.to(), branchId: this.branchId(), businessCustomerId: this.customerId(),
      includeCancelled: this.includeCancelled(), ...(this.columnFilterCount() ? { columns: this.columnFilters() } : {}) };
  }

  private request = 0;

  protected load(filtersChanged = true): void {
    if (this.canBill && filtersChanged) this.loadBillable();
    // Only the latest request's answer counts: an earlier, slower one must not replace it.
    const request = ++this.request;
    this.loading.set(true);
    this.problem.set(null);
    const kind = this.kind();
    this.svc.page(kind, this.query(), this.page(), this.size()).subscribe({
      next: (t) => { if (request !== this.request) return; this.table.set(t); this.loading.set(false); },
      error: (err: HttpErrorResponse) => {
        if (request !== this.request) return;
        this.loading.set(false);
        this.table.set(null);
        void reason(err).then((m) => this.problem.set(m ?? 'The report could not be loaded. Please try again.'));
      }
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
        a.download = `${kind.toLowerCase().replace('_', '-')}-mis-${this.from()}-to-${this.to()}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exporting.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.exporting.set(false);
        void reason(err).then((m) => this.notify.error(m ?? 'The Excel file could not be made. Try a shorter date range or one branch.'));
      }
    });
  }
}

/** The server's own message for a failed request — also when the body came back as a Blob (the Excel download). */
export async function reason(err: HttpErrorResponse): Promise<string | null> {
  try {
    const body = err?.error instanceof Blob ? JSON.parse(await err.error.text()) : err?.error;
    return typeof body?.message === 'string' && body.message ? body.message : null;
  } catch {
    return null;
  }
}

/** yyyy-MM-dd → dd-MM-yyyy, as the MIS workbook writes dates. */
function fmt(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}
