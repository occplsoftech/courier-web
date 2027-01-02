import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { SendMailDialog, mailAddresses } from './send-mail-dialog';

const URL = `${environment.apiBaseUrl}/customer-invoices/i1/mail`;
const DRAFT = { to: 'pay@acme.in', cc: 'admin@x.in, info@x.in', subject: 'Tax Invoice 1 - X', html: '<p style="color:red">Dear Acme,</p>' };

function open(draft = DRAFT) {
  const ref = { close: vi.fn(), disableClose: false };
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
    { provide: MatDialogRef, useValue: ref }, { provide: MAT_DIALOG_DATA, useValue: { id: 'i1', invoiceNumber: '2026-27/DEC/105' } }] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(SendMailDialog);
  f.detectChanges();
  http.expectOne(URL).flush({ success: true, data: draft });
  f.detectChanges();
  return { http, f, ref, el: f.nativeElement as HTMLElement, c: f.componentInstance };
}

describe('SendMailDialog', () => {
  it('opens with the customer, the daily mail Cc, the PDF ticked and the mail as it will look', () => {
    const { el, c, f } = open();
    expect(c.form.getRawValue()).toEqual({ to: DRAFT.to, cc: DRAFT.cc, subject: DRAFT.subject, pdf: true, excel: false });
    expect(el.querySelector('iframe')!.getAttribute('srcdoc')).toBe(DRAFT.html);
    expect(el.querySelector('iframe')!.getAttribute('sandbox')).toBe('');
    c.form.patchValue({ excel: true, cc: '' });
    f.detectChanges();
    expect(el.querySelector('.smd__preview dl')!.textContent).toContain('2026-27-DEC-105.pdf, 2026-27-DEC-105.xlsx');
    expect(el.querySelector('.smd__preview dl')!.textContent).not.toContain('admin@x.in');
  });

  it('sends to the changed addresses with the files ticked, and closes with the invoice', () => {
    const { http, c, ref } = open();
    c.form.patchValue({ to: 'a@b.in; c@d.in', cc: '', pdf: false, excel: true });
    c.send();
    c.send();
    const req = http.expectOne((r) => r.url === URL && r.method === 'POST');
    expect(req.request.body).toEqual({ to: ['a@b.in', 'c@d.in'], cc: [], subject: DRAFT.subject, pdf: false, excel: true });
    req.flush({ success: true, data: { id: 'i1' } });
    expect(ref.close).toHaveBeenCalledWith({ id: 'i1' });
  });

  it('does not send without an address or with a wrong one, and keeps the box open when the server refuses', () => {
    const { http, c, f, el, ref } = open({ ...DRAFT, to: '' });
    expect(el.textContent).toContain('no e-mail address saved');
    c.send();
    c.form.patchValue({ to: 'a@b.in', cc: 'wrong' });
    c.send();
    http.expectNone((r) => r.method === 'POST');
    f.detectChanges();
    expect(el.querySelector('.smd__err')!.textContent).toContain('"wrong" is not an e-mail address');
    c.form.patchValue({ cc: '' });
    c.send();
    http.expectOne((r) => r.method === 'POST').flush({ message: 'The e-mail could not be sent: mailbox full' }, { status: 422, statusText: 'x' });
    f.detectChanges();
    expect(el.querySelector('.smd__err')!.textContent).toContain('mailbox full');
    expect(ref.close).not.toHaveBeenCalled();
  });

  it('opens the PDF in a new tab', () => {
    const { http, c } = open();
    const tab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    (c as unknown as { openFile(k: string): void }).openFile('pdf');
    http.expectOne(URL.replace('/mail', '/pdf')).flush(new Blob(['x']));
    expect(tab.location.href).toContain('blob:');
  });

  it('splits addresses on commas, semicolons and spaces', () => {
    expect(mailAddresses(' a@b.in, c@d.in;a@b.in ')).toEqual({ list: ['a@b.in', 'c@d.in'], wrong: undefined });
    expect(mailAddresses('a@b.in x').wrong).toBe('x');
  });
});
