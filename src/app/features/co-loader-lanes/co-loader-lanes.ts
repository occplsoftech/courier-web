import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { apiMessage } from '@features/communication/api-error';
import { CoLoaderService } from '@features/manifest/co-loader.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import {
  CoLoaderLaneService, Lane, LaneOption, LaneStatus, LaneTerms, LaneTrip, LaneType, RateBasis, SaveLane, WEEK, Weekday
} from './co-loader-lane.service';

export const LANE_TYPES: Record<LaneType, string> = { AIRPORT: 'Airport', METRO: 'Metro feeder', INDUSTRIAL: 'Industrial' };
const STATUS: Record<LaneStatus, string> = { TRIAL: 'On trial', LIVE: 'Live', PAUSED: 'Paused' };

/** One co-loader's terms while they are being typed; no co-loader means the place is empty. */
export interface TermsForm {
  coLoaderId: string; rateBasis: RateBasis; rate: number | null; minKg: number | null; transitDays: number | null; departsAt: string;
  days: Record<string, boolean>; liability: string;
}
export interface LaneForm {
  id: string | null; fromHubId: string; toHubId: string; laneType: LaneType; trialFrom: string; notes: string; primary: TermsForm; backup: TermsForm;
}

export function termsForm(o?: LaneOption | null): TermsForm {
  return {
    coLoaderId: o?.coLoaderId ?? '', rateBasis: o?.rateBasis ?? 'PER_KG', rate: o?.rate ?? null, minKg: o?.minKg ?? null,
    transitDays: o?.transitDays ?? 1, departsAt: o?.departsAt ?? '21:00',
    days: Object.fromEntries(WEEK.map((d) => [d, !o?.departureDays.length || o.departureDays.includes(d)])), liability: o?.liability ?? ''
  };
}

/** What to send for one place, null when it is empty, or the reason it cannot be sent. */
export function termsBody(f: TermsForm, who: string): LaneTerms | null | string {
  if (!f.coLoaderId) return null;
  if (!f.rate || f.rate <= 0) return `Enter the rate of the ${who} co-loader.`;
  if (f.transitDays == null || f.transitDays < 0) return `Enter the transit days of the ${who} co-loader.`;
  if (!f.departsAt) return `Enter the departure time of the ${who} co-loader.`;
  const days = WEEK.filter((d) => f.days[d]);
  if (!days.length) return `Tick at least one departure day of the ${who} co-loader.`;
  return {
    coLoaderId: f.coLoaderId, rateBasis: f.rateBasis, rate: f.rate, minKg: f.minKg, transitDays: f.transitDays,
    departsAt: f.departsAt.slice(0, 5), departureDays: days.length === 7 ? [] : days, liability: f.liability.trim() || null
  };
}

