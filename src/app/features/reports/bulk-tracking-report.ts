import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { reportCity } from '@shared/utils/report-city';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { BulkTrackRow, Shipment } from '@core/models/shipment.model';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentStatusBadge } from '../shipment/components/shipment-status-badge';
import { ShipmentService } from '../shipment/shipment.service';
import { ReportStat, ReportStats, kilos, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportTable } from '@features/reports/report-table';

const MAX_NUMBERS = 200;

/**
 * Bulk Shipment Tracking — paste any mix of tracking (AWB) or shipment numbers,
 * comma/space/newline separated, and get one table row back per number: matched
 * shipment details, or a plain "Not Found" row. One request (`POST /shipments/track/bulk`)
 * for the whole batch, not one `GET /shipments/track/{n}` per number.
 */
@Component({
  selector: 'app-bulk-tracking-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, DatePipe, FormsModule, UiButton, ShipmentStatusBadge, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Bulk Shipment Tracking</h1>
          <p class="text-caption">Paste up to {{ MAX_NUMBERS }} tracking, shipment or forwarder numbers, comma or newline separated.</p></div>
      </header>

      <div class="input-card app-card">
        <textarea rows="4" placeholder="e.g. 115451, 222416301"
                  [(ngModel)]="rawInput" (keydown.control.enter)="track()"></textarea>
        <div class="input-actions">
          <span class="text-caption">{{ parsedCount() }} number(s) entered @if (parsedCount() > MAX_NUMBERS) { <span class="over">— max {{ MAX_NUMBERS }}</span> }</span>
          <div class="input-actions__buttons">
            <app-button variant="stroked" (pressed)="clear()">Clear</app-button>
            <app-button [loading]="loading()" [disabled]="!parsedCount() || parsedCount() > MAX_NUMBERS" (pressed)="track()">Track</app-button>
          </div>
        </div>
      </div>

      @if (results()) {
        <app-report-stats [stats]="stats()" [loading]="loading()" />

        <div class="results-head">
          <app-button icon="download" [disabled]="loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>

        <app-report-table [grid]="grid" [loading]="loading()"
                        label="Bulk Shipment Tracking" noun="number(s)"
                        emptyTitle="No results" emptyHint="Track some numbers to see results here." [clickable]="true" (rowClick)="view($event)">
          <ng-template #row let-r>
            <td><span class="mono">{{ r.number }}</span></td>
            @if (r.found) {
              <td><span class="mono">{{ r.shipment.shipmentNumber }}</span></td>
              <td>{{ r.shipment.bookingDate | date: 'dd-MM-yyyy' }}</td>
              <td>{{ branchLabel(r.shipment.bookingBranchId) }}</td>
              <td>{{ r.bookedBy || '—' }}</td>
              <td>{{ currentBranch(r.shipment) || '—' }}</td>
              <td>{{ branchLabel(r.shipment.deliveryBranchId) }}</td>
              <td>{{ reportCity(r.shipment) || '—' }}</td>
              <td>{{ r.shipment.deliveryState || '—' }}</td>
              <td>{{ r.deliveredBy || '—' }}</td>
              <td>{{ r.shipment.senderName }}</td>
              <td>{{ r.shipment.receiverName }}</td>
              <td class="num">{{ r.shipment.chargeableWeight | number: '1.3-3' }} kg</td>
              <td class="num">{{ r.shipment.netAmount != null ? ('₹' + (r.shipment.netAmount | number: '1.2-2')) : '—' }}</td>
              <td>{{ r.shipment.receivedAt ? (r.shipment.receivedAt | date: 'dd MMM y, h:mm a') : '—' }}</td>
              <td>{{ r.shipment.deliveredAt ? (r.shipment.deliveredAt | date: 'dd MMM y, h:mm a') : '—' }}</td>
              <td><app-shipment-status-badge [status]="r.shipment.status" [undelivered]="r.shipment.undelivered" [returning]="!!r.shipment.rto" /></td>
            } @else {
              <td colspan="16" class="not-found">Not Found</td>
            }
          </ng-template>
        </app-report-table>
      }
    </div>
  `,
  styles: [`
    .page__head { margin-bottom:12px; }
    .input-card { padding:14px 16px; display:flex; flex-direction:column; gap:10px; margin-bottom:16px; }
    .input-card textarea { width:100%; resize:vertical; padding:10px 12px; border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 17px var(--font-sans); color:var(--content-fg); background:var(--surface); }
    .input-actions { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
    .input-actions__buttons { display:flex; gap:8px; }
    .over { color:var(--danger-600, #d33); font-weight:600; }
    .results-head { display:flex; justify-content:flex-end; margin-bottom:10px; }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .awb { color:var(--brand-600); }
    .num { text-align:right; }
    .not-found { color:var(--content-muted); font-style:italic; }
  `]
})
export class BulkTrackingReport implements OnInit {
  protected readonly reportCity = reportCity;
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  protected readonly MAX_NUMBERS = MAX_NUMBERS;
  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly loading = signal(false);
  protected readonly results = signal<BulkTrackRow[] | null>(null);
  protected rawInput = '';

  protected readonly columns: ReportColumn<BulkTrackRow>[] = [
    { key: 'number', header: 'Entered Number' },
    { key: 'found', header: 'Found', value: (r) => r.found, exportOnly: true },
    { key: 'shipmentNumber', header: 'Shipment No.', value: (r) => r.shipment?.shipmentNumber },
    { key: 'bookingDate', header: 'Booking Date', type: 'date', value: (r) => r.shipment?.bookingDate },
    { key: 'bookingBranchId', header: 'Booking Branch', value: (r) => r.shipment && this.branchLabel(r.shipment.bookingBranchId) },
    { key: 'bookedBy', header: 'Booked By' },
    { key: 'currentLocationId', header: 'Current Branch', value: (r) => r.shipment && this.currentBranch(r.shipment) },
    { key: 'deliveryBranchId', header: 'Delivery Branch', value: (r) => r.shipment && this.branchLabel(r.shipment.deliveryBranchId) },
    { key: 'toCity', header: 'Destination', value: (r) => r.shipment && reportCity(r.shipment) },
    { key: 'deliveryState', header: 'Destination State', value: (r) => r.shipment?.deliveryState },
    { key: 'deliveredBy', header: 'Delivered By' },
    { key: 'senderName', header: 'Sender', value: (r) => r.shipment?.senderName },
    { key: 'receiverName', header: 'Receiver', value: (r) => r.shipment?.receiverName },
    { key: 'chargeableWeight', header: 'Chargeable Wt.', type: 'number', value: (r) => r.shipment?.chargeableWeight, total: true },
    { key: 'netAmount', header: 'Amount', type: 'money', value: (r) => r.shipment?.netAmount, total: true },
    { key: 'receivedAt', header: 'Received Date', type: 'datetime', value: (r) => r.shipment?.receivedAt },
    { key: 'deliveredAt', header: 'Delivery Date', type: 'datetime', value: (r) => r.shipment?.deliveredAt },
    { key: 'status', header: 'Status', shipmentStatus: true, value: (r) => r.shipment?.status }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.results() ?? []);
  protected readonly stats = computed<ReportStat[]>(() => {
    const rows = this.grid.shown();
    const found = rows.filter((r) => r.found).length;
    return [
      { icon: 'search', label: 'Searched', value: String(rows.length) },
      { icon: 'check_circle', label: 'Found', value: String(found) },
      { icon: 'help', label: 'Not Found', value: String(rows.length - found) },
      { icon: 'scale', label: 'Chargeable weight', value: kilos(this.grid.sum('chargeableWeight')) },
      { icon: 'currency_rupee', label: 'Amount', value: rupees(this.grid.sum('netAmount')) }
    ];
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Bulk Shipment Tracking' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
  }

  private parsedNumbers(): string[] {
    const seen = new Set<string>();
    for (const n of this.rawInput.split(/[\s,]+/)) {
      const trimmed = n.trim();
      if (trimmed) seen.add(trimmed);
    }
    return [...seen];
  }

  protected parsedCount(): number { return this.parsedNumbers().length; }

  clear(): void { this.rawInput = ''; this.results.set(null); this.grid.clearFilters(); }

  track(): void {
    const numbers = this.parsedNumbers();
    if (!numbers.length || numbers.length > MAX_NUMBERS) return;
    this.loading.set(true);
    this.service.bulkTrack(numbers).subscribe({
      next: (res) => { this.grid.clearFilters(); this.results.set(res.results); this.loading.set(false); },
      error: () => { this.loading.set(false); this.notify.error('Bulk tracking failed.'); }
    });
  }

  protected branchLabel(id: string | null | undefined): string { return this.branchOptions().find((o) => o.value === id)?.label ?? '—'; }

  /** Where the parcel is now; blank once delivered. A dispatched one is on the road, not in the stock of the branch it left. */
  protected currentBranch(s: Shipment): string {
    if (s.status === 'DELIVERED') return '';
    if (s.status !== 'DISPATCHED') return 'Stock at ' + this.branchLabel(s.currentLocationId);
    return s.nextLocationId ? 'In transit to ' + this.branchLabel(s.nextLocationId) : 'In transit from ' + this.branchLabel(s.currentLocationId);
  }

  view(r: BulkTrackRow): void {
    // New tab, so the batch of results stays on screen while each shipment is checked.
    if (r.found && r.shipment) window.open(this.router.serializeUrl(this.router.createUrlTree(['/shipments', r.shipment.id])), '_blank');
  }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('bulk-shipment-tracking')} row(s).`); }
}
