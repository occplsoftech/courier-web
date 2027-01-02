import { signal } from '@angular/core';
import { bookingFromPincode } from '@shared/utils/booking-from-pincode';
import { CustomerResponse } from '@core/models/customer.model';
import { ShipmentCharge, ShipmentEditForm, ShipmentResponse, UpdateShipmentRequest } from '@core/models/shipment.model';
import { toUpdateRequest } from './shipment-edit-context';

/** The fields the edit table changes. */
export interface GridFields {
  bookingDate: string; senderName: string; senderContact: string; senderAddress: string; pickupPincode: string;
  receiverName: string; receiverContact: string; receiverAddress: string; deliveryPincode: string;
  numberOfPackages: number; remarks: string;
}

export function gridFieldsOf(s: ShipmentResponse): GridFields {
  return {
    bookingDate: s.bookingDate ?? '', senderName: s.senderName ?? '', senderContact: s.senderContact ?? '',
    senderAddress: s.senderAddress ?? '', pickupPincode: s.pickupPincode ?? '', receiverName: s.receiverName ?? '',
    receiverContact: s.receiverContact ?? '', receiverAddress: s.receiverAddress ?? '', deliveryPincode: s.deliveryPincode ?? '',
    numberOfPackages: s.numberOfPackages ?? 1, remarks: s.remarks ?? ''
  };
}

/**
 * The full update the Edit page would send for this shipment unchanged (same mapping as ShipmentEdit.save), with the
 * table's fields laid over it, so a save from the table keeps everything it does not show: items, charges, extras.
 */
export function updateRequestFrom(s: ShipmentResponse, c: ShipmentCharge | null, f: GridFields): UpdateShipmentRequest {
  return {
    version: s.version,
    pickupPincode: f.pickupPincode.trim(), deliveryPincode: f.deliveryPincode.trim(),
    senderName: f.senderName.trim(), senderAddress: f.senderAddress.trim(), senderContact: f.senderContact.trim(),
    receiverName: f.receiverName.trim(), receiverAddress: f.receiverAddress.trim(), receiverContact: f.receiverContact.trim(),
    serviceTypeId: s.serviceTypeId, packageTypeId: s.packageTypeId, paymentModeId: s.paymentModeId,
    shipmentType: s.shipmentType, bookingDate: f.bookingDate || null,
    declaredValue: s.declaredValue || null, numberOfPackages: f.numberOfPackages || 1,
    remarks: f.remarks.trim() || null, otherCharges: c?.otherCharges || null,
    items: s.items.map((i) => ({
      itemName: i.itemName, quantity: i.quantity, weight: i.weight, lengthCm: i.lengthCm, widthCm: i.widthCm,
      heightCm: i.heightCm, declaredValue: i.declaredValue, fragile: i.fragile, dangerousGoods: i.dangerousGoods
    })),
    invoiceValue: s.invoiceValue ?? null, destinationAreaId: s.destinationAreaId ?? null,
    appointmentDelivery: s.appointmentDelivery || null,
    appointmentDate: s.appointmentDelivery ? (s.appointmentDate ?? null) : null,
    appointmentTimeSlot: s.appointmentDelivery ? (s.appointmentTimeSlot?.trim() || null) : null,
    appointmentDeliveryCharge: s.appointmentDelivery ? (c?.appointmentDeliveryCharge || null) : null,
    insuranceApplicable: s.insuranceApplicable || null,
    deliveryType: s.deliveryType,
    doorDeliveryCharge: s.deliveryType === 'DOOR' ? (c?.doorDeliveryCharge || null) : null
  };
}

/** The sender's details from a customer, as the booking screens fill them: default pickup address, else the From address, else the billing address. */
export function senderFrom(c: CustomerResponse): Partial<GridFields> {
  const text = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(', ');
  const pickups = c.addresses.filter((a) => a.status === 'ACTIVE' && a.addressUsage !== 'DELIVERY');
  const a = pickups.find((x) => x.isDefaultPickup) ?? pickups[0];
  const pincode = bookingFromPincode(c);
  return {
    senderName: c.companyName || c.displayName,
    senderContact: (c.mobile ?? '').replace(/\D/g, '').slice(-10),
    senderAddress: a ? text(a.addressLine1, a.addressLine2, a.landmark) : c.fromAddress?.trim() || text(c.billingAddressLine1, c.billingAddressLine2),
    ...(/^\d{6}$/.test(pincode) ? { pickupPincode: pincode } : {})
  };
}

/**
 * The table's update when the billed customer changes too: what the booking screen sends for it. The charges are worked out
 * again for that customer; a Rate/KG or final amount agreed with the previous one is not carried over.
 */
export function customerUpdateRequestFrom(s: ShipmentResponse, form: ShipmentEditForm, f: GridFields, customerId: string): UpdateShipmentRequest {
  const base = updateRequestFrom(s, null, f);
  return toUpdateRequest({ shipment: s, form, branchId: signal(s.bookingBranchId), bookingDate: signal(s.bookingDate ?? '') }, {
    bookingBranchId: s.bookingBranchId, businessCustomerId: customerId, ratePerKgOverride: null, finalAmount: null,
    paymentReference: form.paymentReference ?? null,
    pickupPincode: base.pickupPincode, deliveryPincode: base.deliveryPincode, destinationAreaId: base.destinationAreaId,
    senderName: base.senderName, senderAddress: base.senderAddress, senderContact: base.senderContact,
    receiverName: base.receiverName, receiverAddress: base.receiverAddress, receiverContact: base.receiverContact,
    serviceTypeId: base.serviceTypeId, packageTypeId: base.packageTypeId, paymentModeId: base.paymentModeId,
    bookingDate: base.bookingDate, declaredValue: base.declaredValue, numberOfPackages: base.numberOfPackages,
    items: base.items, remarks: base.remarks
  });
}
