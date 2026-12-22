import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { environment } from '@env/environment';
import { RateCardEditor } from './rate-card-editor';
import { RateCardList, cardBucket } from './rate-card-list';
import { CardSummary, CardView, blankCard, blankLine, fieldsFor, laneText, nextSlab, statusLabel, toCardForm, toRequest } from './rate-card.model';
import { subjectLink } from '../approvals/approval.model';

const API = environment.apiBaseUrl;

const summary = (over: Partial<CardSummary> = {}): CardSummary => ({
  id: 'c1', partnerId: 'p1', partnerName: 'Pune Express', partnerRole: 'VENDOR', cardVersion: 1, validFrom: '2026-01-01',
  validTo: null, status: 'APPROVED', source: 'MANUAL', billingUnit: 'SHIPMENT_LR', gstType: 'NONE', gstRate: 0, approvalId: null,
  updatedAt: null, ...over
});

const view = (over: Partial<CardView> = {}): CardView => ({
  card: summary({ status: 'DRAFT' }), weightType: 'CHARGEABLE', volumetricDivisor: 4500, cftFactor: null, compareLevel: 'PIECE',
  roundingStep: 0.5, notes: null, previousCardId: null, submittedAt: null, approvedAt: null, canEdit: true,
  lines: [{
    id: 'l1', leg: 'LAST_MILE', destPincodes: '411001,411002', originCityId: null, originCityName: null, destCityId: null,
    destCityName: null, destDistrictId: null, destDistrictName: null, destZone: null, laneLabel: 'Pincodes 411001, 411002',
    basis: 'SLAB_KG', rate: null, boxRate: null, minKg: 3, minCharge: null, excessRate: null, baseAmount: null, baseKg: null,
    extraKgStep: null, pct: null, fallbackBasis: null, fallbackRate: null, slabs: [{ fromKg: 0, toKg: 10, rate: 8 }, { fromKg: 10, toKg: null, rate: 6 }]
  }],
  addons: [{ leg: null, code: 'FUEL', calc: 'PCT_OF_FREIGHT', value: 10, minValue: null }], shares: [], ...over
});

function setup<T>(cmp: Type<T>, id: string | null = null) {
  const params = new BehaviorSubject(convertToParamMap(id ? { id } : {}));
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: params.value }, paramMap: params } }]
  });
  const f = TestBed.createComponent(cmp);
  f.detectChanges();
  return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController),
    /** The address changes while the page stays open, as Angular does between /new and /:id. */
    goTo: (to: string) => { params.next(convertToParamMap({ id: to })); f.detectChanges(); } };
}

