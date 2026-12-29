import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { ChargesMaster } from './charges-master';
import { customerFov, customerFuel, describeRate, NO_SETTINGS } from './booking-charge.service';

const API = environment.apiBaseUrl;
const rate = (code: string, calc: string, value: number, minAmount: number | null, active: boolean) =>
  ({ code, name: code, calc, value, minAmount, active });

describe('Charges Master', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ChargesMaster);
    f.detectChanges();
    http.expectOne((r) => r.method === 'GET' && r.url === `${API}/booking-charges`).flush({ success: true, data: [
      rate('HANDLING', 'PER_KG', 5, 50, true), rate('COD', 'PERCENT_OF_COD', 2, 100, true)] });
    http.expectOne((r) => r.url === `${API}/customers`).flush({ success: true, data: { content: [
      { id: 'cust1', displayName: 'Chandukaka', customerCode: 'C1' }] } });
    return { http, c: f.componentInstance as unknown as Record<string, any> };
  };

  it('describes a charge in words', () => {
    expect(describeRate({ calc: 'PER_KG', value: 5, minAmount: 50 })).toBe('₹5 per kg, min ₹50');
    expect(describeRate({ calc: 'PERCENT_OF_COD', value: 2, minAmount: 100 })).toBe('2% of COD amount, min ₹100');
    expect(describeRate({ calc: 'FIXED', value: 20, minAmount: null })).toBe('₹20 per shipment');
  });

  it('edits a company charge and saves it (COD always as % of the COD amount)', () => {
    const { http, c } = setup();
    expect(c['company']().length).toBe(2);
    c['edit'](c['company']()[0], false);
    c['patch']({ calc: 'FIXED', value: '60', min: '' });
    c['save']();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/booking-charges/HANDLING`);
    expect(put.request.body).toEqual({ calc: 'FIXED', value: 60, minAmount: null, active: true });
    put.flush({ success: true, data: {} });
    http.expectOne((r) => r.method === 'GET' && r.url === `${API}/booking-charges`).flush({ success: true, data: [] });

    c['edit'](rate('COD', 'PERCENT_OF_COD', 2, 100, true), false);
    c['patch']({ value: '2.5' });
    c['save']();
    expect(http.expectOne((r) => r.url === `${API}/booking-charges/COD`).request.body)
      .toEqual({ calc: 'PERCENT_OF_COD', value: 2.5, minAmount: 100, active: true });
  });

  it('overrides a charge for a business customer and resets it', () => {
    const { http, c } = setup();
    c['setTab']('customer');
    c['customerCtl'].setValue('cust1');
    http.expectOne(`${API}/booking-charges/customers/cust1`).flush({ success: true, data: [
      { code: 'AWB', name: 'AWB Charges', company: rate('AWB', 'FIXED', 50, null, true), override: null }] });
    c['edit'](c['customerRows']()[0].company, true);
    c['patch']({ value: '0' });
    c['save']();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/booking-charges/customers/cust1/AWB`);
    expect(put.request.body.value).toBe(0);
    put.flush({ success: true, data: {} });
    http.expectOne(`${API}/booking-charges/customers/cust1`).flush({ success: true, data: [] });

    c['reset']({ code: 'AWB', name: 'AWB Charges' });
    expect(http.expectOne((r) => r.method === 'DELETE').request.url).toBe(`${API}/booking-charges/customers/cust1/AWB`);
  });

  it('overrides a charge for one service type and package type only', () => {
    const { http, c } = setup();
    c['setTab']('customer');
    c['serviceOpts'].set([{ value: 'air', label: 'AIR' }]);
    c['packageOpts'].set([{ value: 'doc', label: 'Document' }]);
    c['customerCtl'].setValue('cust1');
    c['setPackageType']('doc');
    http.expectOne(`${API}/booking-charges/customers/cust1?packageTypeId=doc`);
    http.expectOne(`${API}/booking-charges/customers/cust1/settings?packageTypeId=doc`);
    c['setServiceType']('air');
    expect(c['scopeName']()).toBe('AIR · Document');
    http.expectOne(`${API}/booking-charges/customers/cust1?serviceTypeId=air&packageTypeId=doc`);
    c['edit'](rate('AWB', 'FIXED', 50, null, true), true);
    c['patch']({ value: '15' });
    c['save']();
    expect(http.expectOne(`${API}/booking-charges/customers/cust1/AWB?serviceTypeId=air&packageTypeId=doc`).request.body.value).toBe(15);
  });

  it('refuses a negative value', () => {
    const { http, c } = setup();
    c['edit'](c['company']()[0], false);
    c['patch']({ value: '-5' });
    c['save']();
    http.expectNone((r) => r.method === 'PUT');
  });

  it('FOV is tiered like the server; fuel is % of freight or of the total', () => {
    const s = { ...NO_SETTINGS, fovPercent: 0.2, fovValueLimit: 50000, fovPercentAbove: 0.1, fovMin: 100 };
    expect(customerFov(s, 60000)).toBe(110);
    expect(customerFov(s, 20000)).toBe(100);
    expect(customerFov(NO_SETTINGS, 60000)).toBeNull();
    expect(customerFuel({ ...NO_SETTINGS, fuelPercent: 20, fuelOn: 'TOTAL' }, 1000, 2710)).toBe(542);
    expect(customerFuel({ ...NO_SETTINGS, fuelPercent: 20, fuelOn: 'FREIGHT' }, 1000, 2710)).toBe(200);
    expect(customerFuel(null, 1000, 2710)).toBe(0);
  });

  it('saves a customer\'s automatic settings for one service type (blank = not set)', () => {
    const { http, c } = setup();
    c['setTab']('customer');
    c['customerCtl'].setValue('cust1');
    http.expectOne(`${API}/booking-charges/customers/cust1`).flush({ success: true, data: [] });
    http.expectOne(`${API}/booking-charges/customers/cust1/settings`).flush({ success: true, data: { own: NO_SETTINGS, effective: NO_SETTINGS } });
    c['setServiceType']('prm');
    http.expectOne(`${API}/booking-charges/customers/cust1?serviceTypeId=prm`).flush({ success: true, data: [] });
    http.expectOne(`${API}/booking-charges/customers/cust1/settings?serviceTypeId=prm`).flush({ success: true, data: { own: NO_SETTINGS, effective: NO_SETTINGS } });
    c['editSettings']();
    c['setF']('fuelPercent', { target: { value: '20' } });
    c['setF']('cftAir', { target: { value: '5000' } });
    c['setF']('minChargeableWeight', { target: { value: '10' } });
    c['addSlab']();
    c['setSlab'](0, 'from', { target: { value: '1' } });
    c['setSlab'](0, 'to', { target: { value: '100' } });
    c['setSlab'](0, 'percent', { target: { value: '10' } });
    c['saveSettings']();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/booking-charges/customers/cust1/settings?serviceTypeId=prm`);
    expect(put.request.body).toEqual({ fuelPercent: 20, fuelOn: 'TOTAL', fovPercent: null, fovValueLimit: null, fovPercentAbove: null,
      fovMin: null, cftSurface: null, cftAir: 5000, minChargeableWeight: 10, codSlabs: [{ from: 1, to: 100, percent: 10 }] });
  });

  it('shows the minimum chargeable weight of the service type, else All Modes\'s, else none', () => {
    const { c } = setup();
    const row = () => c['autoRows']().find((r: { name: string }) => r.name === 'Minimum chargeable weight');
    expect(row()).toEqual({ name: 'Minimum chargeable weight', own: null, base: 'no minimum' });
    c['serviceTypeId'].set('prm');
    c['effectiveSettings'].set({ ...NO_SETTINGS, minChargeableWeight: 5 });
    expect(row()).toEqual({ name: 'Minimum chargeable weight', own: null, base: '5 kg' });
    c['ownSettings'].set({ ...NO_SETTINGS, minChargeableWeight: 0 });
    expect(row().own).toBe('no minimum');
  });
});
