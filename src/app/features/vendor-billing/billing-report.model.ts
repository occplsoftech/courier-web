/** Vendor Billing → Reports (backend BillingReportService). */
export type ReportKind = 'margins' | 'scorecard' | 'fixed';

export interface ShipmentMargin {
  shipmentId: string; shipmentNo: string; bookingDate: string; customer: string; lane: string; revenue: number;
  partnerCost: number; shareCost: number; fixedCost: number; cost: number; margin: number; marginPct: number | null;
}
export interface GroupMargin { key: string; shipments: number; revenue: number; cost: number; margin: number; marginPct: number | null; }
/** {@code shipments}: the lowest margins first (at most 200); {@code withoutCost}: no partner cost yet. */
export interface MarginReport {
  from: string; to: string; count: number; withoutCost: number; revenue: number; cost: number; margin: number;
  marginPct: number | null; shipments: ShipmentMargin[]; byLane: GroupMargin[]; byCustomer: GroupMargin[];
}
export interface Scorecard {
  partnerId: string; partner: string; lines: number; cost: number; delivered: number; avgTatDays: number | null; returned: number;
  rtoPct: number | null; linehaulLrs: number; damaged: number; disputes: number; disputesUpheld: number;
}
export interface FixedUse {
  costLineId: string; partner: string; covers: string; unitType: string; date: string; fixed: number; overCap: number;
  taxable: number; lrs: number; days: number | null; cap: number | null; perLr: number | null; capUsedPct: number | null;
}

/** The backend refuses a longer period. */
export const MAX_REPORT_DAYS = 92;

/** Last calendar month, as yyyy-mm-dd from and to, for a yyyy-mm-dd day. */
export function lastMonth(day: string): { from: string; to: string } {
  const [y, m] = day.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 2, 1));
  const last = new Date(Date.UTC(y, m - 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

/** Why the period cannot be reported on, or null. */
export function periodProblem(from: string, to: string): string | null {
  if (!from || !to) return 'Pick both dates.';
  if (from > to) return 'The start date is after the end date.';
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days > MAX_REPORT_DAYS) return `Pick at most ${MAX_REPORT_DAYS} days.`;
  return null;
}

/** Utilisation of a fixed deal in words: "34 of 50 LRs (68%)", or the LR count when the deal has no cap. */
export function capText(f: FixedUse): string {
  const lrs = `${f.lrs} LR${f.lrs === 1 ? '' : 's'}`;
  if (f.cap == null) return `${lrs} (no cap)`;
  return `${f.lrs} of ${f.cap} LRs${f.capUsedPct == null ? '' : ` (${f.capUsedPct}%)`}`;
}
