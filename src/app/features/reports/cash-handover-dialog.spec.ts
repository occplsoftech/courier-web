import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { CashHandoverDialog, CashHandoverDialogData } from './cash-handover-dialog';

function create(data: Partial<CashHandoverDialogData> = {}) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: MatDialogRef, useValue: { close } },
      { provide: MAT_DIALOG_DATA, useValue: { branchId: null, today: '2026-11-28', outstanding: 400, ...data } }]
  });
  const fixture = TestBed.createComponent(CashHandoverDialog);
  fixture.detectChanges();
  return { fixture, close, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

function choose(el: HTMLElement, file: File) {
  const input = el.querySelector<HTMLInputElement>('input[aria-label="Proof image"]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}

describe('CashHandoverDialog', () => {
  it('prefills what you hold, uploads the proof, then sends the handover for approval', () => {
    const { fixture, close, http, el } = create();
    expect(Number(el.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!.value)).toBe(400);
    choose(el, new File([new Uint8Array([1, 2, 3])], 'slip.jpg', { type: 'image/jpeg' }));
    fixture.detectChanges();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

    const upload = http.expectOne((r) => r.url.endsWith('/cash-handovers/upload-proof'));
    expect(upload.request.body instanceof FormData).toBe(true);
    upload.flush({ success: true, data: { url: 'https://files.example/slip.jpg' } });
    const submit = http.expectOne((r) => r.url.endsWith('/branch-wallet/cash-handovers'));
    expect(submit.request.body).toEqual({ branchId: null, amount: 400, mode: 'CASH', handoverDate: '2026-11-28',
      reference: null, remarks: null, proofImageUrl: 'https://files.example/slip.jpg', toUserId: null,
      shipmentNumber: null });
    submit.flush({ success: true, data: { id: 'h1', status: 'PENDING' } });
    expect(close).toHaveBeenCalledWith({ id: 'h1', status: 'PENDING' });
  });

  it('asks a company admin with no branch chosen which branch, and sends it', () => {
    const { fixture, http, el } = create({ branchOptions: [{ value: 'b1', label: 'Pune' }] });
    choose(el, new File([new Uint8Array([1])], 'slip.jpg', { type: 'image/jpeg' }));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Choose the branch.');
    http.expectNone((r) => !r.url.endsWith('/cash-handovers/recipients'));

    const branch = el.querySelector<HTMLSelectElement>('select[aria-label="Branch"]')!;
    branch.value = 'b1';
    branch.dispatchEvent(new Event('change'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    http.expectOne((r) => r.url.endsWith('/cash-handovers/upload-proof')).flush({ success: true, data: { url: 'u' } });
    const submit = http.expectOne((r) => r.url.endsWith('/branch-wallet/cash-handovers'));
    expect(submit.request.body.branchId).toBe('b1');
  });

  it('sends nothing without a proof image', () => {
    const { fixture, http, el } = create();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Attach a proof image');
    http.expectNone((r) => !r.url.endsWith('/cash-handovers/recipients'));
  });

  it('Hand over to a colleague: picked from the branch users, no proof needed; sent with toUserId', () => {
    const { fixture, close, http, el } = create();
    http.expectOne((r) => r.url.endsWith('/cash-handovers/recipients'))
      .flush({ success: true, data: [{ userId: 'u2', name: 'Sham Patil' }, { userId: 'u3', name: 'Asha More' }] });
    fixture.detectChanges();
    const to = el.querySelector<HTMLSelectElement>('[data-to-user]')!;
    expect(Array.from(to.options).map((o) => o.textContent?.trim())).toEqual(
      ['Branch desk (manager / accounts approve)', 'Sham Patil', 'Asha More']);
    to.value = 'u2';
    to.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Sham Patil approves it once they have the cash');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

    http.expectNone((r) => r.url.endsWith('/upload-proof'));                 // no proof needed
    const submit = http.expectOne((r) => r.url.endsWith('/branch-wallet/cash-handovers'));
    expect(submit.request.body).toMatchObject({ amount: 400, mode: 'CASH', toUserId: 'u2', proofImageUrl: null });
    submit.flush({ success: true, data: { id: 'h2', status: 'PENDING' } });
    expect(close).toHaveBeenCalledWith({ id: 'h2', status: 'PENDING' });
  });

  it('Shipment no.: checks what is due, raises the amount to cover it, and sends it (marked Paid on approval)', () => {
    const { fixture, close, http, el } = create({ outstanding: 100 });
    const ship = el.querySelector<HTMLInputElement>('[data-shipment]')!;
    ship.value = ' bc0001-000033 ';
    ship.dispatchEvent(new Event('input'));
    ship.dispatchEvent(new Event('blur'));
    const check = http.expectOne((r) => r.url.endsWith('/cash-handovers/shipment-due'));
    expect(check.request.params.get('shipmentNumber')).toBe('BC0001-000033');
    check.flush({ success: true, data: { shipmentNumber: 'BC0001-000033', amount: 250 } });
    fixture.detectChanges();
    expect(el.querySelector('[data-shipment-due]')?.textContent).toContain('₹250.00 due on BC0001-000033');
    expect(Number(el.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!.value)).toBe(250);

    choose(el, new File([new Uint8Array([1])], 'cash.jpg', { type: 'image/jpeg' }));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    http.expectOne((r) => r.url.endsWith('/cash-handovers/upload-proof')).flush({ success: true, data: { url: 'u' } });
    const submit = http.expectOne((r) => r.url.endsWith('/branch-wallet/cash-handovers'));
    expect(submit.request.body).toMatchObject({ amount: 250, shipmentNumber: 'BC0001-000033' });
    submit.flush({ success: true, data: { id: 'h3', status: 'PENDING' } });
    expect(close).toHaveBeenCalled();
  });

  it('Shipment no.: shows why it cannot be used and sends nothing', () => {
    const { fixture, http, el } = create();
    const ship = el.querySelector<HTMLInputElement>('[data-shipment]')!;
    ship.value = 'BC0001-000034';
    ship.dispatchEvent(new Event('input'));
    ship.dispatchEvent(new Event('blur'));
    http.expectOne((r) => r.url.endsWith('/cash-handovers/shipment-due'))
      .flush({ success: false, message: 'Shipment BC0001-000034 is already paid.' }, { status: 422, statusText: 'Unprocessable' });
    fixture.detectChanges();
    expect(el.querySelector('[data-shipment-error]')?.textContent).toContain('already paid');
    choose(el, new File([new Uint8Array([1])], 'cash.jpg', { type: 'image/jpeg' }));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    http.expectNone((r) => r.url.endsWith('/branch-wallet/cash-handovers') || r.url.endsWith('/upload-proof'));
  });

  it('refuses a file that is not an image', () => {
    const { fixture, el } = create();
    choose(el, new File(['x'], 'notes.pdf', { type: 'application/pdf' }));
    fixture.detectChanges();
    expect(el.textContent).toContain('Choose a JPEG, PNG, WEBP or HEIC image');
  });

  it('warns when more than you hold is entered', () => {
    const { fixture, el } = create();
    const amount = el.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    amount.value = '450';
    amount.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('More than the ₹400.00 you hold');
  });

  it('Add expense: what on, no bill needed, nothing prefilled; sent as an EXPENSE without uploading anything', () => {
    const { fixture, close, http, el } = create({ kind: 'EXPENSE' });
    expect(el.textContent).toContain('Add expense');
    expect(el.querySelector('select[aria-label="Mode"]')).toBeNull();
    const amount = el.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    expect(amount.value).toBe('');
    amount.value = '100'; amount.dispatchEvent(new Event('input'));
    const cat = el.querySelector<HTMLSelectElement>('select[aria-label="Spent on"]')!;
    cat.value = 'PETROL'; cat.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

    http.expectNone((r) => r.url.endsWith('/upload-proof'));
    const submit = http.expectOne((r) => r.url.endsWith('/branch-wallet/cash-handovers'));
    expect(submit.request.body).toEqual({ branchId: null, amount: 100, kind: 'EXPENSE', category: 'PETROL',
      handoverDate: '2026-11-28', remarks: null, proofImageUrl: null });
    submit.flush({ success: true, data: { id: 'e1', status: 'APPROVED', kind: 'EXPENSE' } });
    expect(close).toHaveBeenCalledWith({ id: 'e1', status: 'APPROVED', kind: 'EXPENSE' });
  });

  it('Add expense: petrol and tea are approved at once; other categories still go for approval', () => {
    const { fixture, el } = create({ kind: 'EXPENSE' });
    const cat = el.querySelector<HTMLSelectElement>('select[aria-label="Spent on"]')!;
    const submitLabel = () => el.querySelector('button[type="submit"]')!.textContent!.trim();
    for (const auto of ['PETROL', 'REFRESHMENTS']) {
      cat.value = auto; cat.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(el.querySelector('[data-auto-approved]')).toBeTruthy();
      expect(submitLabel()).toContain('Save expense');
    }
    cat.value = 'STATIONERY'; cat.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.querySelector('[data-auto-approved]')).toBeNull();
    expect(submitLabel()).toContain('Send for approval');
  });

  it('Add expense: a category is required, and Other needs a note', () => {
    const { fixture, http, el } = create({ kind: 'EXPENSE' });
    const amount = el.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    amount.value = '50'; amount.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Choose what the money was spent on');
    const cat = el.querySelector<HTMLSelectElement>('select[aria-label="Spent on"]')!;
    cat.value = 'OTHER'; cat.dispatchEvent(new Event('change'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Write what the money was spent on');
    http.expectNone((r) => !r.url.endsWith('/cash-handovers/recipients'));
  });
});
