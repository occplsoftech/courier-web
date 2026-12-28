import { bookingFromPincode } from './booking-from-pincode';

describe('bookingFromPincode', () => {
  it('is the From pincode, else the billing pincode', () => {
    expect(bookingFromPincode({ fromPincode: '411019', billingPincode: '411001' })).toBe('411019');
    expect(bookingFromPincode({ fromPincode: '', billingPincode: '411001' })).toBe('411001');
    expect(bookingFromPincode({ fromPincode: null, billingPincode: null })).toBe('');
  });
});
