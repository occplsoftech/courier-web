import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PermissionService } from '@core/auth/permission.service';
import { defaultSlabs, isDocumentPackage, laneHeading, RateCardForm } from './rate-card-form';

describe('rate card lane defaults', () => {
  it('tells Document from Non Document package types', () => {
    expect(isDocumentPackage('Document (DOC)')).toBe(true);
    expect(isDocumentPackage('Non Document (NONDOC)')).toBe(false);
    expect(isDocumentPackage('Non-Document')).toBe(false);
    expect(isDocumentPackage('Parcel (PCL)')).toBe(false);
  });

  it('starts a Document lane at 500 g fixed, then every extra 500 g', () => {
    expect(defaultSlabs(true)).toEqual([
      { weightFromKg: 0.001, weightToKg: 0.5, rateType: 'FIXED', rate: 0, stepKg: null },
      { weightFromKg: 0.501, weightToKg: 9999, rateType: 'PER_EXTRA_KG', rate: 0, stepKg: 0.5 }
    ]);
  });

  it('starts a Non Document lane at 500 g fixed, then every extra 1 kg', () => {
    expect(defaultSlabs(false)[1]).toEqual({ weightFromKg: 0.501, weightToKg: 9999, rateType: 'PER_EXTRA_KG', rate: 0, stepKg: 1 });
  });

  it('keeps the general template until a package type is chosen', () => {
    expect(defaultSlabs().length).toBe(4);
  });

  it('names the from zone in the lane heading', () => {
    expect(laneHeading(false, 'PUNE')).toBe('Add a lane from PUNE');
    expect(laneHeading(true, 'PUNE')).toBe('Edit lane from PUNE');
    expect(laneHeading(false, null)).toBe('Add a lane');
  });
});

describe('reverse pickup tick', () => {
  const open = (customerId: string | null) => {
    TestBed.configureTestingModule({
      imports: [RateCardForm],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
        { provide: PermissionService, useValue: { canAccess: () => true, has: () => true } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'c1' }), queryParamMap: convertToParamMap({}) } } }]
    });
    const f = TestBed.createComponent(RateCardForm);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/tariff-rate-cards/c1')).flush({ success: true, data: {
      id: 'c1', code: 'CUST-A-PUNE', name: 'A rates', fromZoneId: 'z1', fromZoneCode: 'PUNE', effectiveFrom: '2025-04-01', gstPercent: 18,
      totalRounding: 'NEAREST_RUPEE', status: 'ACTIVE', laneCount: 0, chargeCount: 0, lanes: [], charges: [], version: 3, customerId, reversePickup: !!customerId } });
    f.detectChanges();
    return { f, http, el: f.nativeElement as HTMLElement };
  };
  const save = (f: ReturnType<typeof open>['f'], http: HttpTestingController) => {
    (f.componentInstance as unknown as { saveHead(): void }).saveHead();
    return http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/tariff-rate-cards/c1')).request.body;
  };

  it("is on for a customer's card and can be switched off", () => {
    const { f, http, el } = open('cu1');
    const box = el.querySelector<HTMLInputElement>('.rev input')!;
    expect(box.checked).toBe(true);
    box.click();
    expect(save(f, http)).toMatchObject({ reversePickup: false, version: 3 });
  });

  it("is not on the company's own card", () => {
    const { f, http, el } = open(null);
    expect(el.querySelector('.rev')).toBeNull();
    expect(save(f, http)).not.toHaveProperty('reversePickup');
  });
});
