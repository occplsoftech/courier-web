/** Join with us — applications from the public website. See MEMORY/modules/partner-applications.md (courier-service). */
export type PartnerApplicationStatus = 'NEW' | 'CONTACTED' | 'SHORTLISTED' | 'KYC_SUBMITTED' | 'APPROVED' | 'ON_HOLD' | 'REJECTED';
export type FranchiseType = 'SUPER' | 'BOOKING' | 'DELIVERY';
export type PartnerService = 'DOCUMENT' | 'PARCEL' | 'REVERSE_PICKUP';
export type PartnerApplicationHistoryAction = 'SUBMITTED' | 'STATUS_CHANGED' | 'NOTE';

export interface PartnerApplicationPincode {
  pincode: string;
  area: string | null;
  district: string | null;
  state: string | null;
  services: PartnerService[];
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
  officeAddress: string | null;
  businessExperience: string | null;
  logisticsExperience: boolean | null;
  monthlyTurnover: string | null;
  gstNumber: string | null;
  udyamNumber: string | null;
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
  SUPER: 'Super franchise (Hub)', BOOKING: 'Booking franchise (CP)', DELIVERY: 'Delivery franchise (PDP)'
};

export const SERVICE_LABELS: Record<PartnerService, string> = {
  DOCUMENT: 'Document', PARCEL: 'Parcel', REVERSE_PICKUP: 'Reverse pickup'
};

/** Statuses an application in {@code current} can move to — mirrors PartnerApplicationStatus.canMoveTo. */
export function nextStatuses(current: PartnerApplicationStatus): PartnerApplicationStatus[] {
  if (current === 'APPROVED') return [];
  return STATUSES.filter((s) => s !== 'NEW' && s !== current);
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
