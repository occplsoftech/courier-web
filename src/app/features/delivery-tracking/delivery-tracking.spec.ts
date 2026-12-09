import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { DeliveryTracking } from './delivery-tracking';
import { TrackingMap } from './tracking-map';
import { isStale, istDay, addDays } from './delivery-tracking.model';

const base = `${environment.apiBaseUrl}/delivery-staff`;
const NOW = Date.parse('2026-12-02T10:00:00Z');
const staff = (over: Record<string, unknown>) => ({
  userId: 'u1', name: 'Ravi', mobile: '9000000000', branchId: 'b1', onDuty: true,
  dutyStartedAt: '2026-12-02T04:00:00Z',
  lastPoint: { at: '2026-12-02T09:58:00Z', latitude: 12.9, longitude: 77.5, accuracyM: 10 },
  lastSeenAt: '2026-12-02T09:58:00Z', currentDrsNumber: 'DRS1', deliveredToday: 1, pendingToday: 2, ...over
});
const live = (http: HttpTestingController, data: unknown[]) =>
  http.expectOne((r) => r.url === `${base}/live`).flush({ data });

class FakeMap {
  init = vi.fn(); setPins = vi.fn(); fitPins = vi.fn(); setRoute = vi.fn(); destroy = vi.fn();
}

