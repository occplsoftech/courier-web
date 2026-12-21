import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceLine } from '@core/models/customer-invoice.model';
import { ProformaLineEditDialog, lineEditBody, lineEditValues } from './proforma-line-edit-dialog';

/** A proforma line: taxable 500 = freight 300 + docket 50 + fuel 30 + FOV 10 + ODA 40 + other 70. */
const line = (over: Partial<InvoiceLine> = {}): InvoiceLine => ({
  id: 'l1', shipmentId: 's1', shipmentNumber: '4002025142511', consignee: 'Ravi', destinationPincode: '411001',
  destinationCity: 'PUNE', quantity: 2, actualWeight: 7.5, prepaid: false, gstAmount: 90, amount: 590, taxableAmount: 500,
  charges: { freight: 300, docket: 50, mathadi: null, packing: null, fuel: 30, fov: 10, oda: 40, other: 70 },
  ...over
} as InvoiceLine);

describe('lineEditBody (IS015)', () => {
  it('sends nothing when nothing changed', () => {
    expect(lineEditBody(line(), lineEditValues(line()))).toBeNull();
  });

  it('sends only what changed, charges with the reason', () => {
    const v = lineEditValues(line());
    v.consignee = '  Ravi Traders ';
    v.weight = 9;
    v.charges.fuel = 45.5;
    v.charges.other = 54.5;
    v.reason = ' fuel billed under other ';
    expect(lineEditBody(line(), v)).toEqual({
      consignee: 'Ravi Traders', weight: 9, charges: { fuel: 45.5, other: 54.5 }, reason: 'fuel billed under other'
    });
  });

  it('a new pincode or pieces alone leaves the charges to the server (it prices the booking again)', () => {
    const v = lineEditValues(line());
    v.deliveryPincode = '560001';
    v.pieces = 3;
    expect(lineEditBody(line(), v)).toEqual({ deliveryPincode: '560001', pieces: 3 });
  });

  it('a line without a breakup sends no charges', () => {
    const old = line({ charges: null });
    const v = lineEditValues(old);
    v.charges.freight = 999;
    expect(lineEditBody(old, v)).toBeNull();
  });
});

describe('ProformaLineEditDialog', () => {
  function open(l = line()) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [ProformaLineEditDialog],
      providers: [{ provide: MAT_DIALOG_DATA, useValue: l }, { provide: MatDialogRef, useValue: { close } }]
    });
    const f = TestBed.createComponent(ProformaLineEditDialog);
    f.detectChanges();
    return { f, close, cmp: f.componentInstance };
  }

  it('opens with the line and its charges', () => {
    const { f } = open();
    const text = (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Edit booking 4002025142511');
    expect(text).toContain('Total before GST: ₹500.00');
    expect((f.nativeElement as HTMLElement).querySelectorAll('input').length).toBe(4 + 8);
  });

  it('needs a reason for a charge change, then closes with the request', () => {
    const { f, close, cmp } = open();
    cmp.form.get(['charges', 'freight'])!.setValue(350);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('Reason for changing the charges');
    expect((f.nativeElement as HTMLElement).textContent).toContain('(was ₹500.00)');
    cmp.submit();
    expect(close).not.toHaveBeenCalled();
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('Enter the reason');
    cmp.form.get('reason')!.setValue('rate agreed');
    cmp.submit();
    expect(close).toHaveBeenCalledWith({ charges: { freight: 350 }, reason: 'rate agreed' });
  });

  it('refuses a bad pincode and closes without a request when nothing changed', () => {
    const { close, cmp } = open();
    cmp.form.get('deliveryPincode')!.setValue('4110');
    cmp.submit();
    expect(close).not.toHaveBeenCalled();
    cmp.form.get('deliveryPincode')!.setValue('411001');
    cmp.submit();
    expect(close).toHaveBeenCalledWith();
  });
});
