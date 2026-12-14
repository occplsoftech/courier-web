import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { TripHireChallan } from './trip-hire-challan';

describe('Trip Hire Challan: handover kept at dispatch', () => {
  const manifest = { id: 'm1', manifestNumber: 'MFT-1', bookingBranchId: 'pun', deliveryBranchId: 'nag', deliveryMode: 'BRANCH_DELIVERY',
    status: 'CREATED', coLoaderId: 'cl1', forwardingNumber: 'LR-9', bagsCount: 3, sealNumber: 'S-1', transportMode: 'ROAD' };
  const estimate = (blocked = false) => ({ pricedOn: '2026-12-14', blocked, legs: [{ leg: 'LINEHAUL', role: 'CO_LOADER', partnerName: 'Sahyadri Cargo',
    billingPartner: true, taxable: 500, gst: 0, problems: blocked ? 1 : 0, lines: [] }] });

  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data: {}, queryParamMap: new Map() } } }] });
    const f = TestBed.createComponent(TripHireChallan);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match(() => true); // page lookups (vehicles, users, branches, settings...) are not under test
    const c = f.componentInstance as unknown as Record<string, any>;
    c['selectManifest'](manifest);
    return { f, c, http };
  };

  it('starts from the loading sheet: co-loader, bags, seal and mode, and prices it with that co-loader', () => {
    const { f, c, http } = setup();
    const v = c['form'].getRawValue();
    expect([v.coLoaderId, v.bagsCount, v.sealNumber, v.transportMode]).toEqual(['cl1', 3, 'S-1', 'ROAD']);
    const est = http.expectOne((r) => r.url.endsWith('/manifests/m1/cost-estimate'));
    expect(est.request.params.get('coLoaderId')).toBe('cl1');
    est.flush({ data: estimate() });
    f.detectChanges();
    expect(f.nativeElement.querySelector('#thc-est')?.textContent).toContain('₹500.00');
    // With a co-loader our own vehicle and driver are optional.
    expect(c['form'].valid).toBe(true);
  });

  it('dispatch sends the handover back, so the co-loader is billed and nothing on the sheet is cleared', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url.endsWith('/cost-estimate')).flush({ data: estimate() });
    c['manifestShipments'].set([{ id: 's1' }]);
    c['c']('sealNumber').setValue(' S-2 ');
    c['dispatch']();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/shipment-movement/dispatch'));
    expect(req.request.body).toEqual(expect.objectContaining({ manifestId: 'm1', vehicleId: null, driverUserId: null, coLoaderId: 'cl1',
      forwardingNumber: 'LR-9', bagsCount: 3, sealNumber: 'S-2', transportMode: 'ROAD' }));
  });

  it('without a co-loader the vehicle and driver are required again, and the estimate drops the linehaul', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url.endsWith('/cost-estimate')).flush({ data: estimate() });
    c['c']('coLoaderId').setValue(null);
    const est = http.expectOne((r) => r.url.endsWith('/cost-estimate'));
    expect(est.request.params.has('coLoaderId')).toBe(false);
    est.flush({ data: { pricedOn: '2026-12-14', blocked: false, legs: [] } });
    expect(c['form'].valid).toBe(false);
    c['c']('vehicleId').setValue('v1');
    c['c']('driverUserId').setValue('u1');
    expect(c['form'].valid).toBe(true);
  });

  it('a manifest with parcels that have no rate cannot be dispatched from here', () => {
    const { f, c, http } = setup();
    http.expectOne((r) => r.url.endsWith('/cost-estimate')).flush({ data: estimate(true) });
    c['manifestShipments'].set([{ id: 's1' }]);
    f.detectChanges();
    const btn = [...f.nativeElement.querySelectorAll('app-button')].find((b: Element) => b.textContent?.includes('Dispatch')) as HTMLElement;
    expect(btn.querySelector('button')?.disabled).toBe(true);
  });
});
