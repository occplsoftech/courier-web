import { ChangeDetectionStrategy, Component, Injectable, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Observable, map } from 'rxjs';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { ApiService } from '@core/services/api.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { Page } from '@core/models/page.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { ReportDates, ReportFilters, ReportStat, ReportStats } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

export type ShipwayState = 'WAITING' | 'TRACKING' | 'STOPPED' | 'ERROR';
export type ShipwayOutcome = 'NONE' | 'DELIVERED' | 'RTO' | 'FLAGGED';

export interface ShipwayReportRow {
  id: string; shipmentId: string; orderId: string; awb: string; courier: string | null; drsNumber: string | null;
  handedAt: string; registeredAt: string | null; pushError: string | null; statusCode: string | null; statusText: string | null;
  statusAt: string | null; checkedAt: string | null; nextCheckAt: string | null; outcome: ShipwayOutcome;
  stoppedReason: string | null; state: ShipwayState;
}
export interface ShipwayReportTotals { total: number; pushed: number; errors: number; delivered: number; rto: number; flagged: number; }
export interface ShipwayReport { from: string; to: string; totals: ShipwayReportTotals; rows: Page<ShipwayReportRow>; }
export interface ShipwayReportQuery {
  from?: string; to?: string; q?: string; state?: ShipwayState; outcome?: ShipwayOutcome; page?: number; size?: number;
}

@Injectable({ providedIn: 'root' })
export class ShipwayReportService {
  private readonly api = inject(ApiService);
  report(q: ShipwayReportQuery): Observable<ShipwayReport> {
    return this.api.get<ShipwayReport>('/shipway/report', q as Record<string, unknown>);
  }
}

const STATE: Record<ShipwayState, string> = {
  WAITING: 'Waiting for Shipway', TRACKING: 'Tracking', STOPPED: 'Stopped', ERROR: 'Error'
};
const OUTCOME: Record<ShipwayOutcome, string> = {
  NONE: '—', DELIVERED: 'Marked delivered', RTO: 'Return started', FLAGGED: 'Flagged for staff'
};
const STOPPED: Record<string, string> = {
  DELIVERED: 'Delivered', RTO: 'Returned', FLAGGED: 'Flagged', STAFF_UPDATED: 'Staff updated the shipment',
  NO_COURIER: 'No Shipway courier', EXPIRED: 'Tracking expired'
};

/**
 * Reports → Shipway Report: every forwarded shipment handed to Shipway, whether Shipway accepted it, the partner's latest
 * status, and what that status did to our shipment (marked delivered, return started, or flagged for staff).
 */
