import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PermissionService } from '@core/auth/permission.service';
import { defaultSlabs, isDocumentPackage, laneHeading, RateCardForm } from './rate-card-form';
import { ZoneTariffService } from './zone-tariff.service';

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

describe('city, district and state rates', () => {
  const lane = <T extends object>(extra: T, rate: number) => ({ toZoneId: 'z2', toZoneCode: 'VIDHARBHA', serviceTypeId: 's1', serviceTypeCode: 'SURFACE',
    packageTypeId: 'p1', packageTypeCode: 'NONDOC', slabs: [{ weightFromKg: 0.001, weightToKg: 20, rateType: 'FIXED', rate, stepKg: null }], ...extra });
  const CITY = lane({ toStateId: 'mh', toStateName: 'Maharashtra', toCityId: 'amr', toCityName: 'Amravati' }, 300);
  const STATE = lane({ toStateId: 'mh', toStateName: 'Maharashtra' }, 400);
  const DISTRICT = lane({ toStateId: 'mh', toStateName: 'Maharashtra', toDistrictId: 'd1', toDistrictName: 'Amravati' }, 350);
  const card = (lanes: object[]) => ({ success: true, data: { id: 'c1', code: 'CUST-A-PUNE', name: 'A rates', fromZoneId: 'z1', fromZoneCode: 'PUNE',
    effectiveFrom: '2025-04-01', gstPercent: 18, totalRounding: 'NEAREST_RUPEE', status: 'ACTIVE', laneCount: lanes.length, chargeCount: 0, lanes,
    charges: [], version: 3, customerId: 'cu1' } });
  type Page = { rows(): { key: string; lane: object }[]; setRate(r: object, v: number): void; saveChanges(): void; editLane(l: object): void;
    saveLane(): void; laneTo: { setValue(v: string): void }; laneService: { setValue(v: string): void }; lanePackage: { setValue(v: string): void };
    laneState: { setValue(v: string): void }; laneDistrict: { setValue(v: string): void }; laneCity: { setValue(v: string): void };
    canSaveLane(): boolean };

  const open = (lanes: object[]) => {
    TestBed.configureTestingModule({
      imports: [RateCardForm],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
        { provide: PermissionService, useValue: { canAccess: () => true, has: () => true } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'c1' }), queryParamMap: convertToParamMap({}) } } }]
    });
    const f = TestBed.createComponent(RateCardForm);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/tariff-rate-cards/c1')).flush(card(lanes));
    f.detectChanges();
    const put = () => http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/tariff-rate-cards/c1/lanes'));
    return { f, http, put, page: f.componentInstance as unknown as Page, text: () => (f.nativeElement as HTMLElement).textContent ?? '' };
  };

  it('shows whose rate each lane is', () => {
    const { text } = open([CITY, STATE, lane({}, 500)]);
    expect(text()).toContain('Amravati, Maharashtra');
    expect(text()).toContain('All of Maharashtra');
  });

  it("changes only the city's rate, not the state's or the zone's", () => {
    const { page, put } = open([CITY, STATE, lane({}, 500)]);
    expect(new Set(page.rows().map((r) => r.key)).size).toBe(3);
    page.setRate(page.rows()[0], 310);
    page.saveChanges();
    expect(put().request.body).toMatchObject({ toZoneId: 'z2', toStateId: 'mh', toCityId: 'amr', slabs: [{ rate: 310 }] });
  });

  it('keeps the city when a lane is edited in the form', () => {
    const { page, put } = open([CITY]);
    page.editLane(CITY);
    page.saveLane();
    expect(put().request.body).toMatchObject({ toStateId: 'mh', toCityId: 'amr' });
  });

  it('adds a rate for the place picked: a city, or the whole district when no city is picked', () => {
    const { page, put } = open([]);
    page.laneTo.setValue('z2'); page.laneService.setValue('s1'); page.lanePackage.setValue('p1');
    page.laneState.setValue('mh'); page.laneDistrict.setValue('d1');
    expect(page.canSaveLane()).toBe(true);
    page.saveLane();
    const district = put();
    expect(district.request.body).toMatchObject({ toZoneId: 'z2', toStateId: 'mh', toDistrictId: 'd1', toCityId: null });
    district.flush(card([DISTRICT]));

    page.laneTo.setValue('z2'); page.laneService.setValue('s1'); page.lanePackage.setValue('p1');
    page.laneState.setValue('mh'); page.laneDistrict.setValue('d1'); page.laneCity.setValue('amr');
    page.saveLane();
    expect(put().request.body).toMatchObject({ toZoneId: 'z2', toStateId: 'mh', toDistrictId: null, toCityId: 'amr' });
  });

  it("shows, changes, edits and removes a district's rate as its own lane", () => {
    const { f, http, page, put, text } = open([CITY, DISTRICT, STATE]);
    expect(text()).toContain('All of Amravati district, Maharashtra');
    expect(new Set(page.rows().map((r) => r.key)).size).toBe(3);
    page.setRate(page.rows()[1], 360);
    page.saveChanges();
    const saved = put();
    expect(saved.request.body).toMatchObject({ toStateId: 'mh', toDistrictId: 'd1', toCityId: null, slabs: [{ rate: 360 }] });
    saved.flush(card([CITY, DISTRICT, STATE]));
    page.editLane(DISTRICT);
    page.saveLane();
    expect(put().request.body).toMatchObject({ toStateId: 'mh', toDistrictId: 'd1', toCityId: null });

    TestBed.inject(ZoneTariffService).deleteLane('c1', DISTRICT).subscribe();
    const gone = http.expectOne((r) => r.method === 'DELETE');
    expect(gone.request.urlWithParams).toContain('toDistrictId=d1');
    f.destroy();
  });
});
