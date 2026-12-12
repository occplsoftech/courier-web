import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { API } from '@core/config/api-endpoints';
import { Department } from '@core/models/department.model';
import { AppRole } from '@core/models/role.model';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { AttendanceQuery, AttendanceReport as Report, AttendanceRow, AttendanceService, AttendanceShow, DayStatus } from './attendance.service';
import { addDays, dayText, hours, istDate, istTime } from './attendance.util';

const PAGE_SIZE = 50;
const MAX_DAYS = 31;

/** Attendance report (`/reports/attendance`): a row per person and day, and the same as an Excel file. Scope is the server's. */
@Component({
  selector: 'app-attendance-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiPagination],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Attendance report</h1><p class="text-caption">In, Out and hours of your staff. At most {{ maxDays }} days.</p></div>
        <app-button icon="download" [loading]="exporting()" [disabled]="!report()?.rows?.totalElements" (pressed)="download()">Download Excel</app-button>
      </header>

      <div class="filters">
        <label>From <input type="date" [value]="from()" [max]="today" (change)="setFrom(value($event))" /></label>
        <label>To <input type="date" [value]="to()" [max]="today" (change)="setTo(value($event))" /></label>
        @if (companyWide) {
          <label>Branch <select (change)="branchId.set(value($event)); load()">
            <option value="">All branches</option>
            @for (b of branches(); track b.value) { <option [value]="b.value">{{ b.label }}</option> }
          </select></label>
        }
        @if (departments().length) {
          <label>Department <select (change)="departmentId.set(value($event)); load()">
            <option value="">All departments</option>
            @for (d of departments(); track d.id) { <option [value]="d.id">{{ d.departmentName }}</option> }
          </select></label>
        }
        <label class="grow">Name or employee ID <input type="search" (change)="search.set(value($event).trim()); load()" /></label>
      </div>

      @if (report(); as r) {
        <div class="totals" aria-label="Totals">
          @for (c of cards; track c.show) {
            @if (c.show !== 'NOT_IN' || r.totals.notIn || show() === 'NOT_IN') {
              <button type="button" [class]="c.tone" [class.on]="show() === c.show" [attr.aria-pressed]="show() === c.show"
                      [title]="show() === c.show ? 'Show everyone' : 'Show only ' + c.label" (click)="pick(c.show)">
                <b>{{ count(r, c.show) }}</b>{{ c.label }}
              </button>
            }
          }
        </div>
        @if (filtered()) {
          <p class="showing">Showing {{ r.rows.totalElements }} row(s){{ show() ? ': ' + cardLabel(show()) : '' }}.
            <button type="button" class="link" (click)="clearFilters()">Clear filters</button></p>
        }
      }

      <div class="tbl app-scroll" [class.busy]="loading()">
        <table aria-label="Attendance">
          <thead><tr>@if (from() !== to()) { <th>Date</th> }<th>Name</th><th>Branch</th><th>Department</th><th>Attendance</th><th>In</th><th>Out</th>
            <th>Hours</th><th>Late</th><th>Early going</th><th>Overtime</th><th>Waiting</th><th>Distance</th></tr>
            <tr class="frow" aria-label="Column filters">
              @if (from() !== to()) {
                <td><select aria-label="Filter date" [value]="date()" (change)="setCol(date, value($event))">
                  <option value="">All</option>
                  @for (d of dates(); track d) { <option [value]="d">{{ day(d, { day: '2-digit', month: 'short' }) }}</option> }
                </select></td>
              }
              <td><input type="search" aria-label="Filter name" placeholder="Filter…" [value]="name()" (input)="typeCol(name, value($event))" /></td>
              <td><input type="search" aria-label="Filter branch" placeholder="Filter…" list="att-branches" [value]="branch()" (input)="typeCol(branch, value($event))" />
                <datalist id="att-branches">@for (b of seen().branches; track b) { <option [value]="b"></option> }</datalist></td>
              <td><input type="search" aria-label="Filter department" placeholder="Filter…" list="att-departments" [value]="department()" (input)="typeCol(department, value($event))" />
                <datalist id="att-departments">@for (d of seen().departments; track d) { <option [value]="d"></option> }</datalist></td>
              <td><select aria-label="Filter attendance" [value]="status()" (change)="setCol(status, value($event))">
                <option value="">All</option><option value="PRESENT">Present</option><option value="ABSENT">Absent</option>
                <option value="WEEKLY_OFF">Weekly off</option><option value="NONE">Not In yet</option>
              </select></td>
              <td colspan="8"></td>
            </tr></thead>
          <tbody>
            @for (p of report()?.rows?.content ?? []; track p.userId + p.date) {
              <tr>
                @if (from() !== to()) { <td>{{ day(p.date, { day: '2-digit', month: 'short' }) }}</td> }
                <td><strong>{{ p.name }}</strong><span class="muted id">{{ p.employeeId }}</span></td>
                <td>{{ p.branch || '-' }}</td><td>{{ p.department || '-' }}</td>
                <td><span [class]="'pill ' + tone(p)">{{ label(p) }}</span></td>
                <td>{{ p.in ? time(p.in) : '-' }}</td>
                <td>@if (p.out) { {{ time(p.out) }} } @else if (p.notMarkedOut) { <span class="pill I">Not marked out</span> } @else { - }</td>
                <td>{{ p.workedMinutes != null ? hours(p.workedMinutes) : '-' }}</td>
                <td>@if (p.lateMinutes) { <span class="pill L">{{ hours(p.lateMinutes) }}</span> } @else { - }</td>
                <td>@if (p.earlyMinutes) { <span class="pill L">{{ hours(p.earlyMinutes) }}</span> } @else { - }</td>
                <td>{{ p.overtimeMinutes ? hours(p.overtimeMinutes) : '-' }}</td>
                <td>{{ p.waitingMinutes != null ? hours(p.waitingMinutes) : '-' }}</td>
                <td>{{ p.distanceKm != null ? p.distanceKm + ' km' : '-' }}</td>
              </tr>
            } @empty { <tr><td colspan="13" class="muted center">{{ loading() ? 'Loading…' : failed() ? 'Could not load the report.' : filtered() ? 'No one matches these filters.' : 'No one to show for these days.' }}</td></tr> }
          </tbody>
        </table>
      </div>
      @if (report(); as r) { @if (r.rows.totalPages > 1) { <app-pagination [page]="r.rows" (pageChange)="load($event)" /> } }
    </div>
  `,
  styles: [`
    .filters { display:flex; flex-wrap:wrap; gap:12px; margin-bottom:14px; }
    .filters label { display:grid; gap:4px; font:500 14px var(--font-sans); color:var(--content-muted); } .grow { flex:1; min-width:200px; }
    .filters input, .filters select { height:42px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); max-width:100%; }
    .totals { display:flex; flex-wrap:wrap; gap:12px; margin-bottom:14px; }
    .totals > button { flex:1; min-width:130px; border-radius:16px; padding:12px 16px; font:500 14px var(--font-sans); text-align:left;
      border:2px solid transparent; cursor:pointer; transition:box-shadow .15s, border-color .15s; }
    .totals > button:hover { box-shadow:0 2px 10px rgba(0,0,0,.08); } .totals > button.on { border-color:currentColor; box-shadow:0 2px 12px rgba(0,0,0,.12); }
    .totals b { display:block; font-size:25px; }
    .showing { margin:-4px 0 12px; font:500 14px var(--font-sans); color:var(--content-muted); }
    .link { border:0; background:none; color:var(--brand-600); font:600 14px var(--font-sans); cursor:pointer; padding:0 0 0 8px; }
    .frow td { padding:6px 8px; background:var(--surface-muted, #f7f7fa); }
    .frow input, .frow select { width:100%; min-width:90px; height:34px; padding:0 8px; border:1px solid var(--surface-border); border-radius:8px;
      background:var(--surface); font:400 14px var(--font-sans); color:var(--content-fg); }
    .P { background:#ddf8e4; color:#0d7030; } .L { background:#ffebd6; color:#a63a05; } .A { background:#ffe3e3; color:#b91c1c; }
    .W { background:#e6e8f2; color:#454a69; } .I { background:#e0eeff; color:#1849c6; }
    .pill { border-radius:20px; padding:4px 10px; font:700 13px var(--font-sans); }
    .tbl { overflow:auto; background:var(--surface); border:1px solid var(--surface-border); border-radius:20px; } .busy { opacity:.6; }
    table { border-collapse:collapse; width:100%; font:400 15px var(--font-sans); color:var(--content-fg); }
    th, td { padding:11px 14px; border-bottom:1px solid var(--surface-border); white-space:nowrap; text-align:left; }
    th { font:600 14px var(--font-sans); color:var(--content-muted); }
    .id { margin-left:6px; } .muted { color:var(--content-muted); } .center { text-align:center; padding:28px; }
  `]
})
export class AttendanceReport implements OnInit {
  private readonly att = inject(AttendanceService);
  private readonly api = inject(ApiService);
  private readonly master = inject(MasterDataService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);

  protected readonly maxDays = MAX_DAYS;
  protected readonly hours = hours;
  protected readonly time = istTime;
  protected readonly day = dayText;
  protected readonly today = istDate(Date.now());
  /** The same rule as the server's: anyone else gets their own branch or hub. */
  protected readonly companyWide = inject(AuthService).hasAnyRole([AppRole.COMPANY_ADMIN]);

  protected readonly from = signal(this.today);
  protected readonly to = signal(this.today);
  protected readonly branchId = signal('');
  protected readonly departmentId = signal('');
  protected readonly search = signal('');
  /** The card picked; its rows only. */
  protected readonly show = signal<AttendanceShow | ''>('');
  /** Column filters of the table, as in Excel. */
  protected readonly date = signal('');
  protected readonly name = signal('');
  protected readonly branch = signal('');
  protected readonly department = signal('');
  protected readonly status = signal<DayStatus | ''>('');
  protected readonly filtered = computed(() => !!(this.show() || this.date() || this.name() || this.branch() || this.department() || this.status()));
  protected readonly cards: { show: AttendanceShow; label: string; tone: string }[] = [
    { show: 'PRESENT', label: 'Present', tone: 'P' }, { show: 'ABSENT', label: 'Absent', tone: 'A' },
    { show: 'LATE', label: 'Late', tone: 'L' }, { show: 'EARLY', label: 'Left early', tone: 'L' },
    { show: 'NOT_IN', label: 'Not In yet', tone: 'W' }, { show: 'NOT_MARKED_OUT', label: 'Not marked out', tone: 'I' }
  ];
  /** Every day of the range, for the Date column's filter. */
  protected readonly dates = computed(() => {
    const out: string[] = [];
    for (let d = this.from(); d <= this.to() && out.length <= MAX_DAYS; d = addDays(d, 1)) out.push(d);
    return out;
  });
  /** Branches and departments seen so far, offered as the column filters' suggestions. */
  protected readonly seen = signal<{ branches: string[]; departments: string[] }>({ branches: [], departments: [] });
  private typing?: ReturnType<typeof setTimeout>;
  private readonly stop = inject(DestroyRef).onDestroy(() => { clearTimeout(this.typing); this.request?.unsubscribe(); });
  protected readonly branches = signal<{ value: string; label: string }[]>([]);
  protected readonly departments = signal<Department[]>([]);
  protected readonly report = signal<Report | null>(null);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly exporting = signal(false);
  private request?: Subscription;

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Attendance', route: '/attendance' }, { label: 'Report' }]);
    if (this.companyWide) this.master.options('branches').subscribe((o) => this.branches.set(o.map((b) => ({ value: String(b.value), label: b.label }))));
    // A manager without access to departments simply has no department filter.
    this.api.get<Department[]>(`${API.departments}/assignable`, undefined, new HttpContext().set(SILENT_ERRORS, true))
      .subscribe({ next: (d) => this.departments.set(d ?? []), error: () => undefined });
    this.load();
  }

  protected value(e: Event): string { return (e.target as HTMLInputElement).value; }

  /** The other date follows, so the days stay in order and within the limit. */
  protected setFrom(date: string): void {
    if (!date) return;
    this.from.set(date);
    if (this.to() < date) this.to.set(date);
    if (this.to() > addDays(date, MAX_DAYS - 1)) this.to.set(addDays(date, MAX_DAYS - 1));
    this.load();
  }
  protected setTo(date: string): void {
    if (!date) return;
    this.to.set(date);
    if (this.from() > date) this.from.set(date);
    if (this.from() < addDays(date, 1 - MAX_DAYS)) this.from.set(addDays(date, 1 - MAX_DAYS));
    this.load();
  }

  /** A card: its rows only; the same card again shows everyone. */
  protected pick(show: AttendanceShow): void {
    this.show.set(this.show() === show ? '' : show);
    this.load();
  }
  protected count(r: Report, show: AttendanceShow): number {
    const t = r.totals;
    return { PRESENT: t.present, ABSENT: t.absent, LATE: t.late, EARLY: t.early ?? 0, NOT_IN: t.notIn, NOT_MARKED_OUT: t.notMarkedOut }[show];
  }
  protected cardLabel(show: AttendanceShow | ''): string { return this.cards.find((c) => c.show === show)?.label ?? ''; }

  protected setCol<V extends string>(col: { set(v: V): void }, v: string): void {
    col.set(v as V);
    this.load();
  }
  /** Text filters wait until typing stops. */
  protected typeCol(col: { set(v: string): void }, v: string): void {
    col.set(v);
    clearTimeout(this.typing);
    this.typing = setTimeout(() => this.load(), 350);
  }
  protected clearFilters(): void {
    for (const s of [this.date, this.name, this.branch, this.department]) s.set('');
    this.show.set('');
    this.status.set('');
    this.load();
  }

  protected load(page = 0): void {
    clearTimeout(this.typing);
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.att.report(this.query(), page, PAGE_SIZE).subscribe({
      next: (r) => { this.report.set(r); this.remember(r); this.failed.set(false); this.loading.set(false); },
      error: () => { this.report.set(null); this.failed.set(true); this.loading.set(false); }
    });
  }

  protected download(): void {
    const q = this.query();
    this.exporting.set(true);
    this.att.export(q).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `attendance-${q.from}${q.to === q.from ? '' : '-to-' + q.to}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exporting.set(false);
      },
      error: (e: HttpErrorResponse) => {
        this.exporting.set(false);
        if (e.status) this.notify.error('Could not make the Excel file.');
      }
    });
  }

  protected tone(p: AttendanceRow): string { return { PRESENT: 'P', ABSENT: 'A', WEEKLY_OFF: 'W', NONE: 'W' }[p.status]; }
  protected label(p: AttendanceRow): string { return { PRESENT: 'Present', ABSENT: 'Absent', WEEKLY_OFF: 'Weekly off', NONE: 'Not In yet' }[p.status]; }

  private remember(r: Report): void {
    const add = (list: string[], values: (string | undefined)[]) =>
      [...new Set([...list, ...values.filter((v): v is string => !!v)])].sort((a, b) => a.localeCompare(b));
    const rows = r.rows.content;
    this.seen.update((s) => ({ branches: add(s.branches, rows.map((p) => p.branch)), departments: add(s.departments, rows.map((p) => p.department)) }));
  }

  private query(): AttendanceQuery {
    const date = this.from() !== this.to() && this.date() >= this.from() && this.date() <= this.to() ? this.date() : '';
    return { from: this.from(), to: this.to(), branchId: this.branchId(), departmentId: this.departmentId(), search: this.search(),
      show: this.show(), date, name: this.name().trim(), branch: this.branch().trim(), department: this.department().trim(), status: this.status() };
  }
}
