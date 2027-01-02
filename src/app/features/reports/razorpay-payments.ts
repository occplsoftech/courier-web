import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { Page } from '@core/models/page.model';
import { NotificationService } from '@core/services/notification.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { EXPORT_PAGE_SIZE, allPages } from '@shared/utils/all-pages.util';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentService } from '@features/shipment/shipment.service';
import { RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult } from '@features/shipment/components/razorpay-qr-dialog';
import { CompanyQrDialog, CompanyQrDialogData, companyQrMessage } from '@features/shipment/components/company-qr-dialog';
import { ShipmentPayment } from '@core/models/shipment.model';
import { monthStartIst } from './mis-report';
import { MisColumnFilterButton } from './mis-column-filter';
import { MisColumn, MisColumnFilter } from './mis-report.service';
import { todayIst } from './today-ist';
import {
  GATEWAY_STATUS_LABELS, RazorpayPaymentResult, RazorpayPaymentRow, RazorpayPaymentsService
} from './razorpay-payments.service';

type StatusFilter = '' | 'PENDING' | 'PAID';

/** The list's columns, in order; each heading filters as in Excel (keys as the backend's RazorpayBookingPayments.COLUMNS). */
const COLUMNS: MisColumn[] = [
  { key: 'bookingDate', header: 'Booking Date', type: 'date' },
  { key: 'shipmentNumber', header: 'Shipment No', type: 'text' },
  { key: 'branchName', header: 'Branch', type: 'text' },
  { key: 'bookedBy', header: 'Booked by', type: 'text' },
  { key: 'senderName', header: 'Sender', type: 'text' },
  { key: 'receiverName', header: 'Receiver', type: 'text' },
  { key: 'toCity', header: 'To City', type: 'text' },
  { key: 'amount', header: 'Amount', type: 'money' },
  { key: 'paymentStatus', header: 'Payment', type: 'text' },
  { key: 'gatewayStatus', header: 'Razorpay Status', type: 'text' },
  { key: 'gatewayPaymentId', header: 'Razorpay Payment ID', type: 'text' },
  { key: 'paidAmount', header: 'Paid Amount', type: 'money' },
  { key: 'paidAt', header: 'Paid At', type: 'datetime' },
  { key: 'status', header: 'Shipment Status', type: 'text' }
];
const PAGE_SIZE = 50;

/**
 * Razorpay Payments (`mis/razorpay`): every Paid booking taken through Razorpay, paid or still pending, with where the
 * Razorpay payment stands (QR open / expired, Checkout opened, paid) and its Razorpay payment id. "Check" asks Razorpay
 * again for one row; "Collect" opens the Razorpay popup for a pending one. A branch user sees their own branch (backend).
 */