/** Masters → Co-Loader Lanes: who carries from one hub to another, on what terms, whether the lane is proven, and how each does. */
@Component({
  selector: 'app-co-loader-lanes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet, FormsModule, RouterLink, UiButton],
  template: `
    <header class="head">
      <div><h1 class="text-h1">Co-Loader Lanes</h1>
        <p class="text-caption">Hub to hub routes run by co-loaders. A lane goes live with a primary and a backup co-loader and five trial trips received.</p></div>
      <div class="tools">
        <label class="inline">Scorecard
          <select data-days [ngModel]="days()" (ngModelChange)="days.set($event); load()">
            <option [ngValue]="30">Last 30 days</option><option [ngValue]="90">Last 90 days</option><option [ngValue]="365">Last year</option>
          </select></label>
        @if (isAdmin()) { <app-button icon="add" (pressed)="edit(null)">Add lane</app-button> }
      </div>
    </header>

    @if (form(); as f) {
      <section class="card" id="lane-form" aria-label="Lane">
        <h2 class="h2">{{ f.id ? title(f.id) : 'New lane' }}</h2>
        <div class="grid">
          @if (!f.id) {
            <label>From hub *<select data-from [(ngModel)]="f.fromHubId"><option value="">Select</option>
              @for (h of hubs(); track h.value) { <option [value]="h.value">{{ h.label }}</option> }</select></label>
            <label>To hub *<select data-to [(ngModel)]="f.toHubId"><option value="">Select</option>
              @for (h of hubs(); track h.value) { <option [value]="h.value">{{ h.label }}</option> }</select></label>
          }
          <label>Lane type<select [(ngModel)]="f.laneType">@for (t of types; track t[0]) { <option [value]="t[0]">{{ t[1] }}</option> }</select></label>
          <label>Count trial trips from<input type="date" [max]="today" [(ngModel)]="f.trialFrom" /></label>
        </div>
        @if (!f.id && !hubs().length) { <p class="text-caption">No hubs yet. Add a branch of type Hub first.</p> }
        <div class="two">
          <ng-container *ngTemplateOutlet="terms; context: { $implicit: f.primary, name: 'Primary' }" />
          <ng-container *ngTemplateOutlet="terms; context: { $implicit: f.backup, name: 'Backup' }" />
        </div>
        <label class="wide">Notes<textarea rows="2" maxlength="500" [(ngModel)]="f.notes" placeholder="Flight cut-off, contact at the hub…"></textarea></label>
        <p class="text-caption">Payment is worked out from the co-loader's rate card in Vendor Billing. The rate here is what was agreed for this lane.</p>
        <div class="btns">
          <app-button [disabled]="busy()" (pressed)="save()">{{ busy() ? 'Saving…' : 'Save lane' }}</app-button>
          <app-button variant="stroked" [disabled]="busy()" (pressed)="form.set(null)">Cancel</app-button>
        </div>
      </section>
    }

    <ng-template #terms let-t let-name="name">
      <fieldset [attr.data-slot]="name">
        <legend>{{ name }} co-loader</legend>
        <label class="wide">Co-loader<select data-co-loader [(ngModel)]="t.coLoaderId"><option value="">None</option>
          @for (c of coLoaders(); track c.id) { <option [value]="c.id">{{ c.name }}{{ c.active ? '' : ' (switched off)' }}</option> }</select></label>
        @if (t.coLoaderId) {
          <div class="grid">
            <label>Rate (₹) *<input type="number" min="0" step="0.01" data-rate [(ngModel)]="t.rate" /></label>
            <label>Charged<select [(ngModel)]="t.rateBasis"><option value="PER_KG">Per kg</option><option value="PER_TRIP">Per trip</option></select></label>
            <label>Minimum load (kg)<input type="number" min="0" step="0.01" [(ngModel)]="t.minKg" /></label>
            <label>Transit days *<input type="number" min="0" max="30" step="1" [(ngModel)]="t.transitDays" /></label>
            <label>Departs at *<input type="time" [(ngModel)]="t.departsAt" /></label>
          </div>
          <div class="days" role="group" [attr.aria-label]="name + ' departure days'">
            @for (d of week; track d) { <label class="day"><input type="checkbox" [(ngModel)]="t.days[d]" /> {{ short(d) }}</label> }
          </div>
          <label class="wide">Liability for loss or damage<input maxlength="300" [(ngModel)]="t.liability" placeholder="e.g. Full declared value" /></label>
        }
      </fieldset>
    </ng-template>

    @if (failed(); as why) { <p class="card err" role="alert">{{ why }}</p> }
    @else if (!lanes()) { <p class="card muted">Loading…</p> }
    @else if (!lanes()!.length) { <p class="card muted">No lanes yet.{{ isAdmin() ? ' Add the first hub to hub route your co-loaders run.' : '' }}</p> }

    @for (l of lanes() ?? []; track l.id) {
      <article class="card" [attr.data-lane]="l.id">
        <div class="lane">
          <h2 class="h2">{{ l.from.name }} to {{ l.to.name }}</h2>
          <span class="pill" [attr.data-status]="l.status">{{ status[l.status] }}</span>
          <span class="text-caption">{{ typeName[l.laneType] }} ·
            @if (l.status === 'LIVE') { live since {{ l.liveSince | date: 'd MMM y' }} }
            @else { {{ l.trialTrips }} of {{ l.trialTripsNeeded }} trial trips, counted from {{ l.trialFrom | date: 'd MMM y' }} }</span>
        </div>
        @if (l.missing.length) {
          <p class="todo" data-missing><b>{{ l.status === 'LIVE' ? 'Check:' : 'Before it goes live:' }}</b> {{ l.missing.join('; ') }}</p>
        }
        <div class="wrap">
          <table class="tbl">
            <thead><tr><th>Co-loader</th><th>Terms</th><th class="num">Trips</th><th class="num">Left on time</th><th class="num">Arrived on time</th>
              <th class="num">Short</th><th class="num">Damaged</th>@if (isAdmin()) { <th class="num">Claims</th> }</tr></thead>
            <tbody>
              @for (s of slots(l); track s.name) {
                <tr [attr.data-row]="s.name">
                  <td><span class="text-caption">{{ s.name }}</span><br />
                    @if (s.o) { <b>{{ s.o.coLoaderName }}</b> } @else { Not chosen }
                    @if (s.o?.rateCard === false) { <div class="warn" data-no-card>No approved rate card. <a routerLink="/vendor-billing/rate-cards">Add one</a></div> }</td>
                  @if (s.o; as o) {
                    <td>@if (o.rate != null) { ₹{{ o.rate | number: '1.2-2' : 'en-IN' }} {{ o.rateBasis === 'PER_KG' ? 'per kg' : 'per trip' }} · }
                      {{ transit(o) }}
                      <div class="text-caption">Departs {{ o.departsAt }}, {{ when(o) }}@if (o.minKg) {, minimum {{ o.minKg | number }} kg}</div>
                      @if (o.liability) { <div class="text-caption">Liability: {{ o.liability }}</div> }</td>
                    <td class="num">{{ o.score.trips }}</td>
                    <td class="num">{{ share(o.score.leftOnTime, o.score.trips) }}</td>
                    <td class="num">{{ share(o.score.arrivedOnTime, o.score.due) }}</td>
                    <td class="num">{{ o.score.shortParcels }}<div class="text-caption">of {{ o.score.parcels }}</div></td>
                    <td class="num">{{ o.score.damaged }}</td>
                    @if (isAdmin()) { <td class="num">{{ o.score.claims ?? 0 }}@if (o.score.claims) { <div class="text-caption">₹{{ o.score.claimAmount | number: '1.2-2' : 'en-IN' }}</div> }</td> }
                  } @else { <td [attr.colspan]="isAdmin() ? 7 : 6"></td> }
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (l.notes) { <p class="text-caption notes">{{ l.notes }}</p> }
        <div class="btns">
          <app-button variant="stroked" (pressed)="toggleTrips(l)">{{ open() === l.id ? 'Hide trips' : 'Show trips' }}</app-button>
          @if (isAdmin()) {
            <app-button variant="stroked" [disabled]="busy()" (pressed)="edit(l)">Edit</app-button>
            @if (l.status === 'LIVE') { <app-button variant="stroked" [disabled]="busy()" (pressed)="pause(l)">Pause</app-button> }
            @else { <app-button [disabled]="busy() || !!l.missing.length" (pressed)="goLive(l)">Make live</app-button> }
            <app-button variant="stroked" [disabled]="busy()" (pressed)="remove(l)">Remove</app-button>
          }
        </div>
        @if (open() === l.id) {
          @if (trips(); as list) {
            <div class="wrap" data-trips>
              <table class="tbl">
                <thead><tr><th>Manifest</th><th>Co-loader</th><th>Left</th><th>Arrived</th><th class="num">Parcels</th><th class="num">Short</th><th class="num">Damaged</th>@if (isAdmin()) { <th class="num">Claims</th> }</tr></thead>
                <tbody>
                  @for (t of list; track t.manifestId) {
                    <tr><td>{{ t.manifestNumber }}</td><td>{{ t.coLoaderName }}</td>
                      <td>{{ t.departedAt | date: 'd MMM, h:mm a' : '+0530' }}@if (!t.leftOnTime) { <div class="err">Late</div> }</td>
                      <td>@if (t.arrivedAt) { {{ t.arrivedAt | date: 'd MMM, h:mm a' : '+0530' }} } @else { Not received yet }
                        @if (t.arrivedOnTime === false) { <div class="err">Late</div> }</td>
                      <td class="num">{{ t.parcels }}</td><td class="num">{{ t.shortParcels }}</td><td class="num">{{ t.damaged }}</td>
                      @if (isAdmin()) { <td class="num">{{ t.claims ? '₹' + (t.claimAmount | number: '1.2-2' : 'en-IN') : 0 }}</td> }</tr>
                  } @empty { <tr><td [attr.colspan]="isAdmin() ? 8 : 7" class="muted">No manifest has gone from {{ l.from.name }} to {{ l.to.name }} with these co-loaders in this time.</td></tr> }
                </tbody>
              </table>
            </div>
            @if (list.length === 100) { <p class="text-caption">Only the latest 100 are shown.</p> }
          } @else { <p class="text-caption">Loading…</p> }
        }
      </article>
    }
    @if (lanes()?.length) {
      <p class="text-caption foot">On time means leaving within 30 minutes of the agreed time and arriving within the transit days. Short counts parcels not scanned in a day
        after the vehicle came in, or reported short or missing at the hub.@if (isAdmin()) { Claims are debit notes raised on the trip in Vendor Billing. }</p>
    }
  `,
  styles: [`
    :host { display:flex; flex-direction:column; gap:14px; }
    .head { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; }
    .tools { display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap; }
    .card { margin:0; background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-card); padding:16px; box-shadow:var(--shadow-clay-sm); min-width:0; }
    .h2 { font:700 19px var(--font-sans); margin:0; }
    .lane { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
    label { display:flex; flex-direction:column; gap:5px; font:600 15px var(--font-sans); }
    input:not([type=checkbox]), select, textarea { box-sizing:border-box; width:100%; min-height:42px; padding:8px 10px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 16px var(--font-sans); }
    .grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:12px; margin-top:12px; }
    .two { display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap:14px; margin-top:14px; }
    fieldset { border:1px solid var(--surface-border); border-radius:12px; padding:10px 14px 14px; margin:0; min-width:0; }
    legend { font:700 16px var(--font-sans); padding:0 6px; }
    .wide { margin-top:12px; }
    .days { display:flex; flex-wrap:wrap; gap:6px 14px; margin-top:12px; }
    .day { flex-direction:row; align-items:center; font-weight:400; cursor:pointer; } .day input { width:18px; height:18px; margin:0; }
    .btns { display:flex; gap:8px; flex-wrap:wrap; margin-top:12px; }
    .pill { padding:3px 10px; border-radius:999px; font:700 14px var(--font-sans); background:var(--info-bg); color:var(--info); }
    .pill[data-status=LIVE] { background:var(--success-bg); color:var(--success); }
    .pill[data-status=PAUSED] { background:var(--surface-muted); color:var(--content-muted); }
    .todo { margin:10px 0 0; font:400 16px var(--font-sans); }
    .wrap { overflow-x:auto; margin-top:10px; }
    .tbl { width:100%; min-width:760px; border-collapse:collapse; font:400 16px var(--font-sans); }
    .tbl th { text-align:left; font:600 14px var(--font-sans); color:var(--content-muted); padding:8px 10px; white-space:nowrap; }
    .tbl td { padding:8px 10px; border-top:1px solid var(--surface-border); vertical-align:top; }
    .tbl .num { text-align:right; }
    .warn, .err { color:var(--danger); font:600 15px var(--font-sans); } a { color:var(--brand-700); }
    .muted { color:var(--content-muted); } .notes { margin:8px 0 0; white-space:pre-wrap; } .foot { margin:0; }
  `]
})
export class CoLoaderLanes {
  private readonly svc = inject(CoLoaderLaneService);
  private readonly coLoaderSvc = inject(CoLoaderService);
  private readonly masters = inject(MasterDataService);
  private readonly perms = inject(PermissionService);
  private readonly notify = inject(NotificationService);
  private readonly dialogs = inject(DialogService);

