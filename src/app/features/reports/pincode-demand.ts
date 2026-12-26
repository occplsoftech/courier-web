import { ChangeDetectionStrategy, Component, Injectable, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl } from '@angular/forms';
import { Observable, Subscription } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { Page } from '@core/models/page.model';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { apiMessage } from '@features/communication/api-error';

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
  export(q: DemandQuery): Observable<Blob> { return this.api.getBlob('/pincode-demand/export', { ...q }); }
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
  imports: [UiAutocomplete, UiButton, UiSearch, DatePipe],
  template: `
    <div class="filters">
      <label>Month
        <select data-month (change)="set({ month: $any($event.target).value })">
          @for (m of months; track m) { <option [value]="m" [selected]="m === q().month">{{ m + '-01' | date: 'MMMM y' }}</option> }
        </select></label>
      <div class="seg" role="tablist" aria-label="Decision">
        @for (t of tabs; track t.label) {
          <button type="button" role="tab" [attr.aria-selected]="q().show === t.show" [class.on]="q().show === t.show" (click)="set({ show: t.show })">
            {{ t.label }} ({{ t.show ? (report()?.counts?.[t.show] ?? 0) : (report()?.pincodes ?? 0) }})</button>
        }
      </div>
      <app-search placeholder="PIN code, taluka or district…" (changed)="set({ search: $event || undefined })" />
      <app-button variant="stroked" icon="download" [disabled]="exporting()" (pressed)="download()">{{ exporting() ? 'Preparing…' : 'Download Excel' }}</app-button>
    </div>
    <p class="text-caption">One request is one customer or person asking for a PIN code on one day, however many times they check the price.</p>

    <div class="wrap">
      <table class="tbl">
        <thead><tr><th>#</th><th>PIN code</th><th class="num">Requests</th><th class="num">Customers</th><th>Now</th><th>Who could deliver</th><th>Decision</th></tr></thead>
        <tbody>
          @if (failed(); as why) { <tr><td colspan="7" class="muted" role="alert">{{ why }}</td></tr> }
          @else if (loading() && !rows().length) { <tr><td colspan="7" class="muted">Loading…</td></tr> }
          @else if (!rows().length) { <tr><td colspan="7" class="muted">{{ report()?.pincodes ? 'No PIN codes here.' : 'Nobody asked for a PIN code we do not serve in this month.' }}</td></tr> }
          @for (r of rows(); track r.pincode) {
            <tr [attr.data-pin]="r.pincode">
              <td>{{ r.rank }}</td>
              <td><span class="cs">{{ r.pincode }}</span><div class="text-caption">{{ where(r) }}</div></td>
              <td class="num"><b>{{ r.requests }}</b><div class="text-caption">{{ r.lastMonth }} the month before</div>
                <div class="text-caption">{{ sources(r) }}</div>
                @if (isAdmin()) { <button type="button" class="link" (click)="toggleWho(r)">{{ who() === r.pincode ? 'Hide' : 'Who asked' }}</button> }</td>
              <td class="num">{{ r.customers }}</td>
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
              <td class="act">
                @if (r.plan; as p) {
                  @switch (p.status) {
                    @case ('PLANNED') { <b>On from {{ p.startsOn | date: 'd MMM y' }}</b><div class="text-caption">{{ p.branchName }}</div> }
                    @case ('WATCH') { <b>Watching</b> }
                    @case ('DONE') { <b>Switched on {{ p.startsOn | date: 'd MMM y' }}</b><div class="text-caption">{{ p.branchName }}</div> }
                    @case ('FAILED') { <b class="err">Could not switch on</b><div class="text-caption">{{ p.note }}</div> }
                  }
                }
                @if (isAdmin()) {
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
                }
              </td>
            </tr>
            @if (who() === r.pincode) {
              <tr><td></td><td colspan="6">
                @if (asked(); as list) {
                  <ul class="who">
                    @for (a of list; track $index) {
                      <li>{{ a.askedOn | date: 'd MMM' }} · {{ source[a.source] }} · <b>{{ a.customer || a.user || (a.source === 'WEBSITE' ? 'Visitor' : 'Unknown') }}</b>{{ a.customer && a.user && a.source === 'STAFF' ? ', booked by ' + a.user : '' }}{{ a.branch ? ', ' + a.branch : '' }}{{ a.products ? ' · ' + a.products : '' }}</li>
                    }
                  </ul>
                  @if (list.length === 200) { <p class="text-caption">Only the latest 200 are shown.</p> }
                } @else { <span class="text-caption">Loading…</span> }
              </td></tr>
            }
          }
        </tbody>
      </table>
    </div>

    @if (report()?.rows; as p) {
      <footer class="pager">
        <span class="text-caption">{{ report()?.pincodes }} PIN codes and {{ report()?.requests }} requests in the month</span>
        <div>
          <app-button variant="stroked" [disabled]="p.page === 0 || loading()" (pressed)="go(p.page - 1)">Previous</app-button>
          <span class="text-caption">Page {{ p.page + 1 }} of {{ p.totalPages || 1 }}</span>
          <app-button variant="stroked" [disabled]="p.page + 1 >= p.totalPages || loading()" (pressed)="go(p.page + 1)">Next</app-button>
        </div>
      </footer>
    }
  `,
  styles: [`
    .filters { display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap; margin:6px 0 8px; }
    .filters label { display:flex; flex-direction:column; gap:4px; font:600 16px var(--font-sans); }
    select { height:38px; border:1px solid var(--surface-border); border-radius:8px; padding:0 10px; background:var(--surface-card, #fff); color:var(--content-fg); font:400 17px var(--font-sans); }
    .seg { display:inline-flex; flex-wrap:wrap; border:1px solid var(--surface-border); border-radius:20px; overflow:hidden; }
    .seg button { border:0; background:transparent; padding:8px 14px; font:500 16px var(--font-sans); color:var(--content-fg); cursor:pointer; }
    .seg button.on { background:var(--brand-700); color:#fff; }
    .wrap { overflow-x:auto; border-radius:12px; margin-top:10px; }
    .tbl { width:100%; border-collapse:collapse; font:400 17px var(--font-sans); background:var(--surface-card, #fff); min-width:1000px; }
    .tbl th { text-align:left; font:600 15px var(--font-sans); text-transform:uppercase; letter-spacing:.04em; color:var(--content-muted); padding:10px 12px; }
    .tbl td { padding:10px 12px; border-top:1px solid var(--surface-border); vertical-align:top; }
    .tbl .num { text-align:right; } .tbl td.num:nth-child(3) { min-width:170px; }
    .muted { color:var(--content-muted); text-align:center; padding:24px; }
    .cs { font:600 17px var(--font-sans); font-variant-numeric:tabular-nums; }
    .pill { display:inline-block; padding:2px 8px; border-radius:999px; font:600 15px var(--font-sans); white-space:nowrap; }
    .pill.ok { background:var(--success-bg, #dcfce7); color:var(--success, #15803d); }
    .pill.off { background:var(--danger-bg, #fee2e2); color:var(--danger, #b91c1c); }
    .err { color:var(--danger, #b91c1c); }
    .act { min-width:230px; }
    .btns { display:flex; gap:8px; flex-wrap:wrap; margin-top:6px; }
    .choose { max-width:320px; margin-top:6px; }
    .link { border:0; background:none; padding:4px 0; color:var(--brand-700); font:600 15px var(--font-sans); cursor:pointer; text-decoration:underline; }
    .who { margin:0; padding-left:18px; max-height:260px; overflow-y:auto; font:400 16px var(--font-sans); }
    .pager { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-top:12px; flex-wrap:wrap; }
    .pager div { display:flex; gap:10px; align-items:center; }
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

  readonly q = signal<DemandQuery>({ month: this.months[0], show: 'OPEN', page: 0, size: 25 });
  readonly report = signal<DemandReport | null>(null);
  readonly rows = computed(() => this.report()?.rows.content ?? []);
  readonly loading = signal(false);
  readonly failed = signal<string | null>(null);
  readonly exporting = signal(false);
  readonly busy = signal(false);
  /** The PIN code whose branch is being chosen, and the one whose askers are open. */
  readonly choosing = signal<string | null>(null);
  readonly who = signal<string | null>(null);
  readonly asked = signal<DemandRequest[] | null>(null);
  readonly branches = signal<{ value: string; label: string }[]>([]);
  readonly isAdmin = computed(() => this.perms.hasRole(AppRole.COMPANY_ADMIN) || this.perms.hasRole(AppRole.SUPER_ADMIN));
  private loadSub?: Subscription;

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
    this.loading.set(true);
    this.loadSub?.unsubscribe();
    this.loadSub = this.svc.report(this.q()).subscribe({
      next: (r) => {
        // The last row of a page was decided and left this tab.
        if (!r.rows.content.length && r.rows.page > 0) { this.go(Math.max(0, r.rows.totalPages - 1)); return; }
        this.report.set(r); this.failed.set(null); this.loading.set(false);
      },
      error: (e) => { this.report.set(null); this.failed.set(apiMessage(e, 'Could not load the report.')); this.loading.set(false); }
    });
  }

  set(change: Partial<DemandQuery>): void { this.q.update((q) => ({ ...q, ...change })); this.go(0); }

  go(page: number): void {
    this.choosing.set(null);
    this.who.set(null);
    this.q.update((q) => ({ ...q, page }));
    this.load();
  }

  where(r: DemandRow): string { return [r.area, r.taluka, r.district, r.state].filter((v, i, all) => v && all.indexOf(v) === i).join(', '); }

  sources(r: DemandRow): string {
    return ([[r.staff, 'counter'], [r.portal, 'portal'], [r.website, 'website'], [r.api, 'API']] as [number, string][])
      .filter(([n]) => n).map(([n, name]) => `${n} ${name}`).join(', ');
  }

  toggleWho(r: DemandRow): void {
    if (this.who() === r.pincode) { this.who.set(null); return; }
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

  download(): void {
    this.exporting.set(true);
    const { page: _p, size: _s, ...filter } = this.q();
    this.svc.export(filter).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pincode-demand-${filter.month}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exporting.set(false);
      },
      error: () => { this.exporting.set(false); this.notify.error('Could not prepare the Excel file.'); }
    });
  }
}
