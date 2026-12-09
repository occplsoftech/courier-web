import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { GiveCashDialog, GiveCashDialogData } from './give-cash-dialog';

function create(data: Partial<GiveCashDialogData> = {}) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: MatDialogRef, useValue: { close } },
      { provide: MAT_DIALOG_DATA, useValue: { branchId: 'b1', today: '2026-12-09', ...data } }]
  });
  const fixture = TestBed.createComponent(GiveCashDialog);
  fixture.detectChanges();
  return { fixture, close, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

function fill(el: HTMLElement, selector: string, value: string) {
  const input = el.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
}

describe('GiveCashDialog', () => {
  it('lists the branch users, then records the money sent by PhonePe with no screenshot', () => {
    const { fixture, close, http, el } = create();
    const targets = http.expectOne((r) => r.url.endsWith('/cash-handovers/give-targets'));
    expect(targets.request.params.get('branchId')).toBe('b1');
    targets.flush({ success: true, data: [{ userId: 'u-ravi', name: 'Ravi' }, { userId: 'u-sham', name: 'Sham' }] });
    fixture.detectChanges();

    fill(el, '[data-give-user]', 'u-ravi');
    fill(el, 'input[aria-label="Amount"]', '2000');
    fill(el, 'select[aria-label="Sent by"]', 'PHONEPE');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

    http.expectNone((r) => r.url.endsWith('/upload-proof'));
    const give = http.expectOne((r) => r.url.endsWith('/cash-handovers/give'));
    expect(give.request.body).toEqual({ branchId: 'b1', userId: 'u-ravi', amount: 2000, app: 'PHONEPE',
      givenOn: '2026-12-09', reference: null, remarks: null, proofImageUrl: null });
    give.flush({ success: true, data: { id: 'g1', status: 'APPROVED', kind: 'CASH_GIVEN' } });
    expect(close).toHaveBeenCalledWith({ id: 'g1', status: 'APPROVED', kind: 'CASH_GIVEN' });
  });

  it('sends nothing until a user and an amount are chosen', () => {
    const { fixture, http, el } = create();
    http.expectOne((r) => r.url.endsWith('/cash-handovers/give-targets')).flush({ success: true, data: [] });
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Choose who got the money.');
    expect(el.textContent).toContain('Enter an amount greater than zero.');
    http.expectNone((r) => r.url.endsWith('/cash-handovers/give'));
  });

  it("asks an admin with no branch chosen for one, then loads that branch's users", () => {
    const { http, el } = create({ branchId: null, branchOptions: [{ value: 'b2', label: 'Mumbai' }] });
    http.expectNone((r) => r.url.endsWith('/give-targets'));
    fill(el, 'select[aria-label="Branch"]', 'b2');
    const targets = http.expectOne((r) => r.url.endsWith('/cash-handovers/give-targets'));
    expect(targets.request.params.get('branchId')).toBe('b2');
  });
});
