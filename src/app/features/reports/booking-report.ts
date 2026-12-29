import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { reportCity } from '@shared/utils/report-city';
import { DatePipe, DecimalPipe } from '@angular/common';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { Shipment, ShipmentSearchRequest } from '@core/models/shipment.model';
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

/**
 * Booking Report — every shipment booked in the date range/branch/status the filter picks,
 * read-only (no create/edit/cancel — that's the Shipments list's job). Same server
 * pagination + filter drawer + CSV export shape as `ShipmentList`, minus row actions.
 */
@Component({
  selector: 'app-booking-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, UiButton, UiDrawer, ShipmentFilter, ShipmentStatusBadge, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Booking Report</h1>
          <p class="text-caption">Shipments booked {{ myBranchId ? 'at your branch' : 'across the company' }}.</p></div>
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
                        label="Booking Report" noun="shipment(s)" [caption]="'Booked: ' + dates.label()"
                        emptyTitle="No bookings" emptyHint="Pick another date range, branch or status." [clickable]="true" (rowClick)="view($event)">
        <ng-template #row let-s>
          <td><span class="mono">{{ s.shipmentNumber }}</span>@if (s.returnPickup) { <span class="rev-tag" title="Reverse shipment: collected from the sender, delivered to the business customer">Reverse</span> }</td>
          <td>{{ s.bookingDate | date: 'dd-MM-yyyy' }}</td>
          <td>{{ branchLabel(s.bookingBranchId) }}</td>
          <td>{{ branchLabel(s.deliveryBranchId) }}</td>
          <td>{{ reportCity(s) || '—' }}</td>
          <td>{{ s.deliveryState || '—' }}</td>
          <td>{{ s.senderName }}</td>
          <td>{{ s.receiverName }}</td>
          <td>{{ paymentModeLabel(s.paymentModeId) }}</td>
          <td class="num">{{ s.chargeableWeight | number: '1.3-3' }} kg</td>
          <td class="num">{{ s.netAmount != null ? ('₹' + (s.netAmount | number: '1.2-2')) : '—' }}</td>
          <td class="num">{{ s.commissionOnBasicFreight != null ? ('₹' + (s.commissionOnBasicFreight | number: '1.2-2')) : '—' }}</td>
          <td class="num">{{ s.branchCommissionOnOtherAmount != null ? ('₹' + (s.branchCommissionOnOtherAmount | number: '1.2-2')) : '—' }}</td>
          <td class="num">{{ s.companyCommissionOnBasicFreight != null ? ('₹' + (s.companyCommissionOnBasicFreight | number: '1.2-2')) : '—' }}</td>
          <td class="num">{{ s.totalCommission != null ? ('₹' + (s.totalCommission | number: '1.2-2')) : '—' }}</td>
          <td><app-shipment-status-badge [status]="s.status" /></td>
        </ng-template>
      </app-report-table>

      <app-drawer [open]="filterOpen()" title="Advanced filters" subtitle="Narrow the booking report." (closed)="filterOpen.set(false)">
        @for (n of [resets()]; track n) {
          <app-shipment-filter mode="booking" [hideDates]="true" [excludeCancelled]="true" [lockBookingBranch]="!!myBranchId" (changed)="onFilter($event)" />
        }
      </app-drawer>
    </div>
  `,
  styles: [`
    .rev-tag { margin-left:6px; padding:1px 6px; border-radius:6px; font:600 12px var(--font-sans); background:var(--warning-subtle, #fff3cd); color:var(--warning-strong, #7a5200); }
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .fbadge { display:inline-grid; place-items:center; min-width:18px; height:18px; padding:0 5px; margin-left:2px;
      background:var(--brand-600); color:#fff; border-radius:999px; font:700 14px var(--font-sans); }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .awb { color:var(--brand-600); }
    .num { text-align:right; }
  `]
})
export class BookingReport implements OnInit {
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
    { key: 'bookingBranchId', header: 'Booking Branch', value: (s) => this.branchLabel(s.bookingBranchId) },
    { key: 'deliveryBranchId', header: 'Delivery Branch', value: (s) => this.branchLabel(s.deliveryBranchId) },
    { key: 'toCity', header: 'Destination', value: reportCity },
    { key: 'deliveryState', header: 'Destination State' },
    { key: 'senderName', header: 'Sender' },
    { key: 'senderContact', header: 'Sender Contact', exportOnly: true },
    { key: 'receiverName', header: 'Receiver' },
    { key: 'receiverContact', header: 'Receiver Contact', exportOnly: true },
    { key: 'paymentModeId', header: 'Payment Mode', value: (s) => this.paymentModeLabel(s.paymentModeId) },
    { key: 'chargeableWeight', header: 'Chargeable Wt.', type: 'number', total: true },
    { key: 'netAmount', header: 'Amount', type: 'money', total: true },
    { key: 'commissionOnBasicFreight', header: 'Commission on Basic Freight', type: 'money', total: true },
    { key: 'branchCommissionOnOtherAmount', header: 'Branch Commission on Other Amount', type: 'money', total: true },
    { key: 'companyCommissionOnBasicFreight', header: 'Company Commission on Basic Freight', type: 'money', total: true },
    { key: 'totalCommission', header: 'Total Commission', type: 'money', total: true },
    { key: 'status', header: 'Status', shipmentStatus: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { sort: { key: 'bookingDate', direction: 'desc' } });
  /** Over the shown rows, so the heading filters count too. */
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'inventory_2', label: 'Bookings', value: String(this.grid.shown().length) },
    { icon: 'scale', label: 'Chargeable Weight', value: kilos(this.grid.sum('chargeableWeight')) },
    { icon: 'currency_rupee', label: 'Total Amount', value: rupees(this.grid.sum('netAmount')) },
    { icon: 'percent', label: 'Total Commission', value: rupees(this.grid.sum('totalCommission')) }
  ]);

  private readonly filters = signal<ShipmentSearchRequest>({});
  protected readonly narrowed = signal(false);
  protected readonly activeFilters = computed(() =>
    Object.values(this.filters()).filter((v) => v != null && (!Array.isArray(v) || v.length)).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Booking Report' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.masters.options('payment-modes').subscribe((o) => this.paymentModeOptions.set(o));
    this.load();
  }

  /** A branch user is held to their own branch. */
  private query(): PageQuery {
    const f = this.filters();
    return {
      sort: 'bookingDate,desc',
      status: excludingCancelled(f.status) as unknown as string,
      bookingBranchId: this.myBranchId ?? f.bookingBranchId, deliveryBranchId: f.deliveryBranchId,
      bookingDateFrom: this.dates.from() || undefined, bookingDateTo: this.dates.to() || undefined,
      paymentModeId: f.paymentModeId, returnPickup: f.returnPickup, businessCustomerId: f.businessCustomerId
    };
  }

  load(): void {
    this.data.load(loadAllRows((q) => this.service.list(q), this.query(), 'shipmentNumber'));
  }

  onFilter(f: ShipmentSearchRequest): void {
    this.filters.set(f);
    this.narrowed.set(Object.values(f).some((v) => v != null));
    this.filterOpen.set(false);
    this.load();
  }

  reset(): void {
    this.filters.set({});
    this.narrowed.set(false);
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
    this.load();
  }

  view(s: Shipment): void { this.router.navigate(['/shipments', s.id]); }

  protected branchLabel(id: string | null | undefined): string { return this.branchOptions().find((o) => o.value === id)?.label ?? '—'; }
  protected paymentModeLabel(id: string | null | undefined): string { return this.paymentModeOptions().find((o) => o.value === id)?.label ?? '—'; }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('booking-report')} shipment(s).`); }
}
