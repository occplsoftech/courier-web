import { signal } from '@angular/core';
import { CreateShipmentRequest, ShipmentEditForm, ShipmentResponse } from '@core/models/shipment.model';
import { contactOk, joinRemarks, moneyMayChange, splitRemarks, toUpdateRequest } from './shipment-edit-context';

const shipment = {
  id: 's1', shipmentNumber: 'PUN-1', bookingBranchId: 'b1', bookingDate: '2026-12-01', pickupPincode: '411001', deliveryPincode: '400001',
  destinationAreaId: 'a1', senderName: 'Ravi', senderAddress: 'FC Road', senderContact: '9822012345', receiverName: 'Anita', receiverAddress: 'Marine Drive',
  receiverContact: '9819098765', serviceTypeId: 'svc', packageTypeId: 'nd', paymentModeId: 'paid', shipmentType: 'CARGO', declaredValue: 500, numberOfPackages: 1,
  actualWeight: 1, items: [{ itemName: 'Books', quantity: 1, weight: 1, fragile: false, dangerousGoods: false }], invoiceValue: 500, appointmentDelivery: true,
  appointmentDate: '2026-12-09', appointmentTimeSlot: '1-2', insuranceApplicable: true, deliveryType: 'OFFICE', codAmount: 900, ucode: 'U1', returnPickup: true, version: 7
} as unknown as ShipmentResponse;
const form = { screen: 'CREDIT', priceKept: false, locks: {}, warnings: [], businessCustomerId: 'c1', chargeLines: [], typedOtherCharges: 40, netAmount: 300,
  systemNetAmount: 320, finalAmountReason: 'Agreed', ratePerKgOverride: 12, doorDeliveryCharge: 0, appointmentDeliveryCharge: 100, crossingBranchIds: [] } as ShipmentEditForm;
const body = { bookingBranchId: 'b1', pickupPincode: '411001', deliveryPincode: '400001', destinationAreaId: 'a1', senderName: 'Ravi', senderAddress: 'FC Road',
  senderContact: '9822012345', receiverName: 'Anita', receiverAddress: 'Marine Drive', receiverContact: '9819098765', serviceTypeId: 'svc', packageTypeId: 'nd',
  paymentModeId: 'paid', declaredValue: 500, numberOfPackages: 1, items: [{ itemName: 'Books', quantity: 1, weight: 1 }], businessCustomerId: 'c1' } as CreateShipmentRequest;
const ctx = { shipment, form, branchId: signal('b1'), bookingDate: signal('2026-12-01') };

describe('saving an edit from a booking screen', () => {
  it('keeps every saved field the screen does not have, with the version', () => {
    const u = toUpdateRequest(ctx, body);
    expect(u).toMatchObject({ version: 7, shipmentType: 'CARGO', otherCharges: 40, ratePerKgOverride: 12, invoiceValue: 500, appointmentDelivery: true,
      appointmentDate: '2026-12-09', appointmentDeliveryCharge: 100, insuranceApplicable: true, deliveryType: 'OFFICE' });
    expect(u.form).toMatchObject({ codAmount: 900, ucode: 'U1', returnPickup: true, additionalCharges: null, crossing: null, finalAmount: 300, finalAmountReason: 'Agreed' });
  });

  it('takes what the screen does have, also when it was cleared', () => {
    const u = toUpdateRequest(ctx, { ...body, insuranceApplicable: null, codAmount: null, ucode: null, returnPickup: null, finalAmount: null, crossing: false, manualShipmentNumber: ' X9 ' });
    expect(u.insuranceApplicable).toBeNull();
    expect(u.form).toMatchObject({ codAmount: null, ucode: null, returnPickup: false, finalAmount: null, crossing: false, shipmentNumber: 'X9' });
  });

  it('drops a typed final amount, and a typed rate on another service, when what prices it changes', () => {
    expect(toUpdateRequest(ctx, { ...body, items: [{ itemName: 'Books', quantity: 1, weight: 2 }] }).form!.finalAmount).toBeNull();
    expect(toUpdateRequest(ctx, body).form).not.toHaveProperty('chargeableWeight');
    expect(toUpdateRequest(ctx, body, null, 7).form!.chargeableWeight).toBe(7);
    const other = toUpdateRequest(ctx, { ...body, serviceTypeId: 'air' });
    expect(other.ratePerKgOverride).toBeNull();
    expect(other.form!.finalAmount).toBeNull();
  });

  it('asks to confirm the warnings only when money may change', () => {
    expect(moneyMayChange(ctx, { body, amount: 300 }, toUpdateRequest(ctx, body))).toBe(false);
    expect(moneyMayChange(ctx, { body, amount: 350 }, toUpdateRequest(ctx, body))).toBe(true);
    expect(moneyMayChange(ctx, { body }, toUpdateRequest(ctx, body))).toBe(true);
    const cod = { ...body, codAmount: 100 };
    expect(moneyMayChange(ctx, { body: cod, amount: 300 }, toUpdateRequest(ctx, cod))).toBe(true);
  });

  it('takes Cash and Credit remarks apart and puts them back, keeping anything else', () => {
    const text = 'Ref: R-9 · Alt pickup: 9800000001 · Delivery email: a@b.in · Call first';
    const r = splitRemarks(text);
    expect(r).toMatchObject({ referenceId: 'R-9', pickupAltContact: '9800000001', deliveryEmail: 'a@b.in', deliveryAltContact: '', rest: 'Call first' });
    expect(joinRemarks(r)).toBe(text);
    expect(splitRemarks(null).rest).toBe('');
  });

  it('accepts the saved contact as it is, but a changed one must have 10 digits', () => {
    expect(contactOk('+91 98220 12345', '+91 98220 12345')).toBe(true);
    expect(contactOk('98220', '+91 98220 12345')).toBe(false);
    expect(contactOk('9822012345')).toBe(true);
  });
});
