import { GstType, PartnerRole } from './vendor-billing.model';
import { CollectionComponent, Leg } from './rate-card.model';

/** Partner statements, adjustment notes and disputes (backend StatementController / StatementQueryService). */
export type StatementStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'INVOICE_RECEIVED' | 'MATCHED' | 'PENDING_APPROVAL' | 'APPROVED'
  | 'PAID' | 'SETTLED' | 'CARRIED';
export type NoteType = 'CREDIT' | 'DEBIT';
export type NoteStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
export type DisputeStatus = 'OPEN' | 'RESOLVED';
export type DisputeOutcome = 'OURS_STANDS' | 'NOTE' | 'WITHDRAWN';
export type PaymentMode = 'NEFT' | 'RTGS' | 'IMPS' | 'UPI' | 'CHEQUE' | 'CASH';

export interface StatementRow {
  id: string; statementNo: string; partnerId: string; partnerName: string | null; period: string; status: StatementStatus;
  lineCount: number; taxable: number; forwardGst: number; rcmGst: number; invoiceValue: number; tdsAmount: number;
  broughtForward: number; net: number; dueDate: string | null; approvedAt: string | null;
}
export interface GstGroup { type: GstType; rate: number; taxable: number; gst: number; }
export interface StatementLine {
  id: string; leg: Leg; role: PartnerRole; source: string; unitRef: string; eventDate: string; laneLabel: string | null;
  basis: string | null; billedKg: number | null; boxes: number | null; cardVersion: number | null; gstType: GstType | null;
  gstRate: number | null; taxable: number; fixedLrs?: number | null; fixedDays?: number | null;
}
export interface NoteRow {
  id: string; noteNo: string; partnerId: string; partnerName: string | null; role: PartnerRole; type: NoteType; amount: number;
  gstType: GstType; gstRate: number; reason: string; lineRef: string | null; status: NoteStatus; createdAt: string;
  approvedAt: string | null; statementId: string | null; statementNo: string | null;
}
export interface DisputeRow {
  id: string; costLineId: string; lineRef: string | null; leg: Leg | null; lineAmount: number | null; reason: string;
  partnerAmount: number | null; status: DisputeStatus; outcome: DisputeOutcome | null; resolution: string | null; noteNo: string | null;
  createdAt: string; statementId: string | null; statementNo: string | null; partnerName: string | null;
  /** A photo or PDF the partner attached (portal), and whether the partner raised it themselves. */
  evidence?: boolean; byPartner?: boolean;
}
export interface InvoiceView { invoiceNo: string; invoiceDate: string; gstin: string | null; taxable: number; gst: number; matched: boolean; mismatch: string[];
  /** A copy of the invoice is on file; the partner sent it through the portal. */
  file?: boolean; byPartner?: boolean; }
export interface PaymentView {
  direction: 'PAID' | 'RECEIVED'; amount: number; paidOn: string; mode: PaymentMode; reference: string | null; bankLabel: string | null;
  remarks: string | null;
}
export interface StatementDetail {
  statement: StatementRow; partnerGstin: string | null; partnerPan: string | null; partnerHasBank: boolean; gst: GstGroup[];
  tdsSection: string | null; tdsRate: number | null; tdsBase: number; tdsWorking: string | null; collections: number;
  broughtFromNo: string | null; lines: StatementLine[]; notes: NoteRow[]; disputes: DisputeRow[]; invoice: InvoiceView | null;
  payment: PaymentView | null; approvalId: string | null; linesTaxable: number; notesTaxable: number;
  sharesTaxable: number; collected: number; shares: ShareRow[];
}
/** A to-pay or COD amount the partner collected on a line on the statement, with the card's share of it (earned, not deducted). */
export interface ShareRow {
  costLineId: string; shipmentRef: string; component: CollectionComponent; amount: number; sharePct: number; shareAmount: number;
  gstType: GstType; gstRate: number;
}
export interface Generated { period: string; created: number; existing: number; unpriced: number; statementIds: string[]; }
export interface ToPay {
  statementId: string; statementNo: string; partnerName: string | null; period: string; net: number; dueDate: string | null;
  hasBank: boolean; accountHolder: string | null; accountMasked: string | null; ifsc: string | null;
}
export interface TdsRow {
  statementNo: string; period: string; partnerName: string | null; pan: string | null; section: string | null; rate: number | null;
  base: number; tds: number; status: StatementStatus; paidOn: string | null;
}
export interface InvoiceCmd { invoiceNo: string; invoiceDate: string; gstin: string | null; taxable: number | null; gst: number | null; }
export interface PaymentCmd { amount: number | null; paidOn: string; mode: PaymentMode; reference: string | null; remarks: string | null; }
export interface NoteCmd { partnerId: string; role: PartnerRole | null; type: NoteType; amount: number | null; reason: string; costLineId: string | null; }
export interface ResolveCmd { outcome: DisputeOutcome; resolution: string; noteType: NoteType | null; noteAmount: number | null; }

