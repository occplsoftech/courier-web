import { describe, expect, it } from 'vitest';
import { of, throwError } from 'rxjs';
import { ShipmentView } from './shipment-view';

const step = (status: string, completed: boolean) => ({ status, label: status, completed });
const laterDone = (steps: ReturnType<typeof step>[], i: number) =>
  (ShipmentView.prototype as any).laterDone.call({ steps: () => steps }, i) as boolean;
const words = (code: string | null) => (ShipmentView.prototype as any).words.call({}, code) as string;

describe('Shipment view timeline and wording', () => {
  // An imported (or local) shipment: delivered with no loading sheet, dispatch or in-scan record.
  const imported = [step('BOOKED', false), step('MANIFEST_CREATED', false), step('DISPATCHED', false), step('IN_SCAN', false),
    step('OUT_FOR_DELIVERY', true), step('DELIVERED', true)];
  const fresh = [step('BOOKED', true), step('MANIFEST_CREATED', false), step('DISPATCHED', false)];

  it('a step without a record before one that happened is skipped, not pending', () => {
    expect(laterDone(imported, 1)).toBe(true);
    expect(laterDone(imported, 3)).toBe(true);
    expect(laterDone(imported, 5)).toBe(false);
  });

  it('steps after the latest one stay pending', () => {
    expect(laterDone(fresh, 1)).toBe(false);
    expect(laterDone(fresh, 2)).toBe(false);
  });

  it('codes read as words', () => {
    expect(words('DELIVERED')).toBe('Delivered');
    expect(words('OUT_FOR_DELIVERY')).toBe('Out for delivery');
    expect(words(null)).toBe('—');
  });
});

describe('Shipment view proof photos', () => {
  const load = (self: object, id: string) => (ShipmentView.prototype as any).loadProofPhotos.call(self, id);
  it('requests proof photos for a non-delivered shipment and shows them', () => {
    const photos = [{ id: 'p1' }];
    let set: unknown = null; let asked = '';
    load({ podService: { getProofPhotos: (id: string) => { asked = id; return of(photos); } }, proofPhotos: { set: (v: unknown) => (set = v) } }, 'S1');
    expect(asked).toBe('S1');
    expect(set).toBe(photos);
  });
  it('swallows a load error', () => {
    let set: unknown = 'untouched';
    load({ podService: { getProofPhotos: () => throwError(() => new Error('x')) }, proofPhotos: { set: (v: unknown) => (set = v) } }, 'S1');
    expect(set).toBe('untouched');
  });
});
