import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { SettingsPage } from './settings-page';

describe('SettingsPage credit customer GST %', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  const load = (finance: Record<string, number>) => {
    const f = TestBed.createComponent(SettingsPage);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match((r) => r.url.endsWith('/company-settings')).forEach((r) => r.flush({ success: true, data: { finance } }));
    f.detectChanges();
    return { f, http, c: f.componentInstance as unknown as Record<string, any> };
  };

  it('loads customerGstPercentage next to gstPercentage, defaulting to 18', () => {
    expect(load({ gstPercentage: 5, customerGstPercentage: 12 }).c['customerGstPercentageInput']()).toBe(12);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const { c } = load({ gstPercentage: 5 });
    expect(c['customerGstPercentageInput']()).toBe(18);
    expect(c['gstPercentageInput']()).toBe(5);
  });

  it('saves finance.customerGstPercentage on its own, leaving gstPercentage out', () => {
    const { c, http } = load({ gstPercentage: 5, customerGstPercentage: 18 });
    c['customerGstPercentageInput'].set(12.5);
    c['saveCustomerGstPercentage']();
    const req = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/company-settings/finance'));
    expect(req.request.body).toEqual({ customerGstPercentage: 12.5 });
    req.flush({ success: true, data: { finance: { gstPercentage: 5, customerGstPercentage: 12.5 } } });
    expect(c['savingCustomerGst']()).toBe(false);
  });
});
