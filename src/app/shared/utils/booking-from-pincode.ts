/** The From pincode of a customer's new booking: their own From pincode, else the billing pincode. */
export function bookingFromPincode(c: { fromPincode?: string | null; billingPincode?: string | null }): string {
  return c.fromPincode?.trim() || c.billingPincode?.trim() || '';
}
