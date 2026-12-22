import { NO_SETTINGS, customerCft } from './booking-charge.service';

describe('customerCft', () => {
  it('is the air CFT on air services and the surface one elsewhere; null when not set', () => {
    const s = { ...NO_SETTINGS, cftSurface: 2700, cftAir: 5000 };
    expect(customerCft(s, true)).toBe(5000);
    expect(customerCft(s, false)).toBe(2700);
    expect(customerCft(NO_SETTINGS, false)).toBeNull();
    expect(customerCft(null, true)).toBeNull();
  });
});
