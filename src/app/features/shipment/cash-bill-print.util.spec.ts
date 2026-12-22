import { describe, expect, it } from 'vitest';
import { CashBill } from '@core/models/cash-bill.model';
import { renderCashBillHtml } from './cash-bill-print.util';

const bill = (over: Partial<CashBill> = {}): CashBill => ({
  id: 'b1', billNumber: 'CB/2026-27/0007', billDate: '2026-12-22', shipmentNumber: '708540', customerName: 'A <b>& Co',
  customerAddress: 'Pune', customerMobile: '9999999999', customerGstin: null, supplyStateCode: '27', supplyState: 'MAHARASHTRA',
  lines: [{ label: 'Freight', amount: 150 }, { label: 'Other charges', amount: 40 }], taxableAmount: 190, nonTaxableAmount: 0,
  gstPercent: 18, cgstAmount: 17.1, sgstAmount: 17.1, igstAmount: 0, roundOff: 0.8, totalAmount: 225, changed: null,
  issuer: { name: 'OCCPL', address: 'Model Colony', gstNumber: '27ABCDE1234F1Z5', panNumber: null, state: 'Maharashtra', stateCode: '27',
    phone: null, email: null, website: null, sacCode: '996812', serviceDescription: 'Courier and Logistics', stampDataUrl: null },
  ...over
});
const shipment = { bookingDate: '2026-12-14', fromCity: 'Pune', toCity: 'Nagar', receiverName: 'R', numberOfPackages: 1, chargeableWeight: 3 };
const html = (over: Partial<CashBill> = {}) => renderCashBillHtml(bill(over), shipment, null, false);

describe('cash bill print', () => {
  it('prints a tax invoice in two copies with CGST and SGST at half the rate', () => {
    const h = html();
    expect(h.match(/TAX INVOICE/g)).toHaveLength(2);
    expect(h).toContain('Original for Recipient');
    expect(h).toContain('Duplicate for Supplier');
    expect(h).toContain('CGST @ 9%');
    expect(h).toContain('SGST @ 9%');
    expect(h).not.toContain('IGST');
    expect(h).toContain('22-12-2026');
    expect(h).toContain('Two hundred and twenty five rupees only');
  });

  it('prints IGST for another state', () => {
    const h = html({ cgstAmount: 0, sgstAmount: 0, igstAmount: 34.2 });
    expect(h).toContain('IGST @ 18%');
    expect(h).not.toContain('CGST');
  });

  it('is a plain cash bill when no GST was charged', () => {
    const h = html({ cgstAmount: 0, sgstAmount: 0, gstPercent: 0, taxableAmount: 225, roundOff: 0 });
    expect(h).toContain('CASH BILL');
    expect(h).not.toContain('TAX INVOICE');
  });

  it('escapes what was typed and leaves the placeholder mobile out', () => {
    const h = html();
    expect(h).toContain('A &lt;b&gt;&amp; Co');
    expect(h).not.toContain('9999999999');
  });
});
