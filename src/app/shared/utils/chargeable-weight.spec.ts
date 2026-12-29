import { atLeastKg, chargeableKg, isDocumentLabel } from './chargeable-weight';

describe('chargeableKg', () => {
  it('rounds the higher weight of a parcel up to the next full kg', () => {
    expect(chargeableKg(false, 0.1, 0)).toBe(1);
    expect(chargeableKg(false, 2, 0)).toBe(2);
    expect(chargeableKg(false, 2.001, 0)).toBe(3);
    expect(chargeableKg(false, 2, 4.8)).toBe(5);
    expect(chargeableKg(false, 0.1 + 0.2 + 0.7, 0)).toBe(1);
    expect(chargeableKg(false, 0, 0)).toBe(0);
  });

  it('keeps a document in grams', () => {
    expect(chargeableKg(true, 0.1, 0)).toBe(0.1);
    expect(chargeableKg(true, 1.2, 0)).toBe(1.2);
  });

  it('tells the document package type by its label', () => {
    expect(isDocumentLabel('Document (DOCUMENT)')).toBe(true);
    expect(isDocumentLabel('Non Document (NON-DOC)')).toBe(false);
    expect(isDocumentLabel(undefined)).toBe(false);
  });
});

describe('atLeastKg', () => {
  it('raises a lighter parcel to the minimum, never a document nor a parcel not weighed yet', () => {
    expect(atLeastKg(false, 3, 10)).toBe(10);
    expect(atLeastKg(false, 12, 10)).toBe(12);
    expect(atLeastKg(false, 3, 7.5)).toBe(8);
    expect(atLeastKg(true, 0.25, 10)).toBe(0.25);
    expect(atLeastKg(false, 0, 10)).toBe(0);
    expect(atLeastKg(false, 3, null)).toBe(3);
  });
});
