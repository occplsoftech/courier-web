import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { BulkBooking } from './bulk-booking';
import { BulkPreview, BulkRow } from './bulk-booking.service';

function row(over: Partial<BulkRow> = {}): BulkRow {
  return {
    row: 2, ok: true, error: null, customerName: 'Schindler India', credit: true, awb: null, receiverName: 'Ramesh',
    deliveryPincode: '411001', weightKg: 5, serviceType: 'SURFACE', paymentMode: 'To Be Billed', total: 270,
    fields: { 'Customer Code': 'OCCPL0002', 'Receiver Name': 'Ramesh' }, ...over
  };
}

function preview(): BulkPreview {
  return {
    rows: [row(), row({ row: 3, credit: false, customerName: null, paymentMode: 'Paid', total: 120, receiverName: 'Anil' }),
      row({ row: 4, ok: false, error: 'No active business customer with code NOPE.', total: null, receiverName: 'X' })],
    okCount: 2, errorCount: 1, okTotal: 390, headings: ['Customer Code', 'Receiver Name']
  };
}

function create() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const fixture = TestBed.createComponent(BulkBooking);
  fixture.detectChanges();
  const c = fixture.componentInstance as any;
  c.setBranch('b-1');
  return { fixture, c, http: TestBed.inject(HttpTestingController) };
}

const xlsx = () => new File(['x'], 'bulk.xlsx');

function checked() {
  const t = create();
  t.c.choose([xlsx()] as unknown as FileList);
  const req = t.http.expectOne((r) => r.url.endsWith('/shipments/bulk-booking/preview'));
  expect((req.request.body as FormData).get('branchId')).toBe('b-1');
  req.flush({ success: true, data: preview() });
  t.fixture.detectChanges();
  return t;
}

describe('Bulk Shipment Booking', () => {
  it('checks the sheet for the branch and shows every row, ready rows ticked', () => {
    const { fixture, c } = checked();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('Schindler India');
    expect(text).toContain('Cash');
    expect(text).toContain('No active business customer with code NOPE.');
    expect(text).toContain('Book 2 shipments');
    expect([...c.picked()]).toEqual([2, 3]);
    expect(c.selectedTotal()).toBe(390);
  });

  it("shows each row's booking date, branch and forwarding number, or what an empty one means", () => {
    const { fixture, c } = checked();
    c.branches.set([{ id: 'b-1', label: 'HO PUNE (B001)' }]);
    c.preview.set({ ...preview(), rows: [
      row({ fields: { 'Booking Date': '01-12-2026', Branch: 'Kothrud Branch', 'Forwarding Number': '100474274579' } }), row({ row: 3 })] });
    fixture.detectChanges();
    const cells = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'))
      .map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => td.textContent!.trim()));
    expect(cells[0].slice(3, 7)).toEqual(['01-12-2026', 'Kothrud Branch', 'Auto', '100474274579']);
    expect(cells[1].slice(3, 7)).toEqual(['Today', 'HO PUNE (B001)', 'Auto', '—']);
  });

  it('books only the ticked ready rows and shows the results', () => {
    const { fixture, c, http } = checked();
    c.toggle(3);
    c.book();
    const req = http.expectOne((r) => r.url.endsWith('/shipments/bulk-booking/book'));
    expect(req.request.body).toEqual({ branchId: 'b-1', customerId: null, rows: [{ row: 2, fields: row().fields }] });
    req.flush({ success: true, data: [{ row: 2, booked: true, message: 'Booked', shipmentId: 's-1', shipmentNumber: 'BC0002-000001',
      trackingNumber: '26110000001', total: 270 }] });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('BC0002-000001');
    expect(c.bookedCount()).toBe(1);
  });

  it('an edited row is checked again and, when fine, replaces the row and is ticked', () => {
    const { c, http } = checked();
    c.edit(preview().rows[2]);
    c.setDraft('Customer Code', 'OCCPL0002');
    c.recheck();
    const req = http.expectOne((r) => r.url.endsWith('/shipments/bulk-booking/row'));
    expect(req.request.body.row).toBe(4);
    expect(req.request.body.fields['Customer Code']).toBe('OCCPL0002');
    req.flush({ success: true, data: row({ row: 4, total: 300 }) });
    expect(c.preview().okCount).toBe(3);
    expect(c.picked().has(4)).toBe(true);
    expect(c.editing()).toBeNull();
  });

  it('with a business customer picked, the check, a row re-check and the booking all carry that customer', () => {
    const t = create();
    t.c.customerOpts.set([{ value: 'cust-1', label: 'Schindler India (OCCPL0002)' }]);
    t.c.customerCtl.setValue('cust-1');
    expect(t.c.customerId()).toBe('cust-1');
    t.c.choose([xlsx()] as unknown as FileList);
    const req = t.http.expectOne((r) => r.url.endsWith('/shipments/bulk-booking/preview'));
    expect((req.request.body as FormData).get('customerId')).toBe('cust-1');
    req.flush({ success: true, data: preview() });
    t.c.edit(preview().rows[2]);
    t.c.recheck();
    expect(t.http.expectOne((r) => r.url.endsWith('/row')).request.body.customerId).toBe('cust-1');
    t.c.book();
    expect(t.http.expectOne((r) => r.url.endsWith('/book')).request.body.customerId).toBe('cust-1');
  });

  it('no customer picked sends none (cash or the Customer Code column)', () => {
    const t = create();
    t.c.choose([xlsx()] as unknown as FileList);
    const req = t.http.expectOne((r) => r.url.endsWith('/shipments/bulk-booking/preview'));
    expect((req.request.body as FormData).get('customerId')).toBeNull();
  });

  it('changing the customer drops a sheet checked for another customer', () => {
    const { c } = checked();
    c.customerOpts.set([{ value: 'cust-2', label: 'Other (C2)' }]);
    c.customerCtl.setValue('cust-2');
    expect(c.preview()).toBeNull();
  });

  it('changing the branch drops a sheet checked for another branch', () => {
    const { c } = checked();
    c.setBranch('b-2');
    expect(c.preview()).toBeNull();
    expect(c.picked().size).toBe(0);
  });
});
