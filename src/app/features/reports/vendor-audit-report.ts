import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { VendorAuditRow, ShipmentSearchRequest } from '@core/models/shipment.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentService } from '../shipment/shipment.service';
import { excludingCancelled } from './non-cancelled.util';
import { ReportDates, ReportFilters, ReportStat, ReportStats, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * Vendor Audit Report — one row per company branch (booking-side or delivery-side), the
 * reconciliation table a franchise/vendor audit reviews: paid/to-pay volumes and amounts,
 * booking and delivery (DRS) commission, ODA charges and other charges.
 * Company-level by design — unlike every other report in this module, it is deliberately
 * not locked to the caller's own branch, since an audit needs every branch side by side.
 * `GET /shipments/vendor-audit`, already grouped server-side — same "unpaged aggregate,
 * single call" shape every other report uses. See backend `VendorAuditRow` for the one
 * known limitation on the delivery-commission figures (recomputed at current DRS rate).
 */
@Component({
  selector: 'app-vendor-audit-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, UiButton, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Vendor Audit Report</h1>
          <p class="text-caption">Every branch of the company, side by side.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" [dirty]="grid.filterCount() > 0" (changed)="load()" (cleared)="reset()" />

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

        <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Vendor Audit Report" noun="branch(es)" [caption]="'Booked: ' + dates.label()"
                        emptyTitle="No shipments" emptyHint="Pick another date range.">
          <ng-template #row let-r>
            <td>{{ branchLabel(r.branchId) }}</td>
            <td class="num">{{ r.paidOrderCount }}</td>
            <td class="num">{{ r.paidOrderQuantity }}</td>
            <td class="num">₹{{ r.paidOrderAmount | number: '1.2-2' }}</td>
            <td class="num">{{ r.topayOrderCount }}</td>
            <td class="num">{{ r.topayOrderQuantity }}</td>
            <td class="num">₹{{ r.topayOrderAmount | number: '1.2-2' }}</td>
            <td class="num">₹{{ r.paidCommission | number: '1.2-2' }}</td>
            <td class="num">₹{{ r.deliveryCommission | number: '1.2-2' }}</td>
            <td class="num">{{ r.totalBookedOrderCount }}</td>
            <td class="num">{{ r.totalDeliveredOrderCount }}</td>
            <td class="num strong">₹{{ r.bookingTotalCommission | number: '1.2-2' }}</td>
            <td class="num strong">₹{{ r.deliveryTotalCommission | number: '1.2-2' }}</td>
            <td class="num">₹{{ r.odaCharges | number: '1.2-2' }}</td>
            <td class="num">₹{{ r.otherCharges | number: '1.2-2' }}</td>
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
export class VendorAuditReport implements OnInit {
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly dates = new ReportDates('all');
  protected readonly data = new ReportRows<VendorAuditRow>();

  protected readonly columns: ReportColumn<VendorAuditRow>[] = [
    { key: 'branchId', header: 'Branch', value: (r) => this.branchLabel(r.branchId) },
    { key: 'paidOrderCount', header: 'Paid Count', type: 'int', total: true },
    { key: 'paidOrderQuantity', header: 'Paid Qty', type: 'int', total: true },
    { key: 'paidOrderAmount', header: 'Paid Amount', type: 'money', total: true },
    { key: 'topayOrderCount', header: 'To-Pay Count', type: 'int', total: true },
    { key: 'topayOrderQuantity', header: 'To-Pay Qty', type: 'int', total: true },
    { key: 'topayOrderAmount', header: 'To-Pay Amount', type: 'money', total: true },
    { key: 'paidCommission', header: 'Commission on Paid', type: 'money', total: true },
    { key: 'deliveryCommission', header: 'Commission on Delivered', type: 'money', total: true },
    { key: 'totalBookedOrderCount', header: 'Total Booked', type: 'int', total: true },
    { key: 'totalDeliveredOrderCount', header: 'Total Delivered', type: 'int', total: true },
    { key: 'bookingTotalCommission', header: 'Booking Total Commission', type: 'money', total: true },
    { key: 'deliveryTotalCommission', header: 'Delivery Total Commission', type: 'money', total: true },
    { key: 'odaCharges', header: 'ODA Charges', type: 'money', total: true },
    { key: 'otherCharges', header: 'Other Charges', type: 'money', total: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { footer: true });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'inventory_2', label: 'Total Booked', value: String(this.grid.sum('totalBookedOrderCount')) },
    { icon: 'task_alt', label: 'Total Delivered', value: String(this.grid.sum('totalDeliveredOrderCount')) },
    { icon: 'payments', label: 'Paid Orders', value: String(this.grid.sum('paidOrderCount')) },
    { icon: 'request_quote', label: 'To-Pay Orders', value: String(this.grid.sum('topayOrderCount')) },
    { icon: 'percent', label: 'Booking Commission', value: rupees(this.grid.sum('bookingTotalCommission')) },
    { icon: 'percent', label: 'Delivery Commission', value: rupees(this.grid.sum('deliveryTotalCommission')) },
    { icon: 'place', label: 'ODA Charges', value: rupees(this.grid.sum('odaCharges')) },
    { icon: 'receipt_long', label: 'Other Charges', value: rupees(this.grid.sum('otherCharges')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Vendor Audit Report' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.load();
  }

  /** No branch lock, on purpose — this report is company-level, not scoped to the
   *  caller's own branch like every other report in this module. */
  private filterRequest(): ShipmentSearchRequest {
    return { status: excludingCancelled(), bookingDateFrom: this.dates.from() || undefined, bookingDateTo: this.dates.to() || undefined };
  }

  load(): void {
    this.data.load(this.service.vendorAudit(this.filterRequest()));
  }

  reset(): void { this.grid.clearFilters(); this.load(); }

  protected branchLabel(id: string): string { return this.branchOptions().find((o) => o.value === id)?.label ?? '—'; }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('vendor-audit-report')} branch row(s).`); }
}
