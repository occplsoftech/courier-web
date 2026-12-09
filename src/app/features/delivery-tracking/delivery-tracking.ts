import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { AppRole } from '@core/models/role.model';
import { MasterDataService } from '@features/masters/master-data.service';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { DeliveryTrackingService } from './delivery-tracking.service';
import { TrackingMap, PinView } from './tracking-map';
import {
  DELIVERY_COLOR, DayRoute, HISTORY_DAYS, KindFilter, LiveStaff, REFRESH_MS, STAFF_COLOR, STALE_COLOR, WEB_IN_LABEL,
  addDays, isStale, istDay, kindOf, sortStaff
} from './delivery-tracking.model';

/** Live map of a branch's delivery people (Leaflet + OpenStreetMap), with a day route per person. */
@Component({
  selector: 'app-delivery-tracking',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard],
  providers: [TrackingMap],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">Staff map</h1>
          <p class="text-caption">Where your staff are now. Updates every 30 seconds.</p>
        </div>
        <div class="chips" role="group" aria-label="Show">
          @for (k of kinds; track k.value) {
            <button type="button" class="chip" [class.chip--on]="kind() === k.value"
                    [attr.aria-pressed]="kind() === k.value" (click)="pickKind(k.value)">{{ k.label }}</button>
          }
        </div>
        @if (isAdmin()) {
          <label class="field">Branch
            <select (change)="pickBranch($any($event.target).value)">
              <option value="" [selected]="!branchId()">All branches</option>
              @for (b of branches(); track b.id) {
                <option [value]="b.id" [selected]="branchId() === b.id">{{ b.branchName }} ({{ b.branchCode }})</option>
              }
            </select>
          </label>
        }
      </header>

      @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
      @if (routeError()) { <p class="err" role="alert">{{ routeError() }}</p> }

      <div class="layout">
        <app-card>
          @if (!shown().length) {
            <p class="empty">{{ loaded() ? 'No staff found.' : 'Loading…' }}</p>
          }
          <ul class="list">
            @for (s of shown(); track s.userId) {
              <li class="row" [class.row--on]="selected()?.userId === s.userId" (click)="select(s.userId)">
                <span class="dot" [class.dot--on]="s.onDuty" [class.dot--staff]="s.onDuty && !delivery(s)"
                      [class.dot--grey]="s.onDuty && grey(s)"></span>
                <div class="row__body">
                  <strong>{{ s.name }}</strong>
                  @if (delivery(s)) {
                    <span class="muted">
                      @if (s.onDuty) { On duty since {{ hm(s.dutyStartedAt) }} } @else { Off duty }
                      @if (s.lastSeenAt) { · last seen {{ hm(s.lastSeenAt) }} }
                    </span>
                    <span class="muted">Delivered {{ s.deliveredToday }} · Pending {{ s.pendingToday }}</span>
                  } @else {
                    @if (place(s)) { <span class="muted">{{ place(s) }}</span> }
                    <span class="muted">
                      In since {{ hm(s.dutyStartedAt) }}
                      @if (s.lastSeenAt) { · last seen {{ hm(s.lastSeenAt) }} }
                      @else if (s.inSource === 'WEB') { · {{ webIn }} }
                      @else { · not sharing location yet }
                    </span>
                  }
                </div>
              </li>
            }
          </ul>
        </app-card>

        <div class="mapcol">
          @if (selected(); as s) {
            <app-card>
              <div class="detail">
                <div>
                  <strong>{{ s.name }}</strong>
                  @if (s.mobile) { · <a [href]="'tel:' + s.mobile">{{ s.mobile }}</a> }
                  <div class="muted">
                    @if (delivery(s)) {
                      DRS {{ s.currentDrsNumber || 'none' }} · Delivered {{ s.deliveredToday }} · Pending {{ s.pendingToday }}
                      @if (s.dutyStartedAt) { · On duty since {{ hm(s.dutyStartedAt) }} }
                    } @else {
                      {{ place(s) }}
                      @if (s.dutyStartedAt) { · In since {{ hm(s.dutyStartedAt) }} }
                    }
                  </div>
                </div>
                <label class="field">Day
                  <input type="date" [min]="minDate()" [max]="maxDate()" [value]="date()"
                         (change)="pickDate($any($event.target).value)">
                </label>
              </div>
              @if (routeLoading()) { <p class="muted">Loading route…</p> }
              @else if (route() && !route()!.points.length && !route()!.podPoints.length) {
                <p class="muted">No route recorded for this day.</p>
              }
            </app-card>
          }
          <div #mapEl class="map"></div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .page__head { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; }
    .layout { display:grid; grid-template-columns:320px 1fr; gap:16px; margin-top:12px; }
    @media (max-width: 900px) { .layout { grid-template-columns:1fr; } }
    .field { display:flex; flex-direction:column; gap:4px; font:500 15px var(--font-sans); color:var(--content-muted); }
    .field select, .field input { font:400 16px var(--font-sans); padding:6px 8px; }
    .err { color:#b42318; font:500 16px var(--font-sans); margin:8px 0; }
    .empty, .muted { font:400 15px var(--font-sans); color:var(--content-muted); }
    .list { list-style:none; margin:0; padding:0; }
    .row { display:flex; gap:10px; padding:10px 8px; border-top:1px solid var(--surface-border); cursor:pointer; }
    .row--on { background:color-mix(in srgb, var(--brand-600) 10%, transparent); }
    .row__body { display:flex; flex-direction:column; gap:2px; }
    .dot { width:12px; height:12px; border-radius:50%; background:#c4c8cf; margin-top:5px; flex:none; }
    .dot--on { background:#1a9d5a; }
    .dot--staff { background:#7c3aed; }
    .dot--grey { background:#8a8f98; }
    .chips { display:flex; gap:6px; }
    .chip { font:500 15px var(--font-sans); padding:6px 14px; border-radius:999px; cursor:pointer;
      border:1px solid var(--surface-border); background:transparent; color:var(--content-muted); }
    .chip--on { background:var(--brand-600); border-color:var(--brand-600); color:#fff; }
    .mapcol { display:flex; flex-direction:column; gap:12px; min-width:0; }
    .detail { display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; font:400 17px var(--font-sans); }
    .map { height:560px; border-radius:8px; border:1px solid var(--surface-border); }
  `]
})
export class DeliveryTracking implements OnInit {
  private readonly api = inject(DeliveryTrackingService);
  private readonly auth = inject(AuthService);
  private readonly masterData = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly map = inject(TrackingMap);
  private readonly mapEl = viewChild<ElementRef<HTMLElement>>('mapEl');

  readonly isAdmin = signal(this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]));
  readonly branches = signal<{ id: string; branchName: string; branchCode: string }[]>([]);
  readonly branchId = signal<string | null>(null);

  readonly staff = signal<LiveStaff[]>([]);
  readonly kinds: { value: KindFilter; label: string }[] =
    [{ value: 'ALL', label: 'All' }, { value: 'DELIVERY', label: 'Delivery' }, { value: 'STAFF', label: 'Office' }];
  readonly kind = signal<KindFilter>('ALL');
  /** The list and the pins: everyone, or one kind. */
  readonly shown = computed(() => {
    const k = this.kind();
    return k === 'ALL' ? this.staff() : this.staff().filter((s) => kindOf(s) === k);
  });
  readonly webIn = WEB_IN_LABEL;
  readonly loaded = signal(false);
  /** Live-list (/live) failure only; route/date problems go to {@link routeError}. */
  readonly error = signal<string | null>(null);
  readonly routeError = signal<string | null>(null);
  /** Clock for staleness: moved on every tick, so pins go grey even while /live keeps failing. */
  readonly now = signal(Date.now());
  readonly selectedId = signal<string | null>(null);
  readonly selected = computed(() => this.staff().find((s) => s.userId === this.selectedId()) ?? null);

  readonly date = signal(istDay(Date.now()));
  readonly maxDate = signal(istDay(Date.now()));
  readonly minDate = signal(addDays(istDay(Date.now()), -HISTORY_DAYS));
  /** Admins wait for the branch list so the first load is one branch, not every branch. */
  private branchChosen = true;
  readonly route = signal<DayRoute | null>(null);
  readonly routeLoading = signal(false);

  private mapReady = false;
  private fitted = false;
  private liveSub: Subscription | null = null;
  private routeSub: Subscription | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private dead = false;

  constructor() {
    afterNextRender(() => {
      const el = this.mapEl()?.nativeElement;
      if (!el || this.dead) return;
      this.map.init(el, (id) => this.select(id));
      this.mapReady = true;
      this.drawPins();
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Delivery' }, { label: 'Staff map' }]);
    if (this.isAdmin()) {
      // "All branches" costs 2 server queries per person every 30 s, so start on one branch:
      // the admin's own (if the token carries one), else the first in the list.
      this.branchChosen = false;
      this.masterData.branchDirectory().subscribe({
        next: (l) => {
          this.branches.set(l);
          const own = this.auth.user()?.branchId;
          this.chooseBranch(l.find((b) => b.id === own)?.id ?? l[0]?.id ?? null);
        },
        error: () => this.chooseBranch(null)
      });
    }
    this.refresh();
    this.timer = setInterval(() => this.tick(), REFRESH_MS);
  }

  private chooseBranch(id: string | null): void {
    if (this.branchChosen) return;
    this.branchChosen = true;
    this.branchId.set(id);
    this.refresh();
  }

  /** Every 30 s: move the clock (grey pins, IST day roll-over), redraw, then poll /live. */
  private tick(): void {
    this.updateClock();
    this.drawPins();
    this.refresh();
  }

  private updateClock(): void {
    const now = Date.now();
    this.now.set(now);
    const today = istDay(now);
    if (today !== this.maxDate()) {
      this.maxDate.set(today);
      this.minDate.set(addDays(today, -HISTORY_DAYS));
    }
  }

  pickKind(k: KindFilter): void {
    this.kind.set(k);
    this.fitted = false;
    this.drawPins();
  }

  delivery(s: LiveStaff): boolean { return kindOf(s) === 'DELIVERY'; }

  place(s: LiveStaff): string { return [s.designation, s.placeName].filter(Boolean).join(' · '); }

  pickBranch(id: string): void {
    this.branchChosen = true;
    this.branchId.set(id || null);
    this.selectedId.set(null);
    this.route.set(null);
    this.routeError.set(null);
    this.fitted = false;
    this.liveSub?.unsubscribe();
    this.liveSub = null;
    this.refresh();
  }

  /** One request at a time: a tick while the previous call is still running is skipped. */
  refresh(): void {
    if (!this.branchChosen) return;
    if (this.liveSub && !this.liveSub.closed) return;
    this.liveSub = this.api.live(this.branchId()).subscribe({
      next: (list) => {
        this.updateClock();
        this.staff.set(sortStaff(list));
        this.loaded.set(true);
        this.error.set(null);
        this.drawPins();
      },
      error: (e) => {
        // Keep the last list, but let the clock run so its pins turn grey once they age out.
        this.updateClock();
        this.loaded.set(true);
        this.error.set(e?.error?.message ?? 'The staff could not be loaded. Retrying shortly.');
        this.drawPins();
      }
    });
  }

  select(userId: string): void {
    this.selectedId.set(userId);
    this.date.set(this.maxDate());
    this.loadRoute();
  }

  pickDate(day: string): void {
    if (!this.selectedId() || !day) return;
    if (day < this.minDate() || day > this.maxDate()) {
      this.routeError.set(`Pick a day within the last ${HISTORY_DAYS} days.`);
      return;
    }
    this.routeError.set(null);
    this.date.set(day);
    this.loadRoute();
  }

  private loadRoute(): void {
    const id = this.selectedId();
    if (!id) return;
    this.routeSub?.unsubscribe();
    this.routeLoading.set(true);
    this.routeSub = this.api.route(id, this.date()).subscribe({
      next: (r) => {
        this.route.set(r);
        this.routeLoading.set(false);
        this.routeError.set(null);
        if (this.mapReady) this.map.setRoute(r, (iso) => this.hm(iso));
      },
      error: (e) => {
        this.route.set(null);
        this.routeLoading.set(false);
        this.routeError.set(e?.error?.message ?? 'The route could not be loaded.');
        if (this.mapReady) this.map.setRoute(null, (iso) => this.hm(iso));
      }
    });
  }

  grey(s: LiveStaff): boolean { return isStale(s.lastSeenAt, this.now()); }

  hm(iso: string | null): string {
    if (!iso) return '';
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  private drawPins(): void {
    if (!this.mapReady) return;
    const pins: PinView[] = [];
    for (const s of this.shown()) {
      if (!s.onDuty) continue;
      const color = this.delivery(s) ? DELIVERY_COLOR : STAFF_COLOR;
      if (s.lastPoint) {
        const grey = this.grey(s);
        pins.push({ staff: s, grey, label: grey ? `last seen ${this.hm(s.lastSeenAt)}` : '',
          color: grey ? STALE_COLOR : color, point: s.lastPoint });
      } else if (s.inSource === 'WEB' && s.inLatitude != null && s.inLongitude != null) {
        pins.push({ staff: s, grey: false, label: WEB_IN_LABEL, color, fixed: true,
          point: { latitude: s.inLatitude, longitude: s.inLongitude } });
      }
    }
    this.map.setPins(pins);
    if (!this.fitted && pins.length) { this.map.fitPins(); this.fitted = true; }
  }

  private stop(): void {
    this.dead = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.liveSub?.unsubscribe();
    this.routeSub?.unsubscribe();
    this.map.destroy();
  }
}
