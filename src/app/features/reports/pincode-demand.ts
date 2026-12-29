import { ChangeDetectionStrategy, Component, Injectable, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl } from '@angular/forms';
import { Observable, map, tap } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { Page } from '@core/models/page.model';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { apiMessage } from '@features/communication/api-error';
import { EXPORT_PAGE_SIZE, loadAllPages } from '@shared/utils/all-pages.util';
import { ReportFilters, ReportStat, ReportStats } from './report-filters';
import { ReportColumn, reportGrid } from './report-grid';
import { ReportRows } from './report-rows';
import { ReportTable } from './report-table';

export type DemandShow = 'OPEN' | 'PLANNED' | 'WATCH' | 'SERVED';
export interface DemandPlan {
  status: 'PLANNED' | 'WATCH' | 'DONE' | 'FAILED'; branchId?: string | null; branchName?: string | null; startsOn?: string | null; note?: string | null;
}
export interface DemandRow {
  rank: number; pincode: string; area?: string | null; taluka?: string | null; district?: string | null; state?: string | null;
  requests: number; lastMonth: number; customers: number; staff: number; portal: number; website: number; api: number; lastAsked: string;
  now: 'NOT_ON_FILE' | 'OFF' | 'PART_OFF' | 'SERVED'; missing: string[];
  nearby?: { branchId: string; branchName: string; pincode: string; sameTaluka: boolean; franchise: boolean; hub?: string | null; laneLive: boolean } | null;
  plan?: DemandPlan | null;
}
export interface DemandReport {
  month: string; startsOn: string; pincodes: number; requests: number; counts: Partial<Record<DemandShow, number>>; rows: Page<DemandRow>;
}
export interface DemandRequest {
  askedOn: string; source: 'STAFF' | 'PORTAL' | 'WEBSITE' | 'API'; customer?: string | null; user?: string | null; branch?: string | null; products?: string | null;
}
export interface DemandQuery { month: string; show?: DemandShow; search?: string; page?: number; size?: number; }

@Injectable({ providedIn: 'root' })
export class PincodeDemandService {
  private readonly api = inject(ApiService);
  report(q: DemandQuery): Observable<DemandReport> { return this.api.get<DemandReport>('/pincode-demand', { ...q }); }
  requests(pincode: string, month: string): Observable<DemandRequest[]> {
    return this.api.get<DemandRequest[]>(`/pincode-demand/${pincode}/requests`, { month });
  }
  switchOn(pincode: string, branchId: string): Observable<DemandPlan> {
    return this.api.put<DemandPlan>(`/pincode-demand/${pincode}/switch-on?branchId=${branchId}`, {});
  }
  watch(pincode: string): Observable<DemandPlan> { return this.api.put<DemandPlan>(`/pincode-demand/${pincode}/watch`, {}); }
  clear(pincode: string): Observable<unknown> { return this.api.delete(`/pincode-demand/${pincode}/plan`); }
}

const SOURCE: Record<DemandRequest['source'], string> = { STAFF: 'Counter', PORTAL: 'Customer portal', WEBSITE: 'Website', API: 'API' };
const TABS: { show?: DemandShow; label: string }[] = [
  { show: 'OPEN', label: 'To decide' }, { show: 'PLANNED', label: 'Switching on' }, { show: 'WATCH', label: 'Watching' },
  { show: 'SERVED', label: 'Served now' }, { label: 'All' }
];

const NOW: Record<DemandRow['now'], string> = { SERVED: 'Served now', OFF: 'Switched off', PART_OFF: 'Partly off', NOT_ON_FILE: 'Not in Masters' };
const PLAN: Record<DemandPlan['status'], string> = { PLANNED: 'Switching on', WATCH: 'Watching', DONE: 'Switched on', FAILED: 'Could not switch on' };

const COLUMNS: ReportColumn<DemandRow>[] = [
  { key: 'pincode', header: 'PIN code' }, { key: 'rank', header: 'Rank', type: 'int' },
  { key: 'place', header: 'Place', value: (r) => placeOf(r) }, { key: 'district', header: 'District' },
  { key: 'requests', header: 'Requests', type: 'int', total: true }, { key: 'lastMonth', header: 'Month before', type: 'int', total: true },
  { key: 'customers', header: 'Customers', type: 'int' },
  { key: 'staff', header: 'Counter', type: 'int', total: true }, { key: 'portal', header: 'Portal', type: 'int', total: true },
  { key: 'website', header: 'Website', type: 'int', total: true }, { key: 'api', header: 'API', type: 'int', total: true },
  { key: 'lastAsked', header: 'Last asked', type: 'date' }, { key: 'now', header: 'Now', value: (r) => NOW[r.now] },
  { key: 'nearby', header: 'Who could deliver', value: (r) => r.nearby?.branchName },
  { key: 'plan', header: 'Decision', value: (r) => r.plan ? PLAN[r.plan.status] : '' }
];