@Component({
  selector: 'app-razorpay-payments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, RouterLink, MatIconModule, UiButton, UiPagination, MisColumnFilterButton],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">Razorpay Payments</h1>
          <p class="text-caption">Bookings paid or pending on Razorpay, with their Razorpay status.</p>
        </div>
        <div class="page__actions">
          @if (companyWide) {
            <label class="dfld">Branch
              <select aria-label="Branch" [value]="branchId()" (change)="branchId.set(val($event)); reload()">
                <option value="">All branches</option>
                @for (b of branchOptions(); track b.value) { <option [value]="b.value">{{ b.label }}</option> }
              </select>
            </label>
          }
          <label class="dfld">Status
            <select aria-label="Status" [value]="status()" (change)="status.set($any(val($event))); reload()">
              <option value="">All</option>
              <option value="PENDING">Pending</option>
              <option value="PAID">Paid</option>
            </select>
          </label>
          <label class="dfld">From <input type="date" aria-label="From" [value]="from()" [max]="to()" (change)="from.set(val($event)); reload()" /></label>
          <label class="dfld">To <input type="date" aria-label="To" [value]="to()" [min]="from()" (change)="to.set(val($event)); reload()" /></label>
          <label class="dfld"><input type="search" aria-label="Search" placeholder="Shipment no, sender, payment id"
                 [value]="q()" (change)="q.set(val($event)); reload()" /></label>
          @if (filterCount()) {
            <app-button variant="stroked" icon="filter_alt_off" (pressed)="clearColumnFilters()">Clear {{ filterCount() }} column filter{{ filterCount() > 1 ? 's' : '' }}</app-button>
          }
          <app-button variant="stroked" icon="download" [disabled]="!rows().length" [loading]="exporting()" (pressed)="exportCsv()">Export</app-button>
        </div>
      </header>

      @if (result(); as r) {
        <div class="stats">
          <button type="button" class="stat stat--warn" [class.on]="status() === 'PENDING'" (click)="status.set('PENDING'); reload()">
            <span class="stat__l">Pending on Razorpay</span>
            <span class="stat__v">₹{{ r.totals.pendingAmount | number: '1.2-2' }}<small>{{ r.totals.pendingCount }} shipments</small></span>
          </button>
          <button type="button" class="stat stat--ok" [class.on]="status() === 'PAID'" (click)="status.set('PAID'); reload()">
            <span class="stat__l">Paid on Razorpay</span>
            <span class="stat__v">₹{{ r.totals.paidAmount | number: '1.2-2' }}<small>{{ r.totals.paidCount }} shipments</small></span>
          </button>
        </div>
      }

      <div class="tbl">
        <table>
          <thead>
            <tr>
              @for (c of columns; track c.key) {
                <th [class.num]="c.type === 'money'">{{ c.header }}<app-mis-column-filter [column]="c" [filter]="columnFilters()[c.key] ?? null"
                    [load]="valuesOf(c)" [format]="valueText(c)" (changed)="onColumnFilter(c, $event)" /></th>
              }
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.paymentId) {
              <tr>
                <td>{{ r.bookingDate | date: 'dd-MM-yyyy' }}</td>
                <td><a [routerLink]="['/shipments', r.shipmentId]">{{ r.shipmentNumber }}</a></td>
                <td>{{ r.branchName }}</td>
                <td>{{ r.bookedBy }}</td>
                <td>{{ r.senderName }}@if (r.senderContact) { <small class="muted">{{ r.senderContact }}</small> }</td>
                <td>{{ r.receiverName }}</td>
                <td>{{ r.toCity }}</td>
                <td class="num">{{ r.amount | number: '1.2-2' }}</td>
                <td><span class="chip" [class.chip--ok]="r.status === 'PAID'" [class.chip--warn]="r.status === 'PENDING'">
                  {{ r.status === 'PAID' ? 'Paid' : 'Pending' }}</span></td>
                <td>{{ label(r) }}</td>
                <td class="mono">{{ r.gatewayPaymentId ?? '—' }}</td>
                <td class="num">{{ r.paidAmount === null ? '—' : (r.paidAmount | number: '1.2-2') }}</td>
                <td>{{ r.paidAt ? (r.paidAt | date: 'dd-MM-yyyy HH:mm') : '—' }}</td>
                <td>{{ r.shipmentStatus }}</td>
                <td class="acts">
                  @if (r.status === 'PENDING') {
                    <button type="button" class="lnk" [disabled]="checking() === r.shipmentId" (click)="check(r)"
                            [attr.aria-label]="'Check Razorpay status of ' + r.shipmentNumber">
                      {{ checking() === r.shipmentId ? 'Checking…' : 'Check' }}</button>
                    @if (r.shipmentStatus !== 'CANCELLED') {
                      <button type="button" class="lnk" (click)="collect(r)" [attr.aria-label]="'Collect ' + r.shipmentNumber">Collect</button>
                      @if (admin) {
                        <button type="button" class="lnk" (click)="companyQr(r)"
                                [attr.aria-label]="r.shipmentNumber + ' received on company QR'">Received on company QR</button>
                      }
                    }
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="15" class="empty">{{ loading() ? 'Loading…' : 'No Razorpay bookings for these filters.' }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (page(); as p) { @if (p.totalPages > 1) { <app-pagination [page]="p" (pageChange)="load($event)" /> } }
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .dfld { display:flex; align-items:center; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .dfld input, .dfld select { height:38px; padding:0 10px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
    .stats { display:flex; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
    .stat { display:flex; flex-direction:column; gap:4px; padding:12px 18px; min-width:200px; text-align:left; cursor:pointer;
      background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .stat.on { border-color:var(--brand-600); box-shadow:0 0 0 1px var(--brand-600); }
    .stat__l { font:500 15px var(--font-sans); color:var(--content-muted); }
    .stat__v { font:700 23px var(--font-sans); color:var(--content-fg); }
    .stat--warn .stat__v { color:var(--warning, #b45309); }
    .stat--ok .stat__v { color:#16794a; }
    .stat__v small { font:600 15px var(--font-sans); color:var(--content-muted); margin-left:6px; }
    .tbl { overflow:auto; background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-field); }
    table { border-collapse:collapse; width:100%; font:400 15px var(--font-sans); color:var(--content-fg); }
    th, td { padding:9px 12px; border-bottom:1px solid var(--surface-border); white-space:nowrap; text-align:left; }
    thead th { font:600 14px var(--font-sans); color:var(--content-muted); background:var(--surface-sunken, var(--surface)); }
    .num { text-align:right; }
    .mono { font-family:var(--font-mono, monospace); font-size:14px; }
    .muted { display:block; color:var(--content-muted); }
    .empty { padding:32px; text-align:center; color:var(--content-muted); }
    .chip { display:inline-block; padding:2px 10px; border-radius:999px; font:600 13px/20px var(--font-sans); }
    .chip--ok { background:#e6f6ec; color:#16794a; }
    .chip--warn { background:#fff6e0; color:#8a5a00; }
    .acts { display:flex; gap:10px; }
    .lnk { border:0; background:transparent; padding:0; color:var(--brand-600); font:600 15px var(--font-sans); cursor:pointer; }
    .lnk:disabled { color:var(--content-muted); cursor:default; }
  `]
})
export class RazorpayPayments implements OnInit {
  private readonly service = inject(RazorpayPaymentsService);
  private readonly shipments = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(MatDialog);
  private readonly auth = inject(AuthService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly companyWide = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER]);
  /** Marking a Razorpay booking as paid on the company QR is the company admin's only (backend too). */
  protected readonly admin = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);
  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly status = signal<StatusFilter>('');
  protected readonly from = signal(monthStartIst());
  protected readonly to = signal(todayIst());
  protected readonly branchId = signal('');
  protected readonly q = signal('');
  protected readonly loading = signal(false);
  protected readonly columns = COLUMNS;
  protected readonly columnFilters = signal<Partial<Record<string, MisColumnFilter>>>({});
  protected readonly filterCount = computed(() => Object.keys(this.columnFilters()).length);
  protected readonly exporting = signal(false);
  protected readonly checking = signal<string | null>(null);
  protected readonly result = signal<RazorpayPaymentResult | null>(null);
  protected readonly rows = computed(() => this.result()?.content ?? []);
  protected readonly page = computed<Page<RazorpayPaymentRow> | null>(() => {
    const r = this.result();
    if (!r) return null;
    const totalPages = Math.max(1, Math.ceil(r.totalElements / r.size));
    return { content: r.content, page: r.page, size: r.size, totalElements: r.totalElements, totalPages,
      first: r.page === 0, last: r.page >= totalPages - 1, hasNext: r.page < totalPages - 1 };
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'MIS' }, { label: 'Razorpay Payments' }]);
    if (this.companyWide) this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.load(0);
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected label(r: RazorpayPaymentRow): string {
    return GATEWAY_STATUS_LABELS[r.gatewayStatus] ?? r.gatewayStatus;
  }

  protected reload(): void {
    this.load(0);
  }

  load(page: number): void {
    this.loading.set(true);
    this.service.search({ ...this.query(), page, size: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => { this.result.set(r); this.loading.set(false); },
        error: (e) => { this.loading.set(false); this.notify.error(e?.error?.message ?? 'Could not load Razorpay payments.'); }
      });
  }

  private query() {
    return { status: this.status() || null, from: this.from(), to: this.to(), branchId: this.branchId() || null,
      q: this.q().trim() || null, columns: this.columnFilters() };
  }

  protected valuesOf(c: MisColumn) {
    return (contains: string) => this.service.values(this.query(), c.key, contains);
  }

  /** A filter value written as the cells show it. */
  protected valueText(c: MisColumn) {
    return (v: string): string => {
      if (c.key === 'gatewayStatus') return GATEWAY_STATUS_LABELS[v as keyof typeof GATEWAY_STATUS_LABELS] ?? v;
      if (c.key === 'paymentStatus') return v === 'PAID' ? 'Paid' : v === 'PENDING' ? 'Pending' : v;
      if (c.type === 'date' || c.type === 'datetime') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('-') : v;
      if (c.type === 'money') return Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return v;
    };
  }

  protected onColumnFilter(c: MisColumn, f: MisColumnFilter | null): void {
    const { [c.key]: _, ...rest } = this.columnFilters();
    this.columnFilters.set(f ? { ...rest, [c.key]: f } : rest);
    this.reload();
  }

  protected clearColumnFilters(): void {
    this.columnFilters.set({});
    this.reload();
  }

  /** Asks Razorpay again (the payment endpoint checks a pending one first), then refreshes the list. */
  protected check(r: RazorpayPaymentRow): void {
    this.checking.set(r.shipmentId);
    this.shipments.payment(r.shipmentId).subscribe({
      next: (p) => {
        this.checking.set(null);
        if (p?.status === 'PAID') this.notify.success(`${r.shipmentNumber} is paid on Razorpay.`);
        else this.notify.info(`${r.shipmentNumber}: Razorpay has no payment yet.`);
        this.load(this.result()?.page ?? 0);
      },
      error: (e) => { this.checking.set(null); this.notify.error(e?.error?.message ?? 'Could not check with Razorpay.'); }
    });
  }

  /** Paid into the company's own QR: once saved it is no Razorpay payment any more, so it leaves the list. */
  protected companyQr(r: RazorpayPaymentRow): void {
    this.dialog.open<CompanyQrDialog, CompanyQrDialogData, ShipmentPayment>(CompanyQrDialog,
      { data: { shipmentId: r.shipmentId, shipmentNumber: r.shipmentNumber, amount: r.amount, bookingDate: r.bookingDate } })
      .afterClosed().subscribe((p) => {
        if (!p) return;
        this.notify.success(companyQrMessage(r.shipmentNumber, p));
        this.load(this.result()?.page ?? 0);
      });
  }

  protected collect(r: RazorpayPaymentRow): void {
    this.dialog.open<RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult>(RazorpayQrDialog,
      { data: { shipmentId: r.shipmentId, shipmentNumber: r.shipmentNumber }, disableClose: true, autoFocus: false })
      .afterClosed().subscribe((res) => {
        if (res === 'PAID') this.notify.success(`Payment received. Shipment ${r.shipmentNumber} is paid.`);
        this.load(this.result()?.page ?? 0);
      });
  }

  /** Every payment the filters leave, not only the page on screen. */
  protected exportCsv(): void {
    this.exporting.set(true);
    allPages((page) => this.service.search({ ...this.query(), page, size: EXPORT_PAGE_SIZE })
      .pipe(map((r) => ({ content: r.content, totalPages: Math.ceil(r.totalElements / r.size) }))), (r) => r.paymentId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => { this.download(rows); this.exporting.set(false); },
        error: () => { this.exporting.set(false); this.notify.error('Export failed.'); }
      });
  }

  private download(rows: RazorpayPaymentRow[]): void {
    const head = ['Booking Date', 'Shipment No', 'Branch', 'Booked by', 'Sender', 'Sender Contact', 'Receiver', 'To City', 'Amount',
      'Payment', 'Razorpay Status', 'Razorpay Payment ID', 'Razorpay Order ID', 'Paid Amount', 'Paid At', 'Shipment Status'];
    const body = rows.map((r) => [r.bookingDate, r.shipmentNumber, r.branchName, r.bookedBy, r.senderName, r.senderContact,
      r.receiverName, r.toCity, r.amount, r.status, this.label(r), r.gatewayPaymentId, r.gatewayOrderId, r.paidAmount, r.paidAt,
      r.shipmentStatus]);
    downloadCsv(`razorpay-payments-${this.from()}-to-${this.to()}.csv`, head, body);
  }
}
