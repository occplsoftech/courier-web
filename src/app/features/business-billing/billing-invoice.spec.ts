import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { PermissionService } from '@core/auth/permission.service';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { BillingInvoice } from './billing-invoice';

const URL = `${environment.apiBaseUrl}/customer-invoices/i1`;
const IRN = 'a5c12dca80e743321740b001fd70953e8738d109865d28ba4013750f2046f229';
const proforma = (over: Record<string, unknown> = {}) => ({
  id: 'i1', invoiceNumber: 'PF/2026-27/0001', invoiceDate: '2026-12-05', periodFrom: '2026-11-01', periodTo: '2026-11-30',
  status: 'UNPAID', approvalStatus: 'PENDING_APPROVAL', emailStatus: 'NOT_SENT', source: 'MANUAL', billingFrequency: 'MONTHLY',
  shipmentsCount: 0, totalQuantity: 0, totalWeight: 0, gstAmount: 0, totalAmount: 0, prepaidAmount: 0, amountPaid: 0, balance: 0,
  customer: { id: 'c1', code: 'BC1', name: 'Acme' }, lines: [], payments: [], version: 0, proforma: true, creditDays: 30, ...over
});

function setUp(loaded: Record<string, unknown>) {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'i1' }) } } },
      { provide: PermissionService, useValue: { canAccess: () => true } }]
  });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(BillingInvoice);
  f.detectChanges();
  http.expectOne(URL).flush({ success: true, data: loaded });
  http.match(`${URL}/refresh`).forEach((r) => r.flush({ success: true, data: loaded }));
  f.detectChanges();
  return { http, f, el: f.nativeElement as HTMLElement, c: f.componentInstance as unknown as Record<string, any> };
}

describe('Proforma edit: IRN, Ack No. and Ack Date', () => {
  it('opens with the saved values and saves the changed ones, the IRN without the spaces it was copied with', () => {
    const { http, f, el, c } = setUp(proforma({ irn: 'OLD1', ackNo: '99', ackDate: '2026-12-01' }));
    c['openEdit']();
    f.detectChanges();
    expect(el.querySelector('.inv-edit')!.textContent).toContain('IRN No.');
    expect([c['eIrn'].value, c['eAckNo'].value, c['eAckDate'].value]).toEqual(['OLD1', '99', '2026-12-01']);

    c['eIrn'].setValue(` ${IRN.slice(0, 32)} ${IRN.slice(32)} `);
    c['eAckNo'].setValue('112010036563310');
    c['eAckDate'].setValue('2026-12-05');
    c['saveEdit']();
    const req = http.expectOne((r) => r.url === URL && r.method === 'PUT');
    expect(req.request.body).toMatchObject({ irn: IRN, ackNo: '112010036563310', ackDate: '2026-12-05' });
    req.flush({ success: true, data: proforma({ irn: IRN, ackNo: '112010036563310', ackDate: '2026-12-05' }) });
    f.detectChanges();
    expect(el.querySelector('.ti-irn')!.textContent).toContain(IRN);
  });

  it('does not save an IRN that is too long; empty boxes clear the fields', () => {
    const { http, c } = setUp(proforma({ irn: 'OLD1', ackNo: '99', ackDate: '2026-12-01' }));
    const error = vi.spyOn(c['notify'], 'error').mockImplementation(() => undefined);
    c['openEdit']();
    c['eIrn'].setValue(IRN + '0');
    c['saveEdit']();
    http.expectNone((r) => r.method === 'PUT');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('65 characters'));

    c['eIrn'].setValue(''); c['eAckNo'].setValue(''); c['eAckDate'].setValue('');
    c['saveEdit']();
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toMatchObject({ irn: null, ackNo: null, ackDate: null });
  });
});

describe('Proforma: edit a shipment\'s charges', () => {
  it('sends the charges, and opens the form again with the typed values when the server refuses', () => {
    const { http, c } = setUp(proforma({ tax: { gstPercent: 18, intraState: true } }));
    const values = { reason: 'agreed' };
    const results = [{ body: { charges: { freight: 1 }, reason: 'agreed' }, values }, undefined];
    const open = vi.spyOn(TestBed.inject(MatDialog), 'open').mockImplementation(() => ({ afterClosed: () => of(results.shift()) }) as never);
    const line = { id: 'l1', shipmentId: 's1', shipmentNumber: 'S1' };
    c['editLine'](line);
    expect(open.mock.calls[0][1]!.data).toMatchObject({ line, tax: { gstPercent: 18 }, returnUrl: '/business-customer/billing/i1' });
    const req = http.expectOne(`${URL}/lines/l1/booking`);
    expect(req.request.body).toEqual({ charges: { freight: 1 }, reason: 'agreed' });
    req.flush({ message: 'at most 10% below' }, { status: 422, statusText: 'Unprocessable' });
    expect(open).toHaveBeenCalledTimes(2);
    expect(open.mock.calls[1][1]!.data).toMatchObject({ line, values, error: 'at most 10% below' });
  });
});

