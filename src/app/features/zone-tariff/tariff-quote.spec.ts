import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TariffQuote } from './tariff-quote';

const result = (customer: string, total: number) => ({
  fromPincode: '400059', toPincode: '422009', weightKg: 2, packageTypeId: 'p1', packageTypeName: 'Parcel', gstPercent: 18, customer,
  rows: [{ serviceTypeId: 's1', serviceTypeCode: 'SURFACE', serviceTypeName: 'Surface', source: customer, deliveryDays: 2, total }]
});

describe('TariffQuote — All to All, changing the business customer', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations()] });
    const f = TestBed.createComponent(TariffQuote);
    const c = f.componentInstance as unknown as Record<string, any>;
    const http = TestBed.inject(HttpTestingController);
    c['tab'].set('all');
    f.detectChanges();
    http.match(() => true).forEach((r) => r.flush({ success: true, data: { content: [], totalElements: 0 } }));
    c['form'].patchValue({ originPincode: '400059', destinationPincode: '422009', actualWeightKg: 2 });
    return { f, c, http, el: f.nativeElement as HTMLElement };
  };
  const calc = (http: HttpTestingController) => http.expectOne((r) => r.url.endsWith('/rate-calculator'));

  it('re-prices for the new customer instead of keeping the old customer\'s rates', () => {
    const { f, c, http, el } = setup();
    c['setCustomer']('cust-a');
    c['check']();
    calc(http).flush({ success: true, data: result('Customer A rate', 100) });
    f.detectChanges();
    expect(el.textContent).toContain('Customer A rate');

    c['setCustomer']('cust-b');
    f.detectChanges();
    expect(el.textContent).not.toContain('Customer A rate');
    const req = calc(http);
    expect(req.request.body.customerId).toBe('cust-b');
    req.flush({ success: true, data: result('Customer B rate', 140) });
    f.detectChanges();
    expect(el.textContent).toContain('Customer B rate');
    expect(el.textContent).not.toContain('Customer A rate');
  });

  it('drops the answer of an earlier customer that arrives late', () => {
    const { c, http } = setup();
    c['setCustomer']('cust-a');
    c['check']();
    const first = calc(http);
    c['setCustomer']('cust-b');
    const second = calc(http);
    expect(first.cancelled).toBe(true);
    second.flush({ success: true, data: result('Customer B rate', 140) });
    expect(c['allResult']().rows[0].source).toBe('Customer B rate');
  });

  it('before any check, picking a customer sends nothing', () => {
    const { c, http } = setup();
    c['setCustomer']('cust-a');
    http.expectNone((r) => r.url.endsWith('/rate-calculator'));
  });

  it("lists the customer's own charges, and only the rest as Other charges", () => {
    const { f, c, http, el } = setup();
    c['setCustomer']('cust-a');
    c['check']();
    const data = result('Customer A rate', 2596);
    Object.assign(data.rows[0], { freight: 1800, otherCharges: 430.1, gst: 396,
      customerCharges: [{ name: 'Pick up Charges', amount: 50 }, { name: 'Delivery Charges', amount: 350 }] });
    calc(http).flush({ success: true, data });
    f.detectChanges();
    const lines = Array.from(el.querySelectorAll('.rate__breakup tr')).map((r) => r.textContent!.trim());
    expect(lines.some((l) => l.startsWith('Pick up Charges') && l.includes('50.00'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Delivery Charges') && l.includes('350.00'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Other charges') && l.includes('30.10'))).toBe(true);
  });

  it('sends the reverse pickup tick only with a customer, and re-prices when it changes', () => {
    const { f, c, http, el } = setup();
    expect(el.querySelector('[data-reverse]')).toBeNull();
    c['setCustomer']('cust-a');
    c['check']();
    const first = calc(http);
    expect(first.request.body.reversePickup).toBe(false);
    first.flush({ success: true, data: result('Customer A rate', 100) });
    f.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-reverse]')!.click();
    expect(calc(http).request.body.reversePickup).toBe(true);
  });
});
