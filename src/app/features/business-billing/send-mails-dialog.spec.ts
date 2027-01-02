import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { SendMailsDialog } from './send-mails-dialog';

const API = `${environment.apiBaseUrl}/customer-invoices`;
const DRAFTS = { cc: 'ops@x.in', invoices: [
  { id: 'i1', invoiceNumber: 'INV1', customerName: 'Acme', to: 'pay@acme.in', subject: 'Acme - INV1 - 05-12-2026' },
  { id: 'i2', invoiceNumber: 'INV2', customerName: 'Beta', to: '', subject: 'Beta - INV2 - 05-12-2026' }] };

function open() {
  const ref = { close: vi.fn(), disableClose: false };
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
    { provide: MatDialogRef, useValue: ref }, { provide: MAT_DIALOG_DATA, useValue: { ids: ['i1', 'i2'] } }] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(SendMailsDialog);
  f.detectChanges();
  http.expectOne(`${API}/mail-drafts`).flush({ success: true, data: DRAFTS });
  f.detectChanges();
  return { http, f, ref, c: f.componentInstance, el: f.nativeElement as HTMLElement };
}

describe('SendMailsDialog', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('asks for the missing address, sends one mail per invoice and follows each until it is done', () => {
    const { http, f, c, el, ref } = open();
    c.send();
    f.detectChanges();
    expect(el.querySelector('.sms__err')!.textContent).toContain('INV2 has no e-mail address');
    http.expectNone(`${API}/mail`);

    c.rows()[1].to.setValue('a@beta.in, b@beta.in');
    c.excel.setValue(true);
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    const req = http.expectOne(`${API}/mail`);
    expect(req.request.body).toEqual({ cc: ['ops@x.in'], pdf: true, excel: true,
      invoices: [{ id: 'i1', to: ['pay@acme.in'] }, { id: 'i2', to: ['a@beta.in', 'b@beta.in'] }] });
    req.flush({ success: true });
    vi.advanceTimersByTime(1500);
    http.expectOne(`${API}/mail-status`).flush({ success: true, data: [{ id: 'i1', emailStatus: 'SENT' }, { id: 'i2', emailStatus: 'SENDING' }] });
    f.detectChanges();
    expect(el.textContent).toContain('1 sent, 1 to go');
    vi.advanceTimersByTime(2000);
    http.expectOne(`${API}/mail-status`).flush({ success: true, data: [{ id: 'i1', emailStatus: 'SENT' }, { id: 'i2', emailStatus: 'FAILED', emailError: 'mailbox full' }] });
    f.detectChanges();
    expect(el.textContent).toContain('1 sent, 1 failed. Finished.');
    expect(el.textContent).toContain('mailbox full');
    vi.advanceTimersByTime(10000);
    http.expectNone(`${API}/mail-status`);
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes('Close'))!.click();
    expect(ref.close).toHaveBeenCalledWith(true);
  });

  it('leaves an invoice out, previews one, and stays open when the server refuses', () => {
    const { http, f, c, el } = open();
    el.querySelector<HTMLButtonElement>('button[aria-label="Leave out INV2"]')!.click();
    expect(c.rows().map((r) => r.id)).toEqual(['i1']);
    el.querySelector<HTMLButtonElement>('.sms__link')!.click();
    http.expectOne(`${API}/i1/mail`).flush({ success: true, data: { html: '<p>Dear Acme</p>' } });
    f.detectChanges();
    expect(el.querySelector('iframe')!.getAttribute('srcdoc')).toBe('<p>Dear Acme</p>');
    c.send();
    http.expectOne(`${API}/mail`).flush({ message: 'The mail of INV1 is being sent already.' }, { status: 422, statusText: 'x' });
    f.detectChanges();
    expect(el.querySelector('.sms__err')!.textContent).toContain('being sent already');
  });
});
