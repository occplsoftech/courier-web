/** Maker-checker approvals. Mirrors ApprovalController. */
export type ApprovalSubjectType = 'PARTNER_BANK' | 'RATE_CARD' | 'STATEMENT' | 'ADJUSTMENT_NOTE';
export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface ApprovalDecision {
  stepNo: number; role: string; deciderId: string; deciderName: string | null; decision: 'APPROVE' | 'REJECT';
  comment: string | null; decidedAt: string;
}

export interface ApprovalRequest {
  id: string; subjectType: ApprovalSubjectType; subjectId: string; summary: string; makerId: string; makerName: string | null;
  status: ApprovalStatus; currentStep: number; stepRoles: string[]; raisedAt: string; closedAt: string | null;
  decisions: ApprovalDecision[]; canDecide: boolean; cannotDecideReason: string | null; canCancel: boolean;
}

export interface ApprovalPolicy { subjectType: ApprovalSubjectType; stepRoles: string[]; adminMayDecideAnyStep: boolean; configured: boolean; }

export const SUBJECT_LABELS: Record<ApprovalSubjectType, string> = {
  PARTNER_BANK: 'Partner bank account', RATE_CARD: 'Rate card', STATEMENT: 'Partner statement', ADJUSTMENT_NOTE: 'Credit or debit note'
};

/** Where to see what is being approved. Cards, statements and notes open for their approvers; a partner only for company admins. */
export function subjectLink(r: { subjectType: ApprovalSubjectType; subjectId: string }, admin: boolean): string[] | null {
  switch (r.subjectType) {
    case 'RATE_CARD': return ['/vendor-billing/rate-cards', r.subjectId];
    case 'STATEMENT': return ['/vendor-billing/statements', r.subjectId];
    case 'ADJUSTMENT_NOTE': return ['/vendor-billing/notes', r.subjectId];
    default: return admin ? ['/vendor-billing/partners', r.subjectId] : null;
  }
}

/** The link text for {@link subjectLink}. */
export const OPEN_LABELS: Record<ApprovalSubjectType, string> = {
  PARTNER_BANK: 'Open the partner', RATE_CARD: 'Open the card', STATEMENT: 'Open the statement', ADJUSTMENT_NOTE: 'Open the note'
};
export const STATUS_LABELS: Record<ApprovalStatus, string> = { PENDING: 'Waiting', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

/** "ACCOUNTS" → "Accounts", "COMPANY_ADMIN" → "Company Admin". */
export function roleLabel(code: string): string {
  return code.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
