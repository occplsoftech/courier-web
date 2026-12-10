import { describe, expect, it } from 'vitest';
import { fullAddress } from './shipment-booking-report';

describe('Shipment Booking report: Full Address', () => {
  it('street, city, district, state and pincode in one line', () => {
    expect(fullAddress({ receiverAddress: 'Shop 4, Main Road', toCity: 'Ausa', deliveryDistrict: 'Latur', deliveryState: 'MAHARASHTRA',
      deliveryPincode: '413520' })).toBe('Shop 4, Main Road, Ausa, Latur, MAHARASHTRA, 413520');
  });
  it('no district when it is the city, no pincode twice, and gaps skipped', () => {
    expect(fullAddress({ receiverAddress: 'Flat 2, Sadashiv Peth, Pune 411030', toCity: 'Pune', deliveryDistrict: 'PUNE',
      deliveryState: 'MAHARASHTRA', deliveryPincode: '411030' })).toBe('Flat 2, Sadashiv Peth, Pune 411030, Pune, MAHARASHTRA');
    expect(fullAddress({ receiverAddress: null, toCity: 'Nagpur', deliveryDistrict: null, deliveryState: null, deliveryPincode: '440012' }))
      .toBe('Nagpur, 440012');
  });
});
