import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { NO_SETTINGS } from '@features/charges-master/booking-charge.service';
import { ShipmentCreate } from './shipment-create';

describe("ShipmentCreate: a business customer's CFT", () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  it('divides by the customer\'s CFT on the chosen service type, else by the service type\'s own divisor', () => {
    const c = TestBed.createComponent(ShipmentCreate).componentInstance as unknown as Record<string, any>;
    const http = TestBed.inject(HttpTestingController);
    const answer = (cftSurface: number | null) => http.match((r) => r.url.includes('/customers/cust-1/settings'))
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ success: true, data: { own: NO_SETTINGS, effective: { ...NO_SETTINGS, cftSurface, cftAir: 6000 } } }));
    TestBed.tick(); // the screen starts first, with no service type chosen
    c['serviceTypeDivisors'].set(new Map([['srf', 4000], ['prm', 4000], ['air', 5000]]));
    c['airServiceTypes'].set(new Set(['air']));
    c['chosenServiceTypeId'].set('srf');
    TestBed.tick();
    expect(c['volumetricDivisor']()).toBe(4000);

    c['selectedBusinessCustomer'].set('cust-1');
    TestBed.tick();
    answer(2700);
    expect(c['volumetricDivisor']()).toBe(2700);

    c['chosenServiceTypeId'].set('prm');
    TestBed.tick();
    expect(c['volumetricDivisor']()).toBe(4000); // not the previous mode's CFT while this one loads
    answer(5000);
    expect(c['volumetricDivisor']()).toBe(5000);

    c['chosenServiceTypeId'].set('air');
    TestBed.tick();
    answer(5000);
    expect(c['volumetricDivisor']()).toBe(6000);

    c['chosenPackageTypeId'].set('doc');
    TestBed.tick();
    expect(http.match((r) => r.urlWithParams.endsWith('/customers/cust-1/settings?serviceTypeId=air&packageTypeId=doc')).length).toBe(1);

    c['selectedBusinessCustomer'].set('');
    TestBed.tick();
    expect(c['volumetricDivisor']()).toBe(5000);
  });
});
