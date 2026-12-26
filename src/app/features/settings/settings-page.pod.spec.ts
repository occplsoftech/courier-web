import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { SettingsPage } from './settings-page';

describe('SettingsPage POD photo required', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  const load = (shipment: Record<string, unknown>) => {
    const f = TestBed.createComponent(SettingsPage);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match((r) => r.url.endsWith('/company-settings')).forEach((r) => r.flush({ success: true, data: { shipment } }));
    f.detectChanges();
    return { f, http, c: f.componentInstance as unknown as Record<string, any> };
  };

  it('loads podPhotoRequired, off when the server leaves it out', () => {
    expect(load({ podPhotoRequired: true }).c['podPhotoRequiredInput']()).toBe(true);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    expect(load({}).c['podPhotoRequiredInput']()).toBe(false);
  });

  it('saves shipment.podPhotoRequired on its own and rolls back on error', () => {
    const { c, http } = load({ podPhotoRequired: false });
    c['onPodPhotoRequiredToggle']({ target: { checked: true } } as unknown as Event);
    const req = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/company-settings/shipment'));
    expect(req.request.body).toEqual({ podPhotoRequired: true });
    req.flush({ success: true, data: { shipment: { podPhotoRequired: true } } });
    expect(c['savingPodPhotoRequired']()).toBe(false);
    expect(c['podPhotoRequiredInput']()).toBe(true);

    c['onPodPhotoRequiredToggle']({ target: { checked: false } } as unknown as Event);
    http.expectOne((r) => r.method === 'PATCH').flush({ message: 'no' }, { status: 500, statusText: 'err' });
    expect(c['podPhotoRequiredInput']()).toBe(true);
  });

  it('allow credit booking without a rate: off when left out, saved on its own, rolled back on error', () => {
    const { c, http } = load({});
    expect(c['bookingWithoutRateInput']()).toBe(false);
    c['onBookingWithoutRateToggle']({ target: { checked: true } } as unknown as Event);
    const req = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/company-settings/shipment'));
    expect(req.request.body).toEqual({ allowBookingWithoutRate: true });
    req.flush({ success: true, data: { shipment: { allowBookingWithoutRate: true } } });
    expect(c['bookingWithoutRateInput']()).toBe(true);
    c['onBookingWithoutRateToggle']({ target: { checked: false } } as unknown as Event);
    http.expectOne((r) => r.method === 'PATCH').flush({ message: 'no' }, { status: 500, statusText: 'err' });
    expect(c['bookingWithoutRateInput']()).toBe(true);
  });
});
