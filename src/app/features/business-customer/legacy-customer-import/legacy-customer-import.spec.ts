import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { LegacyCustomerImport } from './legacy-customer-import';

const API = environment.apiBaseUrl;
const report = (over: Record<string, unknown> = {}) => ({
  applied: false, customers: 3, create: 1, update: 1, unchanged: 0, skipped: 1, errors: 0, warnings: 2,
  chargeRows: 2, chargesApplied: 1, chargesSkipped: 1,
  unmatchedChargeCustomers: [{ name: 'SUTTATI UNIT 1', rows: 1 }], unmatchedModes: [{ name: 'Train', rows: 1 }],
  serviceTypes: [{ id: 'st-rail', code: 'TRN', name: 'Rail' }],
  customerLines: [
    { row: 2, code: 'OCCPL0190', name: 'SAA TECHNILOGIES', action: 'CREATE', message: 'New business customer.', warnings: ['No GST number.', 'Phone "9999999999" is missing or a placeholder: left out.'] },
    { row: 3, code: 'CUSTQ5KD86QK', name: 'AEXONIC', action: 'UPDATE', message: 'Already here', warnings: [] },
    { row: 4, code: 'OCCPL0069', name: 'CASH BOOKING - Kothrud Br.', action: 'SKIPPED', message: 'Branch cash account', warnings: [] }],
  chargeLines: [{ row: 2, customer: 'SAA TECHNILOGIES', mode: 'All Mode', action: 'CREATE', message: 'fuel 20% on total' },
    { row: 3, customer: 'SAA TECHNILOGIES', mode: 'Train', action: 'SKIPPED', message: 'No service type "Train": pick one.' }],
  ...over
});

describe('Import Old Customers', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(LegacyCustomerImport);
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController) };
  };
  const file = (name: string) => ({ 0: new File(['x'], name), length: 1, item: () => null }) as unknown as FileList;

  it('checks the customer master, then with the Fuel Master; filters warnings; offers the sheet\'s customers for unmatched names', () => {
    const { c, http, f } = setup();
    c['chooseCustomers'](file('customer_master.xlsx'));
    const first = http.expectOne(`${API}/legacy-customers/import/preview`);
    expect((first.request.body as FormData).has('charges')).toBe(false);
    first.flush({ success: true, data: report({ chargeRows: 0, chargeLines: [], unmatchedModes: [], unmatchedChargeCustomers: [] }) });
    c['chooseCharges'](file('Fuel_Master.xlsx'));
    const second = http.expectOne(`${API}/legacy-customers/import/preview`);
    expect((second.request.body as FormData).has('charges')).toBe(true);
    second.flush({ success: true, data: report() });
    f.detectChanges();
    c['setFilter']('WARN');
    expect(c['filtered']().map((l: { row: number }) => l.row)).toEqual([2]);
    expect(c['customerOptions']().map((o: { code: string }) => o.code)).toEqual(['CUSTQ5KD86QK', 'OCCPL0190']);
    expect(f.nativeElement.textContent).toContain('Train');
  });

  it('sends the picked mode and customer, and imports', () => {
    const { c, http } = setup();
    c['chooseCustomers'](file('customer_master.xlsx'));
    http.expectOne(`${API}/legacy-customers/import/preview`).flush({ success: true, data: report() });
    c['chooseCharges'](file('Fuel_Master.xlsx'));
    http.expectOne(`${API}/legacy-customers/import/preview`).flush({ success: true, data: report() });
    c['pickMode']('Train', 'st-rail');
    const withMode = http.expectOne(`${API}/legacy-customers/import/preview`);
    expect((withMode.request.body as FormData).get('modeChoices')).toBe('{"Train":"st-rail"}');
    withMode.flush({ success: true, data: report() });
    c['pickCustomer']('SUTTATI UNIT 1', 'OCCPL0190');
    http.expectOne(`${API}/legacy-customers/import/preview`).flush({ success: true, data: report() });
    c['apply']();
    const imp = http.expectOne((r) => r.url === `${API}/legacy-customers/import` && r.method === 'POST');
    expect((imp.request.body as FormData).get('customerChoices')).toBe('{"SUTTATI UNIT 1":"OCCPL0190"}');
    imp.flush({ success: true, data: report({ applied: true }) });
    expect(c['done']()?.applied).toBe(true);
    expect(c['preview']()).toBeNull();
  });

  it('Fuel Master only: checks and imports without a customer master, offering the customers already here', () => {
    const { c, http, f } = setup();
    c['chooseCharges'](file('Fuel_Master.xlsx'));
    const check = http.expectOne(`${API}/legacy-customers/import/preview`);
    const body = check.request.body as FormData;
    expect(body.has('customers')).toBe(false);
    expect(body.has('charges')).toBe(true);
    check.flush({ success: true, data: report({ customers: 0, create: 0, update: 0, skipped: 0, customerLines: [],
      businessCustomers: [{ id: 'c1', code: 'OCCPL0007', name: 'Gamerz Nation' }] }) });
    f.detectChanges();
    expect(f.nativeElement.textContent).not.toContain('Check customers');
    expect(f.nativeElement.textContent).toContain('Set charges for 1');
    expect(c['customerOptions']().map((o: { code: string }) => o.code)).toEqual(['OCCPL0007']);
    c['apply']();
    const imp = http.expectOne((r) => r.url === `${API}/legacy-customers/import` && r.method === 'POST');
    expect((imp.request.body as FormData).has('customers')).toBe(false);
    imp.flush({ success: true, data: report({ applied: true }) });
    expect(c['done']()?.applied).toBe(true);
  });

  it('refuses a file that is not .xlsx', () => {
    const { c, http } = setup();
    c['chooseCustomers'](file('customers.csv'));
    http.expectNone(`${API}/legacy-customers/import/preview`);
    expect(c['customersFile']()).toBeNull();
  });
});
