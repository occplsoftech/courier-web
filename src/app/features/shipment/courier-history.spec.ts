import { describe, expect, it } from 'vitest';
import { CourierTracking, ShipmentStatusHistoryEntry } from '@core/models/shipment.model';
import { courierHistory } from './courier-history';

const step = (status: string, changedAt: string, more = {}) => ({ id: status, status, changedAt, ...more }) as ShipmentStatusHistoryEntry;
const own = [step('BOOKED', '2026-12-22T06:00:00Z', { branchId: 'pn' }), step('OUT_FOR_DELIVERY', '2026-12-23T07:00:00Z')];
const track = (...scans: [string, string | null, string][]): CourierTracking =>
  ({ withCourier: true, scans: scans.map(([at, location, status]) => ({ at, location, status })) });
const run = (h: ShipmentStatusHistoryEntry[], t: CourierTracking) =>
  courierHistory(h, t, 'Blue Dart', (id) => (id === 'pn' ? 'HO PUNE' : null));

describe('courierHistory', () => {
  it('lists our steps and the courier scans together, newest first', () => {
    const lines = run(own, track(['2026-12-24T03:40:00Z', 'NASHIK HUB', 'Arrived'], ['2026-12-23T18:00:00Z', 'PUNE', 'Picked up']));
    expect(lines.map((l) => [l.title, l.note])).toEqual([
      ['Arrived', 'NASHIK HUB'], ['Picked up', 'PUNE'], ['Handed to Blue Dart', null], ['Booked', 'HO PUNE']]);
  });

  it('lists Delivered once, as the courier recorded it', () => {
    const lines = run([...own, step('DELIVERED', '2026-12-24T09:00:00Z')], track(['2026-12-24T08:00:00Z', 'NASHIK', 'Delivered']));
    expect(lines.filter((l) => l.title === 'Delivered').map((l) => l.note)).toEqual(['NASHIK']);
  });

  it('keeps scans whose time cannot be read between the hand-over and the delivery', () => {
    const lines = run([...own, step('DELIVERED', '2026-12-24T09:00:00Z')], track(['24 Dec 9am', 'NASHIK', 'Arrived'], ['yesterday', 'PUNE', 'Picked up']));
    expect(lines.map((l) => l.title)).toEqual(['Delivered', 'Arrived', 'Picked up', 'Handed to Blue Dart', 'Booked']);
  });

  it('names failed attempts, new tries and the return as the server words them', () => {
    const lines = run([step('OUT_FOR_DELIVERY', '2026-12-23T07:00:00Z'),
      step('IN_SCAN', '2026-12-23T09:00:00Z', { step: 'UNDELIVERED', title: 'Undelivered (attempt 1)', remarks: 'Delivery attempt 1 failed: Premises closed' }),
      step('OUT_FOR_DELIVERY', '2026-12-24T07:00:00Z', { step: 'REATTEMPT', title: 'Out for delivery again (attempt 2)' })], track());
    expect(lines.map((l) => [l.title, l.step])).toEqual([
      ['Out for delivery again (attempt 2) · Blue Dart', 'REATTEMPT'], ['Undelivered (attempt 1)', 'UNDELIVERED'], ['Out for delivery', null]]);
  });

  it('shows our own steps alone before the first scan', () => {
    expect(run(own, track()).map((l) => l.title)).toEqual(['Handed to Blue Dart', 'Booked']);
  });

  it('says where the manifest goes on the steps that send it off, not where it is received', () => {
    const on = { branchId: 'pn', manifestTo: 'NASHIK HUB' };
    const lines = run([step('MANIFEST_CREATED', '2026-12-22T06:00:00Z', on), step('DISPATCHED', '2026-12-22T07:00:00Z', { ...on, remarks: 'Left late' }),
      step('IN_SCAN', '2026-12-23T07:00:00Z', on)], track());
    expect(lines.map((l) => l.note)).toEqual(['HO PUNE', 'HO PUNE · To: NASHIK HUB · Left late', 'HO PUNE · To: NASHIK HUB']);
  });
});
