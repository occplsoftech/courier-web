import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ShipmentPayment } from '@core/models/shipment.model';
import { ShipmentService } from '../shipment.service';
import { CompanyQrDialog, companyQrMessage } from './company-qr-dialog';

describe('CompanyQrDialog', () => {
  const setup = (answer: () => unknown) => {
    const save = vi.fn(answer), close = vi.fn();
    TestBed.configureTestingModule({ imports: [CompanyQrDialog], providers: [
      { provide: MAT_DIALOG_DATA, useValue: { shipmentId: 's1', shipmentNumber: '716867', amount: 450, bookingDate: '2027-01-01' } },
      { provide: MatDialogRef, useValue: { close } }, { provide: ShipmentService, useValue: { receivedOnCompanyQr: save } }] });
    const fixture = TestBed.createComponent(CompanyQrDialog);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const type = (name: string, value: string) => {
      const i = el.querySelector(`[name=${name}]`) as HTMLInputElement;
      i.value = value; i.dispatchEvent(new Event('input')); fixture.detectChanges();
    };
    const submit = () => { el.querySelector('form')!.dispatchEvent(new Event('submit')); fixture.detectChanges(); };
    return { el, save, close, type, submit };
  };

  it('saves the UTR with the booking date as the payment date, and needs the UTR', () => {
    const paid = { method: 'UPI_QR', status: 'PAID' };
    const { el, save, close, type, submit } = setup(() => of(paid));
    expect(el.textContent).toContain('716867');
    expect(el.textContent).toContain('450.00');
    submit();
    expect(save).not.toHaveBeenCalled();
    type('utr', ' 700112233445 ');
    submit();
    expect(save).toHaveBeenCalledWith('s1', { reference: '700112233445', paidOn: '2027-01-01' });
    expect(close).toHaveBeenCalledWith(paid);
  });

  it('refuses a future date and shows the server\'s reason', () => {
    const { el, save, close, type, submit } = setup(() => throwError(() => ({ error: { message: 'Shipment 716867 is cancelled.' } })));
    type('utr', '7001');
    type('paidOn', '2099-01-01');
    submit();
    expect(save).not.toHaveBeenCalled();
    type('paidOn', '2027-01-01');
    submit();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('cancelled');
    expect(close).not.toHaveBeenCalled();
  });

  it('says so when Razorpay had the money after all', () => {
    expect(companyQrMessage('716867', { method: 'RAZORPAY' } as ShipmentPayment)).toContain('Razorpay already received');
    expect(companyQrMessage('716867', { method: 'UPI_QR' } as ShipmentPayment)).toContain('paid by company QR');
  });
});
