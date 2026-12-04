import { describe, expect, it } from 'vitest';
import { ShipmentCharge, ShipmentResponse } from '@core/models/shipment.model';
import { gridFieldsOf, updateRequestFrom } from './shipment-update-request';

describe('updateRequestFrom', () => {
  it('keeps everything the table does not show (items, charges, extras) and lays the table fields over it', () => {
    const s = {
      version: 3, pickupPincode: '411045', deliveryPincode: '462001', senderName: 'A', senderAddress: 'Pune', senderContact: '9000000001',
      receiverName: 'B', receiverAddress: 'Bhopal', receiverContact: '9000000002', serviceTypeId: 'st', packageTypeId: 'pt',
      paymentModeId: 'pm', shipmentType: 'DOMESTIC', bookingDate: '2026-12-03', declaredValue: 500, numberOfPackages: 2,
      remarks: null, invoiceValue: 500, destinationAreaId: 'area', appointmentDelivery: false, insuranceApplicable: true,
      deliveryType: 'DOOR', items: [{ itemName: 'Box', quantity: 2, weight: 3, lengthCm: 1, widthCm: 1, heightCm: 1, declaredValue: 500, fragile: false, dangerousGoods: false }]
    } as unknown as ShipmentResponse;
    const c = { otherCharges: 20, appointmentDeliveryCharge: 0, doorDeliveryCharge: 50 } as unknown as ShipmentCharge;
    const f = { ...gridFieldsOf(s), receiverName: ' Bhavesh ', bookingDate: '2026-12-01' };
    const body = updateRequestFrom(s, c, f);
    expect(body.version).toBe(3);
    expect(body.receiverName).toBe('Bhavesh');
    expect(body.bookingDate).toBe('2026-12-01');
    expect(body.otherCharges).toBe(20);
    expect(body.doorDeliveryCharge).toBe(50);
    expect(body.insuranceApplicable).toBe(true);
    expect(body.invoiceValue).toBe(500);
    expect(body.items).toHaveLength(1);
    expect(body.numberOfPackages).toBe(2);
  });
});