  protected readonly week = WEEK;
  protected readonly types = Object.entries(LANE_TYPES) as [LaneType, string][];
  protected readonly typeName = LANE_TYPES;
  protected readonly status = STATUS;
  protected readonly today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  readonly isAdmin = computed(() => this.perms.hasRole(AppRole.COMPANY_ADMIN));
  readonly days = signal(90);
  readonly lanes = signal<Lane[] | null>(null);
  readonly failed = signal<string | null>(null);
  readonly busy = signal(false);
  readonly form = signal<LaneForm | null>(null);
  readonly hubs = signal<{ value: string; label: string }[]>([]);
  readonly allCoLoaders = signal<{ id: string; name: string; active: boolean }[]>([]);
  /** Active ones, and any switched-off one already on the lane being edited. */
  readonly coLoaders = computed(() => {
    const on = this.lanes()?.find((l) => l.id === this.form()?.id);
    return this.allCoLoaders().filter((c) => c.active || c.id === on?.primary?.coLoaderId || c.id === on?.backup?.coLoaderId);
  });
  /** The lane whose trips are shown. */
  readonly open = signal<string | null>(null);
  readonly trips = signal<LaneTrip[] | null>(null);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Masters' }, { label: 'Co-Loader Lanes' }]);
    this.load();
    if (this.isAdmin()) {
      this.masters.branchDirectory().subscribe({
        next: (list) => this.hubs.set((list ?? []).filter((b) => b.branchType === 'HUB').map((b) => ({ value: b.id, label: `${b.branchName} (${b.branchCode})` }))),
        error: () => this.notify.error('Could not load the hubs.')
      });
      this.coLoaderSvc.list(true).subscribe({ next: (list) => this.allCoLoaders.set(list), error: () => this.notify.error('Could not load the co-loaders.') });
    }
  }

  load(): void {
    this.svc.list(this.days()).subscribe({
      next: (l) => { this.lanes.set(l); this.failed.set(null); },
      error: (e) => { this.lanes.set(null); this.failed.set(apiMessage(e, 'Could not load the lanes.')); }
    });
    const id = this.open();
    if (id) this.loadTrips(id);
  }

  slots(l: Lane): { name: string; o?: LaneOption | null }[] { return [{ name: 'Primary', o: l.primary }, { name: 'Backup', o: l.backup }]; }
  short(d: Weekday): string { return d[0] + d.slice(1, 3).toLowerCase(); }
  when(o: LaneOption): string { return o.departureDays.length ? o.departureDays.map((d) => this.short(d)).join(', ') : 'every day'; }
  transit(o: LaneOption): string { return o.transitDays === 0 ? 'same day' : o.transitDays === 1 ? '1 day' : `${o.transitDays} days`; }
  share(n: number, of: number): string { return of ? `${Math.round((n * 100) / of)}% (${n} of ${of})` : '—'; }
  title(id: string): string { const l = this.lanes()?.find((x) => x.id === id); return l ? `${l.from.name} to ${l.to.name}` : 'Lane'; }

  edit(l: Lane | null): void {
    this.form.set({
      id: l?.id ?? null, fromHubId: '', toHubId: '', laneType: l?.laneType ?? 'METRO', trialFrom: l?.trialFrom ?? this.today, notes: l?.notes ?? '',
      primary: termsForm(l?.primary), backup: termsForm(l?.backup)
    });
    setTimeout(() => document.getElementById('lane-form')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }));
  }

  save(): void {
    const f = this.form();
    if (!f || this.busy()) return;
    if (!f.id && (!f.fromHubId || !f.toHubId)) { this.notify.error('Choose both hubs.'); return; }
    const primary = termsBody(f.primary, 'primary');
    const backup = termsBody(f.backup, 'backup');
    if (typeof primary === 'string') { this.notify.error(primary); return; }
    if (typeof backup === 'string') { this.notify.error(backup); return; }
    const body: SaveLane = { laneType: f.laneType, trialFrom: f.trialFrom || null, notes: f.notes.trim() || null, primary, backup };
    const old = this.lanes()?.find((l) => l.id === f.id);
    if (!old || old.status === 'TRIAL' || (primary && [old.primary?.coLoaderId, old.backup?.coLoaderId].includes(primary.coLoaderId))) {
      this.send(f, body);
      return;
    }
    this.dialogs.confirm({
      title: 'Put this lane back on trial?', confirmLabel: 'Save and restart trial',
      message: `The new primary co-loader has not run ${this.title(old.id)}. The lane needs five trial trips again before it is live.`
    }).subscribe((ok) => { if (ok) this.send(f, body); });
  }

  private send(f: LaneForm, body: SaveLane): void {
    this.act(f.id ? this.svc.update(f.id, body) : this.svc.create({ ...body, fromHubId: f.fromHubId, toHubId: f.toHubId }),
      f.id ? 'Lane saved.' : 'Lane added.', () => this.form.set(null));
  }

  goLive(l: Lane): void { this.act(this.svc.goLive(l.id), `${l.from.name} to ${l.to.name} is live.`); }

  pause(l: Lane): void {
    this.dialogs.confirm({
      title: `Pause ${l.from.name} to ${l.to.name}?`, confirmLabel: 'Pause lane',
      message: 'Franchises served by this hub will show no live co-loader lane. Manifests can still be sent.'
    }).subscribe((ok) => { if (ok) this.act(this.svc.pause(l.id), 'Lane paused.'); });
  }

  remove(l: Lane): void {
    this.dialogs.confirm({
      title: `Remove ${l.from.name} to ${l.to.name}?`, confirmLabel: 'Remove lane',
      message: 'The co-loaders and terms on it go too. Its manifests and bills stay.'
    }).subscribe((ok) => {
      if (ok) this.act(this.svc.remove(l.id), 'Lane removed.', () => {
        if (this.open() === l.id) this.open.set(null);
        if (this.form()?.id === l.id) this.form.set(null);
      });
    });
  }

  toggleTrips(l: Lane): void {
    if (this.open() === l.id) { this.open.set(null); return; }
    this.open.set(l.id);
    this.loadTrips(l.id);
  }

  private loadTrips(id: string): void {
    this.trips.set(null);
    this.svc.trips(id, this.days()).subscribe({
      next: (t) => { if (this.open() === id) this.trips.set(t); },
      error: (e) => { this.open.set(null); this.notify.error(apiMessage(e, 'Could not load the trips.')); }
    });
  }

  private act(call: Observable<unknown>, done: string, after?: () => void): void {
    this.busy.set(true);
    call.subscribe({
      next: () => { this.busy.set(false); this.notify.success(done); after?.(); this.load(); },
      error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not save.')); }
    });
  }
}
