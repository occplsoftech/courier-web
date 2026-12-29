import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { BillingSettings } from './billing-settings';

const API = environment.apiBaseUrl;
const settings = (over: Record<string, unknown> = {}) => ({
  nextInvoiceNo: 105, nextInvoiceFy: '2026-27', defaultCreditDays: 30, sacCode: '996812', serviceDescription: 'Courier and Logistics',
  nextInvoiceNumber: '2026-27/DEC/105', ...over
});

function setUp(loaded: Record<string, unknown>) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(BillingSettings);
  f.detectChanges();
  http.expectOne(`${API}/customer-invoices/settings`).flush({ success: true, data: loaded });
  f.detectChanges();
  return { http, f, el: f.nativeElement as HTMLElement, c: f.componentInstance as unknown as Record<string, any> };
}

describe('Invoice settings', () => {
  it('IS016: says so when the bank details are empty, and not once they are set', () => {
    expect(setUp(settings()).el.textContent).toContain('Bank details are empty');
    TestBed.resetTestingModule();
    expect(setUp(settings({ bankAccountNo: '1234' })).el.textContent).not.toContain('Bank details are empty');
  });

  it('IS018: saves the invoice footer phone, e-mail and website (blank = the company profile)', () => {
    const { http, c } = setUp(settings({ invoicePhone: '8000000000' }));
    expect(c['c'].invoicePhone.value).toBe('8000000000');
    c['c'].invoiceEmail.setValue('accounts@company.test');
    c['save']();
    const req = http.expectOne((r) => r.url === `${API}/customer-invoices/settings` && r.method === 'PUT');
    expect(req.request.body).toMatchObject({ invoicePhone: '8000000000', invoiceEmail: 'accounts@company.test', invoiceWebsite: null });
    req.flush({ success: true, data: settings() });
  });

  it('saves the company PAN in capitals and refuses a wrong one', () => {
    const { http, c } = setUp(settings({ panNumber: 'AAAAA0000A' }));
    expect(c['c'].panNumber.value).toBe('AAAAA0000A');
    c['c'].panNumber.setValue('12345');
    c['save']();
    http.expectNone((r) => r.method === 'PUT');
    c['c'].panNumber.setValue('bbbbb1111b');
    c['save']();
    const req = http.expectOne((r) => r.url === `${API}/customer-invoices/settings` && r.method === 'PUT');
    expect(req.request.body.panNumber).toBe('BBBBB1111B');
    req.flush({ success: true, data: settings() });
  });

  it('saves the company GST no. in capitals and refuses a wrong one', () => {
    const { http, c } = setUp(settings({ gstNumber: '27AAAAA0000A1Z5' }));
    expect(c['c'].gstNumber.value).toBe('27AAAAA0000A1Z5');
    c['c'].gstNumber.setValue('27AAAAA');
    c['save']();
    http.expectNone((r) => r.method === 'PUT');
    c['c'].gstNumber.setValue('27bbbbb1111b1z5');
    c['save']();
    const req = http.expectOne((r) => r.url === `${API}/customer-invoices/settings` && r.method === 'PUT');
    expect(req.request.body.gstNumber).toBe('27BBBBB1111B1Z5');
    req.flush({ success: true, data: settings() });
  });

  it('IS017: uploads the stamp and shows it; remove clears it', () => {
    const { http, f, el, c } = setUp(settings());
    expect(el.textContent).toContain('No stamp uploaded');
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'stamp.png', { type: 'image/png' });
    c['pickStamp']({ target: { files: [file], value: 'x' } } as unknown as Event);
    const up = http.expectOne((r) => r.url === `${API}/customer-invoices/settings/stamp` && r.method === 'PUT');
    expect((up.request.body as FormData).get('file')).toBe(file);
    up.flush({ success: true, data: settings({ stampDataUrl: 'data:image/png;base64,AAAA' }) });
    f.detectChanges();
    expect(el.querySelector('img.stamp__img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');

    c['removeStamp']();
    http.expectOne((r) => r.url === `${API}/customer-invoices/settings/stamp` && r.method === 'DELETE')
      .flush({ success: true, data: settings() });
    f.detectChanges();
    expect(el.querySelector('img.stamp__img')).toBeNull();
  });

  it('IS017: refuses a stamp over 150 KB without uploading it', () => {
    const { http, c } = setUp(settings());
    const big = new File([new Uint8Array(150 * 1024 + 1)], 'big.png', { type: 'image/png' });
    c['pickStamp']({ target: { files: [big], value: 'x' } } as unknown as Event);
    http.expectNone(`${API}/customer-invoices/settings/stamp`);
  });
});
