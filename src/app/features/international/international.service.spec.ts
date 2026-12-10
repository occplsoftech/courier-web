import { describe, expect, it } from 'vitest';
import { chargeTotals, lineWeights } from './international.service';

describe('international booking sums', () => {
  it('works out actual and chargeable weight: the larger of actual, volumetric (÷5000) and typed', () => {
    expect(lineWeights({ boxes: 2, weightPerBox: 3.5 })).toEqual({ actual: 7, chargeable: 7 });
    expect(lineWeights({ boxes: 1, weightPerBox: 1, lengthCm: 40, widthCm: 30, heightCm: 20 })).toEqual({ actual: 1, chargeable: 4.8 });
    expect(lineWeights({ boxes: 1, weightPerBox: 0.3, chargeableWeight: 0.5 })).toEqual({ actual: 0.3, chargeable: 0.5 });
    // only two sizes: no volumetric weight
    expect(lineWeights({ boxes: 1, weightPerBox: 1, lengthCm: 40, widthCm: 30 })).toEqual({ actual: 1, chargeable: 1 });
  });

  it('adds the charges, the courier fuel % and the typed GST as the server does', () => {
    expect(chargeTotals({ freight: 1000, other: 200, cgst: 126.66, sgst: 126.66 }, 18.5))
      .toEqual({ total: 1200, fuel: 222, subTotal: 1422, gst: 253.32, grandTotal: 1675.32 });
    expect(chargeTotals({ freight: 900, igst: 162 }, 0)).toEqual({ total: 900, fuel: 0, subTotal: 900, gst: 162, grandTotal: 1062 });
  });
});
