import { GstType, PartnerRole } from './vendor-billing.model';
import { Leg, RateBasis } from './rate-card.model';

export type CostLineStatus = 'PRICED' | 'PROVISIONAL' | 'UNPRICED' | 'REVERSED';
export type CostSource = 'MANIFEST_DISPATCH' | 'DELIVERY' | 'PICKUP' | 'RTO' | 'MONTHLY_FIXED';
/** CUSTOMER and GROUP: a month's fixed charge for one customer or for a group of customers. */
export type CostUnitType = 'MANIFEST' | 'SHIPMENT' | 'CUSTOMER' | 'GROUP';

/** One handover's cost for a partner (backend CostLineQueryService.LineView). */
export interface CostLineView {
  id: string; partnerId: string | null; partnerName: string | null; doneBy: string | null; role: PartnerRole; leg: Leg;
  source: CostSource; unitType: CostUnitType; unitRef: string; eventDate: string; status: CostLineStatus;
  reason: string | null; cardVersion: number | null; cardId: string | null; laneLabel: string | null; basis: RateBasis | null;
  billedKg: number | null; boxes: number | null; freight: number | null; addonsTotal: number | null; taxable: number | null;
  gstType: GstType | null; gstRate: number | null; gstAmount: number | null; payable: number | null;
  pdpAmount: number | null; pdpStatus: string | null; open: boolean; fixedLrs?: number | null; fixedDays?: number | null;
}
export interface StatusTotal { status: CostLineStatus; lines: number; taxable: number; gst: number; }
export interface CostLinePage {
  page: { content: CostLineView[]; page: number; size: number; totalElements: number; totalPages: number; first: boolean; last: boolean; hasNext: boolean };
  totals: StatusTotal[];
}
export interface CostBox { label: string; shipmentNumber: string; billedKg: number | null; amount: number | null; live: boolean; }
export interface CostLineDetail { line: CostLineView; working: string[]; addonsJson: string | null; boxes: CostBox[]; }
export interface AddonAmount { code: string; amount: number; working: string; }
export interface PriceResult { priced: number; unpriced: number; }
export interface Backfill { priced: number; unpriced: number; handovers: number; }

/** What "Refresh rates" did (backend RateRefreshService.Result). */
export interface RefreshResult {
  handovers: number; changed: number; locked: number; unpriced: number; newlyPriced: number;
  before: number; after: number; statements: string[];
}

/** One-line summary of a refresh for the toast. */
export function refreshSummary(r: RefreshResult): string {
  const money = (n: number) => '₹' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (r.handovers === 0 && r.newlyPriced === 0) {
    return r.locked > 0 ? `Nothing could change: ${r.locked} handover(s) are on accepted statements or disputed.` : 'Nothing to refresh in this period.';
  }
  const parts = [`${r.handovers} handover(s) priced again, ${r.changed} changed (${money(r.before)} → ${money(r.after)})`];
  if (r.newlyPriced) parts.push(`${r.newlyPriced} new line(s) for work that had none`);
  if (r.statements.length) parts.push(`statement(s) updated: ${r.statements.join(', ')}`);
  if (r.unpriced) parts.push(`${r.unpriced} still unpriced`);
  if (r.locked) parts.push(`${r.locked} left as they are (accepted statement, dispute or note)`);
  return parts.join('; ') + '.';
}

export interface CostFilter {
  partnerId: string; leg: Leg | ''; status: CostLineStatus | ''; from: string; to: string; q: string; page: number;
}

export const SOURCE_LABEL: Record<CostSource, string> = {
  MANIFEST_DISPATCH: 'Manifest dispatched', DELIVERY: 'Delivered', PICKUP: 'Picked up', RTO: 'Returned to sender',
  MONTHLY_FIXED: 'Monthly fixed'
};

/** A month's fixed charge in words ("14 LRs · 30 days"); null for any other line. */
export function fixedText(l: { fixedLrs?: number | null; fixedDays?: number | null }): string | null {
  if (l.fixedLrs == null && l.fixedDays == null) return null;
  const lrs = l.fixedLrs ?? 0;
  const parts = [`${lrs} LR${lrs === 1 ? '' : 's'}`];
  if (l.fixedDays != null) parts.push(`${l.fixedDays} day${l.fixedDays === 1 ? '' : 's'}`);
  return parts.join(' · ');
}
/** PROVISIONAL: a return priced while the parcel is on its way back; billed once the booking branch scans it in. */
export const COST_STATUS_LABEL: Record<CostLineStatus, string> = {
  PRICED: 'Priced', PROVISIONAL: 'On its way back', UNPRICED: 'Unpriced', REVERSED: 'Reversed'
};

/** Query parameters for the API: empty filters left out. */
export function toQuery(f: CostFilter, size = 25): Record<string, string | number> {
  const q: Record<string, string | number> = { page: f.page, size };
  if (f.partnerId) q['partnerId'] = f.partnerId;
  if (f.leg) q['leg'] = f.leg;
  if (f.status) q['status'] = f.status;
  if (f.from) q['from'] = f.from;
  if (f.to) q['to'] = f.to;
  if (f.q.trim()) q['q'] = f.q.trim();
  return q;
}

/** The line's add-ons, read from the stored JSON; an unreadable value gives none. */
export function addonsOf(json: string | null): AddonAmount[] {
  if (!json) return [];
  try { const a = JSON.parse(json); return Array.isArray(a) ? a : []; } catch { return []; }
}

/** Cost line minus the PDP earning for the same work (parallel run); null when either is missing. */
export function pdpDifference(l: CostLineView): number | null {
  if (l.taxable == null || l.pdpAmount == null) return null;
  return Math.round((l.taxable - l.pdpAmount) * 100) / 100;
}

export function firstOfMonth(today: string): string { return today.slice(0, 8) + '01'; }

/** The day {@code n} days before a yyyy-mm-dd day (calendar arithmetic, no time zone). */
export function daysBefore(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - n));
  return t.toISOString().slice(0, 10);
}

/** Priced work split the way partners are paid: line-haul on manifests (co-loaders) and everything else (vendor side). Before GST. */
export interface CostSplit { vendorSide: number; coLoader: number; vendorLines: number; coLoaderLines: number; waiting: number; }

/**
 * Splits a period's totals into vendor-side and line-haul work, from the totals of every leg and those of the line-haul leg.
 * "Waiting" is work that has no final price yet: unpriced, or a return still on its way back.
 */
export function costSplit(all: StatusTotal[], linehaul: StatusTotal[]): CostSplit {
  const of = (t: StatusTotal[], s: CostLineStatus) => t.find((x) => x.status === s) ?? { lines: 0, taxable: 0 };
  const every = of(all, 'PRICED');
  const haul = of(linehaul, 'PRICED');
  return {
    vendorSide: Math.round((every.taxable - haul.taxable) * 100) / 100, coLoader: haul.taxable,
    vendorLines: every.lines - haul.lines, coLoaderLines: haul.lines,
    waiting: of(all, 'UNPRICED').lines + of(all, 'PROVISIONAL').lines
  };
}

/** First and last day of a yyyy-mm month; every day on record when no month is chosen. */
export function monthRange(period: string, today: string): { from: string; to: string } {
  if (!period) return { from: '2000-01-01', to: today };
  const [y, m] = period.split('-').map(Number);
  return { from: `${period}-01`, to: `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` };
}