@Component({
  selector: 'app-shipway-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiSearch, DatePipe, RouterLink, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Shipway Report</h1>
          <p class="text-caption">Forwarded shipments sent to Shipway by forwarding number, the courier's latest status, and what it changed here.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" dateLabel="Sent" [allDates]="false" [dirty]="!!q().state || !!q().outcome || !!q().q || grid.filterCount() > 0"
                          (changed)="load()" (cleared)="reset()">
        <div class="seg" role="tablist" aria-label="State">
          <button type="button" role="tab" [class.on]="!q().state" (click)="set({ state: undefined })">All</button>
          @for (s of states; track s) {
            <button type="button" role="tab" [class.on]="q().state === s" (click)="set({ state: s })">{{ stateLabel(s) }}</button>
          }
        </div>
        <label class="sel">What it did
          <select [value]="q().outcome ?? ''" (change)="set({ outcome: $any($event.target).value || undefined })">
            <option value="">Anything</option>
            <option value="DELIVERED">Marked delivered</option>
            <option value="RTO">Return started</option>
            <option value="FLAGGED">Flagged for staff</option>
            <option value="NONE">Nothing yet</option>
          </select>
        </label>
        @for (n of [resets()]; track n) {
          <app-search placeholder="Shipment no, forwarding no or DRS…" (changed)="set({ q: $event || undefined })" />
        }
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Shipway Report" noun="shipment(s)" [caption]="'Sent: ' + dates.label()"
                        emptyTitle="Nothing sent to Shipway" emptyHint="Nothing was sent to Shipway in these dates.">
        <ng-template #row let-r>
                <td><a class="cs" [routerLink]="['/shipments', r.shipmentId]">{{ r.orderId }}</a></td>
                <td class="cs">{{ r.awb }}</td>
                <td>{{ r.courier || '—' }}</td>
                <td>{{ r.drsNumber || '—' }}</td>
                <td>{{ r.handedAt | date: 'd MMM, h:mm a' }}
                  <div class="text-caption">@if (r.registeredAt) { accepted {{ r.registeredAt | date: 'd MMM, h:mm a' }} } @else { not accepted yet }</div></td>
                <td><span class="pill" [class]="'pill pill--' + r.state.toLowerCase()">{{ stateLabel(r.state) }}</span>
                  @if (r.pushError) { <div class="err">{{ r.pushError }}</div> }
                  @if (r.stoppedReason) { <div class="text-caption">{{ stoppedLabel(r.stoppedReason) }}</div> }</td>
                <td>@if (r.statusText || r.statusCode) { {{ r.statusText || r.statusCode }}@if (r.statusAt) { <div class="text-caption">{{ r.statusAt }}</div> } }
                  @else { <span class="text-caption">No status yet</span> }
                  @if (r.checkedAt) { <div class="text-caption">checked {{ r.checkedAt | date: 'd MMM, h:mm a' }}</div> }</td>
                <td>{{ outcomeLabel(r.outcome) }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .sel { display:flex; flex-direction:column; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .sel select { height:44px; padding:0 10px; border:1px solid var(--surface-border); border-radius:8px; background:var(--surface); color:var(--content-fg); font:500 15px var(--font-sans); }
    .seg { display:inline-flex; border:1px solid var(--surface-border); border-radius:999px; overflow:hidden; }
    .seg button { border:0; background:transparent; padding:8px 14px; font:500 16px var(--font-sans); color:var(--content-fg); cursor:pointer; }
    .seg button.on { background:var(--brand-700); color:#fff; }
    .cs { font:600 17px var(--font-sans); font-variant-numeric:tabular-nums; }
    .err { color:var(--danger, #b91c1c); font-size:15px; margin-top:4px; max-width:260px; }
    .pill { display:inline-block; padding:2px 8px; border-radius:999px; font:600 15px var(--font-sans); background:var(--surface-border); }
    .pill--tracking { background:var(--info-bg, #dbeafe); color:var(--info, #1d4ed8); }
    .pill--stopped { background:var(--success-bg, #dcfce7); color:var(--success, #15803d); }
    .pill--error { background:var(--danger-bg, #fee2e2); color:var(--danger, #b91c1c); }
  `]
})
export class ShipwayReportPage implements OnInit {
  private readonly svc = inject(ShipwayReportService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  readonly states: ShipwayState[] = ['WAITING', 'TRACKING', 'STOPPED', 'ERROR'];
  /** The state, outcome and search asked of the server; the dates are apart. */
  readonly q = signal<Pick<ShipwayReportQuery, 'state' | 'outcome' | 'q'>>({});
  /** Goes up with every Reset, which empties the search box. */
  protected readonly resets = signal(0);
  protected readonly dates = new ReportDates('last7');
  protected readonly data = new ReportRows<ShipwayReportRow>();

  protected readonly columns: ReportColumn<ShipwayReportRow>[] = [
    { key: 'orderId', header: 'Shipment' },
    { key: 'awb', header: 'Forwarding no' },
    { key: 'courier', header: 'Courier' },
    { key: 'drsNumber', header: 'DRS' },
    { key: 'handedAt', header: 'Sent / accepted', type: 'datetime' },
    { key: 'registeredAt', header: 'Accepted on', type: 'datetime', exportOnly: true },
    { key: 'state', header: 'State', value: (r) => this.stateLabel(r.state) },
    { key: 'pushError', header: 'Error', exportOnly: true },
    { key: 'stoppedReason', header: 'Stopped because', value: (r) => r.stoppedReason ? this.stoppedLabel(r.stoppedReason) : '', exportOnly: true },
    { key: 'statusText', header: 'Shipway status', value: (r) => r.statusText || r.statusCode },
    { key: 'statusAt', header: 'Status time', exportOnly: true },
    { key: 'checkedAt', header: 'Checked on', type: 'datetime', exportOnly: true },
    { key: 'outcome', header: 'What it did', value: (r) => this.outcomeLabel(r.outcome) }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows());
  protected readonly stats = computed<ReportStat[]>(() => {
    const count = (test: (r: ShipwayReportRow) => boolean) => String(this.grid.shown().filter(test).length);
    return [
      { icon: 'send', label: 'Sent', value: count(() => true) },
      { icon: 'check_circle', label: 'Accepted by Shipway', value: count((r) => !!r.registeredAt) },
      { icon: 'error_outline', label: 'Errors', value: count((r) => r.state === 'ERROR') },
      { icon: 'task_alt', label: 'Marked delivered', value: count((r) => r.outcome === 'DELIVERED') },
      { icon: 'undo', label: 'Return started', value: count((r) => r.outcome === 'RTO') },
      { icon: 'flag', label: 'Flagged', value: count((r) => r.outcome === 'FLAGGED') }
    ];
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Shipway Report' }]);
    this.load();
  }

  load(): void {
    const query = { ...this.q(), from: this.dates.from() || undefined, to: this.dates.to() || undefined };
    this.data.load(loadAllRows((p) => this.svc.report({ ...query, page: p.page, size: p.size }).pipe(map((r) => r.rows)), {}, 'id'));
  }

  set(change: Partial<ShipwayReportQuery>): void { this.q.update((q) => ({ ...q, ...change })); this.load(); }

  reset(): void {
    this.q.set({});
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
    this.load();
  }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('shipway-report')} shipment(s).`); }

  stateLabel(s: ShipwayState): string { return STATE[s]; }
  outcomeLabel(o: ShipwayOutcome): string { return OUTCOME[o]; }
  stoppedLabel(s: string): string { return STOPPED[s] ?? s; }
}
