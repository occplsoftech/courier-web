import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { NotificationService } from '@core/services/notification.service';
import { NO_SETTINGS } from './booking-charge.service';
import { CopyChargesDialog, chargeParties } from './copy-charges-dialog';

const API = `${environment.apiBaseUrl}/booking-charges/customers`;
const awb = { code: 'AWB', name: 'AWB', calc: 'FIXED', value: 50, minAmount: null, active: true };
const row = (customerId: string, customerName: string, over = {}) =>
  ({ customerId, customerCode: customerId.toUpperCase(), customerName, serviceTypeId: null, packageTypeId: null, settings: NO_SETTINGS, charges: [], ...over });
const rows = [
  row('a', 'Alpha', { settings: { ...NO_SETTINGS, fuelPercent: 20, fuelOn: 'TOTAL' }, charges: [awb] }), row('a', 'Alpha', { serviceTypeId: 'air', charges: [awb] }),
  row('b', 'Beta'), row('g', 'Gamma', { charges: [awb] })];

function open(fromCustomerId: string | null = 'a') {
  const close = vi.fn();
  const notify = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
    { provide: MatDialogRef, useValue: { close } }, { provide: NotificationService, useValue: notify },
    { provide: MAT_DIALOG_DATA, useValue: { fromCustomerId } }] });
  const f = TestBed.createComponent(CopyChargesDialog);
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(API).flush({ success: true, data: rows });
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const names = () => Array.from(el.querySelectorAll('.list span')).map((s) => s.textContent);
  return { f, c: f.componentInstance, http, close, notify, el, names };
}

describe('Copy customer charges', () => {
  it('counts each customer once over all their rows', () => {
    expect(chargeParties(rows as never).map((p) => [p.name, p.values])).toEqual([['Alpha', 3], ['Beta', 0], ['Gamma', 1]]);
  });

  it('copies to a customer without charges straight away', () => {
    const { c, http, close, notify, names, f, el } = open();
    expect(names()).toEqual(['Beta (B)', 'Gamma (G)']);
    expect(el.textContent).toContain('Copies all 3 values of Alpha');
    expect(c.ready()).toBe(false);
    c.toggle('b'); f.detectChanges();
    expect(c.ready()).toBe(true);
    c.copy();
    const req = http.expectOne(`${API}/a/copy`);
    expect(req.request.body).toEqual({ toCustomerIds: ['b'], replace: false });
    req.flush({ success: true, data: 1 });
    expect(notify.success).toHaveBeenCalledWith('Charges of Alpha copied to 1 customer.');
    expect(close).toHaveBeenCalledWith(['b']);
  });

  it('asks before replacing, and asks again when the choice changes', () => {
    const { c, http, notify, close, f, el } = open();
    c.toggle('g'); f.detectChanges();
    expect(el.textContent).toContain('Already have their own charges: Gamma');
    expect(c.ready()).toBe(false);
    const yes = () => { const box = el.querySelector<HTMLInputElement>('[data-replace]')!; box.checked = true; box.dispatchEvent(new Event('change')); f.detectChanges(); };
    yes();
    expect(c.ready()).toBe(true);
    c.toggle('b'); f.detectChanges();
    expect(c.ready()).toBe(false);
    yes();
    c.copy();
    const req = http.expectOne(`${API}/a/copy`);
    expect(req.request.body).toEqual({ toCustomerIds: ['g', 'b'], replace: true });
    req.flush({ success: false, message: 'Pick an active business customer.' }, { status: 422, statusText: 'x' });
    expect(notify.error).toHaveBeenCalledWith('Pick an active business customer.');
    expect(close).not.toHaveBeenCalled();
  });

  it('a customer without charges cannot be copied, and the one copied from is never in the list', () => {
    const { c, names, f, el } = open(null);
    c.toggle('b');
    c.from.setValue('b'); f.detectChanges();
    expect(names()).toEqual(['Alpha (A)', 'Gamma (G)']);
    expect(el.textContent).toContain('Beta has no charges of their own to copy.');
    c.toggle('g');
    expect(c.ready()).toBe(false);
  });
});
