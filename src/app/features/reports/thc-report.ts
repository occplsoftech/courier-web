import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { Manifest } from '@core/models/shipment.model';
import { PageQuery } from '@core/models/page.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { ManifestService } from '@features/manifest/manifest.service';
import { VehicleService } from '@features/manifest/vehicle.service';
import { ShipmentMovementService } from '@features/shipment-movement/shipment-movement.service';
import { Lookup } from '@features/users/user.service';
import { ReportDates, ReportFilters, ReportStat, ReportStats, kilos, rupees } from '@features/reports/report-filters';
import { ReportColumn, localDay, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * Trip Hire Challan (THC) Report — every dispatched manifest, company-wide for a
 * COMPANY_ADMIN or locked to the caller's own booking branch for a BRANCH_MANAGER, the
 * same branch-scoping `DrsReport` uses. Reads GET /manifests?status=DISPATCHED — a
 * manifest already carries its vehicle/driver/dispatchedAt once THC dispatches it
 * (see `Manifest.dispatch`), so no new backend endpoint is needed.
 */
@Component({
  selector: 'app-thc-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, UiButton, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Trip Hire Challan Report</h1>
          <p class="text-caption">Dispatched trip hire challans {{ myBranchId ? 'at your branch' : 'across the company' }}.</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="refresh" (pressed)="load()">Refresh</app-button>
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" dateLabel="Dispatched" [dirty]="grid.filterCount() > 0" (cleared)="grid.clearFilters()" />

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Trip Hire Challan Report" noun="THC(s)" [caption]="'Dispatched: ' + dates.label()"
                        emptyTitle="No THCs" emptyHint="No manifest was dispatched in this date range." [clickable]="true" (rowClick)="view($event)">
        <ng-template #row let-m>
          <td class="mono">{{ m.manifestNumber }}</td>
          <td>{{ branchLabel(m.bookingBranchId) }}</td>
          <td>{{ branchLabel(m.deliveryBranchId) }}</td>
          <td>{{ vehicleLabel(m.vehicleId) }}</td>
          <td>{{ driverLabel(m.driverUserId) }}</td>
          <td class="num">{{ m.shipmentCount }}</td>
          <td class="num">{{ m.totalWeight | number: '1.3-3' }} kg</td>
          <td class="num">{{ m.totalPackages }}</td>
          <td class="num">{{ tripExpenseTotal(m) > 0 ? ('₹' + (tripExpenseTotal(m) | number: '1.2-2')) : '—' }}</td>
          <td>{{ m.dispatchedAt ? (m.dispatchedAt | date: 'mediumDate') : '—' }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .num { text-align:right; }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
  `]
})
export class ThcReport implements OnInit {
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly masters = inject(MasterDataService);
  private readonly manifestService = inject(ManifestService);
  private readonly vehicleService = inject(VehicleService);
  private readonly movementService = inject(ShipmentMovementService);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;

  protected readonly dates = new ReportDates('all');
  protected readonly data = new ReportRows<Manifest>();

  private readonly branches = signal<Map<string, string>>(new Map());
  private readonly vehicles = signal<Map<string, string>>(new Map());
  private readonly drivers = signal<Map<string, string>>(new Map());

  protected readonly columns: ReportColumn<Manifest>[] = [
    { key: 'manifestNumber', header: 'THC No.' },
    { key: 'bookingBranchId', header: 'Booking Branch', value: (m) => this.branchLabel(m.bookingBranchId) },
    { key: 'deliveryBranchId', header: 'Delivery Branch', value: (m) => m.deliveryBranchId ? this.branchLabel(m.deliveryBranchId) : '' },
    { key: 'vehicleId', header: 'Vehicle', value: (m) => this.vehicleLabel(m.vehicleId) },
    { key: 'driverUserId', header: 'Driver', value: (m) => this.driverLabel(m.driverUserId) },
    { key: 'shipmentCount', header: 'Shipments', type: 'int', total: true },
    { key: 'totalWeight', header: 'Weight', type: 'number', total: true },
    { key: 'totalPackages', header: 'Packages', type: 'int', total: true },
    { key: 'tripExpenses', header: 'Trip Expenses', type: 'money', value: (m) => this.tripExpenseTotal(m), total: true },
    { key: 'dispatchedAt', header: 'Dispatched', type: 'datetime' }
  ];
  /** The list of dispatched manifests has no date filter on the server, so the dates are applied here, on every row. */
  protected readonly grid = reportGrid(this.columns, () => !this.dates.from() && !this.dates.to() ? this.data.rows()
    : this.data.rows().filter((m) => !!m.dispatchedAt && this.dates.holds(localDay(new Date(m.dispatchedAt)))));
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'description', label: 'Manifests', value: String(this.grid.shown().length) },
    { icon: 'inventory_2', label: 'Shipments', value: String(this.grid.sum('shipmentCount')) },
    { icon: 'scale', label: 'Total Weight', value: kilos(this.grid.sum('totalWeight')) },
    { icon: 'widgets', label: 'Total Packages', value: String(this.grid.sum('totalPackages')) },
    { icon: 'currency_rupee', label: 'Trip Expenses', value: rupees(this.grid.sum('tripExpenses')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Trip Hire Challan Report' }]);
    this.masters.branchDirectory().subscribe((list) =>
      this.branches.set(new Map(list.map((b) => [b.id, `${b.branchName} (${b.branchCode})`]))));
    this.vehicleService.list(false).subscribe((list) =>
      this.vehicles.set(new Map(list.map((v) => [v.id, v.vehicleNumber]))));
    this.movementService.userOptions().subscribe((list: Lookup[]) =>
      this.drivers.set(new Map(list.map((u) => [u.id, u.label]))));
    this.load();
  }

  load(): void {
    const query: PageQuery = { sort: 'dispatchedAt,desc', sent: true, ...(this.myBranchId ? { bookingBranchId: this.myBranchId } : {}) };
    this.data.load(loadAllRows((q) => this.manifestService.list(q), query, 'manifestNumber'));
  }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('trip-hire-challan-report')} THC(s).`); }

  protected branchLabel(id: string): string { return this.branches().get(id) ?? id; }
  protected vehicleLabel(id: string | null | undefined): string { return id ? (this.vehicles().get(id) ?? id) : '—'; }
  protected driverLabel(id: string | null | undefined): string { return id ? (this.drivers().get(id) ?? id) : '—'; }

  protected tripExpenseTotal(m: Manifest): number {
    return (m.fuelCost ?? 0) + (m.driverAdvance ?? 0) + (m.tollAmount ?? 0) + (m.otherAmount ?? 0);
  }

  view(m: Manifest): void {
    this.router.navigate(['/movement/trip-hire-challan'], { queryParams: { manifestNumber: m.manifestNumber } });
  }
}
