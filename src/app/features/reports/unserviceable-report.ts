import { ChangeDetectionStrategy, Component, Injectable, OnInit, computed, inject, signal } from '@angular/core';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { Page } from '@core/models/page.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { MasterDataService } from '@features/masters/master-data.service';
import { PincodeDemand } from './pincode-demand';
import { ReportFilters, ReportStat, ReportStats } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

export interface UnserviceableRow {
  id: string; pincode: string; areaId: string | null; areaName: string | null; cityName: string | null;
  reason: 'PINCODE_OFF' | 'AREA_OFF' | 'NOT_ON_FILE'; staffCount: number; portalCount: number; total: number;
  firstRequestedAt: string; lastRequestedAt: string; lastBranchId: string | null; turnedOnAt: string | null;
  serviceableNow: boolean; canTurnOn: boolean;
}
export interface UnserviceableQuery { open?: boolean; search?: string; since?: string; page?: number; size?: number; }

@Injectable({ providedIn: 'root' })
export class UnserviceableService {
  private readonly api = inject(ApiService);
  list(q: UnserviceableQuery): Observable<Page<UnserviceableRow>> {
    return this.api.get<Page<UnserviceableRow>>('/serviceability/unserviceable', q as Record<string, unknown>);
  }
  turnOn(id: string): Observable<UnserviceableRow> { return this.api.post<UnserviceableRow>(`/serviceability/unserviceable/${id}/turn-on`, {}); }
}

const REASON: Record<UnserviceableRow['reason'], string> = {
  PINCODE_OFF: 'Pincode switched off', AREA_OFF: 'Area switched off', NOT_ON_FILE: 'Not in Masters'
};

/**
 * Reports → Unserviceable Requests. By month: {@link PincodeDemand}. All time: every destination pincode and area a booking asked for that OCCPL does not serve, most asked
 * first, counted from staff booking and from the customer portal. A company admin switches an area (and its pincode) on from here.
 */
