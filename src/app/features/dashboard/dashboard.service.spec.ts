import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { DashboardService } from './dashboard.service';

function setup() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  return { svc: TestBed.inject(DashboardService), http: TestBed.inject(HttpTestingController) };
}

const answerOthers = (http: HttpTestingController) => {
  http.match((r) => r.url.includes('/dashboard')).forEach((r) => r.flush({ success: true, data: { statistics: {} } }));
  http.match((r) => r.url.includes('/branches')).forEach((r) => r.flush({ success: true, data: { content: [], totalElements: 0, totalPages: 0 } }));
};

describe('DashboardService: my outstanding cash', () => {
  it('a branch dashboard takes the signed-in user\'s own closing outstanding from today\'s User Performance report', () => {
    const { svc, http } = setup();
    let got: number | null | undefined;
    svc.load('BRANCH_OPERATOR', undefined, 'me').subscribe((d) => (got = d.statistics.myOutstanding));
    answerOthers(http);
    const req = http.expectOne((r) => r.url.endsWith('/branch-wallet/user-performance'));
    expect(req.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(req.request.params.get('to')).toBe(req.request.params.get('from'));
    req.flush({ success: true, data: { rows: [{ userId: 'other', closingOutstanding: 900 }, { userId: 'me', closingOutstanding: 1250.5 }] } });
    expect(got).toBe(1250.5);
  });

  it('also carries what the user already sent for approval', () => {
    const { svc, http } = setup();
    let awaiting: number | null | undefined;
    svc.load('BRANCH_MANAGER', undefined, 'me').subscribe((d) => (awaiting = d.statistics.myAwaitingApproval));
    answerOthers(http);
    http.expectOne((r) => r.url.endsWith('/user-performance'))
      .flush({ success: true, data: { rows: [{ userId: 'me', closingOutstanding: 240, awaitingApproval: 50 }] } });
    expect(awaiting).toBe(50);
  });

  it('no row for the user is zero; a failed report leaves the tile empty; a company dashboard does not ask', () => {
    const a = setup();
    let none: number | null | undefined;
    a.svc.load('BRANCH_MANAGER', undefined, 'me').subscribe((d) => (none = d.statistics.myOutstanding));
    answerOthers(a.http);
    a.http.expectOne((r) => r.url.endsWith('/user-performance')).flush({ success: true, data: { rows: [] } });
    expect(none).toBe(0);

    let failed: number | null | undefined = 5;
    a.svc.load('BRANCH_MANAGER', undefined, 'me').subscribe((d) => (failed = d.statistics.myOutstanding));
    answerOthers(a.http);
    a.http.expectOne((r) => r.url.endsWith('/user-performance')).flush({ message: 'no' }, { status: 403, statusText: 'Forbidden' });
    expect(failed).toBeNull();

    a.svc.load('COMPANY', undefined, 'me').subscribe();
    answerOthers(a.http);
    a.http.expectNone((r) => r.url.endsWith('/user-performance'));
  });
});
