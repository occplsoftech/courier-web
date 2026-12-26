/** The most one shipment may collect from its receiver. Mirrors `CollectionAmount` on the server. */
export const COLLECTION_MAX = 200_000;

/**
 * Why an amount to collect cannot be right, or null. `saved` is the amount already on an edited shipment: the server
 * leaves an unchanged one alone, so it does not block other corrections.
 */
export function collectionAmountError(
  amount: number | string | null | undefined, contacts: (string | null | undefined)[], saved?: number | null
): string | null {
  const typed = Number(amount) || 0;
  if (typed <= COLLECTION_MAX || (saved != null && typed === Number(saved))) return null;
  const digits = String(Math.trunc(typed));
  return contacts.some((c) => (c ?? '').replace(/\D/g, '').slice(-10).startsWith(digits))
    ? 'The amount to collect looks like a mobile number. Enter the rupees to collect from the receiver.'
    : 'The amount to collect cannot be more than ₹2,00,000 on one shipment. Check the amount.';
}
