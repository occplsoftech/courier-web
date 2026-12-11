/** Maker-checker approvals. Mirrors ApprovalController. */
export type ApprovalSubjectType = 'PARTNER_BANK' | 'RATE_CARD';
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

export const SUBJECT_LABELS: Record<ApprovalSubjectType, string> = { PARTNER_BANK: 'Partner bank account', RATE_CARD: 'Rate card' };

/** Where to see what is being approved. A rate card opens for its approvers; a partner only for company admins. */
export function subjectLink(r: { subjectType: ApprovalSubjectType; subjectId: string }, admin: boolean): string[] | null {
  if (r.subjectType === 'RATE_CARD') return ['/vendor-billing/rate-cards', r.subjectId];
  return admin ? ['/vendor-billing/partners', r.subjectId] : null;
}
export const STATUS_LABELS: Record<ApprovalStatus, string> = { PENDING: 'Waiting', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

/** "ACCOUNTS" → "Accounts", "COMPANY_ADMIN" → "Company Admin". */
export function roleLabel(code: string): string {
  return code.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
