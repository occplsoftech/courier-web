import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { PartnerContextService } from '@core/auth/partner-context.service';
import { NavigationService } from '@core/navigation/navigation.service';
import { NavNode } from '@core/navigation/navigation.model';
import {
  CostEstimate, HubDetail, LegEstimate, estimateSummary, legTitle, parseLabels, receiptMessage, stageLabel, weighBody, weighProblem
} from './forwarding.model';
import { HubReceipt } from './hub-receipt';
import { WeighBoxes } from '@features/shipment-movement/weigh-boxes';

const API = environment.apiBaseUrl;
const ok = (data: unknown) => ({ success: true, data });
const file = (name: string, type: string, size = 1000) => new File([new Uint8Array(size)], name, { type });

const leg = (over: Partial<LegEstimate> = {}): LegEstimate => ({
  leg: 'LINEHAUL', role: 'CO_LOADER', partnerName: 'Shree Cargo', billingPartner: true, taxable: 1200, gst: 0, problems: 0,
  lines: [{ ref: 'MFT-1 / LR 77', taxable: 1200, gst: 0, problem: null, fixed: false }], ...over
});
const est = (legs: LegEstimate[], blocked = false): CostEstimate => ({ pricedOn: '2026-12-12', legs, blocked });

describe('Forwarding model', () => {
  it('names each leg and who is paid', () => {
    expect(legTitle(leg())).toBe('Linehaul · Co-loader Shree Cargo');
    expect(legTitle(leg({ leg: 'LAST_MILE', role: 'VENDOR', partnerName: null }))).toBe('Last mile · Vendor (not set up for billing)');
  });

  it('sums the estimate, or says why the manifest cannot leave', () => {
    expect(estimateSummary(null)).toBe('');
    expect(estimateSummary(est([]))).toContain('No partner is paid');
    expect(estimateSummary(est([leg(), leg({ leg: 'LAST_MILE', role: 'VENDOR', taxable: 800.5 })]))).toBe(
      'Partner cost about ₹2,000.50 before GST (rates of 2026-12-12).');
    expect(estimateSummary(est([leg({ problems: 1 }), leg({ billingPartner: false, problems: 4 })], true))).toBe(
      '1 parcel has no rate: this manifest cannot leave until it is priced.');
    expect(estimateSummary(est([leg({ problems: 3 })], true))).toContain('3 parcels have no rate');
    expect(estimateSummary(est([leg({ billingPartner: false, partnerName: null })]))).toContain('not set up for billing');
    // Not blocked any more (owner, 2026-12-19): a parcel with no rate is named, and the manifest can still leave.
    const noRate = (ref: string) => ({ ref, taxable: null, gst: null, problem: 'No approved rate card.', fixed: false });
    expect(estimateSummary(est([leg({ problems: 1, lines: [noRate('MFT-261218-7540')] }), leg({ billingPartner: false, problems: 4 })]))).toBe(
      'No rate yet for MFT-261218-7540 (linehaul): it can still be dispatched, and is priced later on DRS / Manifest Activities.');
    expect(estimateSummary(est([leg({ leg: 'LAST_MILE', role: 'VENDOR', problems: 4, lines: ['A1', 'A2', 'A3', 'A4'].map(noRate) })]))).toBe(
      'No rate yet for A1 (last mile), A2 (last mile), A3 (last mile) and 1 more: it can still be dispatched, and is priced later on DRS / Manifest Activities.');
  });

  it('reads scanned labels once each, upper-cased', () => {
    expect(parseLabels(' awb1-001\nAWB1-002, awb1-001;AWB2  ')).toEqual(['AWB1-001', 'AWB1-002', 'AWB2']);
    expect(parseLabels('')).toEqual([]);
  });

  it('tells the hub what the check-in found', () => {
    expect(receiptMessage({ expected: 3, received: 3, shortLabels: [], excessLabels: [] })).toBe('3 of 3 boxes checked in. Nothing missing.');
    expect(receiptMessage({ expected: 3, received: 2, shortLabels: ['A-002'], excessLabels: ['Z-001'] })).toBe(
      '2 of 3 boxes checked in. 1 short, 1 not on the manifest: recorded for the office to resolve.');
  });

  it('checks a weight like the server: typed weights need a photo', () => {
    const base = { kg: 12.5, lengthCm: null, widthCm: null, heightCm: null, source: 'SCALE' as const, photo: null };
    expect(weighProblem(base)).toBeNull();
    expect(weighProblem({ ...base, kg: 0 })).toContain('above 0');
    expect(weighProblem({ ...base, lengthCm: 40 })).toContain('all three sizes');
    expect(weighProblem({ ...base, lengthCm: 40, widthCm: 30, heightCm: 1000 })).toContain('0 to 999');
    expect(weighProblem({ ...base, source: 'MANUAL' })).toContain('photo of the scale reading');
    expect(weighProblem({ ...base, source: 'MANUAL', photo: file('w.pdf', 'application/pdf') })).toContain('JPEG or PNG');
    expect(weighProblem({ ...base, source: 'MANUAL', photo: file('w.jpg', 'image/jpeg', 6 * 1024 * 1024) })).toContain('5 MB');
    expect(weighProblem({ ...base, source: 'MANUAL', photo: file('w.jpg', 'image/jpeg') })).toBeNull();
    const body = weighBody({ ...base, lengthCm: 40, widthCm: 30, heightCm: 20, source: 'MANUAL', photo: file('w.jpg', 'image/jpeg') });
    expect(body.get('kg')).toBe('12.5');
    expect(body.get('heightCm')).toBe('20');
    expect(body.get('source')).toBe('MANUAL');
    expect(body.get('photo')).toBeInstanceOf(File);
  });

  it('says the stage as people do', () => {
    expect(stageLabel('IN_TRANSIT')).toBe('On its way');
    expect(stageLabel('RECEIVED_AT_HUB')).toBe('Checked in at hub');
  });
});

