/** Maker-checker approvals. Mirrors ApprovalController. */
export type ApprovalSubjectType = 'PARTNER_BANK';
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

export const SUBJECT_LABELS: Record<ApprovalSubjectType, string> = { PARTNER_BANK: 'Partner bank account' };
export const STATUS_LABELS: Record<ApprovalStatus, string> = { PENDING: 'Waiting', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

/** "ACCOUNTS" → "Accounts", "COMPANY_ADMIN" → "Company Admin". */
export function roleLabel(code: string): string {
  return code.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
