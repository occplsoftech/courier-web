import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { PartnerApiPage } from './partner-api-page';

const API = environment.apiBaseUrl;
const ok = (data: unknown) => ({ success: true, data });
const settings = { customerId: 'c1', customerCode: 'GS0001', customerName: 'GrandSpeed', configured: true, enabled: true,
  bookingBranchId: 'hub', awbPrefix: 'GS0001', awbNext: 41, nextAwb: 'GS0001-000041', webhookUrl: 'https://gs.example/hook',
  webhookEnabled: true, webhookSecretSet: true, serviceablePincodes: 2 };

function setUp() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'c1' }) } } }] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(PartnerApiPage);
  f.detectChanges();
  http.match((r) => r.url.includes('/branches/directory')).forEach((r) => r.flush(ok({ content: [{ id: 'hub', branchCode: 'SP', branchName: 'Shaniwarpeth Hub', status: 'ACTIVE' }], page: 0, size: 1, totalElements: 1, totalPages: 1 })));
  http.expectOne(`${API}/partner-api/customers/c1`).flush(ok(settings));
  http.expectOne(`${API}/partner-api/customers/c1/keys`).flush(ok([{ id: 'k1', name: 'GrandSpeed live', accessKey: 'ak_ABC', status: 'ACTIVE', createdAt: '2026-12-02T10:00:00Z' }]));
  http.expectOne(`${API}/partner-api/customers/c1/areas`).flush(ok([{ id: 'a1', kind: 'PINCODE', pincode: '411002' }, { id: 'a2', kind: 'CITY', cityId: 'pune', cityName: 'Pune' }]));
  http.expectOne((r) => r.url === `${API}/partner-api/customers/c1/events`).flush(ok([
    { id: 'e1', awb: 'GS0001-000040', event: 'DELIVERED', occurredAt: '2026-12-02T11:00:00Z', state: 'SENT', attempts: 1, lastHttpStatus: 200 },
    { id: 'e2', awb: 'GS0001-000039', event: 'OUT_FOR_DELIVERY', occurredAt: '2026-12-02T10:00:00Z', state: 'FAILED', attempts: 7, lastError: 'HTTP 500' }]));
  f.detectChanges();
  return { f, http, el: f.nativeElement as HTMLElement, c: f.componentInstance as unknown as Record<string, any> };
}

describe('PartnerApiPage', () => {
  it('shows the settings, keys, areas and the status update log', () => {
    const { el } = setUp();
    const text = el.textContent ?? '';
    expect(text).toContain('API & Webhooks — GrandSpeed');
    expect(el.querySelector('[data-next-awb]')?.textContent).toContain('GS0001-000041');
    expect(text).toContain('ak_ABC');
    expect(text).toContain('411002');
    expect(text).toContain('City: Pune');
    expect(text).toContain('2 serviceable pincode(s)');
    expect(text).toContain('DELIVERED');
    expect(text).toContain('Failed');
    expect(text).toContain('Resend');                                   // the failed one only
  });

  it('a new key shows its secret once, with the access key', () => {
    const { f, http, el, c } = setUp();
    c['keyName'].set('GrandSpeed test');
    c['createKey']();
    const req = http.expectOne(`${API}/partner-api/customers/c1/keys`);
    expect(req.request.body).toEqual({ name: 'GrandSpeed test' });
    req.flush(ok({ key: { id: 'k2', name: 'GrandSpeed test', accessKey: 'ak_NEW', status: 'ACTIVE', createdAt: '2026-12-02T12:00:00Z' }, secret: 'sk_SECRET' }));
    f.detectChanges();
    const secrets = Array.from(el.querySelectorAll('[data-secret]')).map((x) => x.textContent);
    expect(secrets).toEqual(['ak_NEW', 'sk_SECRET']);
    expect(el.textContent).toContain('It is not shown again');
    c['shown'].set(null);
    f.detectChanges();
    expect(el.querySelector('[data-secret]')).toBeNull();
  });

  it('pincodes typed with commas, spaces or new lines are sent as a list; the next AWB follows the prefix', () => {
    const { f, http, el, c } = setUp();
    c['pins'].set('411001, 411002\n411003  999999');
    c['addPins']();
    const req = http.expectOne(`${API}/partner-api/customers/c1/areas`);
    expect(req.request.body).toEqual({ pincodes: ['411001', '411002', '411003', '999999'], cityIds: [] });
    c['prefix'].set('GSP');
    c['next'].set('7');
    f.detectChanges();
    expect(el.querySelector('[data-next-awb]')?.textContent).toContain('GSP-000007');
  });
});
