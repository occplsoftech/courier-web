import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { BranchCommissionSummary } from '@core/models/shipment.model';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentService } from '../shipment/shipment.service';
import { excludingCancelled } from './non-cancelled.util';
import { currentMonth, monthLabel, monthRange } from './commission-month.util';
import { ReportFilters, ReportStat, ReportStats, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * Commission Report — month-wise list of branches with the commission each earned
 * (`GET /shipments/commission-summary` over the month's booking dates). Clicking a branch
 * opens `CommissionBranchDetail` with that branch's summary and shipment list. A branch role
 * keeps its own `bookingBranchId` lock, so it sees only its own row.
 */
@Component({
  selector: 'app-commission-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, UiButton, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Commission Report</h1>
          <p class="text-caption">Commission for {{ label() }} {{ myBranchId ? 'for your branch' : 'by branch' }}. Click a branch for its shipments.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dirty]="grid.filterCount() > 0 || month() !== maxMonth" (cleared)="reset()">
        <label class="mfld">Month
          <input class="clay-inset" type="month" [value]="month()" [max]="maxMonth" (change)="onMonth($any($event.target).value)" />
        </label>
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Commission Report" noun="branch(es)" [caption]="label()"
                        emptyTitle="No commission" emptyHint="No shipments booked in this month." [clickable]="true" (rowClick)="open($event)">
        <ng-template #row let-r>
          <td><span class="branch">{{ branchLabel(r.bookingBranchId) }}</span></td>
          <td class="num">{{ r.shipmentCount }}</td>
          <td class="num">₹{{ r.totalNetAmount | number: '1.2-2' }}</td>
          <td class="num">₹{{ r.commissionOnBasicFreight | number: '1.2-2' }}</td>
          <td class="num">₹{{ r.branchCommissionOnOtherAmount | number: '1.2-2' }}</td>
          <td class="num">₹{{ r.companyCommissionOnBasicFreight | number: '1.2-2' }}</td>
          <td class="num strong">₹{{ r.totalCommission | number: '1.2-2' }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .mfld { display:flex; flex-direction:column; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .mfld input { height:44px; padding:0 12px; border:0; font:500 15px var(--font-sans); color:var(--content-fg); }
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:flex-end; gap:10px; flex-wrap:wrap; }
    .branch { font-weight:600; color:var(--brand-600); }
    .num { text-align:right; }
    .strong { font-weight:700; }
  `]
})
export class CommissionReport implements OnInit {
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;
  protected readonly maxMonth = currentMonth();

  protected readonly month = signal(currentMonth());
  protected readonly label = computed(() => monthLabel(this.month()));
  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly data = new ReportRows<BranchCommissionSummary>();

  protected readonly columns: ReportColumn<BranchCommissionSummary>[] = [
    { key: 'bookingBranchId', header: 'Branch', value: (r) => this.branchLabel(r.bookingBranchId) },
    { key: 'shipmentCount', header: 'Shipments', type: 'int', total: true },
    { key: 'totalNetAmount', header: 'Amount', type: 'money', total: true },
    { key: 'commissionOnBasicFreight', header: 'Commission on Basic Freight', type: 'money', total: true },
    { key: 'branchCommissionOnOtherAmount', header: 'Branch Commission on Other Amount', type: 'money', total: true },
    { key: 'companyCommissionOnBasicFreight', header: 'Company Commission on Basic Freight', type: 'money', total: true },
    { key: 'totalCommission', header: 'Total Commission', type: 'money', total: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { footer: true });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'apartment', label: 'Branches', value: String(this.grid.shown().length) },
    { icon: 'inventory_2', label: 'Shipments', value: String(this.grid.sum('shipmentCount')) },
    { icon: 'currency_rupee', label: 'Amount', value: rupees(this.grid.sum('totalNetAmount')) },
    { icon: 'percent', label: 'Total Commission', value: rupees(this.grid.sum('totalCommission')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Commission Report' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.load();
  }

  private request() {
    const { from, to } = monthRange(this.month());
    return {
      status: excludingCancelled(undefined),
      bookingBranchId: this.myBranchId ?? undefined,
      bookingDateFrom: from, bookingDateTo: to
    };
  }

  private load(): void { this.data.load(this.service.commissionSummary(this.request())); }

  protected reset(): void {
    this.month.set(this.maxMonth);
    this.grid.clearFilters();
    this.load();
  }

  protected onMonth(value: string): void {
    if (!value) { return; }
    this.month.set(value);
    this.load();
  }

  protected open(r: BranchCommissionSummary): void {
    this.router.navigate(['/reports/commissions', r.bookingBranchId], { queryParams: { month: this.month() } });
  }

  protected branchLabel(id: string): string { return this.branchOptions().find((o) => o.value === id)?.label ?? '—'; }

  protected exportCsv(): void { this.notify.info(`Exported ${this.grid.export(`commission-report-${this.month()}`)} branch row(s).`); }
}