describe('Rate card model', () => {
  it('buckets and names card states', () => {
    expect(cardBucket(summary(), '2026-12-11')).toBe('IN_USE');
    expect(cardBucket(summary({ validTo: '2026-06-30' }), '2026-12-11')).toBe('OLD');
    expect(cardBucket(summary({ status: 'PENDING_APPROVAL' }), '2026-12-11')).toBe('PENDING_APPROVAL');
    expect(statusLabel(summary({ validFrom: '2027-01-01' }), '2026-12-11')).toBe('Approved · starts later');
    expect(statusLabel(summary({ validTo: '2026-06-30' }), '2026-12-11')).toBe('Ended');
    expect(statusLabel(summary({ status: 'DRAFT' }), '2026-12-11')).toBe('Draft');
  });

  it('round-trips a card and sends only the lane and fields in use', () => {
    const f = toCardForm(view());
    expect(f.lines[0].lane).toBe('PINCODES');
    expect(f.lines[0].destPincodes).toBe('411001, 411002');
    f.lines[0].rate = 99; // stale value from another basis
    f.lines[0].destZone = 'WEST'; // not the chosen lane
    const r = toRequest(f);
    expect(r.lines[0]).toEqual(expect.objectContaining({ destPincodes: '411001, 411002', destZone: null, rate: null, minKg: 3, basis: 'SLAB_KG' }));
    expect(r.lines[0].slabs.length).toBe(2);
    expect(r.addons).toEqual([{ leg: null, code: 'FUEL', calc: 'PCT_OF_FREIGHT', value: 10, minValue: null }]);
  });

  it('drops the volumetric settings on an actual-weight card and GST rate when there is none', () => {
    const f = blankCard('p1', 'CO_LOADER', '2026-12-11');
    expect(f.billingUnit).toBe('MANIFEST_LR');
    expect(f.lines[0].leg).toBe('LINEHAUL');
    f.weightType = 'ACTUAL';
    f.gstType = 'NONE';
    f.gstRate = 18;
    const r = toRequest(f);
    expect(r.volumetricDivisor).toBeNull();
    expect(r.gstRate).toBeNull();
  });

  it('knows the fields of each basis and follows on slabs', () => {
    expect(fieldsFor('SLAB_KG')).toContain('slabs');
    expect(fieldsFor('PCT_OF_FORWARD')).toContain('fallback');
    expect(fieldsFor('FREE')).toEqual([]);
    expect(nextSlab([])).toEqual({ fromKg: 0, toKg: null, rate: null });
    expect(nextSlab([{ fromKg: 0, toKg: 5, rate: 10 }])).toEqual({ fromKg: 5, toKg: null, rate: null });
  });

  it('describes a lane', () => {
    const l = blankLine();
    expect(laneText(l)).toBe('Everywhere else');
    l.lane = 'CITY'; l.destCityName = 'Mumbai'; l.originCityName = 'Pune';
    expect(laneText(l)).toBe('City Mumbai · from Pune');
  });

  it('links approvals to what they approve', () => {
    expect(subjectLink({ subjectType: 'RATE_CARD', subjectId: 'c1' }, false)).toEqual(['/vendor-billing/rate-cards', 'c1']);
    expect(subjectLink({ subjectType: 'PARTNER_BANK', subjectId: 'p1' }, true)).toEqual(['/vendor-billing/partners', 'p1']);
    expect(subjectLink({ subjectType: 'PARTNER_BANK', subjectId: 'p1' }, false)).toBeNull();
  });
});

describe('RateCardList', () => {
  it('lists cards and filters by status', () => {
    const { f, c, http } = setup(RateCardList);
    http.expectOne(`${API}/rate-cards`).flush({ success: true, data: [summary(), summary({ id: 'c2', cardVersion: 2, status: 'DRAFT' })] });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Pune Express');
    c['status'].set('DRAFT');
    expect(c['shown']().map((x: CardSummary) => x.id)).toEqual(['c2']);
  });

  it('copies PDP rates and shows the report', () => {
    const { f, http } = setup(RateCardList);
    http.expectOne(`${API}/rate-cards`).flush({ success: true, data: [] });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    (f.nativeElement.querySelector('.head-acts button') as HTMLButtonElement).click();
    http.expectOne({ method: 'POST', url: `${API}/rate-cards/copy-from-pdp` }).flush({ success: true, data: {
      created: 1, skipped: 1, partners: [
        { partner: 'Pune Express', result: 'CREATED', cardId: 'c9', lines: 3, notes: [] },
        { partner: 'Nashik Movers', result: 'SKIPPED', cardId: null, lines: 0, notes: ['No current PDP rates.'] }] } });
    http.expectOne(`${API}/rate-cards`).flush({ success: true, data: [] });
    f.detectChanges();
    const text = f.nativeElement.textContent;
    expect(text).toContain('1 draft card(s) made, 1 partner(s) skipped');
    expect(text).toContain('No current PDP rates.');
  });
});

