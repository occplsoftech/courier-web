import { Manifest, Shipment } from '@core/models/shipment.model';
import { allocationRows, statusText } from './billing-allocation';
import { approvalLabel, payableRows } from './billing-payments';
import { StatementRow } from './statement.model';
import { BillingPartner } from './vendor-billing.model';

const st = (over: Partial<StatementRow>): StatementRow => ({
  id: 's', statementNo: 'ST-1', partnerId: 'p1', partnerName: 'SwiftMove', period: '2026-11', status: 'APPROVED', lineCount: 1, taxable: 3000,
  forwardGst: 0, rcmGst: 0, invoiceValue: 3000, tdsAmount: 60, broughtForward: 0, net: 2940, dueDate: null, approvedAt: null, ...over
});
const partner = (over: Record<string, unknown>) => ({ id: 'p1', name: 'SwiftMove', vendorBranchId: 'vb1', activeBank: null, ...over }) as unknown as BillingPartner;

describe('Payments register', () => {
  it('labels the approval step', () => {
    expect(approvalLabel('APPROVED')).toBe('Approved');
    expect(approvalLabel('PAID')).toBe('Approved');
    expect(approvalLabel('PENDING_APPROVAL')).toBe('Pending');
    expect(approvalLabel('SENT')).toBe('Not submitted');
  });
  it('lists only statements that owe money, with bank, paid, balance and UTR', () => {
    const rows = payableRows([
      st({ id: 'a' }), st({ id: 'b', status: 'PAID', net: 500, partnerId: 'p2' }), st({ id: 'c', status: 'DRAFT' }),
      st({ id: 'd', net: -100 }), st({ id: 'e', status: 'SETTLED' })],
      [partner({ activeBank: {} }), partner({ id: 'p2' })], { b: 'UTR9' });
    expect(rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(rows[0]).toMatchObject({ bank: 'Verified', paid: 0, balance: 2940, utr: null });
    expect(rows[1]).toMatchObject({ bank: 'Pending', paid: 500, balance: 0, utr: 'UTR9' });
  });
});

describe('Allocation register', () => {
  const m = (over: Record<string, unknown>) => ({ id: 'm1', manifestNumber: 'MF-001', coLoaderId: 'c1', vendorBranchId: null, ...over }) as unknown as Manifest;
  const sh = { shipmentNumber: 'LR-1', senderName: 'HDFC', toCity: 'Mumbai', numberOfPackages: 2, chargeableWeight: 18, status: 'IN_TRANSIT' } as unknown as Shipment;
  it('writes a status in words', () => { expect(statusText('IN_TRANSIT')).toBe('In transit'); });
  it('shows the destination city without its area', () => {
    const rows = allocationRows([{ manifest: m({}), shipments: [{ ...sh, toCity: 'Hatte Galli, Latur' }] }], [], []);
    expect(rows[0].destination).toBe('Latur');
  });
  it('names the co-loader and the vendor of each LR, and skips manifests with neither', () => {
    const rows = allocationRows([
      { manifest: m({}), shipments: [sh] }, { manifest: m({ id: 'm2', manifestNumber: 'MF-002', coLoaderId: null, vendorBranchId: 'vb1' }), shipments: [sh] },
      { manifest: m({ id: 'm3', coLoaderId: null }), shipments: [sh] }],
      [partner({})], [{ id: 'c1', name: 'WestLine Cargo' }]);
    expect(rows.length).toBe(2);
    expect(rows[0]).toMatchObject({ lr: 'LR-1', manifest: 'MF-001', coLoader: 'WestLine Cargo', deliveryPartner: '—' });
    expect(rows[1]).toMatchObject({ manifest: 'MF-002', coLoader: '—', deliveryPartner: 'SwiftMove', deliveryService: 'Forward Delivery' });
  });
});