export const STATEMENT_STATUS_LABEL: Record<StatementStatus, string> = {
  DRAFT: 'Draft', SENT: 'Sent to partner', ACCEPTED: 'Accepted', INVOICE_RECEIVED: 'Invoice not matching', MATCHED: 'Invoice matched',
  PENDING_APPROVAL: 'Waiting for approval', APPROVED: 'Approved', PAID: 'Paid', SETTLED: 'Settled', CARRIED: 'Carried forward'
};
export const STATEMENT_STATUSES = Object.keys(STATEMENT_STATUS_LABEL) as StatementStatus[];
export const NOTE_STATUS_LABEL: Record<NoteStatus, string> = { PENDING_APPROVAL: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected' };
export const NOTE_TYPE_LABEL: Record<NoteType, string> = { CREDIT: 'Credit note (pay more)', DEBIT: 'Debit note (pay less)' };
export const OUTCOME_LABEL: Record<DisputeOutcome, string> = {
  OURS_STANDS: 'Our amount stands', NOTE: 'Settled with a note', WITHDRAWN: 'Line withdrawn'
};
export const PAYMENT_MODES: PaymentMode[] = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'CASH'];

/** "2026-11" → "Nov 2026". */
export function periodLabel(p: string): string {
  const [y, m] = p.split('-').map(Number);
  if (!y || !m) return p;
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}

/** The month before a yyyy-mm-dd day, as yyyy-mm: the latest month that can be billed. */
export function lastMonth(day: string): string {
  const [y, m] = day.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** The financial year (April to March) a day falls in, named by its first year: 2027-02-10 → 2026. */
export function financialYear(day: string): number {
  const [y, m] = day.split('-').map(Number);
  return m >= 4 ? y : y - 1;
}

/** "Payable" for money we owe, "Receivable" when the partner owes us. */
export function netLabel(net: number): string { return net < 0 ? 'Receivable' : 'Payable'; }

/** What can be done to a statement in its state (the backend enforces the same rules). */
export interface StatementActions {
  send: boolean; dispute: boolean; accept: boolean; withdraw: boolean; invoice: boolean; submit: boolean; pay: boolean; receive: boolean;
  /** Why submit is not offered yet, when that is the next step. */
  submitBlocked: string | null;
}
export function actionsFor(s: StatementRow, invoiceMatched: boolean): StatementActions {
  const open = s.status === 'DRAFT' || s.status === 'SENT';
  const invoiceStage = s.status === 'ACCEPTED' || s.status === 'INVOICE_RECEIVED' || s.status === 'MATCHED';
  const needsInvoice = s.forwardGst > 0;
  const canSubmit = s.status === 'MATCHED' || (s.status === 'ACCEPTED' && !needsInvoice);
  return {
    send: s.status === 'DRAFT', dispute: open, accept: s.status === 'SENT', withdraw: open,
    invoice: invoiceStage && needsInvoice, submit: canSubmit,
    pay: s.status === 'APPROVED' && s.net > 0, receive: s.status === 'APPROVED' && s.net < 0,
    submitBlocked: invoiceStage && !canSubmit
      ? (invoiceMatched ? null : 'The partner charges GST, so record their GST invoice; it must match before approval.') : null
  };
}

/** The statement's lines grouped by leg, in the order the legs are worked. */
export function byLeg(lines: StatementLine[]): { leg: Leg; lines: StatementLine[]; taxable: number }[] {
  const order: Leg[] = ['FIRST_MILE', 'LINEHAUL', 'LAST_MILE', 'RTO', 'REVERSE_PICKUP'];
  return order.map((leg) => {
    const ls = lines.filter((l) => l.leg === leg);
    return { leg, lines: ls, taxable: Math.round(ls.reduce((s, l) => s + l.taxable, 0) * 100) / 100 };
  }).filter((g) => g.lines.length);
}

/** Reference is needed for every mode but cash; the backend checks the same. */
export function paymentProblem(p: PaymentCmd, expected: number, today: string): string | null {
  if (p.amount == null || Math.round(p.amount * 100) !== Math.round(expected * 100)) return `Enter the statement's amount exactly: ₹${expected.toFixed(2)}.`;
  if (!p.paidOn) return 'Enter the date.';
  if (p.paidOn > today) return 'The date cannot be in the future.';
  if (p.mode !== 'CASH' && !p.reference?.trim()) return p.mode === 'CHEQUE' ? 'Enter the cheque number.' : 'Enter the bank reference (UTR).';
  return null;
}
