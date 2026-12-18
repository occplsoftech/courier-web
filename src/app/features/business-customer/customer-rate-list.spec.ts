import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { CustomerRateList } from './customer-rate-list';

const API = environment.apiBaseUrl;
const card = (id: string, customerId: string | null, customerName: string | null) => ({
  id, code: id.toUpperCase(), name: id, fromZoneCode: 'PUNE', effectiveFrom: '2026-11-27', status: 'ACTIVE',
  laneCount: 24, chargeCount: 0, customerId, customerName });

function setUp() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(CustomerRateList);
  f.detectChanges();
  http.expectOne((r) => r.url === `${API}/customers`).flush({ success: true, data: { content: [
    { id: 'aex', displayName: 'Aexonic', customerCode: 'CUSTQ5KD86QK' }, { id: 'bb', displayName: 'BB Ltd', customerCode: 'CUSTB' }] } });
  const list = http.expectOne((r) => r.url === `${API}/tariff-rate-cards`);
  return { http, f, list, c: f.componentInstance as unknown as Record<string, any> };
}

describe('Customer Rates (business customers\' own rate cards)', () => {
  it('lists customer cards only, filtered by the chosen customer', () => {
    const { list, c } = setUp();
    expect(list.request.params.get('owner')).toBe('CUSTOMER');
    list.flush({ success: true, data: [card('cust-aex-pune', 'aex', 'Aexonic'), card('cust-bb-pune', 'bb', 'BB Ltd'), card('pune_cash', null, null)] });
    expect(c['rows']().map((r: { id: string }) => r.id)).toEqual(['cust-aex-pune', 'cust-bb-pune']);
    c['customerCtl'].setValue('aex');
    expect(c['rows']().map((r: { id: string }) => r.id)).toEqual(['cust-aex-pune']);
  });

  it('the customer box is an autocomplete: typed text that is not a customer yet does not filter', () => {
    const { list, c, f } = setUp();
    list.flush({ success: true, data: [card('cust-aex-pune', 'aex', 'Aexonic'), card('cust-bb-pune', 'bb', 'BB Ltd')] });
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('app-autocomplete')).toBeTruthy();
    c['customerCtl'].setValue('Aexo');
    expect(c['rows']()).toHaveLength(2);
    expect(c['customerId']()).toBe('');
  });

  it('opens a card in the rate card page and uploads a new sheet for its customer', () => {
    const { list, c } = setUp();
    list.flush({ success: true, data: [] });
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c['open'](card('x1', 'aex', 'Aexonic'));
    expect(nav).toHaveBeenCalledWith(['/zone-tariff/rate-cards', 'x1']);
    c['upload']('aex');
    expect(nav).toHaveBeenCalledWith(['/business-customer/customers', 'aex', 'upload-rates']);
  });

  it('downloads the upload template and exports the chosen customer\'s rates (all customers when none is chosen)', async () => {
    const { http, list, c, f } = setUp();
    list.flush({ success: true, data: [card('cust-aex-pune', 'aex', 'Aexonic')] });
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('Download template');
    expect(text).toContain('Export all rates');
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    c['downloadTemplate']();
    http.expectOne(`${API}/customer-tariff/template`).flush(new Blob(['x']));
    c['exportRates']();
    const all = http.expectOne((r) => r.url === `${API}/customer-tariff/export`);
    expect(all.request.params.has('customerId')).toBe(false);
    all.flush(new Blob(['x']));
    c['customerCtl'].setValue('aex');
    c['exportRates']();
    const one = http.expectOne((r) => r.url === `${API}/customer-tariff/export`);
    expect(one.request.params.get('customerId')).toBe('aex');
    one.flush(new Blob(['x']));

    expect(click).toHaveBeenCalledTimes(3);
    expect(created).toHaveBeenCalledTimes(3);
    created.mockRestore(); click.mockRestore();
  });
});
