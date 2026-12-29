import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { reportCity } from '@shared/utils/report-city';
import { DatePipe, DecimalPipe } from '@angular/common';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { Shipment, ShipmentSearchRequest, ShipmentStatus } from '@core/models/shipment.model';
import { PageQuery } from '@core/models/page.model';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentFilter } from '../shipment/components/shipment-filter';
import { ShipmentStatusBadge } from '../shipment/components/shipment-status-badge';
import { ShipmentService } from '../shipment/shipment.service';
import { excludingCancelled } from './non-cancelled.util';
import { ReportDates, ReportFilters, ReportStat, ReportStats, kilos, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/** The delivery-flow statuses a Delivery Report opens on — same worklist the delivery
 *  desk itself works off (see delivery.ts), plus DELIVERED/RETURNED as terminal outcomes.
 *  The filter drawer can still widen this to any status. */
const DEFAULT_STATUSES: ShipmentStatus[] = ['IN_SCAN', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'];

/**
 * Delivery Report — shipments in the delivery pipeline (or resolved out of it), filterable
 * by delivered-date range/branch/status. `deliveredAt` and payment mode (the COD signal —
 * see `PaymentMode.collectAtDelivery`) come from the same list endpoint as Booking Report,
 * just filtered/columned differently; there is no separate "was COD actually collected"
 * field anywhere in the system today, so this shows the payment mode, not a collected flag.
 */
@Component({
  selector: 'app-delivery-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, UiButton, UiDrawer, ShipmentFilter, ShipmentStatusBadge, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Delivery Report</h1>
          <p class="text-caption">Shipments in the delivery pipeline {{ myBranchId ? 'at your branch' : 'across the company' }}.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" [dirty]="narrowed() || grid.filterCount() > 0" (changed)="load()" (cleared)="reset()">
        <app-button variant="stroked" icon="filter_list" (pressed)="filterOpen.set(true)">
          More filters@if (activeFilters()) { <span class="fbadge">{{ activeFilters() }}</span> }
        </app-button>
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Delivery Report" noun="shipment(s)" [caption]="'Booked: ' + dates.label()"
                        emptyTitle="No deliveries" emptyHint="Pick another date range, branch or status." [clickable]="true" (rowClick)="view($event)">
        <ng-template #row let-s>
          <td><span class="mono">{{ s.shipmentNumber }}</span></td>
          <td>{{ s.bookingDate | date: 'dd-MM-yyyy' }}</td>
          <td>{{ branchLabel(s.deliveryBranchId) }}</td>
          <td>{{ reportCity(s) || '—' }}</td>
          <td>{{ s.deliveryState || '—' }}</td>
          <td>{{ s.receiverName }}</td>
          <td class="mono">{{ s.receiverContact }}</td>
          <td>{{ paymentModeLabel(s.paymentModeId) }}</td>
          <td class="num">{{ s.netAmount != null ? ('₹' + (s.netAmount | number: '1.2-2')) : '—' }}</td>
          <td><app-shipment-status-badge [status]="s.status" /></td>
          <td>{{ s.deliveredAt ? (s.deliveredAt | date: 'dd MMM y, h:mm a') : '—' }}</td>
        </ng-template>
      </app-report-table>

      <app-drawer [open]="filterOpen()" title="Advanced filters" subtitle="Narrow the delivery report." (closed)="filterOpen.set(false)">
        @for (n of [resets()]; track n) {
          <app-shipment-filter mode="delivery" [excludeCancelled]="true" [lockDeliveryBranch]="!!myBranchId" (changed)="onFilter($event)" />
        }
      </app-drawer>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .fbadge { display:inline-grid; place-items:center; min-width:18px; height:18px; padding:0 5px; margin-left:2px;
      background:var(--brand-600); color:#fff; border-radius:999px; font:700 14px var(--font-sans); }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .awb { color:var(--brand-600); }
    .num { text-align:right; }
  `]
})
export class DeliveryReport implements OnInit {
  protected readonly reportCity = reportCity;
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;

  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly paymentModeOptions = signal<SelectOption[]>([]);
  protected readonly filterOpen = signal(false);
  /** Goes up with every Reset, which makes the drawer's form anew. */
  protected readonly resets = signal(0);
  protected readonly dates = new ReportDates('last30');
  protected readonly data = new ReportRows<Shipment>();

  protected readonly columns: ReportColumn<Shipment>[] = [
    { key: 'shipmentNumber', header: 'Shipment No.' },
    { key: 'bookingDate', header: 'Booking Date', type: 'date' },
    { key: 'deliveryBranchId', header: 'Delivery Branch', value: (s) => this.branchLabel(s.deliveryBranchId) },
    { key: 'toCity', header: 'Destination', value: reportCity },
    { key: 'deliveryState', header: 'Destination State' },
    { key: 'receiverName', header: 'Receiver' },
    { key: 'receiverContact', header: 'Receiver Contact' },
    { key: 'paymentModeId', header: 'Payment Mode', value: (s) => this.paymentModeLabel(s.paymentModeId) },
    { key: 'netAmount', header: 'Amount', type: 'money', total: true },
    { key: 'totalCommission', header: 'Total Commission', type: 'money', total: true, exportOnly: true },
    { key: 'commissionOnBasicFreight', header: 'Commission on Basic Freight', type: 'money', total: true, exportOnly: true },
    { key: 'branchCommissionOnOtherAmount', header: 'Branch Commission on Other Amount', type: 'money', total: true, exportOnly: true },
    { key: 'companyCommissionOnBasicFreight', header: 'Company Commission on Basic Freight', type: 'money', total: true, exportOnly: true },
    { key: 'status', header: 'Status', shipmentStatus: true },
    { key: 'deliveredAt', header: 'Delivered At', type: 'datetime' }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows());
  /** Over the shown rows, so the heading filters count too. */
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'inventory_2', label: 'Total', value: String(this.grid.shown().length) },
    { icon: 'task_alt', label: 'Delivered', value: this.count('DELIVERED') },
    { icon: 'pending_actions', label: 'Pending', value: this.count('IN_SCAN', 'OUT_FOR_DELIVERY') },
    { icon: 'undo', label: 'Returned', value: this.count('RETURNED') },
    { icon: 'currency_rupee', label: 'Total Amount', value: rupees(this.grid.sum('netAmount')) },
    { icon: 'percent', label: 'Total Commission', value: rupees(this.grid.sum('totalCommission')) }
  ]);
  private count(...statuses: ShipmentStatus[]): string { return String(this.grid.shown().filter((s) => statuses.includes(s.status)).length); }

  private readonly filters = signal<ShipmentSearchRequest>({ status: DEFAULT_STATUSES });
  protected readonly narrowed = signal(false);
  protected readonly activeFilters = computed(() =>
    Object.values(this.filters()).filter((v) => v != null && (!Array.isArray(v) || v.length)).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Delivery Report' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.masters.options('payment-modes').subscribe((o) => this.paymentModeOptions.set(o));
    this.load();
  }

  /** A branch user is held to their own branch. */
  private query(): PageQuery {
    const f = this.filters();
    return {
      sort: 'createdDate,desc',
      status: excludingCancelled(f.status) as unknown as string,
      bookingBranchId: f.bookingBranchId, deliveryBranchId: this.myBranchId ?? f.deliveryBranchId,
      bookingDateFrom: this.dates.from() || undefined, bookingDateTo: this.dates.to() || undefined,
      deliveredDateFrom: f.deliveredDateFrom, deliveredDateTo: f.deliveredDateTo,
      paymentModeId: f.paymentModeId, returnPickup: f.returnPickup, businessCustomerId: f.businessCustomerId
    };
  }

  load(): void {
    this.data.load(loadAllRows((q) => this.service.list(q), this.query(), 'shipmentNumber'));
  }

  onFilter(f: ShipmentSearchRequest): void {
    this.filters.set(f);
    this.narrowed.set(true);
    this.filterOpen.set(false);
    this.load();
  }

  reset(): void {
    this.filters.set({ status: DEFAULT_STATUSES });
    this.narrowed.set(false);
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
    this.load();
  }

  view(s: Shipment): void { this.router.navigate(['/shipments', s.id]); }

  protected branchLabel(id: string | null | undefined): string { return this.branchOptions().find((o) => o.value === id)?.label ?? '—'; }
  protected paymentModeLabel(id: string): string { return this.paymentModeOptions().find((o) => o.value === id)?.label ?? '—'; }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('delivery-report')} shipment(s).`); }
}
