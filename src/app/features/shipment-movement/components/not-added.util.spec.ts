import { describe, expect, it } from 'vitest';
import { noteNotAdded, whyNotPendingOutscan } from './not-added.util';

const branches = [{ value: 'me', label: 'HO PUNE' }, { value: 'kot', label: 'KOTHRUD BR' }];
const s = (over: Record<string, unknown>) =>
  ({ id: 'x', shipmentNumber: 'X1', trackingNumber: 'X1', bookingBranchId: 'kot', status: 'BOOKED', ...over }) as never;

describe('Why a scanned AWB is not pending outscan here', () => {
  it('sent to this branch but not in-scanned yet: in-scan it first', () => {
    expect(whyNotPendingOutscan(s({ status: 'DISPATCHED', nextLocationId: 'me' }), 'me', branches)).toContain('Not in-scanned yet');
    expect(whyNotPendingOutscan(s({ status: 'DISPATCHED', deliveryBranchId: 'me' }), 'me', branches)).toContain('In-scan it first');
  });

  it('on its way elsewhere, at another branch, or on a manifest', () => {
    expect(whyNotPendingOutscan(s({ status: 'DISPATCHED', nextLocationId: 'kot' }), 'me', branches)).toBe('On the way to KOTHRUD BR: not at this branch.');
    expect(whyNotPendingOutscan(s({ status: 'BOOKED', currentLocationId: 'kot' }), 'me', branches)).toBe('At KOTHRUD BR, not at this branch.');
    expect(whyNotPendingOutscan(s({ status: 'MANIFEST_CREATED', currentLocationId: 'me' }), 'me', branches)).toBe('Already on another manifest from this branch.');
  });

  it('finished or unavailable shipments', () => {
    expect(whyNotPendingOutscan(null, 'me', branches)).toContain('No shipment with this number for this branch');
    expect(whyNotPendingOutscan(s({ status: 'DELIVERED' }), 'me', branches)).toBe('Already delivered.');
    expect(whyNotPendingOutscan(s({ status: 'CANCELLED' }), 'me', branches)).toContain('Cancelled');
    expect(whyNotPendingOutscan(s({ status: 'OUT_FOR_DELIVERY' }), 'me', branches)).toContain('Out for delivery');
    expect(whyNotPendingOutscan(s({ status: 'IN_SCAN', currentLocationId: 'me', rto: true }), 'me', branches)).toContain('RTO');
  });

  it('a repeated AWB moves to the top with its latest reason instead of being listed twice', () => {
    let l = noteNotAdded([], 'A1', 'first');
    l = noteNotAdded(l, 'B2', 'other');
    l = noteNotAdded(l, 'A1', 'second');
    expect(l.map((n) => `${n.awb}:${n.reason}`)).toEqual(['A1:second', 'B2:other']);
  });
});
