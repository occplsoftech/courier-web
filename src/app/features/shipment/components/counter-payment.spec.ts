import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { vi } from 'vitest';
import { CounterPayment, upiLink } from './counter-payment';
import { RazorpayQrDialog } from './razorpay-qr-dialog';
import { RazorpayService } from '@core/services/razorpay.service';

describe('Paid booking: how the customer pays', () => {
  it('draws the company UPI QR for the exact amount', () => {
    expect(upiLink('occpl@okaxis', 'OCCPL SOFTECH', 780, 'Courier TEST_BR-1'))
      .toBe('upi://pay?pa=occpl%40okaxis&pn=OCCPL%20SOFTECH&am=780.00&cu=INR&tn=Courier%20TEST_BR-1');
    TestBed.configureTestingModule({});
    const f = TestBed.createComponent(CounterPayment);
    f.componentRef.setInput('amount', 780);
    f.componentRef.setInput('upiId', 'occpl@okaxis');
    f.componentInstance.method.set('UPI_QR');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.cp__img svg')).not.toBeNull();
    expect(el.textContent).toContain('₹780.00');
    (el.querySelector('[data-method="RAZORPAY"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(f.componentInstance.method()).toBe('RAZORPAY');
    expect(el.textContent).toContain('branch wallet is not charged');
  });

  it('cash booking (showQr off): QR/UPI draws no QR, even with a company UPI ID, and still takes the UTR', () => {
    TestBed.configureTestingModule({});
    const f = TestBed.createComponent(CounterPayment);
    f.componentRef.setInput('amount', 780);
    f.componentRef.setInput('upiId', 'occpl@okaxis');
    f.componentRef.setInput('showQr', false);
    f.componentInstance.method.set('UPI_QR');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.cp__img')).toBeNull();
    expect(el.querySelector('[data-upi-own]')!.textContent).toContain('company admin');
    expect(el.textContent).not.toContain('No company UPI ID yet');
    const utr = el.querySelector('.cp__i') as HTMLInputElement;
    utr.value = '412345678901'; utr.dispatchEvent(new Event('input'));
    expect(f.componentInstance.reference()).toBe('412345678901');
  });

  it('asks for a UPI ID when the company has none', () => {
    TestBed.configureTestingModule({});
    const f = TestBed.createComponent(CounterPayment);
    f.componentRef.setInput('amount', 100);
    f.componentInstance.method.set('UPI_QR');
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('No company UPI ID yet');
  });

  it('Razorpay: opens Checkout (the wallet recharge popup), confirms the payment and closes with PAID', async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    const pay = vi.fn().mockResolvedValue({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_123', razorpay_signature: 'sig' });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: RazorpayService, useValue: { pay } },
      { provide: MAT_DIALOG_DATA, useValue: { shipmentId: 's1', shipmentNumber: 'TEST_BR-000009' } },
      { provide: MatDialogRef, useValue: { close } }] });
    const f = TestBed.createComponent(RazorpayQrDialog);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const base = { id: 'p1', shipmentId: 's1', shipmentNumber: 'TEST_BR-000009', bookingBranchId: 'b', method: 'RAZORPAY', amount: 780, qrOpen: false };
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/shipments/s1/payment/order'))
      .flush({ data: { orderId: 'order_1', amountMinor: 78000, currency: 'INR', publicKey: 'rzp_test_x',
        shipmentNumber: 'TEST_BR-000009', payment: { ...base, status: 'PENDING' } } });
    await Promise.resolve(); await Promise.resolve();
    expect(pay).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'order_1', amountMinor: 78000, publicKey: 'rzp_test_x' }),
      expect.any(String));
    await vi.waitFor(() => http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/shipments/s1/payment/confirm'))
      .flush({ data: { ...base, status: 'PAID', reference: 'pay_123', paidAmount: 780 } }));
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('Payment received');
    vi.advanceTimersByTime(1500);
    expect(close).toHaveBeenCalledWith('PAID');
    vi.useRealTimers();
  });

  it('Razorpay: Checkout closed without paying offers to pay again or collect later', async () => {
    const close = vi.fn();
    const pay = vi.fn().mockRejectedValue(new Error('DISMISSED'));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: RazorpayService, useValue: { pay } },
      { provide: MAT_DIALOG_DATA, useValue: { shipmentId: 's1', shipmentNumber: 'TEST_BR-000009' } },
      { provide: MatDialogRef, useValue: { close } }] });
    const f = TestBed.createComponent(RazorpayQrDialog);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const base = { id: 'p1', shipmentId: 's1', shipmentNumber: 'TEST_BR-000009', bookingBranchId: 'b', method: 'RAZORPAY', amount: 780, qrOpen: false, status: 'PENDING' };
    http.expectOne((r) => r.url.endsWith('/shipments/s1/payment/order'))
      .flush({ data: { orderId: 'order_1', amountMinor: 78000, currency: 'INR', publicKey: 'k', shipmentNumber: 'TEST_BR-000009', payment: base } });
    await vi.waitFor(() => http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/shipments/s1/payment')).flush({ data: base }));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Pay with Razorpay');
    expect(el.textContent).toContain('Close — collect later');
    expect(close).not.toHaveBeenCalled();
  });
});
