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
