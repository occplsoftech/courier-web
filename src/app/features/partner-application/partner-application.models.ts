/** Join with us — applications from the public website. See MEMORY/modules/partner-applications.md (courier-service). */
export type PartnerApplicationStatus = 'NEW' | 'CONTACTED' | 'SHORTLISTED' | 'KYC_SUBMITTED' | 'APPROVED' | 'ON_HOLD' | 'REJECTED';
export type FranchiseType = 'SUPER' | 'FRANCHISE' | 'BOOKING' | 'DELIVERY' | 'BOOKING_COUNTER';
export type PartnerService = 'DOCUMENT' | 'PARCEL' | 'REVERSE_PICKUP';
export type PartnerApplicationHistoryAction = 'SUBMITTED' | 'STATUS_CHANGED' | 'NOTE' | 'APPROVAL';
export type ApprovalStep = 'OPERATION' | 'TECH' | 'ADMIN_LEGAL';
export type ApprovalDecision = 'APPROVED' | 'REJECTED';

/** One of the three department approvals an application needs. {@code decision} is null while pending. */
export interface ApprovalStepView {
  step: ApprovalStep;
  label: string;
  decision: ApprovalDecision | null;
  remarks: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  /** The signed-in user may approve or reject this step now (their department, or a company admin). */
  canDecide: boolean;
}

export interface PartnerApplicationPincode {
  pincode: string;
  area?: string | null;
  taluka?: string | null;
  district?: string | null;
  state?: string | null;
  zone?: string | null;
  services: PartnerService[];
  /** Premium / Document only, "HH:mm:ss". */
  firstCutoff?: string | null;
  secondCutoff?: string | null;
}

export interface PartnerApplication {
  id: string;
  referenceNo: string;
  kind: 'FRANCHISE';
  status: PartnerApplicationStatus;
  franchiseType: FranchiseType | null;
  ownerName: string;
  firmName: string | null;
  mobile: string;
  whatsapp: string | null;
  email: string | null;
  officePincode: string | null;
  officeArea: string | null;
  officeCity: string | null;
  officeDistrict: string | null;
  officeState: string | null;
  officeTaluka?: string | null;
  officeZone?: string | null;
  officeAddress: string | null;
  businessExperience: string | null;
  logisticsExperience: boolean | null;
  monthlyTurnover: string | null;
  annualIncome?: string | null;
  gstNumber: string | null;
  udyamNumber: string | null;
  hasOffice?: boolean | null;
  officeAreaSqft?: number | null;
  hasVehicles?: boolean | null;
  twoWheelers?: number | null;
  threeWheelers?: number | null;
  fourWheelers?: number | null;
  staffCount?: number | null;
  /** Why they chose OCCPL and this franchise type. */
  reason?: string | null;
  /** Null when the applicant sent no SMS code (the website form no longer asks for one). */
  mobileVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Only on the single-application read. */
  pincodes: PartnerApplicationPincode[] | null;
}

export interface PartnerApplicationHistory {
  id: string;
  action: PartnerApplicationHistoryAction;
  fromStatus: PartnerApplicationStatus | null;
  toStatus: PartnerApplicationStatus | null;
  note: string | null;
  changedByUserId: string | null;
  /** Null for the applicant's own submission. */
  changedByName: string | null;
  createdAt: string;
}

export interface PartnerApplicationFilter {
  status?: PartnerApplicationStatus | null;
  franchiseType?: FranchiseType | null;
  q?: string | null;
  page?: number;
}

export const STATUSES: PartnerApplicationStatus[] = ['NEW', 'CONTACTED', 'SHORTLISTED', 'KYC_SUBMITTED', 'APPROVED', 'ON_HOLD', 'REJECTED'];

export const STATUS_LABELS: Record<PartnerApplicationStatus, string> = {
  NEW: 'New', CONTACTED: 'Contacted', SHORTLISTED: 'Shortlisted', KYC_SUBMITTED: 'KYC submitted',
  APPROVED: 'Approved', ON_HOLD: 'On hold', REJECTED: 'Rejected'
};

/** Super → Hub, Booking → CP, Delivery → PDP once approved. */
export const FRANCHISE_LABELS: Record<FranchiseType, string> = {
  SUPER: 'Super franchise (Hub)', FRANCHISE: 'Franchise (under a Super franchise)', BOOKING: 'Booking franchise (CP)',
  DELIVERY: 'Delivery franchise (PDP)', BOOKING_COUNTER: 'Booking counter'
};

export const FRANCHISE_TYPES: FranchiseType[] = ['SUPER', 'FRANCHISE', 'BOOKING', 'DELIVERY', 'BOOKING_COUNTER'];

/** "15:30:00" → "3:30 PM". */
export function cutoff(t: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  if (!m) return '—';
  const h = +m[1];
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

export const SERVICE_LABELS: Record<PartnerService, string> = {
  DOCUMENT: 'Premium / Document', PARCEL: 'Parcel', REVERSE_PICKUP: 'Reverse pickup'
};

/**
 * Statuses an application in {@code current} can be moved to by hand — mirrors PartnerApplicationStatus.canMoveTo.
 * APPROVED is never offered: it follows the three department approvals.
 */
export function nextStatuses(current: PartnerApplicationStatus): PartnerApplicationStatus[] {
  if (current === 'APPROVED') return [];
  return STATUSES.filter((s) => s !== 'NEW' && s !== 'APPROVED' && s !== current);
}

/** ON_HOLD and REJECTED need a reason. */
export const needsReason = (s: PartnerApplicationStatus): boolean => s === 'ON_HOLD' || s === 'REJECTED';

export function statusTone(s: PartnerApplicationStatus): 'ok' | 'info' | 'warn' | 'bad' | 'new' {
  switch (s) {
    case 'APPROVED': return 'ok';
    case 'REJECTED': return 'bad';
    case 'ON_HOLD': return 'warn';
    case 'NEW': return 'new';
    default: return 'info';
  }
}
