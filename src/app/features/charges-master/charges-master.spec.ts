import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { environment } from '@env/environment';
import { ChargesMaster } from './charges-master';
import { ChargeQuoteLine, customerFov, customerFuel, describeRate, NO_SETTINGS, quotedAmount } from './booking-charge.service';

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
    return { http, f, c: f.componentInstance as unknown as Record<string, any> };
  };

  it('describes a charge in words', () => {
    expect(describeRate({ calc: 'PER_KG', value: 5, minAmount: 50 })).toBe('₹5 per kg, min ₹50');
    expect(describeRate({ calc: 'PERCENT_OF_COD', value: 2, minAmount: 100 })).toBe('2% of COD amount, min ₹100');
    expect(describeRate({ calc: 'FIXED', value: 20, minAmount: null })).toBe('₹20 per shipment');
  });

  it('edits a company charge and saves it (COD always as % of the COD amount)', () => {
    const { http, c } = setup();
    expect(c['company']().length).toBe(2);
    c['edit'](c['company']()[0]);
    c['patch']({ calc: 'FIXED', value: '60', min: '' });
    c['save']();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/booking-charges/HANDLING`);
    expect(put.request.body).toEqual({ calc: 'FIXED', value: 60, minAmount: null, active: true });
    put.flush({ success: true, data: {} });
    http.expectOne((r) => r.method === 'GET' && r.url === `${API}/booking-charges`).flush({ success: true, data: [] });

    c['edit'](rate('COD', 'PERCENT_OF_COD', 2, 100, true));
    c['patch']({ value: '2.5' });
    c['save']();
    expect(http.expectOne((r) => r.url === `${API}/booking-charges/COD`).request.body)
      .toEqual({ calc: 'PERCENT_OF_COD', value: 2.5, minAmount: 100, active: true });
  });

  it('shows the picked customer as a sheet, and asks before leaving unsaved changes', () => {
    const { http, c, f } = setup();
    const answers = new Subject<boolean>();
    const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockReturnValue(answers);
    c['setTab']('customer');
    c['customerCtl'].setValue('cust1');
    f.detectChanges();
    http.expectOne(`${API}/booking-charges/customers?customerId=cust1`).flush({ success: true, data: [] });
    f.detectChanges();
    const cell = f.nativeElement.querySelector('input[aria-label="AWB, All Modes, All package types"]') as HTMLInputElement;
    cell.value = '50';
    cell.dispatchEvent(new Event('input'));
    c['customerCtl'].setValue('cust2');
    expect(confirm).toHaveBeenCalledTimes(1);
    answers.next(false);
    expect(c['customerCtl'].value).toBe('cust1');
    expect(c['shownCustomer']()).toBe('cust1');
    expect(confirm).toHaveBeenCalledTimes(1);
    c['setTab']('company');
    answers.next(true);
    expect(c['tab']()).toBe('company');
  });

  it('refuses a negative value', () => {
    const { http, c } = setup();
    c['edit'](c['company']()[0]);
    c['patch']({ value: '-5' });
    c['save']();
    http.expectNone((r) => r.method === 'PUT');
  });

  it('insurance is a % of the value like the server, and follows the value typed', () => {
    const l = { code: 'INSURANCE', name: 'Insurance', calc: 'PERCENT_OF_VALUE', value: 0.5, minAmount: 200, amount: 200, customerRate: true,
      valueLimit: 50000, percentAbove: 0.3 } as ChargeQuoteLine;
    expect([60000, 50000, 10000, 0].map((v) => quotedAmount(l, v))).toEqual([280, 250, 200, 200]);
    expect(quotedAmount({ ...l, calc: 'FIXED' }, 60000)).toBe(200);
    expect(describeRate(l)).toBe('0.5% of the value up to ₹50000, 0.3% above, min ₹200');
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
});
