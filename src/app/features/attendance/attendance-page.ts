import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '@core/auth/auth.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AttendanceDay, AttendanceReport, AttendanceRow, AttendanceService, MyAttendance } from './attendance.service';
import { addMonths, clock, dayText, hours, istTime } from './attendance.util';

const STAFF_SHOWN = 50;
/** The ring is full after a nine-hour day. */
const FULL_DAY_MINUTES = 540;

/** Attendance (`/attendance`): mark In and Out, own month, and for managers today's staff. */
@Component({
  selector: 'app-attendance-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Attendance</h1><p class="text-caption">Your In, Out and days.</p></div>
        @if (me()?.canSeeStaff) {
          <a class="report" routerLink="/reports/attendance"><mat-icon>summarize</mat-icon>Report and Excel</a>
        }
      </header>

      @if (me(); as m) {
        <div class="cols" [class.cols--staff]="m.canSeeStaff">
          <section aria-label="Today">
            <h2>Today</h2>
            <div class="card today">
              @if (m.open; as open) {
                <div class="now">
                  <div class="ring" [style.--p]="ring()"><b>{{ hours(att.minutesSoFar()) }}</b></div>
                  <div>
                    <span class="pill P">{{ m.viaDuty ? 'On duty' : 'You are In' }}</span>
                    <p class="strong">In {{ time(att.openDay()?.in ?? open.in) }}</p>
                    @if (att.openDay()?.lateMinutes; as late) { <p class="late">{{ hours(late) }} late</p> }
                    @if (open.inPlace) { <p class="place"><mat-icon>place</mat-icon>{{ open.inPlace }}</p> }
                  </div>
                </div>
              } @else {
                <p class="clock">{{ today()?.out ? hours(att.minutesSoFar()) : day(m.today, { weekday: 'long' }) }}</p>
                <p class="muted">{{ today()?.out ? 'Out at ' + time(today()!.out!) : day(m.today, { day: 'numeric', month: 'long' }) + ' · Shift ' + clock(m.shiftStart) + (m.shiftEnd ? ' to ' + clock(m.shiftEnd) : '') }}</p>
              }
              @if (m.viaDuty) {
                <p class="note"><mat-icon>smartphone</mat-icon>Start and end duty in the phone app. That is your In and Out.</p>
              } @else if (auth.isImpersonating()) {
                <p class="note"><mat-icon>info</mat-icon>Only the person themselves can mark In or Out.</p>
              } @else if (m.open) {
                <button class="out" type="button" [disabled]="att.marking()" (click)="mark(false)">
                  <mat-icon>logout</mat-icon>{{ att.marking() ? 'Saving…' : 'Mark Out' }}</button>
              } @else {
                <button class="in" type="button" [disabled]="att.marking()" (click)="mark(true)">
                  <mat-icon>touch_app</mat-icon>{{ att.marking() ? 'Saving…' : today()?.in ? 'Mark In again' : 'Mark In' }}</button>
              }
              @if (!m.viaDuty) { <p class="muted small">Your place is saved only at In and Out.</p> }
            </div>
          </section>

          <section aria-label="My month">
            <h2>My month</h2>
            <div class="card">
              <div class="mon">
                <button type="button" aria-label="Earlier month" (click)="go(-1)"><mat-icon>chevron_left</mat-icon></button>
                <strong>{{ day(month().month, { month: 'long', year: 'numeric' }) }}</strong>
                <button type="button" aria-label="Later month" [disabled]="month().month >= m.month" (click)="go(1)"><mat-icon>chevron_right</mat-icon></button>
              </div>
              <div class="cal">
                @for (w of weekdays; track w) { <span class="muted small">{{ w }}</span> }
                @for (d of month().days; track d.date; let first = $first) {
                  <button type="button" [class]="'day ' + tone(d)" [class.day--on]="picked()?.date === d.date" [class.day--today]="d.date === m.today"
                          [style.grid-column-start]="first ? column(d.date) : null" [disabled]="d.status === 'NONE'"
                          [attr.aria-label]="day(d.date, { day: 'numeric', month: 'long' }) + ': ' + label(d)" (click)="pick(d)">{{ +d.date.slice(8) }}</button>
                }
              </div>
              @if (picked(); as d) {
                <div class="detail" aria-live="polite">
                  <strong>{{ day(d.date, { weekday: 'short', day: 'numeric', month: 'short' }) }} · {{ label(d) }}</strong>
                  @for (x of d.marks; track x.in) {
                    <p>{{ time(x.in) }} – {{ x.out ? time(x.out) : x.notMarkedOut ? 'Not marked out' : 'now' }}
                      @if (x.inPlace) { <span class="muted"> · {{ x.inPlace }}</span> }</p>
                  }
                  @if (d.workedMinutes != null) { <p>{{ hours(d.workedMinutes) }} worked</p> }
                  @if (d.earlyMinutes) { <p class="late">Left {{ hours(d.earlyMinutes) }} early</p> }
                  @if (d.overtimeMinutes) { <p>{{ hours(d.overtimeMinutes) }} overtime</p> }
                </div>
              }
              <div class="sum">
                <span class="pill P">{{ month().totals.present }} Present</span><span class="pill L">{{ month().totals.late }} Late</span>
                <span class="pill A">{{ month().totals.absent }} Absent</span><span class="pill W">Weekly off</span>
                <span class="pill I">{{ hours(month().totals.workedMinutes) }}</span>
                @if (month().totals.early) { <span class="pill L">{{ month().totals.early }} Left early</span> }
                @if (month().totals.overtimeMinutes) { <span class="pill I">{{ hours(month().totals.overtimeMinutes) }} overtime</span> }
              </div>
            </div>
          </section>

          @if (m.canSeeStaff) {
            <section aria-label="My staff today">
              <h2>My staff today</h2>
              @if (staff(); as s) {
                <div class="card three">
                  <div><b class="P">{{ s.totals.present }}</b>Present</div><div><b class="L">{{ s.totals.late }}</b>Late</div>
                  <div><b class="A">{{ s.totals.notIn }}</b>Not In yet</div>
                </div>
                <ul class="card people">
                  @for (p of s.rows.content; track p.userId) {
                    <li><span [class]="'face ' + staffTone(p)">{{ p.name.charAt(0) }}</span>
                      <span class="who"><strong>{{ p.name }}</strong>
                        <span class="muted">{{ p.in ? 'In ' + time(p.in) : p.status === 'WEEKLY_OFF' ? 'Weekly off' : 'Not In yet' }}{{ p.out ? ' · Out ' + time(p.out) : '' }}</span></span>
                      <span [class]="'pill ' + staffTone(p)">{{ staffLabel(p) }}</span></li>
                  } @empty { <li class="muted">No staff at your branch.</li> }
                  @if (s.rows.hasNext) { <li><a routerLink="/reports/attendance">See all {{ s.rows.totalElements }}</a></li> }
                </ul>
              } @else { <div class="card muted">{{ staffFailed() ? 'Could not load your staff.' : 'Loading…' }}</div> }
            </section>
          }
        </div>
      } @else {
        <p class="card muted">Attendance is for company staff.</p>
      }
    </div>
  `,
  styles: [`
    .report { display:flex; align-items:center; gap:8px; height:44px; padding:0 18px; border-radius:12px; text-decoration:none;
      background:var(--occpl-gradient-button); color:#fff; font:700 16px var(--font-sans); }
    .cols { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:18px; align-items:start; max-width:980px; }
    .cols--staff { grid-template-columns:1fr 1.15fr 1.15fr; max-width:none; }
    @media (max-width:1200px) { .cols--staff { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
    @media (max-width:760px) { .cols, .cols--staff { grid-template-columns:minmax(0, 1fr); } }
    h2 { font:700 17px var(--font-sans); color:var(--content-fg); margin:0 0 10px; }
    .card { background:var(--surface); border:1px solid var(--surface-border); border-radius:20px; padding:16px; color:var(--content-fg);
      font:400 15px var(--font-sans); box-shadow:var(--shadow-clay-sm); }
    .card + .card { margin-top:12px; }
    p { margin:0; } .muted { color:var(--content-muted); } .small { font-size:13px; } .strong { font-weight:700; font-size:16px; }
    .today { text-align:center; display:grid; gap:12px; }
    .clock { font:800 28px var(--font-sans); }
    .now { display:flex; align-items:center; gap:16px; text-align:left; } .now > div:last-child { min-width:0; display:grid; gap:4px; justify-items:start; }
    .ring { --p:0; flex:none; width:122px; height:122px; border-radius:50%; display:grid; place-items:center;
      background:radial-gradient(var(--surface) 0 49px, transparent 50px), conic-gradient(#12913f calc(var(--p) * 1%), var(--surface-border) 0); }
    .ring b { font:800 18px var(--font-sans); white-space:nowrap; }
    .late { color:#a63a05; } :host-context([data-theme=dark]) .late { color:#ffb27a; }
    .place { display:flex; gap:4px; color:var(--content-muted); font-size:14px; } .place mat-icon { flex:none; width:18px; height:18px; font-size:18px; }
    .note { display:flex; gap:8px; text-align:left; padding:12px; border-radius:14px; background:#e0eeff; color:#1849c6; } .note mat-icon { flex:none; }
    .in, .out { border:0; cursor:pointer; font:700 18px var(--font-sans); display:flex; align-items:center; justify-content:center; gap:8px; }
    .in { flex-direction:column; width:150px; height:150px; margin:0 auto; border-radius:50%; color:#fff; padding:0 12px;
      background:linear-gradient(135deg, #15803c, #0d7030); box-shadow:0 0 0 10px #ddf8e4; margin-block:10px; }
    .in mat-icon { width:44px; height:44px; font-size:44px; }
    .out { height:54px; border-radius:16px; color:#1e2140; background:linear-gradient(135deg, #ffa63d, #ff7a2e); }
    .in:disabled, .out:disabled { opacity:.65; cursor:wait; }
    button:focus-visible, a:focus-visible { outline:3px solid var(--brand-500); outline-offset:2px; }
    .mon { display:flex; align-items:center; justify-content:space-between; font-size:17px; margin-bottom:8px; }
    .mon button { display:grid; place-items:center; width:40px; height:40px; border:0; border-radius:12px; background:transparent; color:inherit; cursor:pointer; }
    .mon button:disabled { opacity:.3; cursor:default; }
    .cal { display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); gap:5px; text-align:center; }
    .day { height:36px; border:0; border-radius:11px; font:700 14px var(--font-sans); background:transparent; color:var(--content-muted); cursor:pointer; }
    .day:disabled { cursor:default; } .day--today { box-shadow:inset 0 0 0 2px currentColor; } .day--on { outline:3px solid var(--brand-500); }
    .P { background:#ddf8e4; color:#0d7030; } .L { background:#ffebd6; color:#a63a05; } .A { background:#ffe3e3; color:#b91c1c; }
    .W { background:#e6e8f2; color:#454a69; } .I { background:#e0eeff; color:#1849c6; }
    .detail { margin-top:12px; padding:12px; border-radius:14px; background:var(--surface-muted); display:grid; gap:4px; }
    .sum { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
    .pill { border-radius:20px; padding:4px 10px; font:700 13px var(--font-sans); white-space:nowrap; }
    .three { display:flex; text-align:center; font-size:13px; } .three > div { flex:1; }
    .three b { display:grid; place-items:center; min-width:48px; width:fit-content; height:48px; padding:0 8px; border-radius:24px; margin:0 auto 6px; font-size:17px; }
    .people { list-style:none; margin:12px 0 0; padding:4px 16px; max-height:560px; overflow:auto; }
    .people li { display:flex; align-items:center; gap:12px; padding:11px 0; } .people li + li { border-top:1px solid var(--surface-border); }
    .face { flex:none; display:grid; place-items:center; width:40px; height:40px; border-radius:50%; font-weight:700; }
    .who { flex:1; min-width:0; display:grid; } .who strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  `]
})
export class AttendancePage implements OnInit {
  protected readonly att = inject(AttendanceService);
  protected readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);

  protected readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  protected readonly hours = hours;
  protected readonly time = istTime;
  protected readonly clock = clock;
  protected readonly day = dayText;

  protected readonly me = this.att.me;
  protected readonly today = this.att.today;
  protected readonly ring = computed(() => Math.min(100, this.att.minutesSoFar() * 100 / FULL_DAY_MINUTES));

  /** An earlier month being looked at; null = the current one, which follows In and Out. */
  private readonly earlier = signal<MyAttendance | null>(null);
  protected readonly month = computed(() => this.earlier() ?? this.me()!);
  private readonly pickedDate = signal<string | null>(null);
  protected readonly picked = computed(() => this.month().days.find((d) => d.date === this.pickedDate()) ?? null);
  private wanted = '';

  protected readonly staff = signal<AttendanceReport | null>(null);
  protected readonly staffFailed = signal(false);

  constructor() {
    // Own In or Out changes the staff list too, so it is read again whenever the own month is.
    effect(() => { const m = this.me(); if (m?.canSeeStaff) untracked(() => this.loadStaff(m.today)); });
  }

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Attendance' }]);
    this.att.refresh();
  }

  protected mark(isIn: boolean): void {
    if (this.att.marking()) return;
    (isIn ? this.att.markIn() : this.att.markOut()).subscribe({
      next: () => this.notify.success(isIn ? 'You are In.' : 'You are Out.'),
      error: (e: HttpErrorResponse) => {
        this.notify.error(e.error?.message ?? `Could not mark ${isIn ? 'In' : 'Out'}. Check the internet and try again.`);
        this.att.refresh();
      }
    });
  }

  protected go(months: number): void {
    const current = this.me()!.month;
    this.wanted = addMonths(this.wanted || this.month().month, months);
    this.pickedDate.set(null);
    if (this.wanted >= current) { this.wanted = current; this.earlier.set(null); return; }
    const asked = this.wanted;
    this.att.month(asked).subscribe({
      next: (m) => { if (asked === this.wanted) this.earlier.set(m); },   // a slower answer to an earlier press is dropped
      error: () => { this.wanted = this.month().month; }
    });
  }

  protected pick(d: AttendanceDay): void { this.pickedDate.update((p) => p === d.date ? null : d.date); }

  /** Monday is column 1. */
  protected column(date: string): number { return (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1; }

  protected tone(d: AttendanceDay): string {
    return d.status === 'PRESENT' ? (d.lateMinutes ? 'L' : 'P') : d.status === 'ABSENT' ? 'A' : d.status === 'WEEKLY_OFF' ? 'W' : '';
  }
  protected label(d: AttendanceDay): string {
    return d.status === 'PRESENT' ? (d.lateMinutes ? `Present, ${hours(d.lateMinutes)} late` : 'Present')
      : d.status === 'ABSENT' ? 'Absent' : d.status === 'WEEKLY_OFF' ? 'Weekly off' : 'No attendance';
  }
  protected staffTone(p: AttendanceRow): string {
    return p.status === 'PRESENT' ? (p.lateMinutes ? 'L' : 'P') : p.status === 'WEEKLY_OFF' ? 'W' : 'A';
  }
  protected staffLabel(p: AttendanceRow): string {
    return p.status === 'WEEKLY_OFF' ? 'Off' : p.status !== 'PRESENT' ? 'Not In' : p.lateMinutes ? `${hours(p.lateMinutes)} late` : p.out ? 'Out' : 'In';
  }

  private loadStaff(today: string): void {
    this.att.report({ from: today, to: today }, 0, STAFF_SHOWN).subscribe({
      next: (r) => { this.staffFailed.set(false); this.staff.set(r); }, error: () => this.staffFailed.set(true)
    });
  }
}