describe('Proforma edit: e-invoice QR code', () => {
  const b64 = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const qr = `${b64({ alg: 'RS256' })}.${b64({ data: JSON.stringify({ Irn: IRN, DocNo: '2026-27/DEC/005', DocDt: '05/12/2026', TotInvVal: 118 }) })}.sig`;
  const file = () => new File([JSON.stringify([{ AckNo: 112010036563310, AckDt: '2026-12-05 14:23:00', Irn: IRN, SignedQRCode: qr }])], 'einv.json', { type: 'application/json' });
  const over = { plannedInvoiceNumber: '2026-27/DEC/005', totalAmount: 118 };

  it('fills the IRN, Ack No., Ack Date and QR code from the portal\'s file and saves them', async () => {
    const { http, f, el, c } = setUp(proforma(over));
    c['openEdit']();
    await c['readEInvoice']({ files: [file()], value: 'x' });
    f.detectChanges();
    expect(el.textContent).toContain('QR code added');
    expect(c['editDiffs']()).toEqual([]);
    c['eNumber'].setValue('2026-27/DEC/006');
    f.detectChanges();
    expect(el.textContent).toContain('invoice no. is 2026-27/DEC/005 on the e-invoice, 2026-27/DEC/006 here');
    c['saveEdit']();
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toMatchObject({ irn: IRN, ackNo: '112010036563310', ackDate: '2026-12-05', signedQr: qr });
  });

  it('keeps nothing of a file it cannot read, and does not save a QR code of another IRN', async () => {
    const { http, c } = setUp(proforma({ ...over, irn: IRN, signedQr: qr }));
    c['openEdit']();
    await c['readEInvoice']({ files: [new File(['{}'], 'x.json')], value: 'x' });
    expect(c['eQr']()).toBe(qr);
    c['eIrn'].setValue('OTHER');
    c['saveEdit']();
    http.expectNone((r) => r.method === 'PUT');
    c['eQr'].set(null);
    c['saveEdit']();
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toMatchObject({ irn: 'OTHER', signedQr: null });
  });

  it('warns on the proforma when a charge changed after the IRN was generated', () => {
    const { el } = setUp(proforma({ ...over, irn: IRN, signedQr: qr, invoiceDate: '2026-12-05', totalAmount: 150 }));
    expect(el.textContent).toContain('does not match this invoice');
    expect(el.textContent).toContain('total is ₹118.00 on the e-invoice, ₹150.00 here');
    expect(el.querySelector('.ti-qr path')).not.toBeNull();
  });
});

describe('Final invoice: e-mail to the customer is sent by hand', () => {
  it('Send mail opens the box for this invoice, on proformas too, and shows the invoice as sent', () => {
    const final = { approvalStatus: 'APPROVED', proforma: false };
    const made = setUp(proforma({ ...final, emailStatus: 'NOT_SENT' }));
    expect(made.el.textContent).toContain('Not e-mailed');
    const open = vi.spyOn(TestBed.inject(MatDialog), 'open')
      .mockReturnValue({ afterClosed: () => of(proforma({ ...final, emailStatus: 'SENDING', emailTo: 'a@b.in' })) } as never);
    vi.useFakeTimers();
    made.c['sendMail']();
    made.f.detectChanges();
    expect(open.mock.calls[0][1]?.data).toEqual({ id: 'i1', invoiceNumber: 'PF/2026-27/0001' });
    expect(made.el.textContent).toContain('Sending mail… to a@b.in');
    const said = vi.spyOn(made.c['notify'], 'error').mockImplementation(() => undefined);
    vi.advanceTimersByTime(1500);
    made.http.expectOne(URL.replace('/i1', '/mail-status')).flush({ success: true, data: [{ id: 'i1', emailStatus: 'FAILED', emailTo: 'a@b.in', emailError: 'mailbox full' }] });
    made.f.detectChanges();
    vi.useRealTimers();
    expect(said).toHaveBeenCalledWith('The mail was not sent: mailbox full');
    expect(made.el.textContent).toContain('E-mail failed to a@b.in');
    TestBed.resetTestingModule();
    expect(setUp(proforma()).el.textContent).toContain('Send mail');
    TestBed.resetTestingModule();
    expect(setUp(proforma({ status: 'CANCELLED' })).el.textContent).not.toContain('Send mail');
  });

  it('the proforma does not promise an e-mail', () => {
    expect(setUp(proforma()).el.textContent).toContain('only if');
  });
});

describe('Download Excel', () => {
  it('saves the whole invoice under its number, and can be used again after a failure', () => {
    const { http, f, el } = setUp(proforma());
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
    globalThis.URL.revokeObjectURL = vi.fn();
    const press = () => el.querySelector<HTMLButtonElement>('[data-excel] button')!.click();
    press();
    press();
    http.expectOne(`${URL}/excel`).flush(new Blob(['{}']), { status: 500, statusText: 'Error' });
    f.detectChanges();
    expect(names).toEqual([]);
    press();
    http.expectOne(`${URL}/excel`).flush(new Blob(['x']));
    expect(names).toEqual(['PF-2026-27-0001.xlsx']);
    vi.restoreAllMocks();
  });
});