function placeOf(r: DemandRow): string { return [r.area, r.taluka, r.district, r.state].filter((v, i, all) => v && all.indexOf(v) === i).join(', '); }

/** This month and the 11 before it, India time, newest first, as 2026-12. */
export function lastMonths(now = new Date()): string[] {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}

/**
 * The monthly view of Reports → Unserviceable Requests: PIN codes asked for in a month that we did not serve, ranked. The office
 * plans one to switch on from the 1st of next month with a branch, or keeps watching it.
 */
@Component({
  selector: 'app-pincode-demand',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiAutocomplete, UiButton, UiDrawer, UiSearch, DatePipe, ReportFilters, ReportStats, ReportTable],
  template: `
    <app-report-filters [dirty]="q().month !== months[0] || q().show !== 'OPEN' || !!q().search || grid.filterCount() > 0" (cleared)="reset()">
      <label class="month">Month
        <select class="clay-inset" data-month (change)="set({ month: $any($event.target).value })">
          @for (m of months; track m) { <option [value]="m" [selected]="m === q().month">{{ m + '-01' | date: 'MMMM y' }}</option> }
        </select></label>
      <div class="seg" role="tablist" aria-label="Decision">
        @for (t of tabs; track t.label) {
          <button type="button" role="tab" [attr.aria-selected]="q().show === t.show" [class.on]="q().show === t.show" (click)="set({ show: t.show })">
            {{ t.label }} ({{ t.show ? (report()?.counts?.[t.show] ?? 0) : (report()?.pincodes ?? 0) }})</button>
        }
      </div>
      @for (n of [resets()]; track n) {
        <app-search placeholder="PIN code, taluka or district…" (changed)="set({ search: $event || undefined })" />
      }
      <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
    </app-report-filters>

    <app-report-stats [stats]="stats()" [loading]="data.loading()" />
    <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()" label="PIN codes asked for" noun="PIN code(s)"
                      caption="One request is one customer or person asking for a PIN code on one day, however many times they check the price."
                      emptyTitle="No PIN codes here" [emptyHint]="report()?.pincodes ? 'None of the PIN codes asked for in this month is in this list.' : 'Nobody asked for a PIN code we do not serve in this month.'">
      <ng-template #row let-r>
        <td class="cs">{{ r.pincode }}</td>
        <td class="num">{{ r.rank }}</td>
        <td class="wrap">{{ where(r) || '—' }}</td>
        <td>{{ r.district || '—' }}</td>
        <td class="num"><b>{{ r.requests }}</b>
          @if (isAdmin()) { <div><button type="button" class="link" (click)="openWho(r)">Who asked</button></div> }</td>
        <td class="num">{{ r.lastMonth }}</td>
        <td class="num">{{ r.customers }}</td>
        <td class="num">{{ r.staff }}</td><td class="num">{{ r.portal }}</td><td class="num">{{ r.website }}</td><td class="num">{{ r.api }}</td>
        <td>{{ r.lastAsked | date: 'dd-MM-yyyy' }}</td>
        <td>
          @switch (r.now) {
            @case ('SERVED') { <span class="pill ok">Served now</span> }
            @case ('OFF') { <span class="pill off">Switched off</span> }
            @case ('PART_OFF') { <span class="pill off">Partly off</span><div class="text-caption">Still off: {{ r.missing.join(', ') }}</div> }
            @default { <span class="pill off">Not in Masters</span> }
          }
        </td>
        <td>
          @if (r.nearby; as n) {
            {{ n.branchName }}@if (n.franchise) { (franchise) }
            <div class="text-caption">delivers {{ n.pincode }}, same {{ n.sameTaluka ? 'taluka' : 'district' }}</div>
            <div class="text-caption" data-lane>{{ n.hub ? (n.laneLive ? 'Co-loader lane into ' + n.hub + ' is live' : 'No live co-loader lane into ' + n.hub) : 'No hub set for this branch' }}</div>
          } @else if (r.now === 'OFF') { <span class="text-caption">No branch delivers in this district</span> }
        </td>
        <td>
          @if (r.plan; as p) {
            @switch (p.status) {
              @case ('PLANNED') { <b>On from {{ p.startsOn | date: 'd MMM y' }}</b><div class="text-caption">{{ p.branchName }}</div> }
              @case ('WATCH') { <b>Watching</b> }
              @case ('DONE') { <b>Switched on {{ p.startsOn | date: 'd MMM y' }}</b><div class="text-caption">{{ p.branchName }}</div> }
              @case ('FAILED') { <b class="err">Could not switch on</b><div class="text-caption">{{ p.note }}</div> }
            }
          }
        </td>
        @if (isAdmin()) {
          <td class="act">
            @if (r.now === 'NOT_ON_FILE') { <div class="text-caption">To serve it, add it in Masters → Pincode</div> }
            @if (r.now === 'PART_OFF') { <div class="text-caption">Switch the rest on in Masters → Pincode</div> }
            @if (choosing() === r.pincode) {
              <div class="choose">
                <app-autocomplete [control]="branch" label="Branch that will deliver" [options]="branches()" placeholder="Search branch…" />
                <p class="text-caption">Starts {{ report()?.startsOn | date: 'd MMM y' }}. The branch is told now and again on that day.</p>
                <div class="btns">
                <app-button [disabled]="busy()" (pressed)="switchOn(r)">{{ busy() ? 'Saving…' : 'Plan it' }}</app-button>
                <app-button variant="stroked" [disabled]="busy()" (pressed)="choosing.set(null)">Cancel</app-button>
                </div>
              </div>
            } @else {
              <div class="btns">
                @if (r.now === 'OFF') { <app-button variant="stroked" [disabled]="busy()" (pressed)="choose(r)">{{ r.plan?.status === 'PLANNED' ? 'Change branch' : 'Switch on' }}</app-button> }
                @if (r.now !== 'SERVED' && r.plan?.status !== 'PLANNED' && r.plan?.status !== 'WATCH') { <app-button variant="stroked" [disabled]="busy()" (pressed)="watch(r)">Watch</app-button> }
                @if (r.plan?.status === 'PLANNED' || r.plan?.status === 'WATCH') { <app-button variant="stroked" [disabled]="busy()" (pressed)="clear(r)">{{ r.plan?.status === 'PLANNED' ? 'Remove plan' : 'Stop watching' }}</app-button> }
              </div>
            }
          </td>
        }
      </ng-template>
    </app-report-table>

    <app-drawer [open]="!!who()" [title]="'Who asked for ' + (who() ?? '')" [width]="560" (closed)="who.set(null)">
      @if (asked(); as list) {
        <ul class="who">
          @for (a of list; track $index) {
            <li>{{ a.askedOn | date: 'd MMM' }} · {{ source[a.source] }} · <b>{{ a.customer || a.user || (a.source === 'WEBSITE' ? 'Visitor' : 'Unknown') }}</b>{{ a.customer && a.user && a.source === 'STAFF' ? ', booked by ' + a.user : '' }}{{ a.branch ? ', ' + a.branch : '' }}{{ a.products ? ' · ' + a.products : '' }}</li>
          }
        </ul>
        @if (list.length === 200) { <p class="text-caption">Only the latest 200 are shown.</p> }
      } @else { <span class="text-caption">Loading…</span> }
    </app-drawer>
  `,
  styles: [`
    :host { display:flex; flex-direction:column; gap:14px; min-width:0; }
    .month { display:flex; flex-direction:column; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .month select { height:44px; border:0; padding:0 12px; color:var(--content-fg); font:500 15px var(--font-sans); }
    .seg { display:inline-flex; flex-wrap:wrap; border:1px solid var(--surface-border); border-radius:20px; overflow:hidden; }
    .seg button { border:0; background:transparent; padding:8px 14px; font:500 16px var(--font-sans); color:var(--content-fg); cursor:pointer; }
    .seg button.on { background:var(--brand-700); color:#fff; }
    .num { text-align:right; font-variant-numeric:tabular-nums; }
    .wrap { white-space:normal; min-width:220px; }
    .cs { font:600 15px var(--font-sans); font-variant-numeric:tabular-nums; }
    .pill { display:inline-block; padding:2px 8px; border-radius:999px; font:600 15px var(--font-sans); white-space:nowrap; }
    .pill.ok { background:var(--success-bg, #dcfce7); color:var(--success, #15803d); }
    .pill.off { background:var(--danger-bg, #fee2e2); color:var(--danger, #b91c1c); }
    .err { color:var(--danger, #b91c1c); }
    .act { min-width:260px; max-width:none; white-space:normal; overflow:visible; }
    .btns { display:flex; gap:8px; flex-wrap:wrap; margin-top:6px; }
    .choose { max-width:320px; margin-top:6px; }
    .link { border:0; background:none; padding:4px 0; color:var(--brand-700); font:600 15px var(--font-sans); cursor:pointer; text-decoration:underline; }
    .who { margin:0; padding-left:18px; font:400 16px var(--font-sans); }
  `]
})
export class PincodeDemand implements OnInit {
  private readonly svc = inject(PincodeDemandService);
  private readonly notify = inject(NotificationService);
  private readonly dialogs = inject(DialogService);
  private readonly perms = inject(PermissionService);
  private readonly masters = inject(MasterDataService);
  protected readonly tabs = TABS;
  protected readonly source = SOURCE;
  protected readonly months = lastMonths();
  protected readonly branch = new FormControl<string | null>(null);

