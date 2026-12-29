import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { reportCity } from '@shared/utils/report-city';
import { DatePipe, DecimalPipe } from '@angular/common';
import { NotificationService } from '@core/services/notification.service';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { ActivatedRoute, Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { AuthService } from '@core/auth/auth.service';
import { Shipment } from '@core/models/shipment.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentService } from '../shipment/shipment.service';
import { excludingCancelled } from './non-cancelled.util';
import { currentMonth, monthLabel, monthRange } from './commission-month.util';
import { ReportStat, ReportStats, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * One branch's commission for one month: summary tiles (added up from the rows
 * on screen) plus the shipment-wise breakdown. Opened from `CommissionReport`.
 */
@Component({
  selector: 'app-commission-branch-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, UiButton, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">{{ branchName() }}</h1>
          <p class="text-caption">Commission for {{ label() }}</p></div>
        <div class="page__actions">
          @if (!myBranchId) { <app-button variant="stroked" icon="arrow_back" (pressed)="back()">All branches</app-button> }
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Branch commission" noun="shipment(s)" [caption]="label()"
                        emptyTitle="No shipments" emptyHint="No shipments booked by this branch in this month." [clickable]="true" (rowClick)="view($event)">
        <ng-template #row let-x>
          <td><span class="mono">{{ x.shipmentNumber }}</span></td>
          <td>{{ x.bookingDate | date: 'dd-MM-yyyy' }}</td>
          <td>{{ reportCity(x) || '—' }}</td>
          <td>{{ x.deliveryState || '—' }}</td>
          <td class="num">{{ x.netAmount != null ? ('₹' + (x.netAmount | number: '1.2-2')) : '—' }}</td>
          <td class="num">{{ x.commissionOnBasicFreight != null ? ('₹' + (x.commissionOnBasicFreight | number: '1.2-2')) : '—' }}</td>
          <td class="num">{{ x.branchCommissionOnOtherAmount != null ? ('₹' + (x.branchCommissionOnOtherAmount | number: '1.2-2')) : '—' }}</td>
          <td class="num">{{ x.companyCommissionOnBasicFreight != null ? ('₹' + (x.companyCommissionOnBasicFreight | number: '1.2-2')) : '—' }}</td>
          <td class="num strong">{{ x.totalCommission != null ? ('₹' + (x.totalCommission | number: '1.2-2')) : '—' }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .awb { color:var(--brand-600); }
    .num { text-align:right; }
    .strong { font-weight:700; }
  `]
})
export class CommissionBranchDetail implements OnInit {
  protected readonly reportCity = reportCity;
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;
  private branchId = '';
  private readonly month = signal(currentMonth());
  protected readonly label = computed(() => monthLabel(this.month()));
  protected readonly branchName = signal('Branch');
  protected readonly data = new ReportRows<Shipment>();

  protected readonly columns: ReportColumn<Shipment>[] = [
    { key: 'shipmentNumber', header: 'Shipment No.' },
    { key: 'bookingDate', header: 'Booking Date', type: 'date' },
    { key: 'toCity', header: 'Destination', value: reportCity },
    { key: 'deliveryState', header: 'Destination State' },
    { key: 'netAmount', header: 'Amount', type: 'money', total: true },
    { key: 'commissionOnBasicFreight', header: 'Commission on Basic Freight', type: 'money', total: true },
    { key: 'branchCommissionOnOtherAmount', header: 'Branch Commission on Other Amount', type: 'money', total: true },
    { key: 'companyCommissionOnBasicFreight', header: 'Company Commission on Basic Freight', type: 'money', total: true },
    { key: 'totalCommission', header: 'Total Commission', type: 'money', total: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { sort: { key: 'bookingDate', direction: 'desc' } });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'inventory_2', label: 'Shipments', value: String(this.grid.shown().length) },
    { icon: 'currency_rupee', label: 'Amount', value: rupees(this.grid.sum('netAmount')) },
    { icon: 'percent', label: 'Commission on Basic Freight', value: rupees(this.grid.sum('commissionOnBasicFreight')) },
    { icon: 'percent', label: 'Branch Commission on Other Amount', value: rupees(this.grid.sum('branchCommissionOnOtherAmount')) },
    { icon: 'apartment', label: 'Company Commission on Basic Freight', value: rupees(this.grid.sum('companyCommissionOnBasicFreight')) },
    { icon: 'payments', label: 'Total Commission', value: rupees(this.grid.sum('totalCommission')) }
  ]);

  ngOnInit(): void {
    // A branch role may only open its own branch, whatever the URL says.
    this.branchId = this.myBranchId ?? this.route.snapshot.paramMap.get('branchId') ?? '';
    this.month.set(this.route.snapshot.queryParamMap.get('month') ?? currentMonth());
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Commission Report', route: '/reports/commissions' }, { label: 'Branch' }]);
    this.masters.options('branches').subscribe((o) =>
      this.branchName.set(o.find((x) => x.value === this.branchId)?.label ?? 'Branch'));
    this.load();
  }

  private load(): void {
    const { from, to } = monthRange(this.month());
    this.data.load(loadAllRows((q) => this.service.list(q), {
      sort: 'bookingDate,desc', status: excludingCancelled(undefined) as unknown as string,
      bookingBranchId: this.branchId, bookingDateFrom: from, bookingDateTo: to
    }, 'shipmentNumber'));
  }

  protected exportCsv(): void { this.notify.info(`Exported ${this.grid.export(`commission-${this.month()}`)} shipment(s).`); }
  protected view(x: Shipment): void { this.router.navigate(['/shipments', x.id]); }
  protected back(): void { this.router.navigate(['/reports/commissions']); }
}
