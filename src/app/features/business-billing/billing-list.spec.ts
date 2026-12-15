import { describe, expect, it } from 'vitest';
import { nextDay } from './billing-list';

describe('nextDay', () => {
  it('moves to the next day across month and year ends', () => {
    expect(nextDay('2026-11-30')).toBe('2026-12-01');
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });
});
