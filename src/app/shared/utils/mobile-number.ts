import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** Longest mobile number the admin forms accept: 10 digits, or 12 with the 91 country code. */
export const MOBILE_MAX_DIGITS = 12;
export const MOBILE_MIN_DIGITS = 10;
export const MOBILE_ERROR = `Enter ${MOBILE_MIN_DIGITS} to ${MOBILE_MAX_DIGITS} digits, numbers only.`;

const DIGITS = new RegExp(`^[0-9]{${MOBILE_MIN_DIGITS},${MOBILE_MAX_DIGITS}}$`);

/**
 * Mobile number on the admin forms (Users, Branches): empty, or 10–12 digits. The check runs
 * only once the field has been edited, so an existing record whose stored number is in an older,
 * looser format (e.g. "+91 98765 43210") can still be saved when the mobile is left alone.
 */
export const mobileNumberValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = (c.value ?? '').toString().trim();
  if (!v || c.pristine) return null;
  return DIGITS.test(v) ? null : { mobile: true };
};
