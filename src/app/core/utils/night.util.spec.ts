import { isNight } from './night.util';

describe('isNight', () => {
  const at = (hour: number) => new Date(2026, 11, 23, hour);
  it('goes by the clock in the light theme', () => {
    expect([5, 6, 12, 18, 19, 23].map((h) => isNight(at(h), 'light'))).toEqual([true, false, false, false, true, true]);
  });
  it('is always night in the dark theme', () => expect(isNight(at(12), 'dark')).toBe(true));
});
