import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { PermissionService } from '@core/auth/permission.service';
import { NotificationService } from '@core/services/notification.service';
import { UnbilledShipment } from '@core/models/customer-invoice.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { BusinessBillingService } from './business-billing.service';
import { UnbilledShipments, billGroups } from './unbilled-shipments';

const row = (n: string, customer: string, day: string, extra: Partial<UnbilledShipment> = {}): UnbilledShipment => ({
  shipmentId: `s${n}`, shipmentNumber: n, bookingDate: day, customerId: customer, customerCode: customer.toUpperCase(),
  customerName: `Customer ${customer}`, consignee: 'Asha', destinationCity: 'GUWAHATI', destinationPincode: '781001', mode: 'AIR',
  paymentMode: 'TBB', quantity: 1, weight: 3, taxable: 100, gst: 18, expense: 0, amount: 118, ratePending: false, ...extra
});
const ROWS = [row('1', 'a', '2026-12-05'), row('2', 'b', '2026-12-06'), row('3', 'a', '2026-12-02'),
  row('4', 'a', '2026-12-07', { ratePending: true, amount: 0, destinationCity: 'PUNE' })];

describe('UnbilledShipments', () => {
  let billing: { unbilledShipments: ReturnType<typeof vi.fn>; generateFor: ReturnType<typeof vi.fn> };
  const notify = { success: vi.fn(), error: vi.fn() };

  function open(canCreate = true) {
    billing = { unbilledShipments: vi.fn(() => of(ROWS)), generateFor: vi.fn((c: string) => of({ id: `i-${c}`, invoiceNumber: `PF-${c}` })) };
    TestBed.configureTestingModule({
      imports: [UnbilledShipments],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: BusinessBillingService, useValue: billing }, { provide: NotificationService, useValue: notify },
        { provide: PermissionService, useValue: { canAccess: () => canCreate } },
        { provide: DialogService, useValue: { confirm: () => of(true) } }]
    });
    const f = TestBed.createComponent(UnbilledShipments);
    f.detectChanges();
    return { f, c: f.componentInstance as any, el: f.nativeElement as HTMLElement };
  }

  it('lists every unbilled shipment and totals only what can be billed', () => {
    const { c, el } = open();
    expect(el.querySelectorAll('tbody tr').length).toBe(4);
    expect(c.total().amount).toBe(354);
    expect(el.querySelector('[data-pending]')!.textContent).toContain('1');
    expect(el.querySelectorAll('tbody input[type=checkbox]').length).toBe(3); // the one without a rate has no box
  });

  it('groups the ticked shipments by customer, each with its own first and last day', () => {
    expect(billGroups(ROWS.slice(0, 3))).toEqual([
      { customerId: 'a', customerName: 'Customer a', from: '2026-12-02', to: '2026-12-05', shipmentIds: ['s1', 's3'] },
      { customerId: 'b', customerName: 'Customer b', from: '2026-12-06', to: '2026-12-06', shipmentIds: ['s2'] }
    ]);
  });

  it('bills one customer and opens the proforma', () => {
    const { c } = open();
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c.customer.setValue('a');
    c.toggleAll();
    c.generate();
    expect(billing.generateFor.mock.calls).toEqual([['a', '2026-12-02', '2026-12-05', ['s1', 's3']]]);
    expect(nav).toHaveBeenCalledWith(['/business-customer/billing', 'i-a']);
  });

  it('bills several customers, keeps going past a failure and lists the outcome', () => {
    const { f, c, el } = open();
    billing.generateFor.mockImplementation((id: string) => id === 'a' ? throwError(() => ({ error: { message: 'Already billed' } }))
      : of({ id: 'i-b', invoiceNumber: 'PF-b' }));
    c.toggleAll();
    c.generate();
    f.detectChanges();
    const text = el.querySelector('[data-results]')!.textContent!;
    expect(text).toContain('Already billed');
    expect(text).toContain('PF-b');
    expect(billing.unbilledShipments).toHaveBeenCalledTimes(2);
  });

  it('never bills a ticked shipment that a filter hides', () => {
    const { c } = open();
    c.toggleAll();
    expect(c.chosen().length).toBe(3);
    c.customer.setValue('b');
    expect(c.chosen().map((r: UnbilledShipment) => r.shipmentId)).toEqual(['s2']);
    c.customer.setValue('Cust'); // typed text, not a chosen customer
    expect(c.rows().length).toBe(4);
    c.search.set('pune');
    expect(c.rows().map((r: UnbilledShipment) => r.shipmentNumber)).toEqual(['4']);
  });

  it('refuses reversed dates and hides billing from those who may not bill', () => {
    const { f, c, el } = open(false);
    c.fromDate.setValue('2026-12-10');
    c.toDate.setValue('2026-12-01');
    f.detectChanges();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    expect(c.rows().length).toBe(0);
    expect(el.textContent).not.toContain('Generate proforma');
  });
});
