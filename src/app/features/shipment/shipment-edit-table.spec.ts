import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { CustomerResponse } from '@core/models/customer.model';
import { ShipmentEditForm, ShipmentResponse, UpdateShipmentRequest } from '@core/models/shipment.model';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { CustomerService } from '@features/customer/customer.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentEditTable, rememberForEditTable } from './shipment-edit-table';
import { ShipmentService } from './shipment.service';

const shipment = {
  id: 's1', shipmentNumber: '759252', status: 'BOOKED', bookingBranchId: 'b1', bookingDate: '2026-12-22', pickupPincode: '400069', deliveryPincode: '411001',
  destinationAreaId: 'a1', senderName: 'Old Sender', senderAddress: 'Old address', senderContact: '9967124100', receiverName: 'Ashok', receiverAddress: 'Pune',
  receiverContact: '9819098765', serviceTypeId: 'svc', packageTypeId: 'nd', paymentModeId: 'tbb', shipmentType: 'CARGO', declaredValue: 500, numberOfPackages: 1,
  items: [{ itemName: 'Books', quantity: 1, weight: 1, fragile: false, dangerousGoods: false }], deliveryType: 'DOOR', returnPickup: false, version: 7
} as unknown as ShipmentResponse;
const form = {
  screen: 'CREDIT', priceKept: false, locks: {}, warnings: [], businessCustomerId: 'old', businessCustomerName: 'Old Client', chargeLines: [], typedOtherCharges: 40,
  netAmount: 300, systemNetAmount: 320, finalAmountReason: 'Agreed', ratePerKgOverride: 12, paymentReference: 'UTR1', crossingBranchIds: []
} as unknown as ShipmentEditForm;
const customer = {
  id: 'new', displayName: 'New Client', companyName: 'New Client Pvt Ltd', customerCode: 'C2', mobile: '+91 98220 12345', billingPincode: '411026', billingAddressLine1: 'Billing road',
  addresses: [
    { id: 'x', status: 'ACTIVE', addressUsage: 'DELIVERY', addressLine1: 'Delivery only', isDefaultPickup: false },
    { id: 'y', status: 'ACTIVE', addressUsage: 'BOTH', addressLine1: 'Second gate', isDefaultPickup: false },
    { id: 'z', status: 'ACTIVE', addressUsage: 'PICKUP', addressLine1: 'Plot 5', addressLine2: 'Moshi', isDefaultPickup: true }
  ]
} as unknown as CustomerResponse;

function open(o: { shipment?: Partial<ShipmentResponse>; form?: Partial<ShipmentEditForm>; customer?: Observable<CustomerResponse>; confirm?: boolean } = {}) {
  const sent: UpdateShipmentRequest[] = [];
  const confirm = vi.fn(() => of(o.confirm ?? true));
  const s = { ...shipment, ...o.shipment } as ShipmentResponse;
  TestBed.configureTestingModule({ providers: [provideRouter([]),
    { provide: AuthService, useValue: { hasAnyRole: () => true, user: () => null } },
    { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
    { provide: DialogService, useValue: { confirm } },
    { provide: BusinessCustomerService, useValue: { businessCustomers: () => of({ content: [
      { id: 'old', displayName: 'Old Client', customerCode: 'C1' }, { id: 'new', displayName: 'New Client', customerCode: 'C2' }] }) } },
    { provide: CustomerService, useValue: { get: () => o.customer ?? of(customer) } },
    { provide: ShipmentService, useValue: { get: () => of(s), charges: () => of(null), editForm: () => of({ ...form, ...o.form }),
      update: (_: string, b: UpdateShipmentRequest) => { sent.push(b); return of(s); } } }
  ] });
  rememberForEditTable(['s1']);
  const f = TestBed.createComponent(ShipmentEditTable);
  f.detectChanges();
  return { c: f.componentInstance, f, sent, confirm, row: () => f.componentInstance.rows()[0] };
}

describe('Edit shipments table: picking the sender', () => {
  it('fills the sender from the customer and shows who is billed', () => {
    const { c, f, row } = open();
    c.pickSender(0, 'new');
    expect(row().value).toMatchObject({ senderName: 'New Client Pvt Ltd', senderContact: '9822012345', senderAddress: 'Plot 5, Moshi', pickupPincode: '411026' });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Bill to: New Client');
    expect(c.dirtyCount()).toBe(1);
  });

  it('bills the picked customer on saving, at their own rate, and keeps the rest', () => {
    const { c, sent } = open();
    c.pickSender(0, 'new');
    c.saveAll();
    expect(sent[0]).toMatchObject({ version: 7, senderName: 'New Client Pvt Ltd', otherCharges: 40, ratePerKgOverride: null, destinationAreaId: 'a1' });
    expect(sent[0].form).toMatchObject({ businessCustomerId: 'new', bookingBranchId: 'b1', shipmentNumber: null, additionalCharges: null, finalAmount: null,
      crossing: null, paymentReference: 'UTR1' });
  });

  it('leaves the billing alone for a typed name, and for the customer already billed', () => {
    const { c, f, sent } = open({ form: { businessCustomerId: 'new' } });
    c.pickSender(0, 'new');
    c.saveAll();
    expect(sent[0].form).toBeUndefined();
    c.set(0, 'senderName', 'Walk-in');
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('the same customer is billed');
    c.saveAll();
    expect(sent[1].senderName).toBe('Walk-in');
    expect(sent[1].form).toBeUndefined();
  });

  it('only fills the sender on a reverse shipment, whose customer is the receiver', () => {
    const { c, sent } = open({ shipment: { returnPickup: true } });
    c.pickSender(0, 'new');
    c.saveAll();
    expect(sent[0].senderName).toBe('New Client Pvt Ltd');
    expect(sent[0].form).toBeUndefined();
  });

  it('refuses where the customer is locked, or cannot be loaded, and puts the sender back', () => {
    const { c, row } = open({ form: { locks: { businessCustomerId: 'Booked by this customer in their portal.' } } });
    c.set(0, 'senderName', 'new cl');
    c.pickSender(0, 'new');
    expect(row()).toMatchObject({ state: 'error', client: null });
    expect(row().message).toContain('Booked by this customer in their portal.');
    expect(row().value.senderName).toBe('Old Sender');
    TestBed.resetTestingModule();
    const b = open({ customer: throwError(() => new Error('x')) });
    b.c.pickSender(0, 'new');
    expect(b.row()).toMatchObject({ state: 'error', picking: false, client: null });
  });

  it('confirms the warnings before changing who is billed', () => {
    const { c, sent, confirm } = open({ form: { warnings: ['This shipment is on invoice 12.'] }, confirm: false });
    c.pickSender(0, 'new');
    c.saveAll();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(0);
  });

  it('names the extra charges that stay on the shipment', () => {
    const { c, f } = open({ form: { chargeLines: [{ code: 'PICKUP', amount: 1500 }] } });
    c.pickSender(0, 'new');
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Pickup ₹1,500');
  });

  it('cannot save while the customer loads, and Undo drops the pick', () => {
    const loading = new Subject<CustomerResponse>();
    const { c, sent, row } = open({ customer: loading });
    c.set(0, 'remarks', 'x');
    c.pickSender(0, 'new');
    c.saveAll();
    expect(sent).toHaveLength(0);
    c.undoAll();
    loading.next(customer); loading.complete();
    expect(row()).toMatchObject({ client: null, picking: false });
    expect(row().value.senderName).toBe('Old Sender');
  });
});
