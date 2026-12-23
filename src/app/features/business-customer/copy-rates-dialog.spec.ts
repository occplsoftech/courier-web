import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { NotificationService } from '@core/services/notification.service';
import { CopyRatesDialog, ratesText } from './copy-rates-dialog';

const API = environment.apiBaseUrl;
const rates = (customerId: string, customerName: string, over = {}) =>
  ({ customerId, customerName, cards: [], pricingZones: 0, structureRates: 0, extraCharges: 0, ...over });
const alpha = rates('a', 'Alpha', { cards: [{ code: 'CUST-A', fromZoneCode: 'PUNE', lanes: 24 }], extraCharges: 3 });

function open(fromCustomerId: string | null = 'a') {
  const close = vi.fn();
  const notify = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
    { provide: MatDialogRef, useValue: { close } }, { provide: NotificationService, useValue: notify },
    { provide: MAT_DIALOG_DATA, useValue: { fromCustomerId, customers: [{ value: 'a', label: 'Alpha (A)' }, { value: 'b', label: 'Beta (B)' }] } }] });
  const f = TestBed.createComponent(CopyRatesDialog);
  const http = TestBed.inject(HttpTestingController);
  const preview = (to: unknown, problem: string | null = null) => {
    http.expectOne((r) => r.url === `${API}/customer-tariff/b/copy/preview` && r.params.get('fromCustomerId') === 'a')
      .flush({ success: true, data: { from: alpha, to, problem } });
    f.detectChanges();
  };
  f.detectChanges();
  return { f, c: f.componentInstance, http, close, notify, preview, text: () => f.nativeElement.textContent as string };
}

describe('Copy rates between business customers', () => {
  it('checks once both customers are picked, then copies', () => {
    const { c, http, close, notify, preview, text } = open();
    c.to.setValue('Bet');
    http.expectNone(() => true);
    c.to.setValue('b');
    preview(rates('b', 'Beta'));
    expect(text()).toContain('Will copy: 1 rate card (PUNE, 24 lanes), 3 extra charge settings.');
    expect(c.ready()).toBe(true);
    c.copy();
    const r = http.expectOne(`${API}/customer-tariff/b/copy`);
    expect(r.request.body).toEqual({ fromCustomerId: 'a', startDate: c.start.value, includeCharges: true, replace: false });
    r.flush({ success: true, data: alpha });
    expect(notify.success).toHaveBeenCalledWith('Rates of Alpha copied to Beta.');
    expect(close).toHaveBeenCalledWith('b');
  });

  it('asks before replacing rates, and asks again for another customer', () => {
    const { f, c, http, preview, text } = open();
    c.to.setValue('b');
    preview(rates('b', 'Beta', { pricingZones: 2 }));
    expect(text()).toContain('Beta already has: 2 pricing zones');
    expect(c.ready()).toBe(false);
    c.copy();
    http.expectNone(`${API}/customer-tariff/b/copy`);
    c.replace.set(true);
    expect(c.ready()).toBe(true);
    c.to.setValue('');
    f.detectChanges();
    expect(c.replace()).toBe(false);
    expect(c.ready()).toBe(false);
  });

  it('extra charges of the other customer matter only when they are copied', () => {
    const { c, preview } = open();
    c.to.setValue('b');
    preview(rates('b', 'Beta', { extraCharges: 1 }));
    expect(c.ready()).toBe(false);
    c.charges.set(false);
    expect(c.ready()).toBe(true);
  });

  it('shows why nothing can be copied, and a refusal from the server', () => {
    const { f, c, http, notify, close, preview, text } = open();
    c.to.setValue('b');
    preview(rates('b', 'Beta'), 'Alpha has no rates of their own to copy.');
    expect(text()).toContain('Alpha has no rates of their own to copy.');
    expect(c.ready()).toBe(false);
    c.to.setValue('');
    c.to.setValue('b');
    preview(rates('b', 'Beta'));
    f.detectChanges();
    c.copy();
    http.expectOne(`${API}/customer-tariff/b/copy`).flush({ message: 'Beta already has rates.' }, { status: 422, statusText: 'x' });
    expect(notify.error).toHaveBeenCalledWith('Beta already has rates.');
    expect(close).not.toHaveBeenCalled();
  });

  it('words', () => expect(ratesText(rates('b', 'Beta', { cards: [{ code: 'X', fromZoneCode: null, lanes: 1 }], structureRates: 1 }))).toBe('1 rate card (X, 1 lane), 1 rate structure row'));
});
