import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { AttendanceButton } from './attendance-button';
import { AttendancePage } from './attendance-page';
import { AttendanceReport } from './attendance-report';
import { AttendanceSettingsCard, UserShiftCard } from './attendance-settings';
import { AttendanceDay, AttendanceService, MyAttendance } from './attendance.service';
import { addDays, addMonths, clock, hours, istDate, istTime } from './attendance.util';

const TODAY = istDate(Date.now());
const MONTH = TODAY.slice(0, 7);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function me(over: Partial<MyAttendance> = {}, today: Partial<AttendanceDay> = {}): MyAttendance {
  const count = new Date(Date.UTC(+MONTH.slice(0, 4), +MONTH.slice(5), 0)).getUTCDate();
  const days = Array.from({ length: count }, (_, i): AttendanceDay => {
    const date = `${MONTH}-${String(i + 1).padStart(2, '0')}`;
    return { date, status: 'NONE', notMarkedOut: false, marks: [], ...(date === TODAY ? today : {}) };
  });
  return { month: MONTH, today: TODAY, shiftStart: '09:00', shiftEnd: '18:00', viaDuty: false, canSeeStaff: false,
    totals: { present: 0, absent: 0, late: 0, workedMinutes: 0, early: 0, overtimeMinutes: 0 }, days, ...over };
}

function setup<T>(component: new () => T,
  { impersonating = false, admin = false, roles = ['BRANCH_MANAGER'], inputs = {} as Record<string, unknown> } = {}) {
  const notify = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: NotificationService, useValue: notify },
      { provide: AuthService, useValue: { roles: signal(roles), permissions: signal([]), isImpersonating: signal(impersonating), hasAnyRole: () => admin } },
      { provide: MasterDataService, useValue: { options: () => of([{ value: 'b1', label: 'Pune' }]) } }
    ]
  });
  const fixture = TestBed.createComponent(component);
  const http = TestBed.inject(HttpTestingController);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  fixture.detectChanges();
  const answer = (path: string, data: unknown) => {
    http.expectOne((r) => r.url.endsWith(path)).flush({ success: true, data });
    fixture.detectChanges();
  };
  const el = fixture.nativeElement as HTMLElement;
  const press = (text: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes(text))!.click();
  return { fixture, http, el, answer, press, notify };
}

function location(behaviour: (ok: PositionCallback, no: PositionErrorCallback) => void) {
  vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: behaviour } });
}
/** Lets the location promise finish. */
const settle = () => new Promise((r) => setTimeout(r));

afterEach(() => vi.unstubAllGlobals());

describe('attendance text', () => {
  it('writes Indian times and days wherever the browser is', () => {
    expect(istTime('2026-12-08T03:35:00Z')).toBe('9:05 AM');
    expect(istDate('2026-12-07T19:00:00Z')).toBe('2026-12-08');
    expect(clock('09:00')).toBe('9:00 AM');
    expect(clock('00:30')).toBe('12:30 AM');
    expect(clock('12:15')).toBe('12:15 PM');
    expect([hours(0), hours(59), hours(265)]).toEqual(['0 m', '59 m', '4 h 25 m']);
    expect([addDays('2026-12-31', 1), addMonths('2026-01', -1)]).toEqual(['2027-01-01', '2025-12']);
  });
});

