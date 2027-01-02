import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { Invoice, InvoiceSummary } from '@core/models/customer-invoice.model';
import { amountInWords } from './amount-in-words';
import { finalOrder, proformaOrder } from './billing-reports';
import { seriesMonthMatches } from './billing-invoice';
import { properCase } from './proper-case';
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

function fixture(inv: Invoice, editable = false) {
  TestBed.configureTestingModule({ imports: [TaxInvoiceSheet], providers: [provideRouter([])] });
  const f = TestBed.createComponent(TaxInvoiceSheet);
  f.componentRef.setInput('invoice', inv);
  f.componentRef.setInput('editable', editable);
  f.detectChanges();
  return f;
}

function render(inv: Invoice, editable = false): HTMLElement { return fixture(inv, editable).nativeElement as HTMLElement; }

describe('amountInWords', () => {
  it('writes rupees the Indian way', () => {
    expect(amountInWords(32249)).toBe('Thirty Two Thousand Two Hundred And Forty Nine Rupees Only');
    expect(amountInWords(1250000)).toContain('Twelve Lakh Fifty Thousand');
    expect(amountInWords(0)).toBe('Zero Rupees Only');
    expect(amountInWords(105.5)).toBe('One Hundred And Five Rupees And Fifty Paise Only');
  });
});

describe('properCase', () => {
  it('writes capitals as words, and keeps mixed case and short codes', () => {
    expect(['MAHARASHTRA', 'JAMMU AND KASHMIR', 'latur', 'LAPTOP-SURFACE', 'NEW YORK, USA', 'AIR', 'PTP', 'Navi Mumbai', '', null].map(properCase))
      .toEqual(['Maharashtra', 'Jammu and Kashmir', 'Latur', 'Laptop-Surface', 'New York, USA', 'Air', 'PTP', 'Navi Mumbai', '', '']);
  });
});

