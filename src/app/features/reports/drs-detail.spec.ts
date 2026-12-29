import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { DrsDetailPage } from './drs-detail';

describe('DRS Detail', () => {
  function render(selfMade: boolean): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(DrsDetailPage);
    const c = f.componentInstance as unknown as Record<string, any>;
    f.detectChanges(); // ngOnInit starts a load; the detail below stands in for its answer
    c['detail'].set({ deliveryUserId: 'u1', deliveryBranchId: 'b', runDate: '2026-12-10', drsNumber: 'DRS000002', shipments: [], selfMade });
    c['loading'].set(false);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('shows Self DRS on a run the delivery boy made himself', () => {
    expect(render(true).querySelector('.self-drs')?.textContent?.trim()).toBe('Self DRS');
  });

  it('shows no Self DRS mark on an office run', () => {
    expect(render(false).querySelector('.self-drs')).toBeNull();
  });
});

describe('DRS Detail: partner status from Shipway', () => {
  const row = (partnerStatus: unknown) => ({ shipmentId: 's1', shipmentNumber: 'OC1', trackingNumber: 'OC1', receiverName: 'R', receiverAddress: 'A',
    receiverContact: '1', paymentModeId: 'p', netAmount: 10, status: 'OUT_FOR_DELIVERY', deliveredAt: null, forwarderNumber: 'BD1', partnerStatus });

  function render(rows: unknown[], coLoader = true) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: {
        params: { deliveryUserId: '-', deliveryBranchId: 'b', runDate: '2026-12-14' },
        queryParamMap: convertToParamMap(coLoader ? { coLoader: 'c1', drs: 'DRS000123' } : { drs: 'DRS000123' }) } } }] });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(DrsDetailPage);
    const c = f.componentInstance as unknown as Record<string, any>;
    f.detectChanges();
    c['detail'].set({ deliveryUserId: null, deliveryBranchId: 'b', runDate: '2026-12-14', drsNumber: 'DRS000123', shipments: rows, selfMade: false });
    c['loading'].set(false);
    f.detectChanges();
    return { f, c, http, el: f.nativeElement as HTMLElement };
  }

  it('shows the partner status column with the courier and a flagged note', () => {
    const { el } = render([row({ courier: 'Bluedart', code: 'LOST', text: 'Shipment Lost', at: null, checkedAt: '2026-12-14T04:00:00Z', outcome: 'FLAGGED', error: null })]);
    const cell = el.querySelector('[data-partner]') as HTMLElement;
    expect(cell.textContent).toContain('Shipment Lost');
    expect(cell.textContent).toContain('Bluedart');
    expect(cell.classList.contains('partner--flag')).toBe(true);
  });

  it('shows the booking date, and the total stays under Amount', () => {
    const { el } = render([{ ...row(null), bookingDate: '2026-12-10' }]);
    const heads = Array.from(el.querySelectorAll('thead th')).map((h) => (h.querySelector('.sort') ?? h).textContent!.trim());
    const cells = Array.from(el.querySelectorAll('tbody tr:first-child td')).map((c) => c.textContent!.trim());
    expect(cells[heads.indexOf('Booking Date')]).toBe('10-12-2026');
    expect(cells.length).toBe(heads.length);
    expect(el.querySelectorAll('tfoot td')[heads.indexOf('Amount')].textContent!.trim()).toBe('₹10.00');
  });

  it('Check now asks Shipway about this DRS', () => {
    const { el, http } = render([row(null)]);
    const host = el.querySelector('[data-check-now]') as HTMLElement;
    expect(host).not.toBeNull();
    (host.querySelector('button') ?? host).click();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.includes('/shipway/check'));
    expect(req.request.urlWithParams).toContain('drsNumber=DRS000123');
  });

  it('a delivery-user run with forwarding numbers ("Dns Bluedart") gets Partner status and Check now', () => {
    const { el } = render([row({ courier: 'Bluedart', code: 'INT', text: 'In Transit', at: null, checkedAt: null, outcome: 'NONE', error: null })], false);
    expect(el.querySelector('[data-check-now]')).not.toBeNull();
    expect(el.querySelector('[data-partner]')?.textContent).toContain('In Transit');
  });

  it('has no Check now on a delivery-user run nobody tracks yet', () => {
    const { el } = render([row(null)], false);
    expect(el.querySelector('[data-check-now]')).toBeNull();
    expect(el.querySelector('[data-partner]')).toBeNull();
  });

  it('has no Check now or Partner status on a run without forwarding numbers', () => {
    const { el } = render([{ ...row(null), forwarderNumber: null }], false);
    expect(el.querySelector('[data-check-now]')).toBeNull();
    expect(el.querySelector('[data-partner]')).toBeNull();
  });
});
