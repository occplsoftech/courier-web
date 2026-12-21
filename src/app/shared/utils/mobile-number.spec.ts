import { describe, expect, it } from 'vitest';
import { FormControl } from '@angular/forms';
import { mobileNumberValidator } from './mobile-number';

const edited = (v: string) => {
  const c = new FormControl(v, mobileNumberValidator);
  c.markAsDirty();
  c.updateValueAndValidity();
  return c;
};

describe('mobileNumberValidator (IS021/IS022)', () => {
  it('accepts empty, 10, 11 and 12 digits', () => {
    for (const v of ['', '9876543210', '09876543210', '919876543210']) expect(edited(v).valid).toBe(true);
  });

  it('rejects more than 12 digits, fewer than 10, and non-digits', () => {
    for (const v of ['9198765432101', '987654321', '+919876543210', '98765 43210']) {
      expect(edited(v).errors).toEqual({ mobile: true });
    }
  });

  it('leaves an untouched stored value alone, so an old record still saves', () => {
    expect(new FormControl('+91 98765 43210 123', mobileNumberValidator).valid).toBe(true);
  });
});
