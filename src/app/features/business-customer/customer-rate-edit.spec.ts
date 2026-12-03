import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { CustomerRateEdit } from './customer-rate-edit';

const API = environment.apiBaseUrl;
const zone = { id: 'z1', zoneName: 'Mumbai', customerId: 'c1', locations: [{ districtId: 'd1', cityId: null }] };
const card = (extra: Record<string, unknown>) => ({
  id: 'r1', zoneId: 'z1', minChargeableWeight: 0, docketCharge: 0, mathadiCharge: 0, packCharge: 0, odaCharge: 0,
  fuelSurchargePercent: 0, fovPercent: 0, status: 'ACTIVE', slabs: [], version: 3, minFreight: 0, slabMode: 'WHOLE', ...extra });

function setUp(existing: Record<string, unknown> | null) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ zoneId: 'z1' }), queryParamMap: convertToParamMap({}) } } }] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(CustomerRateEdit);
  f.detectChanges();
  http.expectOne((r) => r.url === `${API}/pricing-zones/z1`).flush({ success: true, data: zone });
  http.match((r) => r.url.includes('service-types')).forEach((r) => r.flush({ success: true, data: { content: [] } }));
  http.match((r) => r.url === `${API}/customer-rates/zone/z1/cards`).forEach((r) => r.flush({ success: true, data: [] }));
  http.expectOne((r) => r.url === `${API}/customer-rates/zone/z1`).flush({ success: true, data: existing });
  f.detectChanges();
  return { http, f, c: f.componentInstance as unknown as Record<string, any> };
}

describe('Customer zone rate: per-package freight', () => {
  it('saves a per-package card with its rate and no weight slabs', () => {
    const { http, c } = setUp(null);
    c['form'].patchValue({ basis: 'PACKAGE', ratePerPackage: 125 });
    c['save']();
    const req = http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/customer-rates/zone/z1`);
    expect(req.request.body.ratePerPackage).toBe(125);
    expect(req.request.body.slabs).toEqual([]);
  });

  it('shows the per-package example: packages × rate, or the minimum freight when higher', () => {
    const { c } = setUp(null);
    c['form'].patchValue({ basis: 'PACKAGE', ratePerPackage: 125 });
    c['exPackages'].set(3);
    expect(c['packageExample']().freight).toBe(375);
    c['form'].patchValue({ minFreight: 500 });
    expect(c['packageExample']()).toEqual({ rate: 125, freight: 500, minApplied: true });
  });

  it('opens a saved per-package card on Per package, and a weight card sends no rate per package', () => {
    const per = setUp(card({ ratePerPackage: 125 }));
    expect(per.c['basis']()).toBe('PACKAGE');
    expect(per.c['form'].getRawValue().ratePerPackage).toBe(125);
    TestBed.resetTestingModule();

    const { http, c } = setUp(card({ slabs: [{ minWeight: 0, maxWeight: null, ratePerKg: 40, fixedRate: false }] }));
    expect(c['basis']()).toBe('WEIGHT');
    c['save']();
    const req = http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/customer-rates/zone/z1`);
    expect(req.request.body.ratePerPackage).toBeNull();
    expect(req.request.body.slabs.length).toBe(1);
  });
});
