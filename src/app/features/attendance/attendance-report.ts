import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { map } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { API } from '@core/config/api-endpoints';
import { Department } from '@core/models/department.model';
import { AppRole } from '@core/models/role.model';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { ReportDates, ReportFilters } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { loadAllPages } from '@shared/utils/all-pages.util';
import { AttendanceQuery, AttendanceRow, AttendanceService, AttendanceShow } from './attendance.service';
import { clock, dayText, hours, istTime } from './attendance.util';

/** The most rows the server gives at once. */
const PAGE_SIZE = 200;
const MAX_DAYS = 31;

/** The rows of each card, as the server counts them. */
const CARD: Record<AttendanceShow, (r: AttendanceRow) => boolean> = {
  PRESENT: (r) => r.status === 'PRESENT', ABSENT: (r) => r.status === 'ABSENT', LATE: (r) => r.lateMinutes != null,
  EARLY: (r) => r.earlyMinutes != null, NOT_IN: (r) => r.status === 'NONE', NOT_MARKED_OUT: (r) => r.notMarkedOut
};
const LABEL: Record<AttendanceRow['status'], string> = { PRESENT: 'Present', ABSENT: 'Absent', WEEKLY_OFF: 'Weekly off', NONE: 'Not In yet' };

const HHMM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** 14:05 in India: sorts by the time of day, and reads 2:05 PM. */
const timeOfDay = (at?: string): string => at ? HHMM.format(new Date(at)) : '';
const timeText = (v: string): string => /^\d/.test(v) ? clock(v) : v;
const span = (key: keyof AttendanceRow & string, header: string): ReportColumn<AttendanceRow> =>
  ({ key, header, type: 'int', text: (v) => hours(Number(v)) });

const COLUMNS: ReportColumn<AttendanceRow>[] = [
  { key: 'name', header: 'Name' }, { key: 'employeeId', header: 'Employee ID' }, { key: 'date', header: 'Date', type: 'date' },
  { key: 'branch', header: 'Branch' }, { key: 'department', header: 'Department' },
  { key: 'status', header: 'Attendance', value: (r) => LABEL[r.status] },
  { key: 'in', header: 'In', value: (r) => timeOfDay(r.in), text: timeText },
  { key: 'out', header: 'Out', value: (r) => r.out ? timeOfDay(r.out) : r.notMarkedOut ? 'Not marked out' : '', text: timeText },
  span('workedMinutes', 'Hours'), span('lateMinutes', 'Late'), span('earlyMinutes', 'Early going'),
  span('overtimeMinutes', 'Overtime'), span('waitingMinutes', 'Waiting'),
  { key: 'distanceKm', header: 'Distance (km)', type: 'number' }
];

