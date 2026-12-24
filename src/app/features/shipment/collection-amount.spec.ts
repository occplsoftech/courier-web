import { describe, expect, it } from 'vitest';
import { collectionAmountError } from './collection-amount';

describe('collectionAmountError', () => {
  const contacts = [null, '+91 98765 43210'];

  it('accepts nothing, and anything up to ₹2,00,000', () => {
    for (const ok of [null, '', 0, '98765', 200000]) expect(collectionAmountError(ok, contacts)).toBeNull();
  });

  it('refuses more than ₹2,00,000', () => {
    expect(collectionAmountError('200001', contacts)).toContain('₹2,00,000');
  });

  it('names a mobile number typed in the box, cut to nine digits or whole', () => {
    expect(collectionAmountError('987654321', contacts)).toContain('mobile number');
    expect(collectionAmountError(9876543210, contacts)).toContain('mobile number');
  });

  it('leaves the amount already saved alone on an edit', () => {
    expect(collectionAmountError('300000', contacts, 300000)).toBeNull();
    expect(collectionAmountError('300001', contacts, 300000)).not.toBeNull();
  });
});
