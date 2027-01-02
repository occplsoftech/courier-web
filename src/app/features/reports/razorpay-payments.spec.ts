import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { RazorpayPayments } from './razorpay-payments';
import { RazorpayPaymentResult, RazorpayPaymentRow } from './razorpay-payments.service';
import { monthStartIst } from './mis-report';

function row(over: Partial<RazorpayPaymentRow> = {}): RazorpayPaymentRow {
  return {
    paymentId: 'p1', shipmentId: 's1', shipmentNumber: 'PNQ-000101', bookingDate: '2026-12-05', bookedAt: '2026-12-05T06:00:00Z',
    shipmentStatus: 'BOOKED', branchName: 'HO PUNE', bookedBy: 'Asha K', senderName: 'Ravi', senderContact: '9800000000',
    receiverName: 'Meena', toCity: 'Delhi', amount: 450, status: 'PENDING', gatewayStatus: 'QR_EXPIRED', gatewayOrderId: null,
    gatewayQrId: 'qr_1', gatewayPaymentId: null, paidAmount: null, paidAt: null, ...over
  };
}

function result(rows: RazorpayPaymentRow[]): RazorpayPaymentResult {
  return { content: rows, totalElements: rows.length, page: 0, size: 50,
    totals: { pendingCount: 1, pendingAmount: 450, paidCount: 1, paidAmount: 900 } };
}

function setup(companyWide: boolean) {
  TestBed.configureTestingModule({
    imports: [RazorpayPayments],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
      { provide: AuthService, useValue: { hasAnyRole: vi.fn(() => companyWide), hasRole: vi.fn(() => companyWide) } },
      { provide: MasterDataService, useValue: { options: vi.fn(() => of([{ value: 'b1', label: 'HO PUNE' }])) } }
    ]
  });
  const fixture = TestBed.createComponent(RazorpayPayments);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

describe('RazorpayPayments', () => {
  it('lists this month\'s Razorpay bookings, paid and pending, with their Razorpay status', () => {
    const { fixture, http, el } = setup(true);
    const req = http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search'));
    expect(req.request.body.from).toBe(monthStartIst());
    expect(req.request.body.status).toBeUndefined();
    expect(req.request.body.columns).toBeUndefined();
    req.flush({ success: true, data: result([
      row(),
      row({ paymentId: 'p2', shipmentId: 's2', shipmentNumber: 'PNQ-000102', status: 'PAID', gatewayStatus: 'PAID',
        gatewayPaymentId: 'pay_ABC', paidAmount: 900, paidAt: '2026-12-05T07:00:00Z', amount: 900 })
    ]) });
    fixture.detectChanges();
    const lines = Array.from(el.querySelectorAll('tbody tr')).map((tr) => tr.textContent!.replace(/\s+/g, ' '));
    expect(lines[0]).toContain('PNQ-000101');
    expect(lines[0]).toContain('Pending');
    expect(lines[0]).toContain('QR expired');
    expect(lines[0]).toContain('Collect');
    expect(lines[0]).toContain('Received on company QR');
    expect(lines[1]).toContain('pay_ABC');
    expect(lines[1]).toContain('Paid');
    expect(lines[1]).not.toContain('Collect');
    expect(lines[1]).not.toContain('company QR');
    expect(el.querySelector('.stats')!.textContent).toContain('450.00');
    http.verify();
  });

  it('filters by status from the Pending card', () => {
    const { fixture, http, el } = setup(false);
    http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search')).flush({ success: true, data: result([row()]) });
    fixture.detectChanges();
    expect(el.querySelector('[aria-label="Branch"]')).toBeNull();
    expect(el.textContent).not.toContain('Received on company QR');
    (el.querySelector('.stat--warn') as HTMLButtonElement).click();
    const req = http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search'));
    expect(req.request.body.status).toBe('PENDING');
    req.flush({ success: true, data: result([row()]) });
  });

  it('Check asks Razorpay for the shipment\'s payment and reloads the list', () => {
    const { fixture, http, el } = setup(true);
    http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search')).flush({ success: true, data: result([row()]) });
    fixture.detectChanges();
    (el.querySelector('[aria-label="Check Razorpay status of PNQ-000101"]') as HTMLButtonElement).click();
    http.expectOne((r) => r.url.endsWith('/shipments/s1/payment')).flush({ success: true, data: { status: 'PAID' } });
    http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search')).flush({ success: true, data: result([]) });
    http.verify();
  });

  it('every heading filters as in Excel: values come from the server, the chosen ones go with the search', async () => {
    const { fixture, http, el } = setup(true);
    http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search')).flush({ success: true, data: result([row()]) });
    fixture.detectChanges();
    expect(el.querySelectorAll('app-mis-column-filter').length).toBe(14);
    (el.querySelector('[aria-label="Filter Razorpay Status"]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 5));
    const vreq = http.expectOne((r) => r.url.includes('/shipment-payments/razorpay/values/gatewayStatus'));
    vreq.flush({ success: true, data: { values: [{ value: 'QR_EXPIRED', count: 3 }, { value: 'QR_OPEN', count: 1 }], more: false } });
    fixture.detectChanges();
    const panel = document.querySelector('[role="dialog"][aria-label="Filter Razorpay Status"]') as HTMLElement;
    expect(panel.textContent).toContain('QR expired');
    const boxes = () => Array.from(panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    boxes()[0].click(); fixture.detectChanges();
    boxes()[1].click(); fixture.detectChanges();
    (panel.querySelector('.act--main') as HTMLButtonElement).click();
    const req = http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search'));
    expect(req.request.body.columns.gatewayStatus).toEqual({ contains: '', exclude: false, values: ['QR_EXPIRED'] });
    req.flush({ success: true, data: result([row()]) });
  });

  it('exports every payment the filters leave, not only the page on screen', () => {
    const { fixture, http } = setup(true);
    const search = () => http.expectOne((r) => r.url.endsWith('/shipment-payments/razorpay/search'));
    search().flush({ success: true, data: { ...result([row()]), totalElements: 150 } });
    const c = fixture.componentInstance as unknown as Record<string, any>;
    const download = vi.spyOn(c as any, 'download').mockImplementation((() => undefined) as any);
    c['exportCsv']();
    const pageOf = (from: number, n: number) => Array.from({ length: n }, (_, i) => row({ paymentId: `p${from + i}` }));
    const first = search();
    expect(first.request.body).toMatchObject({ page: 0, size: 100, from: monthStartIst() });
    first.flush({ success: true, data: { ...result(pageOf(0, 100)), totalElements: 150, size: 100 } });
    const second = search();
    expect(second.request.body).toMatchObject({ page: 1, size: 100, from: monthStartIst() });
    second.flush({ success: true, data: { ...result(pageOf(100, 50)), totalElements: 150, page: 1, size: 100 } });
    expect((download.mock.calls[0] as unknown[][])[0].length).toBe(150);
    expect(c['exporting']()).toBe(false);
    http.verify();
  });
});
