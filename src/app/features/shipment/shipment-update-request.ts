import { ShipmentCharge, ShipmentResponse, UpdateShipmentRequest } from '@core/models/shipment.model';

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