describe('AttendanceButton', () => {
  it('says Mark In, then In with the hours of the whole day, break left out', () => {
    const { el, answer } = setup(AttendanceButton);
    answer('/me/attendance', me());
    expect(el.textContent).toContain('Mark In');
    document.dispatchEvent(new Event('visibilitychange'));
    const second = ago(25);
    answer('/me/attendance', me({ open: { id: 's2', in: second } },
      istDate(second) === TODAY ? { status: 'PRESENT', in: ago(300), workedMinutes: 240 } : {}));
    expect(el.textContent).toContain(istDate(second) === TODAY ? 'In · 4 h 25 m' : 'In · 25 m');
  });

  it('counts the open In from the server clock, so a computer clock that is behind still shows the hours', () => {
    const { el, answer } = setup(AttendanceButton);
    // In 2 h ago by the server; this computer's clock is 3 h behind the server.
    const serverNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(serverNow - 3 * 3_600_000);
    const inAt = new Date(serverNow - 120 * 60_000).toISOString();
    answer('/me/attendance', me({ open: { id: 's1', in: inAt }, serverNow: new Date(serverNow).toISOString() }));
    expect(el.textContent).toContain('In · 2 h 0 m');
    vi.restoreAllMocks();
  });

  it('keeps the hours moving for a login whose top bar does not load attendance itself', () => {
    vi.useFakeTimers();
    const { fixture, el, http } = setup(AttendanceButton, { roles: [] });
    http.expectNone((r) => r.url.endsWith('/me/attendance'));
    // The Attendance page loads it instead.
    const att = TestBed.inject(AttendanceService);
    att.refresh();
    const t0 = Date.now();
    http.expectOne((r) => r.url.endsWith('/me/attendance')).flush({ success: true,
      data: me({ open: { id: 's1', in: new Date(t0 - 30_000).toISOString() }, serverNow: new Date(t0).toISOString() }) });
    fixture.detectChanges();
    expect(el.textContent).toContain('In · 0 m');
    vi.advanceTimersByTime(90_000);
    fixture.detectChanges();
    expect(el.textContent).toContain('In · 2 m');
    vi.useRealTimers();
  });

  it('is not there for someone the server refuses, nor for an admin acting as someone', () => {
    const { fixture, http, el } = setup(AttendanceButton);
    http.expectOne((r) => r.url.endsWith('/me/attendance')).flush({}, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(el.querySelector('a')).toBeNull();
    TestBed.resetTestingModule();
    const acting = setup(AttendanceButton, { impersonating: true });
    acting.answer('/me/attendance', me());
    expect(acting.el.querySelector('a')).toBeNull();
  });

  it('asks nothing for a customer or platform login', () => {
    setup(AttendanceButton, { roles: ['SUPER_ADMIN'] }).http.expectNone(() => true);
  });
});

describe('AttendancePage', () => {
  it('marks In with the place', async () => {
    location((ok) => ok({ coords: { latitude: 18.52, longitude: 73.85, accuracy: 12.6 } } as GeolocationPosition));
    const { http, answer, press } = setup(AttendancePage);
    answer('/me/attendance', me());
    press('Mark In');
    await settle();
    expect(http.expectOne((r) => r.url.endsWith('/me/duty/start')).request.body)
      .toEqual({ latitude: 18.52, longitude: 73.85, accuracyM: 13, source: 'WEB' });
  });

  it('marks In without a place when location is refused', async () => {
    location((_, no) => no({ code: 1 } as GeolocationPositionError));
    const { http, el, answer, press, notify } = setup(AttendancePage);
    answer('/me/attendance', me());
    press('Mark In');
    await settle();
    const req = http.expectOne((r) => r.url.endsWith('/me/duty/start'));
    expect(req.request.body).toEqual({ source: 'WEB' });
    req.flush({ success: true, data: {} });
    answer('/me/attendance', me({ open: { id: 's1', in: ago(0) } }));
    expect(notify.success).toHaveBeenCalledWith('You are In.');
    expect(el.textContent).toContain('Mark Out');
  });

  it('marks Out for the session that is open', async () => {
    location((_, no) => no({ code: 1 } as GeolocationPositionError));
    const { http, answer, press } = setup(AttendancePage);
    answer('/me/attendance', me({ open: { id: 's1', in: ago(60) } }));
    press('Mark Out');
    await settle();
    expect(http.expectOne((r) => r.url.endsWith('/me/duty/end')).request.body).toEqual({ sessionId: 's1', source: 'WEB' });
  });

  it('sends a delivery person to the phone app', () => {
    const { el, answer } = setup(AttendancePage);
    answer('/me/attendance', me({ viaDuty: true }));
    expect(el.textContent).toContain('Start and end duty in the phone app');
    expect(el.textContent).not.toContain('Mark In');
  });

  it('shows staff only to those who may see them', () => {
    const { http, el, answer } = setup(AttendancePage);
    answer('/me/attendance', me());
    http.expectNone((r) => r.url.endsWith('/attendance') && r.params.has('from'));
    expect(el.textContent).not.toContain('My staff today');
    expect(el.textContent).not.toContain('Report and Excel');
  });

  it('lists today\'s staff for a manager', () => {
    const { fixture, http, el, answer } = setup(AttendancePage);
    answer('/me/attendance', me({ canSeeStaff: true }));
    const req = http.expectOne((r) => r.params.get('from') === TODAY && r.params.get('to') === TODAY);
    req.flush({ success: true, data: { totals: { present: 1, absent: 0, late: 1, notIn: 1, notMarkedOut: 0 }, rows: { hasNext: false, totalElements: 2, content: [
      { userId: 'a', date: TODAY, name: 'Sunil', status: 'NONE', notMarkedOut: false, sessions: 0 },
      { userId: 'b', date: TODAY, name: 'Ravi', status: 'PRESENT', in: `${TODAY}T04:50:00Z`, lateMinutes: 80, notMarkedOut: false, sessions: 1 }] } } });
    fixture.detectChanges();
    expect(Array.from(el.querySelectorAll('.people li')).map((l) => l.textContent!.replace(/\s+/g, ' ').trim()))
      .toEqual(['SSunilNot In yetNot In', 'RRaviIn 10:20 AM1 h 20 m late']);
  });
});

describe('AttendanceReport', () => {
  const empty = { totals: { present: 1, absent: 0, late: 0, notIn: 0, notMarkedOut: 0, early: 0 }, rows: { content: [], page: 0, size: 50, totalElements: 1, totalPages: 1, first: true, last: true, hasNext: false } };

  it('downloads with the filters on the screen and keeps to 31 days', () => {
    const { http, el, answer, press } = setup(AttendanceReport, { admin: true });
    http.expectOne((r) => r.url.endsWith('/departments/assignable')).flush({ success: true, data: [] });
    answer('/attendance', empty);
    const [from, to] = Array.from(el.querySelectorAll<HTMLInputElement>('input[type=date]'));
    from.value = addDays(TODAY, -60); from.dispatchEvent(new Event('change'));
    answer('/attendance', empty);
    expect(to.value).toBe(addDays(TODAY, -30));
    const branch = el.querySelector('select')!;
    branch.value = 'b1'; branch.dispatchEvent(new Event('change'));
    answer('/attendance', { ...empty, rows: { ...empty.rows, content: [{ userId: 'a', date: TODAY, name: 'Asha', status: 'PRESENT', notMarkedOut: false, sessions: 1 }] } });
    press('Every In and Out');
    const p = http.expectOne((r) => r.url.endsWith('/attendance/export')).request.params;
    expect([p.get('from'), p.get('to'), p.get('branchId'), p.has('search')]).toEqual([addDays(TODAY, -60), addDays(TODAY, -30), 'b1', false]);
  });

  it('gives a manager no branch choice', () => {
    expect(setup(AttendanceReport).el.textContent).not.toContain('All branches');
  });

  it('shows early going and overtime of each row', () => {
    const { http, el, answer } = setup(AttendanceReport, { admin: true });
    http.expectOne((r) => r.url.endsWith('/departments/assignable')).flush({ success: true, data: [] });
    const row = (name: string, over: object) => ({ userId: name, date: TODAY, name, status: 'PRESENT', notMarkedOut: false, sessions: 1, ...over });
    answer('/attendance', { ...empty, totals: { ...empty.totals, early: 1 },
      rows: { ...empty.rows, content: [row('Asha', { earlyMinutes: 40 }), row('Bela', { overtimeMinutes: 115 })] } });
    const heads = Array.from(el.querySelectorAll('th')).map((t) => (t.querySelector('.sort') ?? t).textContent!.trim());
    expect(heads).toContain('Early going');
    expect(heads).toContain('Overtime');
    const rows = Array.from(el.querySelectorAll('tbody tr')).map((r) => Array.from(r.querySelectorAll('td')).map((d) => d.textContent!.trim()));
    expect(rows[0][heads.indexOf('Early going')]).toBe(hours(40));
    expect(rows[1][heads.indexOf('Overtime')]).toBe(hours(115));
    expect(el.querySelector('.totals')!.textContent).toContain('Left early');
  });

  const people = [
    { userId: 'a', date: TODAY, name: 'Asha', employeeId: 'E1', branch: 'Pune', status: 'PRESENT', in: `${TODAY}T03:35:00Z`, workedMinutes: 485, notMarkedOut: true, sessions: 1 },
    { userId: 'b', date: TODAY, name: 'Bela', branch: 'Pune', status: 'PRESENT', in: `${TODAY}T07:35:00Z`, out: `${TODAY}T12:30:00Z`, lateMinutes: 80, notMarkedOut: false, sessions: 1 },
    { userId: 'c', date: TODAY, name: 'Chetan', branch: 'Nagpur', status: 'ABSENT', notMarkedOut: false, sessions: 0 }];

  function opened() {
    const t = setup(AttendanceReport, { admin: true });
    t.http.expectOne((r) => r.url.endsWith('/departments/assignable')).flush({ success: true, data: [] });
    t.answer('/attendance', { ...empty, rows: { ...empty.rows, content: people, totalElements: 3 } });
    const grid = (t.fixture.componentInstance as unknown as Record<string, any>)['grid'];
    const names = () => Array.from(t.el.querySelectorAll('tbody tr')).map((r) => r.querySelectorAll('td')[1].textContent!.trim());
    return { ...t, grid, names };
  }

  it('lists only the rows of a card picked, and again everyone on a second click', () => {
    const { el, press, names, fixture } = opened();
    expect(el.querySelector('.totals')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('2Present 1Absent 1Late 0Left early 1Not marked out');
    press('Late');
    fixture.detectChanges();
    expect(el.querySelector('.totals button.on')!.textContent).toContain('Late');
    expect(names()).toEqual(['Bela']);
    press('Late');
    fixture.detectChanges();
    expect(names()).toEqual(['Asha', 'Bela', 'Chetan']);
  });

  it('filters under every heading, times and hours as they read, and the cards follow', () => {
    const { el, grid, names, fixture } = opened();
    expect(el.querySelectorAll('thead app-mis-column-filter')).toHaveLength(el.querySelectorAll('thead th').length - 1);
    const values = (key: string) => grid.values(grid.columns().find((c: { key: string }) => c.key === key), '').values.map((v: { value: string }) => v.value);
    expect(values('in')).toEqual(['09:05', '13:05', '']);
    expect(values('out')).toEqual(['18:00', 'Not marked out', '']);
    grid.filter('in', { contains: '1:05 PM', values: [], exclude: true });
    fixture.detectChanges();
    expect(names()).toEqual(['Bela']);
    grid.filter('in', null);
    grid.filter('workedMinutes', { contains: '8 h 5 m', values: [], exclude: true });
    fixture.detectChanges();
    expect(names()).toEqual(['Asha']);
    expect(el.querySelector('.totals')!.textContent!.replace(/\s+/g, ' ').trim()).toContain('1Present 0Absent 0Late');
  });

  it('reads every page before it counts', () => {
    const { http, el, fixture } = setup(AttendanceReport, { admin: true });
    http.expectOne((r) => r.url.endsWith('/departments/assignable')).flush({ success: true, data: [] });
    const page = (n: number, content: object[]) => ({ success: true, data: { ...empty, rows: { ...empty.rows, content, page: n, totalElements: 3, totalPages: 2 } } });
    http.expectOne((r) => r.url.endsWith('/attendance') && r.params.get('page') === '0').flush(page(0, people.slice(0, 2)));
    fixture.detectChanges();
    expect(el.querySelector('.totals')!.textContent).toContain('—');
    http.expectOne((r) => r.url.endsWith('/attendance') && r.params.get('page') === '1').flush(page(1, people.slice(2)));
    fixture.detectChanges();
    expect(el.querySelector('[data-count]')!.textContent).toContain('3 row(s)');
  });
});

describe('Shift settings', () => {
  const time = (el: HTMLElement, label: string) =>
    Array.from(el.querySelectorAll('label')).find((l) => l.textContent!.includes(label))!.querySelector('input')!;
  const tick = (el: HTMLElement, label: string) => {
    const box = Array.from(el.querySelectorAll('label')).find((l) => l.textContent!.trim() === label)!.querySelector('input')!;
    box.click();
  };

  it('saves the company shift end', () => {
    const { http, el, answer, press } = setup(AttendanceSettingsCard, { admin: true });
    answer('/attendance/settings', { shiftStart: '09:00', shiftEnd: '18:00', weeklyOff: ['SUNDAY'] });
    expect(time(el, 'Shift ends').value).toBe('18:00');
    const end = time(el, 'Shift ends'); end.value = '19:30'; end.dispatchEvent(new Event('input'));
    press('Save');
    const req = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/attendance/settings'));
    expect(req.request.body).toEqual({ shiftStart: '09:00', shiftEnd: '19:30', weeklyOff: ['SUNDAY'] });
  });

  it('keeps the company weekly off until the person gets their own', () => {
    const { http, el, answer, press } = setup(UserShiftCard, { admin: true, inputs: { userId: 'u1' } });
    answer('/attendance/people/u1/shift', { shiftStart: '07:00' });
    answer('/attendance/settings', { shiftStart: '09:00', shiftEnd: '18:00', weeklyOff: ['SUNDAY'] });
    expect(time(el, 'Shift ends').value).toBe('');
    expect(el.textContent).not.toContain('Mon');
    press('Save shift');
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toEqual({ shiftStart: '07:00', shiftEnd: null, weeklyOff: null });
  });

  it('saves a night shift with its own weekly off', () => {
    const { fixture, http, el, answer, press } = setup(UserShiftCard, { admin: true, inputs: { userId: 'u1' } });
    answer('/attendance/people/u1/shift', {});
    answer('/attendance/settings', { shiftStart: '09:00', shiftEnd: '18:00', weeklyOff: ['SUNDAY'] });
    for (const [label, value] of [['Shift starts', '22:00'], ['Shift ends', '06:00']]) {
      const t = time(el, label); t.value = value; t.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    expect(el.textContent).toContain('ends the next day');
    tick(el, 'Same as company'); fixture.detectChanges();
    tick(el, 'Sun'); tick(el, 'Mon'); fixture.detectChanges();
    press('Save shift');
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toEqual({ shiftStart: '22:00', shiftEnd: '06:00', weeklyOff: ['MONDAY'] });
  });
});
