import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { Invoice, InvoiceSummary } from '@core/models/customer-invoice.model';
import { amountInWords } from './amount-in-words';
import { finalOrder, proformaOrder } from './billing-reports';
import { TaxInvoiceSheet } from './tax-invoice-sheet';

/** The owner's sample 2026-27/DEC/104: ₹27,330 taxable, Maharashtra customer → CGST 9% + SGST 9%. */
const sample = (over: Partial<Invoice> = {}): Invoice => ({
  id: 'i1', invoiceNumber: '2026-27/DEC/104', invoiceDate: '2026-12-01', periodFrom: '2026-11-01', periodTo: '2026-11-30',
  status: 'UNPAID', approvalStatus: 'APPROVED', emailStatus: 'NOT_SENT', source: 'MANUAL', billingFrequency: 'MONTHLY',
  shipmentsCount: 2, totalQuantity: 2, totalWeight: 30, gstAmount: 4919.4, totalAmount: 32249, prepaidAmount: 0, amountPaid: 0,
  balance: 32249, payments: [], version: 0, proforma: false, creditDays: 30, dueDate: '2026-12-31',
  customer: { id: 'c1', code: 'BC0007', name: 'Acme Traders', gstNumber: '27AAACA1234A1Z5', billingState: 'Maharashtra' },
  issuer: { name: 'OCCPL Logistics', gstNumber: '27AAAAA0000A1Z5', state: 'Maharashtra', stateCode: '27', terms: ['Pay on time.'] },
  tax: { taxableAmount: 27330, expenseAmount: 0, gstPercent: 18, intraState: true, cgstAmount: 2459.7, sgstAmount: 2459.7,
    igstAmount: 0, gstAmount: 4919.4, roundOff: -0.4, grandTotal: 32249, supplyState: 'Maharashtra', supplyStateCode: '27' },
  lines: [
    { id: 'l1', shipmentId: 's1', shipmentNumber: '4002025142511', bookingDate: '2026-11-03', consignee: 'Ravi', destinationCity: 'Delhi',
      quantity: 1, actualWeight: 10, prepaid: false, gstAmount: 0, amount: 13665, taxableAmount: 13665, mode: 'SURFACE' },
    { id: 'l2', shipmentId: 's2', shipmentNumber: '4002025142512', bookingDate: '2026-11-04', consignee: 'Asha', destinationPincode: '560001',
      quantity: 1, actualWeight: 20, prepaid: false, gstAmount: 0, amount: 13665, taxableAmount: 13665, mode: 'LAPTOP-SURFACE' }
  ],
  ...over
} as Invoice);

function render(inv: Invoice, editable = false): HTMLElement {
  TestBed.configureTestingModule({ imports: [TaxInvoiceSheet], providers: [provideRouter([])] });
  const f = TestBed.createComponent(TaxInvoiceSheet);
  f.componentRef.setInput('invoice', inv);
  f.componentRef.setInput('editable', editable);
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

describe('amountInWords', () => {
  it('writes rupees the Indian way', () => {
    expect(amountInWords(32249)).toBe('Thirty two thousand two hundred and forty nine rupees only');
    expect(amountInWords(1250000)).toContain('Twelve lakh fifty thousand');
    expect(amountInWords(0)).toMatch(/^Zero/);
  });
});

describe('TaxInvoiceSheet', () => {
  it('prints the sample totals with CGST and SGST at 9% each', () => {
    const text = render(sample()).textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('TAX INVOICE');
    expect(text).toContain('2026-27/DEC/104');
    expect(text).toContain('BC0007');
    expect(text).toContain('27,330.00');
    expect(text).toMatch(/CGST[^0-9]*9[^0-9]*%?[^0-9]*2,459\.70/);
    expect(text).toContain('4,919.40');
    expect(text).toContain('32,249.00');
    expect(text).toContain('Thirty two thousand two hundred and forty nine rupees only');
    expect(text).toContain('IGST TAX - 18%0.00');
    expect(text).toContain('LAPTOP-SURFACE');
    expect(text).toContain('Pay on time.');
  });

  it('prints IGST for a customer in another state', () => {
    const inv = sample({ tax: { ...sample().tax!, intraState: false, cgstAmount: 0, sgstAmount: 0, igstAmount: 4919.4, supplyState: 'Karnataka' } });
    const text = render(inv).textContent!.replace(/\s+/g, ' ');
    expect(text).toMatch(/IGST[^0-9]*18[^0-9]*%?[^0-9]*4,919\.40/);
    expect(text).toContain('CGST TAX - 9%0.00');
    expect(text).toContain('Place of Supply : Karnataka');
  });

  it('titles a proforma and links its shipments to the booking', () => {
    const el = render(sample({ proforma: true, approvalStatus: 'PENDING_APPROVAL', invoiceNumber: 'PF/2026-27/0001' }), true);
    expect(el.textContent).toContain('PROFORMA INVOICE');
    const link = el.querySelector('a[href*="/shipments/s1/edit"]');
    expect(link?.textContent).toContain('4002025142511');
    expect(link?.getAttribute('href')).toContain('returnUrl=');
  });

  it('shows plain shipment numbers on a final invoice', () => {
    expect(render(sample()).querySelector('a[href*="/shipments/"]')).toBeNull();
  });
});

describe('report order', () => {
  const s = (invoiceNumber: string, proformaNumber: string | null = null) => ({ invoiceNumber, proformaNumber, invoiceDate: '2026-12-01' }) as InvoiceSummary;

  it('sorts final invoices by FY and running number', () => {
    const list = [s('2026-27/JAN/105'), s('2026-27/DEC/104'), s('2026-27/DEC/99'), s('2027-28/APR/1'), s('INV-OLD-1')];
    expect(list.sort(finalOrder).map((r) => r.invoiceNumber))
      .toEqual(['INV-OLD-1', '2026-27/DEC/99', '2026-27/DEC/104', '2026-27/JAN/105', '2027-28/APR/1']);
  });

  it('sorts proformas by PF number', () => {
    const list = [s('PF/2026-27/0010'), s('PF/2026-27/0002'), s('x', 'PF/2025-26/0400')];
    expect(list.sort(proformaOrder).map((r) => r.proformaNumber || r.invoiceNumber))
      .toEqual(['PF/2025-26/0400', 'PF/2026-27/0002', 'PF/2026-27/0010']);
  });
});