describe('RateCardEditor', () => {
  it('starting a new version opens the draft in place of the approved card', () => {
    const { c, http, f, goTo } = setup(RateCardEditor, 'c1');
    const el = f.nativeElement as HTMLElement;
    http.expectOne(`${API}/rate-cards/c1`).flush({ success: true, data: view({ card: summary(), canEdit: false }) });
    f.detectChanges();
    expect(c['editable']()).toBe(false);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation((to) => { goTo(to[1]); return Promise.resolve(true); });
    c['newVersion']();
    const draft = view({ card: summary({ id: 'c2', cardVersion: 2, status: 'DRAFT' }) });
    http.expectOne({ method: 'POST', url: `${API}/rate-cards/c1/new-version` }).flush({ success: true, data: draft });
    expect(c['editable']()).toBe(false); // nothing to edit until the draft has loaded
    http.expectOne(`${API}/rate-cards/c2`).flush({ success: true, data: draft });
    f.detectChanges();
    expect(c['view']().card.cardVersion).toBe(2);
    expect(el.textContent).toContain('Save draft');
    c['save']();
    http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/rate-cards/c2`).flush({ success: true, data: draft });
  });

  it('edits a draft and saves it', () => {
    const { f, c, http } = setup(RateCardEditor, 'c1');
    http.expectOne(`${API}/rate-cards/c1`).flush({ success: true, data: view() });
    f.detectChanges();
    expect((f.nativeElement.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(false);
    c['addLine']();
    const key = c['f']().lines[1].key;
    c['patch'](key, { basis: 'SLAB_KG' });
    expect(c['f']().lines[1].slabs).toEqual([{ fromKg: 0, toKg: null, rate: null }]);
    c['save']();
    const req = http.expectOne({ method: 'PUT', url: `${API}/rate-cards/c1` });
    expect(req.request.body.lines.length).toBe(2);
    req.flush({ success: true, data: view() });
  });

  it('shows an approved card read-only', () => {
    const { f, http } = setup(RateCardEditor, 'c1');
    http.expectOne(`${API}/rate-cards/c1`).flush({ success: true, data: view({ canEdit: false, card: summary() }) });
    f.detectChanges();
    expect((f.nativeElement.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    expect(f.nativeElement.textContent).toContain('An approved card is never edited');
    expect(f.nativeElement.textContent).not.toContain('Save draft');
  });

  it('saves then sends for approval', () => {
    const { f, c, http } = setup(RateCardEditor, 'c1');
    http.expectOne(`${API}/rate-cards/c1`).flush({ success: true, data: view() });
    f.detectChanges();
    c['submit']();
    http.expectOne({ method: 'PUT', url: `${API}/rate-cards/c1` }).flush({ success: true, data: view() });
    http.expectOne({ method: 'POST', url: `${API}/rate-cards/c1/submit` })
      .flush({ success: true, data: view({ canEdit: false, card: summary({ status: 'PENDING_APPROVAL' }) }) });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Waiting for approval');
  });

  it('picks a city lane by pincode and prices a sample', () => {
    const { f, c, http } = setup(RateCardEditor, 'c1');
    http.expectOne(`${API}/rate-cards/c1`).flush({ success: true, data: view() });
    f.detectChanges();
    const key = c['f']().lines[0].key;
    c['patch'](key, { lane: 'CITY' });
    c['find'](key, 'CITY', '400001');
    http.expectOne(`${API}/rate-cards/lane-lookup?pincode=400001`).flush({ success: true, data: {
      pincode: '400001', placeName: 'Fort', cityId: 'mum', cityName: 'Mumbai', districtId: 'd', districtName: 'Mumbai', zone: 'WEST', oda: false } });
    expect(c['f']().lines[0].destCityName).toBe('Mumbai');

    c['parcel'](0, { pieces: [{ actualKg: 2.4, l: null, w: null, h: null }] });
    c['simDest'].set('411001');
    c['simulate']();
    const sim = http.expectOne({ method: 'POST', url: `${API}/rate-cards/c1/simulate` });
    expect(sim.request.body).toEqual(expect.objectContaining({ leg: 'LAST_MILE', destPincode: '411001' }));
    sim.flush({ success: true, data: { destination: null, origin: null, result: {
      leg: 'LAST_MILE', lineId: 'l1', laneLevel: 'PINCODE', laneLabel: 'Pincodes 411001', basis: 'SLAB_KG', billedKg: 3, boxes: 1,
      freight: 24, addons: [], total: 26.4, billedKgByParcel: {}, steps: ['Freight: 3 kg × 8 = 24.00'] } } });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Total ₹26.40');
    expect(f.nativeElement.textContent).toContain('Freight: 3 kg × 8 = 24.00');
  });

  it('ticks business customers on a monthly fixed line and sends only what the mode uses', () => {
    const { f, c, http } = setup(RateCardEditor, 'c1');
    http.expectOne(`${API}/rate-cards/c1`).flush({ success: true, data: view() });
    f.detectChanges();
    c['addLine']();
    const key = c['f']().lines[1].key;
    c['patch'](key, { basis: 'MONTHLY_FIXED' });
    http.expectOne((r) => r.url === `${API}/customers`).flush({ success: true, data: {
      content: [{ id: 'k1', displayName: 'Apex Traders' }, { id: 'k2', displayName: 'Kiran Stores' }], page: 0, size: 100,
      totalElements: 2, totalPages: 1, first: true, last: true, hasNext: false } });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Tick a business customer');
    c['tick'](key, 'k1');
    c['tick'](key, 'k2');
    expect(c['untickedFor'](c['f']().lines[1])).toEqual([]);
    c['fixed'](key, 0, { monthlyAmount: 15000, lrCap: 10, overCapRate: 120 });
    c['fixed'](key, 1, { monthlyAmount: 8000, coveredFrom: '2026-11-16' });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Monthly fixed · 2 customers');
    expect(f.nativeElement.textContent).toContain('Apex Traders');

    let line = toRequest(c['f']()).lines[1];
    expect(line.customers[0]).toEqual({ customerId: 'k1', monthlyAmount: 15000, coveredFrom: '2026-01-01', coveredTo: null,
      prorate: true, lrCap: 10, overCapRate: 120 });
    expect(line).toEqual(expect.objectContaining({ fixedMode: 'PER_CUSTOMER', groupAmount: null, destPincodes: null }));

    c['patch'](key, { fixedMode: 'GROUP', groupAmount: 25000, groupLrCap: 15, groupOverCapRate: 120 });
    line = toRequest(c['f']()).lines[1];
    expect(line).toEqual(expect.objectContaining({ fixedMode: 'GROUP', groupAmount: 25000, groupProrate: true, groupLrCap: 15 }));
    expect(line.customers.every((x) => x.monthlyAmount == null && x.lrCap == null)).toBe(true);
    c['untick'](key, 0);
    expect(c['f']().lines[1].customers.map((x: { customerId: string }) => x.customerId)).toEqual(['k2']);
    expect(toRequest(c['f']()).lines[0].customers).toEqual([]);
  });

  it('creates a new card for a partner and opens it', () => {
    const { c, http } = setup(RateCardEditor);
    http.expectOne(`${API}/billing-partners`).flush({ success: true, data: [
      { id: 'p1', name: 'Pune Express', status: 'ACTIVE', roles: ['CO_LOADER'] }] });
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c['pickPartner']('p1');
    expect(c['f']().partnerRole).toBe('CO_LOADER');
    expect(c['f']().billingUnit).toBe('MANIFEST_LR');
    c['save']();
    http.expectOne({ method: 'POST', url: `${API}/rate-cards` }).flush({ success: true, data: view({ card: summary({ id: 'c5', status: 'DRAFT' }) }) });
    expect(nav).toHaveBeenCalledWith(['/vendor-billing/rate-cards', 'c5']);
  });
});

describe('Rate card list: Leg filter', () => {
  it('shows each card\'s legs and filters by leg', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(RateCardList);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/rate-cards`).flush({ success: true, data: [
      summary({ id: 'a', partnerName: 'Vendor A', legs: ['LAST_MILE', 'RTO'] }),
      summary({ id: 'b', partnerName: 'Coloader B', partnerRole: 'CO_LOADER', legs: ['LINEHAUL'] }),
      summary({ id: 'c', partnerName: 'Old card' })] });
    f.detectChanges();
    const rows = () => Array.from((f.nativeElement as HTMLElement).querySelectorAll('tbody tr')).map((r) => r.textContent ?? '');
    expect(rows().length).toBe(3);
    expect(rows()[0]).toContain('Last mile');
    expect(rows()[0]).toContain('RTO');
    f.componentInstance['leg'].set('LINEHAUL');
    f.detectChanges();
    expect(rows().length).toBe(1);
    expect(rows()[0]).toContain('Coloader B');
  });
});
