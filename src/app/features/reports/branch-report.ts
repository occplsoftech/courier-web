import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { forkJoin, map } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { BranchCommissionSummary, BranchPerformanceSummary, ShipmentSearchRequest } from '@core/models/shipment.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentService } from '../shipment/shipment.service';
import { excludingCancelled } from './non-cancelled.util';
import { ReportDates, ReportFilters, ReportStat, ReportStats, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

interface BranchRow extends BranchPerformanceSummary {
  totalCommission: number;
}

/**
 * Branch Performance Report — one row per booking branch: shipment volume, delivered/
 * in-transit/returned outcomes, chargeable weight, amount and total commission
 * over the date range. Joins `GET /shipments/branch-performance` and
 * `GET /shipments/commission-summary` client-side, both already grouped server-side by
 * `bookingBranchId` — same "unpaged aggregate, single call" shape every other report uses.
 */
@Component({
  selector: 'app-branch-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, UiButton, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Branch Performance Report</h1>
          <p class="text-caption">{{ myBranchId ? 'Your branch' : 'Every branch of the company' }}.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" [dirty]="grid.filterCount() > 0" (changed)="load()" (cleared)="reset()" />

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Branch Performance Report" noun="branch(es)" [caption]="'Booked: ' + dates.label()"
                        emptyTitle="No shipments" emptyHint="Pick another date range.">
        <ng-template #row let-r>
          <td>{{ branchLabel(r.bookingBranchId) }}</td>
          <td class="num">{{ r.shipmentCount }}</td>
          <td class="num">{{ r.deliveredCount }}</td>
          <td class="num">{{ r.inTransitCount }}</td>
          <td class="num">{{ r.returnedCount }}</td>
          <td class="num">{{ r.totalChargeableWeight | number: '1.3-3' }} kg</td>
          <td class="num">₹{{ r.totalNetAmount | number: '1.2-2' }}</td>
          <td class="num strong">₹{{ r.totalCommission | number: '1.2-2' }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .num { text-align:right; }
    .strong { font-weight:700; }
  `]
})
export class BranchReport implements OnInit {
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;
  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly dates = new ReportDates('all');
  protected readonly data = new ReportRows<BranchRow>();

  protected readonly columns: ReportColumn<BranchRow>[] = [
    { key: 'bookingBranchId', header: 'Branch', value: (r) => this.branchLabel(r.bookingBranchId) },
    { key: 'shipmentCount', header: 'Shipments', type: 'int', total: true },
    { key: 'deliveredCount', header: 'Delivered', type: 'int', total: true },
    { key: 'inTransitCount', header: 'In Transit', type: 'int', total: true },
    { key: 'returnedCount', header: 'Returned', type: 'int', total: true },
    { key: 'totalChargeableWeight', header: 'Weight', type: 'number', total: true },
    { key: 'totalNetAmount', header: 'Amount', type: 'money', total: true },
    { key: 'totalCommission', header: 'Total Commission', type: 'money', total: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { footer: true });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'inventory_2', label: 'Shipments', value: String(this.grid.sum('shipmentCount')) },
    { icon: 'task_alt', label: 'Delivered', value: String(this.grid.sum('deliveredCount')) },
    { icon: 'local_shipping', label: 'In Transit', value: String(this.grid.sum('inTransitCount')) },
    { icon: 'undo', label: 'Returned', value: String(this.grid.sum('returnedCount')) },
    { icon: 'percent', label: 'Total Commission', value: rupees(this.grid.sum('totalCommission')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Branch Performance Report' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.load();
  }

  private filterRequest(): ShipmentSearchRequest {
    return {
      status: excludingCancelled(),
      bookingBranchId: this.myBranchId ?? undefined,
      bookingDateFrom: this.dates.from() || undefined, bookingDateTo: this.dates.to() || undefined
    };
  }

  load(): void {
    const f = this.filterRequest();
    this.data.load(forkJoin({ performance: this.service.branchPerformance(f), commission: this.service.commissionSummary(f) })
      .pipe(map(({ performance, commission }) => this.merge(performance, commission))));
  }

  reset(): void { this.grid.clearFilters(); this.load(); }

  private merge(performance: BranchPerformanceSummary[], commission: BranchCommissionSummary[]): BranchRow[] {
    const byBranch = new Map(commission.map((c) => [c.bookingBranchId, c.totalCommission]));
    return performance.map((p) => ({ ...p, totalCommission: byBranch.get(p.bookingBranchId) ?? 0 }));
  }

  protected branchLabel(id: string): string { return this.branchOptions().find((o) => o.value === id)?.label ?? '—'; }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('branch-performance-report')} branch row(s).`); }
}
