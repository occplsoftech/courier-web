import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { TakeCashDialog, TakeCashDialogData } from './take-cash-dialog';

function create(data: Partial<TakeCashDialogData> = {}) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: MatDialogRef, useValue: { close } },
      { provide: MAT_DIALOG_DATA, useValue: { branchId: 'b1', today: '2026-12-21', ...data } }]
  });
  const fixture = TestBed.createComponent(TakeCashDialog);
  fixture.detectChanges();
  return { fixture, close, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

function fill(el: HTMLElement, selector: string, value: string) {
  const input = el.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
}

describe('TakeCashDialog', () => {
  it("shows what the user holds, then debits their petty cash with the reason", () => {
    const { fixture, close, http, el } = create({ outstanding: { 'u-ravi': 1250 } });
    const targets = http.expectOne((r) => r.url.endsWith('/cash-handovers/give-targets'));
    expect(targets.request.params.get('branchId')).toBe('b1');
    targets.flush({ success: true, data: [{ userId: 'u-ravi', name: 'Ravi' }, { userId: 'u-sham', name: 'Sham' }] });
    fixture.detectChanges();

    fill(el, '[data-take-user]', 'u-ravi');
    fixture.detectChanges();
    expect(el.querySelector('[data-holds]')?.textContent).toContain('₹1,250.00');
    fill(el, 'input[aria-label="Amount"]', '500');
    fill(el, 'textarea[aria-label="Reason"]', '  Suresh handover approved on Ravi by mistake ');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

    const take = http.expectOne((r) => r.url.endsWith('/cash-handovers/take'));
    expect(take.request.method).toBe('POST');
    expect(take.request.body).toEqual({ branchId: 'b1', userId: 'u-ravi', amount: 500,
      reason: 'Suresh handover approved on Ravi by mistake', takenOn: '2026-12-21' });
    take.flush({ success: true, data: { id: 't1', status: 'APPROVED', kind: 'CASH_TAKEN' } });
    expect(close).toHaveBeenCalledWith({ id: 't1', status: 'APPROVED', kind: 'CASH_TAKEN' });
  });

  it('sends nothing without a user, an amount and a reason', () => {
    const { fixture, http, el } = create();
    http.expectOne((r) => r.url.endsWith('/cash-handovers/give-targets'))
      .flush({ success: true, data: [{ userId: 'u-ravi', name: 'Ravi' }] });
    fixture.detectChanges();
    fill(el, 'textarea[aria-label="Reason"]', '   ');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Choose whose petty cash to debit.');
    expect(el.textContent).toContain('Enter an amount greater than zero.');
    expect(el.textContent).toContain('Give a reason');
    http.expectNone((r) => r.url.endsWith('/cash-handovers/take'));
  });

  it("asks an admin with no branch chosen for one, then loads that branch's users", () => {
    const { http, el } = create({ branchId: null, branchOptions: [{ value: 'b2', label: 'Mumbai' }] });
    http.expectNone((r) => r.url.endsWith('/give-targets'));
    fill(el, 'select[aria-label="Branch"]', 'b2');
    const targets = http.expectOne((r) => r.url.endsWith('/cash-handovers/give-targets'));
    expect(targets.request.params.get('branchId')).toBe('b2');
  });
});
