import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { PartnerContextService } from '@core/auth/partner-context.service';
import { NavigationService } from '@core/navigation/navigation.service';
import { FranchiseAreas } from './franchise-areas';

const url = `${environment.apiBaseUrl}/franchise-areas`;
const place = (pincode: string, holder: string | null = null) => ({
  pincode, area: 'Camp', taluka: 'Pune', district: 'Pune', state: 'Maharashtra', serviceable: true,
  holderBranchId: holder, holderBranchName: holder === 'b1' ? 'Rao Logistics' : holder ? 'Baner' : null
});
const parcel = (second = '17:00:00') => [{ service: 'PARCEL', firstCutoff: '11:00:00', secondCutoff: second }];
const data = (over = {}) => ({
  branchId: 'b1', branchCode: 'RAO01', branchName: 'Rao Logistics', franchiseType: 'DELIVERY', office: false,
  pincodes: [{ pincode: '411001', place: place('411001', 'b1'), services: parcel() }, { pincode: '411014', place: place('411014', 'b1'), services: [] }],
  ...over
});

function create(over = {}, inputs: Record<string, string> = {}) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const f = TestBed.createComponent(FranchiseAreas);
  Object.entries(inputs).forEach(([k, v]) => f.componentRef.setInput(k, v));
  f.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne((r) => r.url === url).flush({ success: true, data: data(over) });
  f.detectChanges();
  return { f, http, cmp: f.componentInstance, el: f.nativeElement as HTMLElement };
}

describe('FranchiseAreas', () => {
  it('shows the saved list, points out a PIN code without services, and lets the franchise remove nothing', () => {
    const { cmp, el } = create();
    expect(el.querySelector('[data-pin="411001"]')!.textContent).toContain('Delivered by this branch');
    expect(el.querySelector('[data-pin="411014"]')!.textContent).toContain('Choose at least one service');
    expect(el.querySelector('[aria-label^="Remove"]')).toBeNull();
    expect(el.querySelector('[data-save]')).toBeNull();
    expect(cmp.pending()).toBe(0);
  });

  it('adds free PIN codes and sends only what changed', () => {
    const { f, http, cmp, el } = create();
    cmp.all.PARCEL = { on: true, first: '10:00', second: '16:00' };
    cmp.q = 'Camp';
    cmp.find();
    http.expectOne((r) => r.url === `${url}/places`).flush({ success: true, data: {
      places: [place('411001', 'b1'), place('411002'), place('411003', 'b9')], more: false } });
    f.changeDetectorRef.markForCheck();
    f.detectChanges();
    expect(cmp.addable().map((p) => p.pincode)).toEqual(['411002']);
    expect(el.querySelector('.found')!.textContent).toContain('Already with Baner');
    cmp.addAll();
    cmp.rows().find((r) => r.pincode === '411001')!.cells.PARCEL.second = '18:00';
    expect(cmp.pending()).toBe(2);
    cmp.save();
    const r = http.expectOne((x) => x.method === 'PUT');
    expect(r.request.body).toEqual({
      added: [{ pincode: '411002', services: [{ service: 'PARCEL', firstCutoff: '10:00', secondCutoff: '16:00' }] }],
      changed: [{ pincode: '411001', services: [{ service: 'PARCEL', firstCutoff: '11:00', secondCutoff: '18:00' }] }], removed: []
    });
    r.flush({ success: true, data: data({ pincodes: [{ pincode: '411001', place: place('411001', 'b1'), services: parcel('18:00:00') }] }) });
    expect(cmp.pending()).toBe(0);
    expect(cmp.rows().length).toBe(1);
  });

  it('stops at a wrong cut-off, and undo brings the saved list back', () => {
    const { http, cmp } = create();
    cmp.rows()[0].cells.PARCEL.second = '09:00';
    cmp.save();
    expect(cmp.stopper()).toContain('411001');
    http.verify();
    cmp.show(cmp.areas()!);
    expect(cmp.pending()).toBe(0);
    expect(cmp.rows()[0].cells.PARCEL.second).toBe('17:00');
  });

  it('sets times only on the PIN codes the filter shows', () => {
    const { cmp } = create();
    cmp.filter.set('411014');
    cmp.all.DOCUMENT = { on: true, first: '09:00', second: '12:00' };
    cmp.applyAll();
    expect(cmp.rows().map((r) => r.cells.DOCUMENT.on)).toEqual([false, true]);
  });

  it('the office names the branch and may remove; adding it back is no change', () => {
    const { http, cmp, el } = create({ office: true, hubId: 'h1' }, { id: 'a1', branchId: 'b1' });
    expect(el.querySelector('[aria-label="Remove 411001"]')).not.toBeNull();
    cmp.remove('411001');
    expect(cmp.pending()).toBe(1);
    cmp.add(place('411001', 'b1'));
    expect(cmp.pending()).toBe(0);
    cmp.remove('411001');
    cmp.save();
    const r = http.expectOne((x) => x.method === 'PUT');
    expect(r.request.urlWithParams).toContain('branchId=b1');
    expect(r.request.body).toEqual({ added: [], changed: [], removed: ['411001'] });
  });
});

describe('My PIN Codes menu', () => {
  const shows = (roles: string[], franchise: boolean, partner = false): boolean => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }), roles: signal(roles), permissions: signal([]), isAuthenticated: signal(true) } },
        { provide: PartnerContextService, useValue: { isPartner: signal(partner) } }]
    });
    const nav = TestBed.inject(NavigationService);
    TestBed.tick();
    TestBed.inject(HttpTestingController).match(`${url}/mine`).forEach((r) => r.flush({ success: true, data: { franchise } }));
    return nav.canOpen('/my-pincodes');
  };

  it('shows only to the manager of a franchise branch, a delivery partner included', () => {
    expect(shows(['BRANCH_MANAGER'], true)).toBe(true);
    expect(shows(['BRANCH_MANAGER'], true, true)).toBe(true);
    expect(shows(['BRANCH_MANAGER'], false)).toBe(false);
    expect(shows(['BOOKING_OPERATOR'], true)).toBe(false);
    expect(shows(['COMPANY_ADMIN'], true)).toBe(false);
  });
});