/** Attendance report (`/reports/attendance`): a row per person and day, and the same as an Excel file. Scope is the server's. */
@Component({
  selector: 'app-attendance-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, ReportFilters, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Attendance report</h1><p class="text-caption">In, Out and hours of your staff. At most {{ maxDays }} days.</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="download" title="Every In and Out of these days, whatever is filtered under the headings"
                      [loading]="exporting()" [disabled]="data.loading() || !data.rows().length" (pressed)="download()">Every In and Out</app-button>
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" dateLabel="Attendance" [allDates]="false"
                          [dirty]="!!branchId() || !!departmentId() || !!search() || !!show() || grid.filterCount() > 0" (changed)="load()" (cleared)="reset()">
        @if (companyWide) {
          <label class="fld">Branch <select class="clay-inset" (change)="branchId.set(value($event)); load()">
            <option value="">All branches</option>
            @for (b of branches(); track b.value) { <option [value]="b.value" [selected]="b.value === branchId()">{{ b.label }}</option> }
          </select></label>
        }
        @if (departments().length) {
          <label class="fld">Department <select class="clay-inset" (change)="departmentId.set(value($event)); load()">
            <option value="">All departments</option>
            @for (d of departments(); track d.id) { <option [value]="d.id" [selected]="d.id === departmentId()">{{ d.departmentName }}</option> }
          </select></label>
        }
        <label class="fld">Name or employee ID <input class="clay-inset" type="search" [value]="search()" (change)="search.set(value($event).trim()); load()" /></label>
      </app-report-filters>

      <div class="totals" aria-label="Totals">
        @for (c of cards(); track c.show) {
          <button type="button" [class]="c.tone" [class.on]="show() === c.show" [attr.aria-pressed]="show() === c.show"
                  [title]="show() === c.show ? 'Show everyone' : 'Show only ' + c.label" (click)="pick(c.show)">
            <b>{{ data.loading() ? '—' : c.count }}</b>{{ c.label }}
          </button>
        }
      </div>

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Attendance" noun="row(s)" [caption]="'Attendance: ' + dates.label()"
                        emptyTitle="No one to show" emptyHint="No one matches these filters on these days.">
        <ng-template #row let-p>
          <td><strong>{{ p.name }}</strong></td>
          <td>{{ p.employeeId || '-' }}</td>
          <td>{{ day(p.date, { day: '2-digit', month: 'short', year: 'numeric' }) }}</td>
          <td>{{ p.branch || '-' }}</td><td>{{ p.department || '-' }}</td>
          <td><span [class]="'pill ' + tone(p)">{{ label(p) }}</span></td>
          <td>{{ p.in ? time(p.in) : '-' }}</td>
          <td>@if (p.out) { {{ time(p.out) }} } @else if (p.notMarkedOut) { <span class="pill I">Not marked out</span> } @else { - }</td>
          <td class="num">{{ p.workedMinutes != null ? hours(p.workedMinutes) : '-' }}</td>
          <td class="num">@if (p.lateMinutes != null) { <span class="pill L">{{ hours(p.lateMinutes) }}</span> } @else { - }</td>
          <td class="num">@if (p.earlyMinutes != null) { <span class="pill L">{{ hours(p.earlyMinutes) }}</span> } @else { - }</td>
          <td class="num">{{ p.overtimeMinutes != null ? hours(p.overtimeMinutes) : '-' }}</td>
          <td class="num">{{ p.waitingMinutes != null ? hours(p.waitingMinutes) : '-' }}</td>
          <td class="num">{{ p.distanceKm != null ? p.distanceKm + ' km' : '-' }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .page__actions { display:flex; gap:10px; flex-wrap:wrap; }
    .fld { display:flex; flex-direction:column; gap:6px; min-width:180px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld input, .fld select { height:44px; padding:0 12px; border:0; max-width:100%; font:500 15px var(--font-sans); color:var(--content-fg); }
    .totals { display:flex; flex-wrap:wrap; gap:12px; }
    .totals > button { flex:1; min-width:130px; border-radius:16px; padding:12px 16px; font:500 14px var(--font-sans); text-align:left;
      border:2px solid transparent; cursor:pointer; transition:box-shadow .15s, border-color .15s; }
    .totals > button:hover { box-shadow:0 2px 10px rgba(0,0,0,.08); } .totals > button.on { border-color:currentColor; box-shadow:0 2px 12px rgba(0,0,0,.12); }
    .totals b { display:block; font-size:25px; }
    .P { background:#ddf8e4; color:#0d7030; } .L { background:#ffebd6; color:#a63a05; } .A { background:#ffe3e3; color:#b91c1c; }
    .W { background:#e6e8f2; color:#454a69; } .I { background:#e0eeff; color:#1849c6; }
    .pill { border-radius:20px; padding:4px 10px; font:700 13px var(--font-sans); }
    .num { text-align:right; font-variant-numeric:tabular-nums; }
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
  /** The same rule as the server's: anyone else gets their own branch or hub. */
  protected readonly companyWide = inject(AuthService).hasAnyRole([AppRole.COMPANY_ADMIN]);

  protected readonly dates = new ReportDates('today', MAX_DAYS);
  protected readonly branchId = signal('');
  protected readonly departmentId = signal('');
  protected readonly search = signal('');
  /** The card picked; its rows only. */
  protected readonly show = signal<AttendanceShow | ''>('');
  protected readonly data = new ReportRows<AttendanceRow>();
  /** In the server's order until a heading is clicked: on one day those not In come first. */
  protected readonly grid = reportGrid(COLUMNS, () => this.data.rows(), { pick: () => { const s = this.show(); return s ? CARD[s] : null; } });
  /** The cards, counted within the column filters. "Not In yet" is only for a day that is not over. */
  protected readonly cards = computed(() => {
    const rows = this.grid.matched();
    return ([
      { show: 'PRESENT', label: 'Present', tone: 'P' }, { show: 'ABSENT', label: 'Absent', tone: 'A' },
      { show: 'LATE', label: 'Late', tone: 'L' }, { show: 'EARLY', label: 'Left early', tone: 'L' },
      { show: 'NOT_IN', label: 'Not In yet', tone: 'W' }, { show: 'NOT_MARKED_OUT', label: 'Not marked out', tone: 'I' }
    ] as { show: AttendanceShow; label: string; tone: string }[])
      .map((c) => ({ ...c, count: rows.filter(CARD[c.show]).length }))
      .filter((c) => c.show !== 'NOT_IN' || c.count || this.show() === 'NOT_IN');
  });
  protected readonly branches = signal<{ value: string; label: string }[]>([]);
  protected readonly departments = signal<Department[]>([]);
  protected readonly exporting = signal(false);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Attendance', route: '/attendance' }, { label: 'Report' }]);
    if (this.companyWide) this.master.options('branches').subscribe((o) => this.branches.set(o.map((b) => ({ value: String(b.value), label: b.label }))));
    // A manager without access to departments simply has no department filter.
    this.api.get<Department[]>(`${API.departments}/assignable`, undefined, new HttpContext().set(SILENT_ERRORS, true))
      .subscribe({ next: (d) => this.departments.set(d ?? []), error: () => undefined });
    this.load();
  }

  protected value(e: Event): string { return (e.target as HTMLInputElement).value; }

  /** A card: its rows only; the same card again shows everyone. */
  protected pick(show: AttendanceShow): void {
    this.show.set(this.show() === show ? '' : show);
    this.grid.pager.go(0);
  }

  protected reset(): void {
    for (const s of [this.branchId, this.departmentId, this.search]) s.set('');
    this.show.set('');
    this.grid.clearFilters();
    this.load();
  }

  protected load(): void {
    const q = this.query();
    this.data.load(loadAllPages((page) => this.att.report(q, page, PAGE_SIZE).pipe(map((r) => r.rows)), (r) => r.userId + r.date));
  }

  /** The rows on the screen. */
  protected exportCsv(): void {
    this.notify.success(`Exported ${this.grid.export('attendance')} row(s).`);
  }

  /** The server's workbook: a summary sheet and one line for each In and Out. */
  protected download(): void {
    const q = { ...this.query(), show: this.show() };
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
  protected label(p: AttendanceRow): string { return LABEL[p.status]; }

  private query(): AttendanceQuery {
    return { from: this.dates.from(), to: this.dates.to(), branchId: this.branchId(), departmentId: this.departmentId(), search: this.search() };
  }
}
