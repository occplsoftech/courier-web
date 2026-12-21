import { CardSummary } from './rate-card.model';
import { BillingPartner } from './vendor-billing.model';
import { capabilityRows } from './billing-dashboard';

const partner = (id: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') => ({ id, name: id, status, roles: ['VENDOR'] }) as unknown as BillingPartner;
const card = (over: Partial<CardSummary>): CardSummary => ({
  id: 'c', partnerId: 'p1', partnerName: 'p1', partnerRole: 'VENDOR', cardVersion: 1, validFrom: '2026-01-01', validTo: null,
  status: 'APPROVED', source: 'MANUAL', billingUnit: 'SHIPMENT_LR', gstType: 'NONE', gstRate: 0, approvalId: null, updatedAt: null, ...over
});

describe('capabilityRows', () => {
  const on = '2026-12-21';
  it('marks the legs of a card in use and flags a partner with none', () => {
    const rows = capabilityRows([partner('p1'), partner('p2')], [card({ legs: ['LAST_MILE', 'RTO'] })], on);
    expect([...rows[0].legs]).toEqual(['LAST_MILE', 'RTO']);
    expect(rows[0].hasCard).toBe(true);
    expect(rows[1].hasCard).toBe(false);
  });
  it('ignores drafts, ended cards, cards not started yet and inactive partners', () => {
    const rows = capabilityRows([partner('p1'), partner('p3', 'INACTIVE')], [
      card({ id: 'd', status: 'DRAFT', legs: ['RTO'] }), card({ id: 'e', validTo: '2026-06-30', legs: ['LINEHAUL'] }),
      card({ id: 'f', validFrom: '2027-01-01', legs: ['FIRST_MILE'] })], on);
    expect(rows.length).toBe(1);
    expect(rows[0].hasCard).toBe(false);
    expect(rows[0].legs.size).toBe(0);
  });
  it('joins the legs of two cards of the same partner', () => {
    const rows = capabilityRows([partner('p1')], [card({ id: 'a', legs: ['LAST_MILE'] }), card({ id: 'b', partnerRole: 'CO_LOADER', legs: ['LINEHAUL'] })], on);
    expect(rows[0].legs.has('LAST_MILE') && rows[0].legs.has('LINEHAUL')).toBe(true);
  });
});
