import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { reportCity } from '@shared/utils/report-city';
import { DatePipe, DecimalPipe } from '@angular/common';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { Shipment } from '@core/models/shipment.model';
import { PageQuery } from '@core/models/page.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { ShipmentStatusBadge } from '../shipment/components/shipment-status-badge';
import { ShipmentService } from '../shipment/shipment.service';
import { ReportDates, ReportFilters, ReportStat, ReportStats, kilos, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * Shipment Exception Report — shipments that ended in `RETURNED` (cancelled ones
 * are in the Cancelled Orders Report; `ShipmentStatus` defines (there is no separate RTO/damaged/
 * lost status in this system). SLA-breach visibility already exists as auto-raised
 * tickets in Ticket Support (category "SLA Breach") — not duplicated here.
 */
const EXCEPTION_STATUSES = ['RETURNED'] as const;

@Component({
  selector: 'app-shipment-exception-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, UiButton, ShipmentStatusBadge, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Shipment Exception Report</h1>
          <p class="text-caption">Returned shipments {{ myBranchId ? 'at your branch' : 'across the company' }}.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" [dirty]="grid.filterCount() > 0" (changed)="load()" (cleared)="reset()" />

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Shipment Exception Report" noun="shipment(s)" [caption]="'Booked: ' + dates.label()"
                        emptyTitle="No exceptions" emptyHint="Pick another date range." [clickable]="true" (rowClick)="view($event)">
        <ng-template #row let-s>
          <td><span class="mono">{{ s.shipmentNumber }}</span></td>
          <td>{{ s.bookingDate | date: 'dd-MM-yyyy' }}</td>
          <td>{{ branchLabel(s.bookingBranchId) }}</td>
          <td>{{ branchLabel(s.deliveryBranchId) }}</td>
          <td>{{ reportCity(s) || '—' }}</td>
          <td>{{ s.deliveryState || '—' }}</td>
          <td>{{ s.senderName }}</td>
          <td>{{ s.receiverName }}</td>
          <td class="num">{{ s.chargeableWeight | number: '1.3-3' }} kg</td>
          <td class="num">{{ s.netAmount != null ? ('₹' + (s.netAmount | number: '1.2-2')) : '—' }}</td>
          <td><app-shipment-status-badge [status]="s.status" /></td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .awb { color:var(--brand-600); }
    .num { text-align:right; }
  `]
})
export class ShipmentExceptionReport implements OnInit {
  protected readonly reportCity = reportCity;
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;

  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly dates = new ReportDates('all');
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
    { key: 'chargeableWeight', header: 'Chargeable Wt.', type: 'number', total: true },
    { key: 'netAmount', header: 'Amount', type: 'money', total: true },
    { key: 'status', header: 'Status', shipmentStatus: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { sort: { key: 'bookingDate', direction: 'desc' } });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'undo', label: 'Returned', value: String(this.grid.shown().length) },
    { icon: 'scale', label: 'Chargeable Weight', value: kilos(this.grid.sum('chargeableWeight')) },
    { icon: 'currency_rupee', label: 'Amount', value: rupees(this.grid.sum('netAmount')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Shipment Exception Report' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.load();
  }

  load(): void {
    const query: PageQuery = {
      sort: 'bookingDate,desc', status: [...EXCEPTION_STATUSES] as unknown as string, bookingBranchId: this.myBranchId ?? undefined,
      bookingDateFrom: this.dates.from() || undefined, bookingDateTo: this.dates.to() || undefined
    };
    this.data.load(loadAllRows((q) => this.service.list(q), query, 'shipmentNumber'));
  }

  reset(): void { this.grid.clearFilters(); this.load(); }

  view(s: Shipment): void { this.router.navigate(['/shipments', s.id]); }

  protected branchLabel(id: string | null | undefined): string { return this.branchOptions().find((o) => o.value === id)?.label ?? '—'; }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('shipment-exception-report')} shipment(s).`); }
}
