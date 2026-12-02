import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { ShipmentActivityCard } from './shipment-activity';

const API = environment.apiBaseUrl;

function setUp() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(ShipmentActivityCard);
  f.componentRef.setInput('shipmentId', 's1');
  f.componentRef.setInput('shipmentNumber', 'BC0002-000011');
  f.detectChanges();
  return { http, f, el: f.nativeElement as HTMLElement };
}

const rows = [
  { at: '2026-12-02T07:42:36Z', kind: 'BOOKING', title: 'Booked', user: 'Baner clerk', branch: 'BANER BR',
    userDetails: { name: 'Baner clerk', employeeCode: 'EMP012', roles: 'Branch manager', branch: 'BANER BR', mobile: '9822000000',
      email: 'baner@x.in', designation: 'Clerk' }, device: 'Chrome on Windows · IP 49.36.10.2' },
  { at: '2026-12-02T07:42:36Z', kind: 'WALLET', title: 'Wallet debit ₹105.00', details: 'Shipment Booking · balance ₹1136.20', reference: 'WLT1' },
  { at: '2026-12-02T07:42:37Z', kind: 'EDIT', title: 'Rate/kg changed', details: 'Net amount 190 (was 105) · Rate/kg 80' },
  { at: '2026-12-02T07:42:38Z', kind: 'MOVEMENT', title: 'Dispatched', branch: 'BANER BR', reference: 'MFT-261202-5382', vehicle: 'MH12AB1234' },
  { at: '2026-12-02T07:42:39Z', kind: 'DELIVERY', title: 'Out for delivery', details: 'Rider: Abhishek', branch: 'KOTHRUD BR', reference: 'DRS000003' }
];

describe('ShipmentActivityCard', () => {
  it('lists every step oldest first with who, where and the manifest / DRS number; filters and reverses', () => {
    const { http, f, el } = setUp();
    http.expectOne(`${API}/shipments/s1/activity`).flush({ success: true, data: rows });
    f.detectChanges();

    const titles = () => Array.from(el.querySelectorAll('.act__title')).map((t) => t.textContent?.trim());
    expect(titles()).toEqual(['Booked', 'Wallet debit ₹105.00', 'Rate/kg changed', 'Dispatched', 'Out for delivery']);
    expect(el.textContent).toContain('5 step(s)');
    expect(el.textContent).toContain('MFT-261202-5382');
    expect(el.textContent).toContain('DRS000003');
    expect(el.textContent).toContain('Rider: Abhishek');
    expect(el.textContent).toContain('MH12AB1234');
    expect(el.textContent).toContain('Baner clerk (EMP012) · Branch manager · BANER BR');
    expect(el.textContent).toContain('9822000000');
    expect(el.textContent).toContain('Chrome on Windows · IP 49.36.10.2');
    expect(el.querySelector('.act__who')?.getAttribute('title')).toBe('Clerk · baner@x.in');

    const card = f.componentInstance as unknown as { groupCtl: { setValue(v: string): void }; newestFirst: { set(v: boolean): void } };
    card.groupCtl.setValue('movement');
    f.detectChanges();
    expect(titles()).toEqual(['Booked', 'Dispatched', 'Out for delivery']);
    card.newestFirst.set(true);
    f.detectChanges();
    expect(titles()).toEqual(['Out for delivery', 'Dispatched', 'Booked']);
    card.groupCtl.setValue('money');
    f.detectChanges();
    expect(titles()).toEqual(['Wallet debit ₹105.00']);
  });

  it('hides itself when the server refuses (a customer or a delivery person)', () => {
    const { http, f, el } = setUp();
    http.expectOne(`${API}/shipments/s1/activity`).flush({ success: false, message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    f.detectChanges();
    expect(el.textContent ?? '').not.toContain('Activity');
  });
});