describe('TaxInvoiceSheet', () => {
  it('writes the state in words, four-digit years, and names exactly as saved', () => {
    const inv = sample({ shipmentsCount: 1, customer: { ...sample().customer, name: 'ABC TRADERS LLP' }, tax: { ...sample().tax!, supplyState: 'MAHARASHTRA' } });
    const text = render(inv).textContent!.replace(/\s+/g, ' ');
    for (const t of ['ABC TRADERS LLP', 'Place of Supply : Maharashtra', '01-11-2026 to 30-11-2026', 'Due Date : 31-12-2026', '1 ConsignmentBank Details', 'Credit Period : 30 Days']) {
      expect(text).toContain(t);
    }
  });


  it('prints the sample totals with CGST and SGST at 9% each', () => {
    const text = render(sample()).textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('TAX INVOICE');
    expect(text).toContain('2026-27/DEC/104');
    expect(text).toContain('BC0007');
    expect(text).toContain('27,330.00');
    expect(text).toMatch(/CGST[^0-9]*9[^0-9]*%?[^0-9]*2,459\.70/);
    expect(text).toContain('4,919.40');
    expect(text).toContain('32,249.00');
    expect(text).toContain('Thirty Two Thousand Two Hundred And Forty Nine Rupees Only');
    expect(text).toContain('CGST @ 9%2,459.70SGST @ 9%2,459.70IGST @ 18%0.00Total GST');
    expect(text).toContain('Pay on time.');
  });

  it('shows the from city before the destination, blank when unknown', () => {
    const el = render(sample({ lines: ['PUNE CITY', 'Mumbai', null].map((originCity, n) => ({ ...sample().lines[0], id: 'f' + n, originCity })) }));
    const head = Array.from(el.querySelectorAll('.ti-lines thead tr')[1].children).map((h) => h.textContent!.trim());
    expect(head.slice(3, 6)).toEqual(['Consignee', 'From City', 'Destination']);
    expect(Array.from(el.querySelectorAll('.ti-lines tbody tr')).map((t) => t.children[4].textContent!.trim())).toEqual(['Pune City', 'Mumbai', '']);
    const widths = Array.from(el.querySelectorAll('.ti-lines tr')).map((t) => Array.from(t.children).reduce((w, c) => w + (c as HTMLTableCellElement).colSpan, 0));
    expect(new Set(widths).size).toBe(1);
  });

  it('shows Laptop with the service type for a laptop booking', () => {
    const modes = ['SURFACE', 'LAPTOP-SURFACE', 'LAPTOP-PREMIUM', 'LAPTOP', 'AIR CARGO', undefined];
    const el = render(sample({ lines: modes.map((mode, n) => ({ ...sample().lines[0], id: 'm' + n, mode })) }));
    const shown = Array.from(el.querySelectorAll('.ti-lines tbody tr')).map((tr) => tr.querySelectorAll('td')[7].textContent!.trim());
    expect(shown).toEqual(['Surface', 'Laptop + Surface', 'Laptop + Premium', 'Laptop', 'Air Cargo', '']);
  });

  it('prints the company PAN on the proforma and the tax invoice, and no weight in the booking summary', () => {
    for (const proforma of [true, false]) {
      TestBed.resetTestingModule();
      const el = render(sample({ proforma, issuer: { ...sample().issuer!, panNumber: 'AAAAA0000A' } }));
      expect(el.querySelector('.ti-top')!.textContent).toContain('AAAAA0000A');
      expect(el.querySelector('.ti-bank .ti-sub')!.textContent!.trim()).toMatch(/^\d+ Consignments?$/);
    }
  });

  it('prints the company GSTIN under its address and under the bank details, and nowhere when it is not set', () => {
    const el = render(sample({ issuer: { ...sample().issuer!, gstNumber: '27BBBBB1111B1Z5' } }));
    expect(el.querySelector('.ti-co .ti-gst')!.textContent).toBe('GSTIN : 27BBBBB1111B1Z5');
    expect(el.querySelector('.ti-bank .ti-gst')!.textContent).toBe('GSTIN : 27BBBBB1111B1Z5');
    expect(el.textContent!.split('27BBBBB1111B1Z5').length).toBe(3);
    TestBed.resetTestingModule();
    expect(render(sample({ issuer: { ...sample().issuer!, gstNumber: null } })).querySelector('.ti-gst')).toBeNull();
  });

  it('prints IGST for a customer in another state', () => {
    const inv = sample({ tax: { ...sample().tax!, intraState: false, cgstAmount: 0, sgstAmount: 0, igstAmount: 4919.4, supplyState: 'Karnataka' } });
    const text = render(inv).textContent!.replace(/\s+/g, ' ');
    expect(text).toMatch(/IGST[^0-9]*18[^0-9]*%?[^0-9]*4,919\.40/);
    expect(text).toContain('CGST @ 9%0.00');
    expect(text).toContain('Place of Supply : Karnataka');
  });

  it('prints the IRN on a full row, then Ack No. and Ack Date side by side; blank until typed', () => {
    const rows = (el: HTMLElement) => {
      const irn = el.querySelector('.ti-irn')!;
      return [irn.closest('tr')!, irn.closest('tr')!.nextElementSibling!].map((r) => Array.from(r.querySelectorAll('td')).map((c) => c.textContent!.trim()));
    };
    const el = render(sample({ irn: 'a5c12dca80e7', ackNo: '112010036563310', ackDate: '2026-12-05' }));
    expect(rows(el)).toEqual([['IRN No. : a5c12dca80e7'], ['Ack No. : 112010036563310', 'Ack Date : 05-12-2026']]);
    expect((el.querySelector('.ti-irn') as HTMLTableCellElement).colSpan).toBe(2);
    TestBed.resetTestingModule();
    expect(rows(render(sample()))).toEqual([['IRN No. :'], ['Ack No. :', 'Ack Date :']]);
  });

  it('prints the e-invoice QR code only when there is one', () => {
    expect(render(sample({ signedQr: 'aaa.bbb.ccc' })).querySelector('.ti-qr svg path')?.getAttribute('d')).toMatch(/^M4 4h7v1/);
    TestBed.resetTestingModule();
    expect(render(sample()).querySelector('.ti-qr')).toBeNull();
  });

  it('titles a proforma; a shipment number opens the form with its charges', () => {
    const f = fixture(sample({ proforma: true, approvalStatus: 'PENDING_APPROVAL', invoiceNumber: 'PF/2026-27/0001' }), true);
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('PROFORMA INVOICE');
    const asked: string[] = [];
    f.componentInstance.edit.subscribe((l) => asked.push(l.id));
    const link = el.querySelector<HTMLButtonElement>('button.ti-link')!;
    expect(link.textContent).toContain('4002025142511');
    link.click();
    expect(asked).toEqual(['l1']);
  });

  it('shows plain shipment numbers on a final invoice', () => {
    expect(render(sample()).querySelector('.ti-link')).toBeNull();
  });

  it('prints the city without the area, and the date on one line', () => {
    const line = sample().lines[0];
    const to = [['HATTE GALLI, LATUR', '413512'], ['SHOP 2, HATTE GALLI, LATUR', '413512'], ['LATUR', '413512'],
      ['DUBAI, UNITED ARAB EMIRATES', undefined], [undefined, '413512']] as const;
    const el = render(sample({ lines: to.map(([destinationCity, destinationPincode], n) =>
      ({ ...line, id: `l${n}`, destinationCity, destinationPincode })) } as Partial<Invoice>));
    expect(Array.from(el.querySelectorAll('.ti-lines tbody tr')).map((t) => t.children[5].textContent!.trim()))
      .toEqual(['Latur', 'Latur', 'Latur', 'Dubai, United Arab Emirates', '413512']);
    expect(getComputedStyle(el.querySelector('.ti-date')!).whiteSpace).toBe('nowrap');
  });

  // IS011: separate charge columns; all-zero ones are left out; old lines without a breakup still print their total.
  it('prints the charge breakup in separate columns and hides columns that are zero on every line', () => {
    const base = sample();
    const inv = sample({ lines: [
      { ...base.lines[0], charges: { freight: 13000, docket: 100, mathadi: 50, packing: 0, fuel: 400, fov: 0, oda: 0, other: 115 } },
      { ...base.lines[1], charges: null }
    ] });
    const el = render(inv);
    const heads = Array.from(el.querySelectorAll('.ti-lines thead tr:last-child th')).map((t) => t.textContent!.trim());
    expect(heads).toEqual(['Sr. No.', 'Date', 'Shipment No.', 'Consignee', 'From City', 'Destination', 'Weight (kg)', 'Mode',
      'Freight', 'Docket', 'Mathadi', 'Fuel Surcharge', 'Other', 'Total', 'Sub Total']);
    const first = Array.from(el.querySelectorAll('.ti-lines tbody tr')[0].querySelectorAll('td')).map((t) => t.textContent!.trim());
    expect(first.slice(8)).toEqual(['13,000.00', '100.00', '50.00', '400.00', '115.00', '13,665.00', '13,665.00']);
    const second = Array.from(el.querySelectorAll('.ti-lines tbody tr')[1].querySelectorAll('td')).map((t) => t.textContent!.trim());
    expect(second.slice(8)).toEqual(['', '', '', '', '', '13,665.00', '13,665.00']);
    expect(el.querySelector('.ti-lines')!.classList).toContain('ti-lines--wide');
  });

  it('keeps the old single freight column when no line has a breakup', () => {
    const heads = Array.from(render(sample()).querySelectorAll('.ti-lines thead tr:last-child th')).map((t) => t.textContent!.trim());
    expect(heads).toContain('Freight Charges');
    expect(heads).not.toContain('Docket');
  });

  // IS017: the company stamp above "Authorised Signature".
  it('prints the company stamp above the authorised signature when one is set', () => {
    const withStamp = render(sample({ issuer: { ...sample().issuer!, stampDataUrl: 'data:image/png;base64,AAAA' } }));
    expect(withStamp.querySelector('.ti-auth img.ti-stamp')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
    TestBed.resetTestingModule();
    expect(render(sample()).querySelector('.ti-stamp')).toBeNull();
  });

  // A flex <td> stops being a table cell: it shrinks, and the stamp spills over the contact row below it.
  it('keeps the signature box a real table cell so the stamp stays inside it', () => {
    const el = render(sample({ issuer: { ...sample().issuer!, stampDataUrl: 'data:image/png;base64,AAAA' } }));
    document.body.appendChild(el);
    const cell = el.querySelector('.ti-stamp')!.closest('td')!;
    expect(getComputedStyle(cell).display).toBe('table-cell');
    el.remove();
  });

  // IS016 / IS018: bank details and the footer contact come from the issuer (Invoice settings).
  it('prints the bank details and footer contact from the issuer', () => {
    const text = render(sample({ issuer: { ...sample().issuer!, bankAccountNo: '1234567890', bankIfsc: 'HDFC0001234',
      bankName: 'HDFC Bank', bankBranch: 'Pune', phone: '8000000000', email: 'accounts@company.test', website: 'company.test' } }))
      .textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('A/C No. : 1234567890');
    expect(text).toContain('IFSC Code : HDFC0001234');
    expect(text).toContain('Tel. No. : 8000000000');
    expect(text).toContain('Email ID : accounts@company.test');
    expect(text).toContain('Website : company.test');
  });

  // IS001: ✕ on an editable proforma line emits the line; none on a final invoice or a single-line proforma.
  it('offers ✕ on each line of an editable proforma with more than one shipment', () => {
    TestBed.configureTestingModule({ imports: [TaxInvoiceSheet], providers: [provideRouter([])] });
    const f = TestBed.createComponent(TaxInvoiceSheet);
    f.componentRef.setInput('invoice', sample({ proforma: true, approvalStatus: 'PENDING_APPROVAL' }));
    f.componentRef.setInput('editable', true);
    f.detectChanges();
    const removed: string[] = [];
    f.componentInstance.remove.subscribe((l) => removed.push(l.id));
    const buttons = (f.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button.ti-x__btn');
    expect(buttons.length).toBe(2);
    buttons[1].click();
    expect(removed).toEqual(['l2']);
  });

  // IS015: ✎ on every line of an editable proforma (one shipment included) emits the line; none on a final invoice.
  it('offers ✎ on each line of an editable proforma, also with one shipment', () => {
    TestBed.configureTestingModule({ imports: [TaxInvoiceSheet], providers: [provideRouter([])] });
    const f = TestBed.createComponent(TaxInvoiceSheet);
    const one = sample({ proforma: true, approvalStatus: 'PENDING_APPROVAL' });
    f.componentRef.setInput('invoice', { ...one, lines: [one.lines[1]] });
    f.componentRef.setInput('editable', true);
    f.detectChanges();
    const edited: string[] = [];
    f.componentInstance.edit.subscribe((l) => edited.push(l.id));
    const pens = (f.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button.ti-pen');
    expect(pens.length).toBe(1);
    pens[0].click();
    expect(edited).toEqual(['l2']);
    TestBed.resetTestingModule();
    expect(render(sample()).querySelector('button.ti-pen')).toBeNull();
  });

  it('has no ✕ on a final invoice or on a proforma with one shipment', () => {
    expect(render(sample()).querySelector('button.ti-x__btn')).toBeNull();
    TestBed.resetTestingModule();
    const one = sample({ proforma: true, approvalStatus: 'PENDING_APPROVAL' });
    expect(render({ ...one, lines: [one.lines[0]] }, true).querySelector('button.ti-x__btn')).toBeNull();
  });
});

describe('report order', () => {
  const s = (invoiceNumber: string, proformaNumber: string | null = null) => ({ invoiceNumber, proformaNumber, invoiceDate: '2026-12-01' }) as InvoiceSummary;

  it('sorts final invoices by FY and running number', () => {
    // Every month starts again at 001: December's 158 comes before January's 001.
    const list = [s('2026-27/JAN/002'), s('2026-27/JAN/001'), s('2026-27/DEC/158'), s('2026-27/DEC/99'), s('2027-28/APR/1'), s('INV-OLD-1')];
    expect(list.sort(finalOrder).map((r) => r.invoiceNumber))
      .toEqual(['INV-OLD-1', '2026-27/DEC/99', '2026-27/DEC/158', '2026-27/JAN/001', '2026-27/JAN/002', '2027-28/APR/1']);
  });

  it('sorts proformas by PF number', () => {
    const list = [s('PF/2026-27/0010'), s('PF/2026-27/0002'), s('x', 'PF/2025-26/0400')];
    expect(list.sort(proformaOrder).map((r) => r.proformaNumber || r.invoiceNumber))
      .toEqual(['PF/2025-26/0400', 'PF/2026-27/0002', 'PF/2026-27/0010']);
  });
});

describe('seriesMonthMatches', () => {
  it('re-suggests the number when the invoice date moves to another month', () => {
    expect(seriesMonthMatches('2026-27/JAN/002', '2027-01-15')).toBe(true);
    expect(seriesMonthMatches('2026-27/JAN/002', '2026-12-31')).toBe(false);
    expect(seriesMonthMatches('2026-27/dec/159', '2026-12-31')).toBe(true);
    expect(seriesMonthMatches('', '2026-12-31')).toBe(false);
  });
});