  readonly q = signal<DemandQuery>({ month: this.months[0], show: 'OPEN' });
  readonly report = signal<DemandReport | null>(null);
  protected readonly data = new ReportRows<DemandRow>();
  /** Most asked first, as the server ranks them, until a heading is clicked. */
  protected readonly grid = reportGrid(() => this.isAdmin() ? [...COLUMNS, { key: 'actions', header: '', actions: true }] : COLUMNS,
    () => this.data.rows(), { footer: true });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'place', label: 'PIN codes', value: String(this.grid.shown().length) },
    { icon: 'help_outline', label: 'Requests', value: String(this.grid.sum('requests')) },
    { icon: 'history', label: 'Month before', value: String(this.grid.sum('lastMonth')) }
  ]);
  /** Draws the search box anew when the filters are reset. */
  protected readonly resets = signal(0);
  readonly busy = signal(false);
  /** The PIN code whose branch is being chosen, and the one whose askers are open. */
  readonly choosing = signal<string | null>(null);
  readonly who = signal<string | null>(null);
  readonly asked = signal<DemandRequest[] | null>(null);
  readonly branches = signal<{ value: string; label: string }[]>([]);
  readonly isAdmin = computed(() => this.perms.hasRole(AppRole.COMPANY_ADMIN) || this.perms.hasRole(AppRole.SUPER_ADMIN));

  ngOnInit(): void {
    if (this.isAdmin()) {
      this.masters.branchDirectory().subscribe({
        next: (list) => this.branches.set((list ?? []).map((b) => ({ value: b.id, label: `${b.branchName} (${b.branchCode})` }))),
        error: () => undefined
      });
    }
    this.load();
  }

  private load(): void {
    const q = this.q();
    this.choosing.set(null);
    this.data.load(loadAllPages((page) => this.svc.report({ ...q, page, size: EXPORT_PAGE_SIZE }).pipe(
      tap((r) => { if (!page) this.report.set(r); }), map((r) => r.rows)), (r) => r.pincode));
  }

  set(change: Partial<DemandQuery>): void { this.q.update((q) => ({ ...q, ...change })); this.load(); }

  protected reset(): void {
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
    this.q.set({ month: this.months[0], show: 'OPEN' });
    this.load();
  }

  protected where(r: DemandRow): string { return placeOf(r); }

  openWho(r: DemandRow): void {
    this.who.set(r.pincode);
    this.asked.set(null);
    this.svc.requests(r.pincode, this.q().month).subscribe({
      next: (list) => { if (this.who() === r.pincode) this.asked.set(list); },
      error: (e) => { this.who.set(null); this.notify.error(apiMessage(e, 'Could not load who asked.')); }
    });
  }

  choose(r: DemandRow): void {
    this.branch.setValue(r.plan?.status === 'PLANNED' ? r.plan.branchId ?? null : r.nearby?.branchId ?? null);
    this.choosing.set(r.pincode);
  }

  switchOn(r: DemandRow): void {
    if (!this.branch.value) { this.notify.error('Choose the branch that will deliver.'); return; }
    this.act(this.svc.switchOn(r.pincode, this.branch.value), `${r.pincode} will be switched on. The branch has been told.`);
  }

  watch(r: DemandRow): void { this.act(this.svc.watch(r.pincode), `Watching ${r.pincode}.`); }

  clear(r: DemandRow): void {
    if (r.plan?.status !== 'PLANNED') { this.act(this.svc.clear(r.pincode), `No longer watching ${r.pincode}.`); return; }
    this.dialogs.confirm({
      title: `Remove the plan for ${r.pincode}?`, confirmLabel: 'Remove plan',
      message: `It will not be switched on, and ${r.plan.branchName ?? 'the branch'} will be told.`
    }).subscribe((ok) => { if (ok) this.act(this.svc.clear(r.pincode), `Plan for ${r.pincode} removed.`); });
  }

  private act(call: Observable<unknown>, done: string): void {
    this.busy.set(true);
    call.subscribe({
      next: () => { this.busy.set(false); this.choosing.set(null); this.notify.success(done); this.load(); },
      error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not save.')); }
    });
  }

  exportCsv(): void {
    this.notify.info(`Exported ${this.grid.export(`pincode-demand-${this.q().month}`)} PIN code(s).`);
  }
}
