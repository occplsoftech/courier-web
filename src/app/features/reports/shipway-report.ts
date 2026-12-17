import { ChangeDetectionStrategy, Component, Injectable, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { Page } from '@core/models/page.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSearch } from '@shared/components/ui-search/ui-search';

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

/** India's calendar day for a date, as yyyy-MM-dd. */
function indiaDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

/**
 * Reports → Shipway Report: every forwarded shipment handed to Shipway, whether Shipway accepted it, the partner's latest
 * status, and what that status did to our shipment (marked delivered, return started, or flagged for staff).
 */
@Component({
  selector: 'app-shipway-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiSearch, DatePipe, RouterLink],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Shipway Report</h1>
          <p class="text-caption">Forwarded shipments sent to Shipway by forwarding number, the courier's latest status, and what it changed here.</p></div>
      </header>

      <div class="filters">
        <label>From <input type="date" [value]="q().from" (change)="set({ from: $any($event.target).value || undefined })" /></label>
        <label>To <input type="date" [value]="q().to" (change)="set({ to: $any($event.target).value || undefined })" /></label>
        <div class="seg" role="tablist" aria-label="State">
          <button type="button" role="tab" [class.on]="!q().state" (click)="set({ state: undefined })">All</button>
          @for (s of states; track s) {
            <button type="button" role="tab" [class.on]="q().state === s" (click)="set({ state: s })">{{ stateLabel(s) }}</button>
          }
        </div>
        <label>What it did
          <select [value]="q().outcome ?? ''" (change)="set({ outcome: $any($event.target).value || undefined })">
            <option value="">Anything</option>
            <option value="DELIVERED">Marked delivered</option>
            <option value="RTO">Return started</option>
            <option value="FLAGGED">Flagged for staff</option>
            <option value="NONE">Nothing yet</option>
          </select>
        </label>
        <app-search placeholder="Shipment no, forwarding no or DRS…" (changed)="set({ q: $event || undefined })" />
      </div>

      @if (report(); as r) {
        <div class="tiles">
          <div class="tile"><span>Sent</span><b>{{ r.totals.total }}</b></div>
          <div class="tile"><span>Accepted by Shipway</span><b>{{ r.totals.pushed }}</b></div>
          <div class="tile tile--err"><span>Errors</span><b>{{ r.totals.errors }}</b></div>
          <div class="tile tile--ok"><span>Marked delivered</span><b>{{ r.totals.delivered }}</b></div>
          <div class="tile"><span>Return started</span><b>{{ r.totals.rto }}</b></div>
          <div class="tile tile--flag"><span>Flagged</span><b>{{ r.totals.flagged }}</b></div>
        </div>
      }

      <div class="wrap">
        <table class="tbl">
          <thead><tr><th>Shipment</th><th>Forwarding no</th><th>Courier</th><th>DRS</th><th>Sent / accepted</th><th>State</th>
            <th>Shipway status</th><th>What it did</th></tr></thead>
          <tbody>
            @if (loading()) { <tr><td colspan="8" class="muted">Loading…</td></tr> }
            @else if (!rows().content.length) { <tr><td colspan="8" class="muted">Nothing sent to Shipway in these dates.</td></tr> }
            @for (r of rows().content; track r.id) {
              <tr>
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
              </tr>
            }
          </tbody>
        </table>
      </div>

      <footer class="pager">
        <span class="text-caption">{{ rows().totalElements }} shipment(s)</span>
        <div>
          <app-button variant="stroked" [disabled]="rows().page === 0 || loading()" (pressed)="go(rows().page - 1)">Previous</app-button>
          <span class="text-caption">Page {{ rows().page + 1 }} of {{ rows().totalPages || 1 }}</span>
          <app-button variant="stroked" [disabled]="!rows().hasNext || loading()" (pressed)="go(rows().page + 1)">Next</app-button>
        </div>
      </footer>
    </div>
  `,
  styles: [`
    .filters { display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap; margin:6px 0 12px; }
    .filters label { display:flex; flex-direction:column; gap:4px; font:600 16px var(--font-sans); }
    .filters input[type=date], .filters select { height:38px; border:1px solid var(--surface-border); border-radius:8px; padding:0 10px;
      background:var(--surface-card, #fff); color:var(--content-fg); font:400 17px var(--font-sans); }
    .seg { display:inline-flex; border:1px solid var(--surface-border); border-radius:999px; overflow:hidden; }
    .seg button { border:0; background:transparent; padding:8px 14px; font:500 16px var(--font-sans); color:var(--content-fg); cursor:pointer; }
    .seg button.on { background:var(--primary, #1a56db); color:#fff; }
    .tiles { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin-bottom:12px; }
    .tile { background:var(--surface-card, #fff); border:1px solid var(--surface-border); border-radius:12px; padding:10px 14px;
      display:flex; flex-direction:column; gap:2px; }
    .tile span { font:500 15px var(--font-sans); color:var(--content-muted); }
    .tile b { font:700 24px var(--font-sans); font-variant-numeric:tabular-nums; }
    .tile--err b { color:var(--danger, #b91c1c); }
    .tile--ok b { color:var(--success, #15803d); }
    .tile--flag b { color:var(--warning, #b45309); }
    .wrap { overflow-x:auto; border-radius:12px; }
    .tbl { width:100%; border-collapse:collapse; font:400 17px var(--font-sans); background:var(--surface-card, #fff); min-width:1000px; }
    .tbl th { text-align:left; font:600 15px var(--font-sans); text-transform:uppercase; letter-spacing:.04em; color:var(--content-muted); padding:10px 12px; }
    .tbl td { padding:10px 12px; border-top:1px solid var(--surface-border); vertical-align:top; }
    .muted { color:var(--content-muted); text-align:center; padding:24px; }
    .cs { font:600 17px var(--font-sans); font-variant-numeric:tabular-nums; }
    .err { color:var(--danger, #b91c1c); font-size:15px; margin-top:4px; max-width:260px; }
    .pill { display:inline-block; padding:2px 8px; border-radius:999px; font:600 15px var(--font-sans); background:var(--surface-border); }
    .pill--tracking { background:var(--info-bg, #dbeafe); color:var(--info, #1d4ed8); }
    .pill--stopped { background:var(--success-bg, #dcfce7); color:var(--success, #15803d); }
    .pill--error { background:var(--danger-bg, #fee2e2); color:var(--danger, #b91c1c); }
    .pager { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-top:12px; flex-wrap:wrap; }
    .pager div { display:flex; gap:10px; align-items:center; }
  `]
})
export class ShipwayReportPage implements OnInit {
  private readonly svc = inject(ShipwayReportService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  readonly states: ShipwayState[] = ['WAITING', 'TRACKING', 'STOPPED', 'ERROR'];
  readonly q = signal<ShipwayReportQuery>(ShipwayReportPage.lastWeek());
  readonly report = signal<ShipwayReport | null>(null);
  readonly rows = signal<Page<ShipwayReportRow>>({ content: [], page: 0, size: 50, totalElements: 0, totalPages: 0, first: true, last: true, hasNext: false });
  readonly loading = signal(true);

  static lastWeek(): ShipwayReportQuery {
    const now = new Date();
    return { from: indiaDay(new Date(now.getTime() - 6 * 86_400_000)), to: indiaDay(now), page: 0, size: 50 };
  }

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Shipway Report' }]);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.svc.report(this.q()).subscribe({
      next: (r) => { this.report.set(r); this.rows.set(r.rows); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loading.set(false); this.notify.error(e.error?.message ?? 'Could not load the Shipway report.'); }
    });
  }

  set(change: Partial<ShipwayReportQuery>): void { this.q.update((q) => ({ ...q, ...change, page: 0 })); this.load(); }
  go(page: number): void { this.q.update((q) => ({ ...q, page })); this.load(); }

  stateLabel(s: ShipwayState): string { return STATE[s]; }
  outcomeLabel(o: ShipwayOutcome): string { return OUTCOME[o]; }
  stoppedLabel(s: string): string { return STOPPED[s] ?? s; }
}