describe('DeliveryTracking', () => {
  let fake: FakeMap;
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); fake = new FakeMap(); });
  afterEach(() => vi.useRealTimers());

  function create(admin = false) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { hasAnyRole: () => admin, user: () => ({ branchId: admin ? null : 'b1' }) } },
        { provide: MasterDataService, useValue: { branchDirectory: () => of([{ id: 'b1', branchName: 'Pune', branchCode: 'PUN' }]) } }]
    });
    TestBed.overrideComponent(DeliveryTracking, { set: { providers: [{ provide: TrackingMap, useValue: fake }] } });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DeliveryTracking);
    fixture.detectChanges();
    return { fixture, http, cmp: fixture.componentInstance };
  }

  it('lists staff on duty first', () => {
    const { http, cmp } = create();
    live(http, [
      staff({ userId: 'u2', name: 'Asha', onDuty: false, lastPoint: null, lastSeenAt: null, dutyStartedAt: null }),
      staff({ userId: 'u1', name: 'Zed' }), staff({ userId: 'u3', name: 'Bob' })]);
    expect(cmp.staff().map((s) => s.name)).toEqual(['Bob', 'Zed', 'Asha']);
  });

  it('grey pin after 5 min', () => {
    expect(isStale('2026-12-02T09:56:00Z', NOW)).toBe(false);
    expect(isStale('2026-12-02T09:54:59Z', NOW)).toBe(true);
    const { http, cmp } = create();
    live(http, [staff({ userId: 'u1' }), staff({ userId: 'u2', name: 'Old', lastSeenAt: '2026-12-02T09:30:00Z',
      lastPoint: { at: '2026-12-02T09:30:00Z', latitude: 1, longitude: 2, accuracyM: null } })]);
    const pins = fake.setPins.mock.calls.at(-1)![0] as { staff: { userId: string }; grey: boolean; label: string }[];
    expect(pins.find((p) => p.staff.userId === 'u1')!.grey).toBe(false);
    const old = pins.find((p) => p.staff.userId === 'u2')!;
    expect(old.grey).toBe(true);
    expect(old.label).toMatch(/^last seen \d\d:\d\d$/);
    expect(cmp.staff().length).toBe(2);
  });

  it('selecting person loads route', () => {
    const { http, cmp } = create();
    live(http, [staff({})]);
    cmp.select('u1');
    const req = http.expectOne(`${base}/u1/route?date=2026-12-02`);
    req.flush({ data: { points: [{ at: 'x', latitude: 1, longitude: 2 }], dutySessions: [], podPoints: [] } });
    expect(cmp.selected()!.userId).toBe('u1');
    expect(fake.setRoute).toHaveBeenLastCalledWith(expect.objectContaining({ points: expect.any(Array) }), expect.any(Function));
  });

  it('date picker limited to 30 days', () => {
    const { http, cmp } = create();
    live(http, [staff({})]);
    expect(cmp.maxDate()).toBe('2026-12-02');
    expect(cmp.minDate()).toBe('2026-11-02');
    expect(addDays(istDay(NOW), -30)).toBe('2026-11-02');
    cmp.select('u1');
    http.expectOne(`${base}/u1/route?date=2026-12-02`).flush({ data: { points: [], dutySessions: [], podPoints: [] } });
    cmp.pickDate('2026-11-01');
    http.expectNone((r) => r.url.includes('/route'));
    expect(cmp.routeError()).toContain('30 days');
    cmp.pickDate('2026-11-02');
    http.expectOne(`${base}/u1/route?date=2026-11-02`).flush({ data: { points: [], dutySessions: [], podPoints: [] } });
    expect(cmp.date()).toBe('2026-11-02');
  });

  it('stops polling on destroy and does not overlap requests', () => {
    const { fixture, http } = create();
    live(http, [staff({})]);
    vi.advanceTimersByTime(30_000);
    const pending = http.expectOne((r) => r.url === `${base}/live`);
    vi.advanceTimersByTime(30_000); // previous still in flight: no second request
    http.expectNone((r) => r.url === `${base}/live`);
    pending.flush({ data: [staff({})] });
    fixture.destroy();
    vi.advanceTimersByTime(120_000);
    http.expectNone((r) => r.url === `${base}/live`);
    expect(fake.destroy).toHaveBeenCalled();
  });

  it('shows an inline error and keeps polling when loading fails', () => {
    const { fixture, http, cmp } = create();
    http.expectOne((r) => r.url === `${base}/live`).flush({ message: 'boom' }, { status: 500, statusText: 'x' });
    fixture.detectChanges();
    expect(cmp.error()).toBeTruthy();
    vi.advanceTimersByTime(30_000);
    http.expectOne((r) => r.url === `${base}/live`).flush({ data: [] });
    expect(cmp.error()).toBeNull();
  });

  it('company admin gets a branch selector that filters the list', () => {
    const { fixture, http, cmp } = create(true);
    http.expectOne((r) => r.url === `${base}/live` && r.params.get('branchId') === 'b1').flush({ data: [] });
    fixture.detectChanges();
    expect(cmp.isAdmin()).toBe(true);
    cmp.pickBranch('');
    http.expectOne((r) => r.url === `${base}/live` && !r.params.has('branchId')).flush({ data: [] });
    cmp.pickBranch('b1');
    http.expectOne((r) => r.url === `${base}/live` && r.params.get('branchId') === 'b1').flush({ data: [] });
  });

  it('company admin starts on the first branch, not All branches', () => {
    const { fixture, http, cmp } = create(true);
    http.expectOne((r) => r.url === `${base}/live` && r.params.get('branchId') === 'b1').flush({ data: [] });
    http.expectNone((r) => r.url === `${base}/live`);
    fixture.detectChanges();
    expect(cmp.branchId()).toBe('b1');
    const sel = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(sel.value).toBe('b1');
    expect(Array.from(sel.options, (o) => o.text)).toContain('All branches');
  });

  it('live fails for 6 min: the pin goes grey with last seen', () => {
    const { http, cmp } = create();
    live(http, [staff({ lastSeenAt: '2026-12-02T10:00:00Z',
      lastPoint: { at: '2026-12-02T10:00:00Z', latitude: 1, longitude: 2, accuracyM: null } })]);
    expect((fake.setPins.mock.calls.at(-1)![0] as { grey: boolean }[])[0].grey).toBe(false);
    for (let i = 0; i < 12; i++) {
      vi.advanceTimersByTime(30_000);
      http.expectOne((r) => r.url === `${base}/live`).flush({ message: 'down' }, { status: 503, statusText: 'x' });
    }
    const pins = fake.setPins.mock.calls.at(-1)![0] as { grey: boolean; label: string }[];
    expect(pins[0].grey).toBe(true);
    expect(pins[0].label).toMatch(/^last seen \d\d:\d\d$/);
    expect(cmp.grey(cmp.staff()[0])).toBe(true);
  });

  it('a live refresh does not clear a route error', () => {
    const { http, cmp } = create();
    live(http, [staff({})]);
    cmp.select('u1');
    http.expectOne(`${base}/u1/route?date=2026-12-02`).flush({ message: 'nope' }, { status: 500, statusText: 'x' });
    expect(cmp.routeError()).toBe('nope');
    vi.advanceTimersByTime(30_000);
    live(http, [staff({})]);
    expect(cmp.error()).toBeNull();
    expect(cmp.routeError()).toBe('nope');
  });

  it('date limits move when the IST day changes while the page is open', () => {
    const { http, cmp } = create();
    live(http, [staff({})]);
    expect(cmp.maxDate()).toBe('2026-12-02');
    vi.setSystemTime(Date.parse('2026-12-02T18:31:00Z')); // 00:01 IST on 3 Dec
    vi.advanceTimersByTime(30_000);
    live(http, [staff({})]);
    expect(cmp.maxDate()).toBe('2026-12-03');
    expect(cmp.minDate()).toBe('2026-11-03');
    cmp.select('u1');
    http.expectOne(`${base}/u1/route?date=2026-12-03`).flush({ data: { points: [], dutySessions: [], podPoints: [] } });
  });

  const clerk = (over: Record<string, unknown>) => staff({
    userId: 'c1', name: 'Meena', mobile: null, kind: 'STAFF', designation: 'Accountant', placeName: 'Andheri',
    inSource: 'APP', currentDrsNumber: null, deliveredToday: 0, pendingToday: 0, ...over
  });
  type Pin = { staff: { userId: string }; grey: boolean; label: string; color: string; point: { latitude: number } };
  const lastPins = () => fake.setPins.mock.calls.at(-1)![0] as Pin[];

  it('All / Delivery / Office filter the list and the pins', () => {
    const { http, cmp } = create();
    live(http, [staff({ kind: 'DELIVERY' }), clerk({})]);
    expect(cmp.shown().map((s) => s.userId)).toEqual(['c1', 'u1']);
    cmp.pickKind('STAFF');
    expect(cmp.shown().map((s) => s.userId)).toEqual(['c1']);
    expect(lastPins().map((p) => p.staff.userId)).toEqual(['c1']);
    cmp.pickKind('DELIVERY');
    expect(cmp.shown().map((s) => s.userId)).toEqual(['u1']);
    expect(lastPins().map((p) => p.staff.userId)).toEqual(['u1']);
  });

  it('a row from an older server counts as a delivery person', () => {
    const { http, cmp } = create();
    live(http, [staff({})]);
    cmp.pickKind('DELIVERY');
    expect(cmp.shown().length).toBe(1);
  });

  it('office staff show designation and In time, no DRS line, in their own colour', () => {
    const { fixture, http } = create();
    live(http, [clerk({})]);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('Accountant · Andheri');
    expect(text).toMatch(/In since \d\d:\d\d/);
    expect(text).not.toContain('Delivered 0');
    expect(lastPins()[0].color).toBe('#7c3aed');
  });

  it('In on the website: a pin at the In place, marked no live location', () => {
    const { fixture, http } = create();
    live(http, [clerk({ inSource: 'WEB', lastPoint: null, lastSeenAt: null, inLatitude: 19.07, inLongitude: 72.87 })]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('In on website — no live location');
    const pin = lastPins()[0];
    expect(pin.point.latitude).toBe(19.07);
    expect(pin.label).toBe('In on website — no live location');
  });

  it('the page is the Staff map', () => {
    const { fixture, http } = create();
    live(http, []);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('h1')!.textContent).toBe('Staff map');
  });
});
