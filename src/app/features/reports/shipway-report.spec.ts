import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ShipwayReportPage } from './shipway-report';

const row = (over: object = {}) => ({ id: 't1', shipmentId: 's1', orderId: '706696', awb: '1737738525', courier: 'Shree Anjani',
  drsNumber: 'DRS000704', handedAt: '2026-12-15T06:00:00Z', registeredAt: null, pushError: 'Shipway sent an empty answer.',
  statusCode: null, statusText: null, statusAt: null, checkedAt: null, nextCheckAt: null, outcome: 'NONE', stoppedReason: null,
  state: 'ERROR', ...over });

const report = (rows: object[]) => ({ data: { from: '2026-12-11', to: '2026-12-17',
  totals: { total: rows.length, pushed: 0, errors: 1, delivered: 0, rto: 0, flagged: 0 },
  rows: { content: rows, page: 0, size: 50, totalElements: rows.length, totalPages: 1, first: true, last: true, hasNext: false } } });

describe('ShipwayReportPage', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  it('loads the last 7 India days and shows each sent shipment with its error', () => {
    const f = TestBed.createComponent(ShipwayReportPage);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne((r) => r.url === '/api/v1/shipway/report');
    expect(req.request.params.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(req.request.params.get('to')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(req.request.params.get('state')).toBeNull();
    req.flush(report([row()]));
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('706696');
    expect(text).toContain('1737738525');
    expect(text).toContain('Shree Anjani');
    expect(text).toContain('Shipway sent an empty answer.');
    expect(text).toContain('not accepted yet');
    expect(text).toContain('Errors');
  });

  it('filters by state and resets to the first page', () => {
    const f = TestBed.createComponent(ShipwayReportPage);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.url === '/api/v1/shipway/report').flush(report([]));

    f.componentInstance.set({ state: 'TRACKING' });
    const req = http.expectOne((r) => r.url === '/api/v1/shipway/report');
    expect(req.request.params.get('state')).toBe('TRACKING');
    expect(req.request.params.get('page')).toBe('0');
    req.flush(report([row({ state: 'TRACKING', pushError: null, registeredAt: '2026-12-15T06:05:00Z', statusText: 'In Transit',
      outcome: 'NONE' })]));
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('In Transit');
    expect(text).toContain('accepted');
  });
});
