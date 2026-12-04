import { describe, expect, it } from 'vitest';
import { ShipmentEditQueue } from './shipment-edit-queue';

describe('ShipmentEditQueue', () => {
  it('knows where each shipment sits and which comes next; clear ends it', () => {
    const q = new ShipmentEditQueue();
    q.start([{ id: 'a', number: 'PUN-1' }, { id: 'b', number: 'PUN-2' }]);
    expect(q.position('a')).toEqual({ index: 1, total: 2, current: { id: 'a', number: 'PUN-1' }, next: { id: 'b', number: 'PUN-2' } });
    expect(q.position('b')?.next).toBeNull();
    expect(q.position('zzz')).toBeNull();
    expect(new ShipmentEditQueue().position('b')?.index).toBe(2); // survives a reload
    q.clear();
    expect(q.position('a')).toBeNull();
  });
});