@Component({
  selector: 'app-unserviceable-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiSearch, DatePipe, PincodeDemand, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Unserviceable Requests</h1>
          <p class="text-caption">Destinations a booking asked for that OCCPL does not serve yet, most asked first. Switch an area on when you start serving it.</p></div>
        <div class="seg" role="tablist" aria-label="View">
          <button type="button" role="tab" data-view="month" [attr.aria-selected]="view() === 'month'" [class.on]="view() === 'month'" (click)="show('month')">By month</button>
          <button type="button" role="tab" data-view="all" [attr.aria-selected]="view() === 'all'" [class.on]="view() === 'all'" (click)="show('all')">All time</button>
        </div>
      </header>

      @if (view() === 'month') { <app-pincode-demand /> } @else {
      <app-report-filters [dirty]="q().open !== true || !!q().since || !!q().search || grid.filterCount() > 0" (cleared)="reset()">
        <div class="seg" role="tablist" aria-label="Status">
          <button type="button" role="tab" [class.on]="q().open === true" (click)="set({ open: true })">Still unavailable</button>
          <button type="button" role="tab" [class.on]="q().open === false" (click)="set({ open: false })">Switched on</button>
          <button type="button" role="tab" [class.on]="q().open === undefined" (click)="set({ open: undefined })">All</button>
        </div>
        <label class="since">Asked since <input class="clay-inset" type="date" [value]="q().since ?? ''" (change)="set({ since: $any($event.target).value || undefined })" /></label>
        @for (n of [resets()]; track n) {
          <app-search placeholder="Pincode, area or city…" (changed)="set({ search: $event || undefined })" />
        }
        <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Unserviceable Requests" noun="pincode / area(s)"
                        emptyTitle="No unserviceable requests here" emptyHint="Nothing matches these filters.">
        <ng-template #row let-r>
                <td class="cs">{{ r.pincode }}</td>
                <td>{{ r.areaName || 'Whole pincode' }}@if (r.cityName) { <div class="text-caption">{{ r.cityName }}</div> }</td>
                <td class="num"><b>{{ r.total }}</b>
                  <div class="text-caption">@if (r.staffCount) { {{ r.staffCount }} staff }@if (r.staffCount && r.portalCount) { · }@if (r.portalCount) { {{ r.portalCount }} portal }</div></td>
                <td>{{ r.firstRequestedAt | date: 'd MMM y' }}<div class="text-caption">last {{ r.lastRequestedAt | date: 'd MMM, h:mm a' }}</div></td>
                <td>{{ branch(r.lastBranchId) }}</td>
                <td>{{ reason(r.reason) }}</td>
                <td>@if (r.serviceableNow) { <span class="pill ok">Serviceable now</span> } @else { <span class="pill off">Still unavailable</span> }
                  @if (r.turnedOnAt) { <div class="text-caption">switched on {{ r.turnedOnAt | date: 'd MMM' }}</div> }</td>
                <td class="act">
                  @if (r.canTurnOn) {
                    <app-button variant="stroked" icon="toggle_on" [disabled]="busy() === r.id" (pressed)="turnOn(r)">{{ busy() === r.id ? 'Switching on…' : 'Turn on' }}</app-button>
                  } @else if (!r.serviceableNow && r.reason === 'NOT_ON_FILE' && isAdmin()) {
                    <span class="text-caption">Add it in Masters → Pincode</span>
                  }
                </td>
        </ng-template>
      </app-report-table>
      }
    </div>
  `,
  styles: [`
    .since { display:flex; flex-direction:column; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .since input { height:44px; padding:0 12px; border:0; font:500 15px var(--font-sans); color:var(--content-fg); }
    .page__head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; }
    .seg { display:inline-flex; border:1px solid var(--surface-border); border-radius:999px; overflow:hidden; }
    .seg button { border:0; background:transparent; padding:8px 14px; font:500 16px var(--font-sans); color:var(--content-fg); cursor:pointer; }
    .seg button.on { background:var(--brand-700); color:#fff; }
    .num { text-align:right; white-space:nowrap; }
    .cs { font:600 17px var(--font-sans); font-variant-numeric:tabular-nums; }
    .pill { display:inline-block; padding:2px 8px; border-radius:999px; font:600 15px var(--font-sans); }
    .pill.ok { background:var(--success-bg, #dcfce7); color:var(--success, #15803d); }
    .pill.off { background:var(--danger-bg, #fee2e2); color:var(--danger, #b91c1c); }
    .act { text-align:right; white-space:nowrap; }
  `]
})
export class UnserviceableReportPage implements OnInit {
  private readonly svc = inject(UnserviceableService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly masters = inject(MasterDataService);

  readonly view = signal<'month' | 'all'>('month');
  readonly q = signal<UnserviceableQuery>({ open: true });
  /** Goes up with every Reset, which empties the search box. */
  protected readonly resets = signal(0);
  readonly data = new ReportRows<UnserviceableRow>();
  readonly busy = signal<string | null>(null);
  readonly branches = signal<Map<string, string>>(new Map());
  readonly isAdmin = computed(() => this.perms.hasRole(AppRole.COMPANY_ADMIN) || this.perms.hasRole(AppRole.SUPER_ADMIN));

  protected readonly columns: ReportColumn<UnserviceableRow>[] = [
    { key: 'pincode', header: 'Pincode' },
    { key: 'areaName', header: 'Area', value: (r) => [r.areaName || 'Whole pincode', r.cityName].filter(Boolean).join(', ') },
    { key: 'total', header: 'Times asked', type: 'int', total: true },
    { key: 'staffCount', header: 'Asked by staff', type: 'int', total: true, exportOnly: true },
    { key: 'portalCount', header: 'Asked on portal', type: 'int', total: true, exportOnly: true },
    { key: 'firstRequestedAt', header: 'First asked', type: 'datetime', exportOnly: true },
    { key: 'lastRequestedAt', header: 'First / last asked', type: 'datetime' },
    { key: 'lastBranchId', header: 'Last branch', value: (r) => this.branch(r.lastBranchId) },
    { key: 'reason', header: 'Why', value: (r) => this.reason(r.reason) },
    { key: 'serviceableNow', header: 'Status', value: (r) => r.serviceableNow ? 'Serviceable now' : 'Still unavailable' },
    { key: 'turnedOnAt', header: 'Switched on', type: 'datetime', exportOnly: true },
    { key: 'turnOn', header: '', actions: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows());
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'location_off', label: 'Pincodes / areas', value: String(this.grid.shown().length) },
    { icon: 'help', label: 'Times asked', value: String(this.grid.sum('total')) },
    { icon: 'storefront', label: 'Asked by staff', value: String(this.grid.sum('staffCount')) },
    { icon: 'language', label: 'Asked on portal', value: String(this.grid.sum('portalCount')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Unserviceable Requests' }]);
    this.masters.branchDirectory().subscribe({
      next: (list) => this.branches.set(new Map((list ?? []).map((b) => [b.id, `${b.branchName} (${b.branchCode})`]))),
      error: () => undefined
    });
  }

  show(view: 'month' | 'all'): void {
    if (this.view() === view) return;
    this.view.set(view);
    if (view === 'all') this.load();
  }

  private load(): void {
    const filter = this.q();
    this.data.load(loadAllRows((p) => this.svc.list({ ...filter, page: p.page, size: p.size }), {}, 'id'));
  }

  set(change: Partial<UnserviceableQuery>): void { this.q.update((q) => ({ ...q, ...change })); this.load(); }

  reset(): void {
    this.q.set({ open: true });
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
    this.load();
  }

  turnOn(r: UnserviceableRow): void {
    this.busy.set(r.id);
    this.svc.turnOn(r.id).subscribe({
      next: (u) => {
        this.busy.set(null);
        this.data.rows.update((rows) => rows.map((x) => (x.id === u.id ? u : x)));
        this.notify.success(`${u.areaName ? u.areaName + ', ' : ''}${u.pincode} is serviceable now.`);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(null); this.notify.error(e.error?.message ?? 'Could not switch it on.'); }
    });
  }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('unserviceable-requests')} row(s).`); }

  reason(r: UnserviceableRow['reason']): string { return REASON[r]; }
  branch(id: string | null): string { return id ? (this.branches().get(id) ?? '—') : '—'; }
}
