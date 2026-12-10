import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { PermissionService } from '@core/auth/permission.service';
import { ShipmentExpensesCard } from './shipment-expenses-card';

const URL = `${environment.apiBaseUrl}/shipments/s1/expenses`;

function render(writer: boolean, billed: boolean) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
    { provide: PermissionService, useValue: { canAccess: () => writer } }] });
  const f = TestBed.createComponent(ShipmentExpensesCard);
  f.componentRef.setInput('shipmentId', 's1');
  f.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(URL).flush({ success: true, data: { items: [{ id: 'e1', amount: 200, reason: 'Loading', createdAt: '2026-12-09T10:00:00Z', createdBy: null }], total: 200, billed } });
  f.detectChanges();
  return { f, http, el: f.nativeElement as HTMLElement };
}

describe('Additional charges on a shipment', () => {
  it('lists the charges with their reason and total, and adds one with amount and reason', () => {
    const { f, http, el } = render(true, false);
    expect(el.textContent).toContain('Loading');
    expect(el.textContent).toContain('200.00');
    const [amount, reason] = Array.from(el.querySelectorAll('.add input')) as HTMLInputElement[];
    amount.value = '150.5'; amount.dispatchEvent(new Event('input'));
    reason.value = 'Octroi'; reason.dispatchEvent(new Event('input'));
    f.detectChanges();
    (el.querySelector('.add app-button button') as HTMLButtonElement).click();
    const req = http.expectOne((r) => r.method === 'POST' && r.url === URL);
    expect(req.request.body).toEqual({ amount: 150.5, reason: 'Octroi' });
  });

  it('once the shipment is invoiced, charges are locked: no add form, no remove', () => {
    const { el } = render(true, true);
    expect(el.querySelector('.add')).toBeNull();
    expect(el.querySelector('.rm')).toBeNull();
    expect(el.textContent).toContain('on an invoice');
  });

  it('a user who cannot add charges only sees them', () => {
    const { el } = render(false, false);
    expect(el.querySelector('.add')).toBeNull();
    expect(el.textContent).toContain('Loading');
  });
});
