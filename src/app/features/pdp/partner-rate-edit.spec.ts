import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { PartnerRateEdit } from './partner-rate-edit';

describe('Partner rate: Test a quote', () => {
  it('clears the result as soon as the weight or ODA changes, and drops an answer for older inputs', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ branchId: 'b1' }), queryParamMap: convertToParamMap({}) } } }] });
    const http = TestBed.inject(HttpTestingController);
    // Not rendered: only the quote tester's state is under test.
    const c = TestBed.createComponent(PartnerRateEdit).componentInstance as unknown as Record<string, any>;
    c['editing'].set({ id: 'r1', districtId: 'd1' });
    const calc = (r: { url: string }) => r.url === `${environment.apiBaseUrl}/pdp-rates/calculate`;
    const answer = { success: true, data: { chargeableWeight: 10, ratePerKg: 5, weightCharge: 50, mathadiCharge: 0, odaCharge: 0, total: 50 } };

    c['quote']();
    http.expectOne(calc).flush(answer);
    expect(c['result']()).toBeTruthy();
    c['qWeight'].setValue(15);
    expect(c['result']()).toBeNull();

    c['quote']();
    http.expectOne(calc).flush(answer);
    c['toggleOda']();
    expect(c['result']()).toBeNull();

    c['quote']();
    const late = http.expectOne(calc);
    c['qWeight'].setValue(20);
    late.flush(answer);
    expect(c['result']()).toBeNull();
  });
});
