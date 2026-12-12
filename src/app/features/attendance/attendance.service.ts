import { HttpContext } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, finalize, from, switchMap, tap } from 'rxjs';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { Page } from '@core/models/page.model';
import { istDate, minutesSince } from './attendance.util';

export type DayStatus = 'PRESENT' | 'ABSENT' | 'WEEKLY_OFF' | 'NONE';

export interface InOut { in: string; out?: string; inPlace?: string; outPlace?: string; notMarkedOut: boolean; }
export interface AttendanceDay {
  date: string; status: DayStatus; in?: string; out?: string; workedMinutes?: number; lateMinutes?: number;
  /** Last Out this long before the shift end. */
  earlyMinutes?: number;
  /** Last Out this long after the shift end; on a weekly off every hour worked. */
  overtimeMinutes?: number;
  notMarkedOut: boolean; marks: InOut[];
}
export interface MyAttendance {
  month: string; today: string; shiftStart: string; shiftEnd: string;
  /** A delivery person: Start and End duty in the phone app are their In and Out. */
  viaDuty: boolean;
  canSeeStaff: boolean;
  open?: { id: string; in: string; inPlace?: string };
  totals: { present: number; absent: number; late: number; workedMinutes: number; early: number; overtimeMinutes: number };
  days: AttendanceDay[];
  /** The server's time when this was read; the open In is counted from it, not from this computer's clock. */
  serverNow?: string;
}
export interface AttendanceRow {
  userId: string; date: string; name: string; employeeId?: string; branch?: string; department?: string; status: DayStatus;
  in?: string; out?: string; workedMinutes?: number; lateMinutes?: number; earlyMinutes?: number; overtimeMinutes?: number;
  waitingMinutes?: number; distanceKm?: number;
  notMarkedOut: boolean; sessions: number;
}
export interface AttendanceReport {
  totals: { present: number; absent: number; late: number; notIn: number; notMarkedOut: number; early: number };
  rows: Page<AttendanceRow>;
}
/** A summary card picked: only its rows are listed (the totals stay those of the whole report). */
export type AttendanceShow = 'PRESENT' | 'ABSENT' | 'LATE' | 'EARLY' | 'NOT_IN' | 'NOT_MARKED_OUT';
export interface AttendanceQuery {
  from: string; to: string; branchId?: string; departmentId?: string; search?: string;
  /** Narrow the rows, not the totals: a card, then the column filters of the table, as in Excel. */
  show?: AttendanceShow | ''; date?: string; name?: string; branch?: string; department?: string; status?: DayStatus | '';
}
export interface AttendanceSettings { shiftStart: string; shiftEnd: string; weeklyOff: string[]; }
/** One person's own shift. Each empty value = the company's; an empty weekly off list = no weekly off. */
export interface Shift { shiftStart?: string | null; shiftEnd?: string | null; weeklyOff?: string[] | null; }

const POSITION_WAIT_MS = 15_000;

/**
 * In and Out, own month and the staff report. `me` is the signed-in person's current month, shared by the button in the
 * top bar and the Attendance page; null for anyone attendance is not for (the server refuses them), which hides the button.
 */
@Injectable({ providedIn: 'root' })
export class AttendanceService {
  private readonly api = inject(ApiService);
  private readonly silent = new HttpContext().set(SILENT_ERRORS, true);

  private readonly _me = signal<MyAttendance | null>(null);
  readonly me = this._me.asReadonly();
  readonly marking = signal(false);
  /** Moves the hours so far; set by `tick`. */
  private readonly now = signal(Date.now());
  /**
   * Server clock minus this computer's clock, in ms. A computer whose clock is behind (or ahead) would otherwise show
   * "In · 0 m" hours after Mark In (owner, 2026-12-12), since the In time is the server's.
   */
  private skew = 0;

  readonly today = computed(() => this.me()?.days.find((d) => d.date === this.me()!.today) ?? null);
  /** The day of the open In: today, or yesterday for someone still In after midnight. */
  readonly openDay = computed(() => {
    const me = this.me();
    return me?.open ? me.days.find((d) => d.date === istDate(me.open!.in)) ?? null : null;
  });
  /** Hours of the day so far: finished Ins and Outs, plus the open one. */
  readonly minutesSoFar = computed(() => {
    const open = this.me()?.open;
    return open ? (this.openDay()?.workedMinutes ?? 0) + minutesSince(open.in, this.now()) : this.today()?.workedMinutes ?? 0;
  });

  tick(): void { this.now.set(Date.now() + this.skew); }
  clear(): void { this._me.set(null); }

  /** Reads the current month again. Quiet: the button must not raise an error on every page. */
  refresh(): void {
    this.api.get<MyAttendance>('/me/attendance', undefined, this.silent).subscribe({
      next: (m) => {
        const server = m.serverNow ? new Date(m.serverNow).getTime() : NaN;
        this.skew = Number.isFinite(server) ? server - Date.now() : 0;
        this.tick();
        this._me.set(m);
      },
      error: (e: { status?: number }) => { if (e.status === 403 || e.status === 404) this.clear(); }
    });
  }

  month(month: string): Observable<MyAttendance> { return this.api.get<MyAttendance>('/me/attendance', { month }); }

  markIn(): Observable<unknown> { return this.mark('/me/duty/start', {}); }
  markOut(): Observable<unknown> { return this.mark('/me/duty/end', { sessionId: this.me()?.open?.id }); }

  report(q: AttendanceQuery, page: number, size: number): Observable<AttendanceReport> {
    return this.api.get<AttendanceReport>('/attendance', { ...q, page, size });
  }
  export(q: AttendanceQuery): Observable<Blob> { return this.api.getBlob('/attendance/export', { ...q }); }

  settings(): Observable<AttendanceSettings> { return this.api.get<AttendanceSettings>('/attendance/settings', undefined, this.silent); }
  saveSettings(s: AttendanceSettings): Observable<AttendanceSettings> { return this.api.put<AttendanceSettings>('/attendance/settings', s); }

  /** One person's own shift. Not found for vendor and customer logins. */
  shift(userId: string): Observable<Shift> {
    return this.api.get<Shift>(`/attendance/people/${userId}/shift`, undefined, this.silent);
  }
  saveShift(userId: string, shift: Shift): Observable<Shift> {
    return this.api.put<Shift>(`/attendance/people/${userId}/shift`, shift);
  }

  /** With the place when the browser gives it; a refused or slow location never stops anyone from marking. */
  private mark(path: string, body: object): Observable<unknown> {
    this.marking.set(true);
    return from(position()).pipe(
      switchMap((place) => this.api.post(path, { ...body, ...place, source: 'WEB' })),
      tap(() => this.refresh()),
      finalize(() => this.marking.set(false))
    );
  }
}

function position(): Promise<{ latitude: number; longitude: number; accuracyM: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return; }
    // Its own timer as well: the browser's does not run while its permission question is open.
    const timer = setTimeout(() => resolve(null), POSITION_WAIT_MS);
    const done = (v: Parameters<typeof resolve>[0]) => { clearTimeout(timer); resolve(v); };
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => done({ latitude: coords.latitude, longitude: coords.longitude, accuracyM: Math.round(coords.accuracy) }),
      () => done(null), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  });
}
