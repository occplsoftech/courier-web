import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { InvoiceLine, InvoiceTax } from '@core/models/customer-invoice.model';
import { LineEditData, ProformaLineEditDialog, lineEditBody, lineEditValues, lineGst } from './proforma-line-edit-dialog';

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

describe('lineGst', () => {
  it('keeps the booked GST and taxes the change; a line booked without GST is taxed whole', () => {
    expect(lineGst(line(), 500, 500, 18)).toBe(90);
    expect(lineGst(line(), 500, 450, 18)).toBe(81);
    expect(lineGst(line({ gstAmount: 0 }), 500, 600, 18)).toBe(108);
  });
});

describe('ProformaLineEditDialog', () => {
  const tax = (over: Partial<InvoiceTax> = {}) => ({ gstPercent: 18, intraState: true, ...over }) as InvoiceTax;
  const sums = (f: { nativeElement: unknown }) => Array.from((f.nativeElement as HTMLElement).querySelectorAll('.ple__sum dt'))
    .map((d) => `${d.firstChild!.textContent!.trim()} ${d.nextElementSibling!.textContent!.trim()}`);

  function open(l = line(), over: Partial<LineEditData> = {}) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [ProformaLineEditDialog],
      providers: [provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: { line: l, tax: tax(), ...over } }, { provide: MatDialogRef, useValue: { close } }]
    });
    const f = TestBed.createComponent(ProformaLineEditDialog);
    f.detectChanges();
    return { f, close, cmp: f.componentInstance };
  }

  it('opens with the line and its charges', () => {
    const { f } = open();
    const text = (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Edit booking 4002025142511');
    expect(sums(f)).toEqual(['Total before GST ₹500.00', 'SGST @ 9% ₹45.00', 'CGST @ 9% ₹45.00', 'Total with GST ₹590.00']);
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
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ body: { charges: { freight: 350 }, reason: 'rate agreed' } }));
  });

  it('works out the GST again as any charge is typed', () => {
    const { f, cmp } = open();
    for (const [key, value, total, half, all] of [['freight', 400, '600.00', '54.00', '708.00'], ['oda', 140, '700.00', '63.00', '826.00'],
      ['docket', 0, '650.00', '58.50', '767.00'], ['packing', 50, '700.00', '63.00', '826.00']] as const) {
      cmp.form.get(['charges', key])!.setValue(value);
      f.detectChanges();
      expect(sums(f), key).toEqual([`Total before GST ₹${total}`, `SGST @ 9% ₹${half}`, `CGST @ 9% ₹${half}`, `Total with GST ₹${all}`]);
    }
  });

  it('shows IGST for another state, and no GST rows when the rate is not known', () => {
    expect(sums(open(line(), { tax: tax({ intraState: false }) }).f)).toEqual(['Total before GST ₹500.00', 'IGST @ 18% ₹90.00', 'Total with GST ₹590.00']);
    TestBed.resetTestingModule();
    expect(sums(open(line(), { tax: null }).f)).toEqual(['Total before GST ₹500.00']);
  });

  it('says the total can differ when the weight changes too', () => {
    const { f, cmp } = open();
    expect((f.nativeElement as HTMLElement).textContent).not.toContain('worked out again,');
    cmp.form.get('weight')!.setValue(9);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('worked out again,');
  });

  it('opens again after a refusal with what was typed and why', () => {
    const typed = lineEditValues(line());
    typed.charges.freight = 100;
    typed.reason = 'agreed';
    const { f, close, cmp } = open(line(), { values: typed, error: 'The final amount can be at most 10% below 590' });
    const text = (f.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('at most 10% below 590');
    expect(text).toContain('(was ₹500.00)');
    cmp.submit();
    expect(close).toHaveBeenCalledWith({ body: { charges: { freight: 100 }, reason: 'agreed' }, values: typed });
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