describe('Hub check-in screen', () => {
  const detail = (over: Partial<HubDetail['manifest']> = {}): HubDetail => ({
    manifest: { id: 'm1', manifestNumber: 'MFT-1', stage: 'IN_TRANSIT', fromBranch: 'Pune', coLoader: 'Shree Cargo', forwardingNumber: '77',
      sealNumber: 'S9', transportMode: 'ROAD', dispatchedAt: '2026-12-11T10:00:00Z', shipments: 2, boxes: 3, hubReceivedAt: null,
      shortBoxes: 0, excessBoxes: 0, ...over },
    boxes: [{ label: 'AWB1-001', shipmentNumber: 'AWB1', boxNo: 1, exception: null }, { label: 'AWB1-002', shipmentNumber: 'AWB1', boxNo: 2, exception: null },
      { label: 'AWB2-001', shipmentNumber: 'AWB2', boxNo: 1, exception: null }],
    exceptions: []
  });
  function setup(d: HubDetail) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'm1' }) } } },
      { provide: AuthService, useValue: { hasAnyRole: () => false } }] });
    const f = TestBed.createComponent(HubReceipt);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/forwarding/manifests/m1/hub`).flush(ok(d));
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http, text: () => f.nativeElement.textContent as string };
  }
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('counts scanned boxes, flags strangers, and checks in with what was scanned', () => {
    const { f, c, http, text } = setup(detail());
    c['add']('awb1-001 AWB2 ZZZ-001');
    f.detectChanges();
    expect(text()).toContain('2 of 3 boxes scanned');
    expect(text()).toContain('1 not on this manifest');
    expect(text()).toContain('Check in with 1 missing');
    c['checkIn']();
    const req = http.expectOne(`${API}/forwarding/manifests/m1/hub-receipt`);
    expect(req.request.body).toEqual({ labels: ['AWB1-001', 'AWB2', 'ZZZ-001'] });
    req.flush(ok({ expected: 3, received: 2, shortLabels: ['AWB1-002'], excessLabels: ['ZZZ-001'] }));
    http.expectOne(`${API}/forwarding/manifests/m1/hub`).flush(ok({ ...detail({ hubReceivedAt: '2026-12-12T09:00:00Z', stage: 'RECEIVED_AT_HUB' }),
      exceptions: [{ id: 'x1', manifestId: 'm1', manifestNumber: 'MFT-1', kind: 'SHORT', label: 'AWB1-002', foundAt: '2026-12-12T09:00:00Z',
        resolvedAt: null, resolution: null }] }));
    f.detectChanges();
    expect(text()).toContain('Checked in');
    expect(text()).toContain('1 short, 1 not on the manifest');
    expect(text()).toContain('Missing (short)');
  });
});

describe('Weigh Boxes screen', () => {
  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(WeighBoxes);
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController),
      text: () => f.nativeElement.textContent as string };
  }
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('finds a box by label and will not save a typed weight without a photo', () => {
    const { f, c, http, text } = setup();
    c['find']('awb1-001');
    const req = http.expectOne((r) => r.url === `${API}/shipment-boxes/by-label`);
    expect(req.request.params.get('label')).toBe('awb1-001');
    req.flush(ok({ id: 'b1', shipmentId: 's1', boxNo: 1, label: 'AWB1-001', actualKg: null, lengthCm: null, widthCm: null, heightCm: null,
      weighedAt: null, weighSource: null, hasPhoto: false }));
    f.detectChanges();
    expect(text()).toContain('Box AWB1-001');
    c['kg'].set(12);
    c['source'].set('MANUAL');
    c['save']();
    f.detectChanges();
    expect(text()).toContain('photo of the scale reading');
    c['source'].set('SCALE');
    c['save']();
    const save = http.expectOne(`${API}/shipment-boxes/b1/weight`);
    expect((save.request.body as FormData).get('source')).toBe('SCALE');
    save.flush(ok({ id: 'b1', shipmentId: 's1', boxNo: 1, label: 'AWB1-001', actualKg: 12, lengthCm: null, widthCm: null, heightCm: null,
      weighedAt: '2026-12-12T09:00:00Z', weighSource: 'SCALE', hasPhoto: false }));
    f.detectChanges();
    expect(text()).toContain('Weighed now');
  });
});

describe('Phase 8 menus', () => {
  const menu = (roles: string[], partner: boolean) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { roles: signal(roles), permissions: signal([]), isAuthenticated: signal(true) } },
        { provide: PartnerContextService, useValue: { isPartner: signal(partner) } }]
    });
    const nav = TestBed.inject(NavigationService).menu();
    const ids = (id: string) => (nav.find((n: NavNode) => n.id === id)?.children ?? []).map((c) => c.id);
    return { pdp: ids('pdp-management'), billing: ids('vendor-billing') };
  };

  it('shows Receive Manifests to a partner and Short and Extra Boxes to admins', () => {
    expect(menu(['BRANCH_MANAGER'], true).pdp).toContain('hub-manifests');
    expect(menu(['BRANCH_MANAGER'], false).pdp).not.toContain('hub-manifests');
    // The menu item is hidden for now (commented out in navigation.config.ts); restore this line with it.
    // expect(menu(['COMPANY_ADMIN'], false).billing).toContain('box-exceptions');
    expect(menu(['BRANCH_MANAGER'], true).billing).not.toContain('box-exceptions');
  });
});
