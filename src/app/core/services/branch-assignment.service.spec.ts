import { describe, expect, it } from 'vitest';
import { BranchAssignment, listedAt, ticksOf } from './branch-assignment.service';

const rows: BranchAssignment[] = [
  { memberType: 'CO_LOADER', memberId: 'cl-1', branchId: 'pune' },
  { memberType: 'CO_LOADER', memberId: 'cl-1', branchId: 'mumbai' },
  { memberType: 'DELIVERY_BOY', memberId: 'boy-1', branchId: 'nashik' },
  { memberType: 'VENDOR', memberId: 'v-1', branchId: 'pune' }
];

describe('branch assignments', () => {
  it('groups one kind by member', () => {
    const t = ticksOf(rows, 'CO_LOADER');
    expect([...t.keys()]).toEqual(['cl-1']);
    expect([...t.get('cl-1')!]).toEqual(['pune', 'mumbai']);
  });

  it('lists a member at its ticked branches only, and everywhere when none is ticked', () => {
    const t = ticksOf(rows, 'CO_LOADER');
    expect(listedAt(t, 'cl-1', 'pune')).toBe(true);
    expect(listedAt(t, 'cl-1', 'nashik')).toBe(false);
    expect(listedAt(t, 'cl-2', 'nashik')).toBe(true);
    expect(listedAt(t, 'cl-1', null)).toBe(true);
  });

  it('lists a delivery boy at his home branch as well as his ticked ones', () => {
    const t = ticksOf(rows, 'DELIVERY_BOY');
    expect(listedAt(t, 'boy-1', 'nashik', 'pune')).toBe(true);
    expect(listedAt(t, 'boy-1', 'pune', 'pune')).toBe(true);
    expect(listedAt(t, 'boy-1', 'mumbai', 'pune')).toBe(false);
  });
});
