import { IntlKycType } from './international.service';

/**
 * Format rules of an international booking (IS027). The server's IntlBookingRules keeps the same rules, so the form
 * and the API agree on what a valid booking is.
 */

/** An Indian mobile as its 10 digits (spaces, dashes, a +91 / 91 / 0 prefix allowed); null when it is not one. */
export function indianMobile(v: string): string | null {
  let d = (v ?? '').trim().replace(/[\s-]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** A 6-digit Indian pincode (not starting with 0). */
export const isPincode = (v: string) => /^[1-9]\d{5}$/.test((v ?? '').trim());

/** A zip / postal code: letters, digits, space and dash, 2 to 12 characters. */
export const isZip = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 -]{1,11}$/.test((v ?? '').trim());

export const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((v ?? '').trim());

/** An international phone (optional +, digits, spaces, dashes, brackets) with 7 to 15 digits in all. */
export function isIntlPhone(v: string): boolean {
  const t = (v ?? '').trim();
  if (!/^\+?[0-9][0-9 ()-]*$/.test(t)) return false;
  const digits = t.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15;
}

/** What is wrong with a KYC number for its type (spaces ignored, any case); null when it is fine or empty. */
export function kycProblem(type: IntlKycType | '' | null, number: string): string | null {
  const n = (number ?? '').replace(/\s/g, '').toUpperCase();
  if (!type || !n) return null;
  switch (type) {
    case 'AADHAAR': return /^\d{12}$/.test(n) ? null : 'The Aadhaar number has 12 digits.';
    case 'PAN': return /^[A-Z]{5}\d{4}[A-Z]$/.test(n) ? null : 'The PAN looks like ABCDE1234F.';
    case 'GSTIN': return /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(n) ? null : 'The GSTIN has 15 characters, like 27ABCDE1234F1Z5.';
    case 'PASSPORT': return /^[A-Z0-9]{6,9}$/.test(n) ? null : 'The passport number has 6 to 9 letters and digits.';
    case 'IEC': return /^[A-Z0-9]{10}$/.test(n) ? null : 'The IEC has 10 letters and digits.';
  }
}
