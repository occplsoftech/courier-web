import { chargeableKg } from './chargeable-weight';

describe('chargeableKg', () => {
  it('takes the higher weight and rounds it up to the next full kg', () => {
    expect(chargeableKg(0.1, 0)).toBe(1);
    expect(chargeableKg(2, 0)).toBe(2);
    expect(chargeableKg(2.001, 0)).toBe(3);
    expect(chargeableKg(2, 4.8)).toBe(5);
    expect(chargeableKg(0.1 + 0.2 + 0.7, 0)).toBe(1);
    expect(chargeableKg(0, 0)).toBe(0);
  });
});
