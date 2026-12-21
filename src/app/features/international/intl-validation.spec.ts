import { describe, expect, it } from 'vitest';
import { indianMobile, isEmail, isIntlPhone, isPincode, isZip, kycProblem } from './intl-validation';

describe('intl-validation (IS027)', () => {
  it('an Indian mobile: 10 digits from 6-9, with an optional +91 / 91 / 0 and spaces or dashes', () => {
    expect(indianMobile('9876543210')).toBe('9876543210');
    expect(indianMobile('+91 98765-43210')).toBe('9876543210');
    expect(indianMobile('919876543210')).toBe('9876543210');
    expect(indianMobile('09876543210')).toBe('9876543210');
    expect(indianMobile('5876543210')).toBeNull();
    expect(indianMobile('987654321')).toBeNull();
    expect(indianMobile('98765abc10')).toBeNull();
  });

  it('pincode, zip, email and international phone', () => {
    expect(isPincode('411001')).toBe(true);
    expect(isPincode('011001')).toBe(false);
    expect(isPincode('41100')).toBe(false);
    expect(isZip('SW1A 1AA')).toBe(true);
    expect(isZip('10001-1234')).toBe(true);
    expect(isZip('#1')).toBe(false);
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
    expect(isIntlPhone('+44 20 7946 0000')).toBe(true);
    expect(isIntlPhone('+1 (212) 555-0100')).toBe(true);
    expect(isIntlPhone('+44 123')).toBe(false);
    expect(isIntlPhone('+1234567890123456')).toBe(false);
    expect(isIntlPhone('+44 abc 1234567')).toBe(false);
  });

  it('KYC numbers by type; empty or no type is not checked here', () => {
    expect(kycProblem('AADHAAR', '1234 5678 9012')).toBeNull();
    expect(kycProblem('AADHAAR', '1234')).toContain('12 digits');
    expect(kycProblem('PAN', 'abcde1234f')).toBeNull();
    expect(kycProblem('PAN', 'ABCD1234F')).toContain('ABCDE1234F');
    expect(kycProblem('GSTIN', '27ABCDE1234F1Z5')).toBeNull();
    expect(kycProblem('GSTIN', '27ABCDE1234F1X5')).toContain('15 characters');
    expect(kycProblem('PASSPORT', 'K1234567')).toBeNull();
    expect(kycProblem('IEC', 'ABCDE1234F')).toBeNull();
    expect(kycProblem('IEC', 'ABC')).toContain('10');
    expect(kycProblem('PAN', '')).toBeNull();
    expect(kycProblem('', 'X')).toBeNull();
  });
});
