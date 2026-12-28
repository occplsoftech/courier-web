/** Join with us — applications from the public website. See MEMORY/modules/partner-applications.md (courier-service). */
export type PartnerApplicationStatus = 'NEW' | 'CONTACTED' | 'SHORTLISTED' | 'KYC_SUBMITTED' | 'APPROVED' | 'ON_HOLD' | 'REJECTED';
/** What they applied to be. Only a franchise has departments to approve it, onboarding steps, a tier and a branch. */
export type PartnerApplicationKind = 'FRANCHISE' | 'RIDER' | 'BUSINESS_CLIENT';
export const KINDS: PartnerApplicationKind[] = ['FRANCHISE', 'RIDER', 'BUSINESS_CLIENT'];
export const KIND_LABELS: Record<PartnerApplicationKind, string> = { FRANCHISE: 'Franchise', RIDER: 'Delivery partner', BUSINESS_CLIENT: 'Business client' };
export const KIND_TABS: Record<PartnerApplicationKind, string> = { FRANCHISE: 'Franchise', RIDER: 'Delivery partners', BUSINESS_CLIENT: 'Business clients' };

export type RiderVehicle = 'BICYCLE' | 'MOTORCYCLE' | 'ELECTRIC' | 'THREE_WHEELER' | 'VAN' | 'NONE';
export const VEHICLE_LABELS: Record<RiderVehicle, string> = {
  BICYCLE: 'Bicycle', MOTORCYCLE: 'Motorcycle / scooter', ELECTRIC: 'Electric two-wheeler', THREE_WHEELER: 'Three-wheeler',
  VAN: 'Van / mini truck', NONE: 'No vehicle'
};
export type WorkType = 'FULL_TIME' | 'PART_TIME';
export const WORK_LABELS: Record<WorkType, string> = { FULL_TIME: 'Full time', PART_TIME: 'Part time' };
export type ClientServiceNeed = 'DOMESTIC_PARCEL' | 'DOCUMENT' | 'COD' | 'REVERSE_PICKUP' | 'HEAVY_CARGO' | 'INTERNATIONAL';
export const CLIENT_SERVICE_LABELS: Record<ClientServiceNeed, string> = {
  DOMESTIC_PARCEL: 'Parcels within India', DOCUMENT: 'Documents', COD: 'Cash on delivery', REVERSE_PICKUP: 'Reverse pickup',
  HEAVY_CARGO: 'Heavy cargo', INTERNATIONAL: 'International'
};

export type FranchiseType = 'SUPER' | 'FRANCHISE' | 'BOOKING' | 'DELIVERY' | 'BOOKING_COUNTER';
export type PartnerService = 'DOCUMENT' | 'PARCEL' | 'REVERSE_PICKUP';
export type PartnerApplicationHistoryAction = 'SUBMITTED' | 'STATUS_CHANGED' | 'NOTE' | 'APPROVAL' | 'DETAILS_CHANGED' | 'BRANCH_CREATED' | 'ONBOARDING' | 'AREAS_CHANGED';
/** SELF: the company's own franchise. OTHER: an outside owner's. */
export type FranchiseOwnership = 'SELF' | 'OTHER';
export type LocationTier = 'TIER_1' | 'TIER_2' | 'TIER_3';
/** In the order they are decided: Accounts (ADMIN_LEGAL), IT & Tech, Operation. */
export type ApprovalStep = 'ADMIN_LEGAL' | 'TECH' | 'OPERATION';
export type ApprovalDecision = 'APPROVED' | 'REJECTED';

export type AreaType = 'AIRPORT' | 'METRO' | 'INDUSTRIAL';
export const AREA_TYPE_LABELS: Record<AreaType, string> = { AIRPORT: 'Airport area', METRO: 'Metro city', INDUSTRIAL: 'Industrial belt' };

/** In the order staff work through them; the approvals and the branch come between terms and KYC. */
export type OnboardingStep = 'SCREENING' | 'INTERVIEW' | 'COMMERCIAL_TERMS' | 'KYC_SITE_CHECK' | 'AGREEMENT' | 'TRAINING' | 'RATE_CARD' | 'GO_LIVE';

export interface OnboardingStepView {
  step: OnboardingStep;
  label: string;
  /** READY: can be worked on now. WAITING: see waitingFor. */
  state: 'DONE' | 'READY' | 'WAITING';
  waitingFor?: string | null;
  items: { code: string; label: string; checked: boolean }[];
  scheduledAt?: string | null;
  note?: string | null;
  completedAt?: string | null;
  completedByName?: string | null;
  canReopen: boolean;
}

export interface Onboarding {
  steps: OnboardingStepView[];
  marginPercent?: number | null;
  depositAmount?: number | null;
  agreementSignedOn?: string | null;
  agreementValidTill?: string | null;
  /** The branch's own KYC; missing until its login first opens it. */
  kycStatus?: 'PENDING' | 'UNDER_REVIEW' | 'COMPLETE' | null;
  /** The departments cannot approve until the commercial terms are finished. */
  termsPending: boolean;
}

export interface SaveOnboardingStep {
  checkedItems: string[];
  scheduledAt: string | null;
  note: string | null;
  marginPercent: number | null;
  depositAmount: number | null;
  agreementSignedOn: string | null;
  agreementValidTill: string | null;
  /** Also finish the step. */
  complete: boolean;
}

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
  /** "HH:mm:ss". Older applications gave them for Premium / Document only. */
  firstCutoff?: string | null;
  secondCutoff?: string | null;
}

export interface PartnerApplication {
  id: string;
  referenceNo: string;
  kind: PartnerApplicationKind;
  status: PartnerApplicationStatus;
  franchiseType: FranchiseType | null;
  ownership: FranchiseOwnership;
  locationTier: LocationTier | null;
  /** The branch made from this application; code and name only on the single-application read. */
  branchId: string | null;
  branchCode?: string | null;
  branchName?: string | null;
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
  /** Asked on the website form since the franchise plan; missing on older applications. */
  areaType?: AreaType | null;
  /** The tier the applicant's area type points to; staff choose the tier. */
  suggestedTier?: LocationTier | null;
  industryServed?: string | null;
  nearestAirport?: string | null;
  airportDistanceKm?: number | null;
  existingTieUps?: string | null;
  shipmentsPerDay?: number | null;
  keyShippers?: string | null;
  /** Always a Google Maps link: the server refuses anything else. */
  mapLink?: string | null;
  leadSource?: string | null;
  /** Delivery partner only. */
  vehicleType?: RiderVehicle | null;
  hasDrivingLicence?: boolean | null;
  hasSmartphone?: boolean | null;
  workType?: WorkType | null;
  canStart?: string | null;
  /** Business client only: ownerName is the contact person, firmName the company, office* the pickup address. */
  designation?: string | null;
  goodsType?: string | null;
  usualWeight?: string | null;
  clientServices?: ClientServiceNeed[] | null;
  shipsTo?: string | null;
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
  kind?: PartnerApplicationKind | null;
  status?: PartnerApplicationStatus | null;
  franchiseType?: FranchiseType | null;
  ownership?: FranchiseOwnership | null;
  locationTier?: LocationTier | null;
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

/** The three types a franchise branch can be created as. The other two are only on older applications and the website form. */
export const OFFERED_TYPES: FranchiseType[] = ['SUPER', 'BOOKING', 'DELIVERY'];

export const OWNERSHIP_LABELS: Record<FranchiseOwnership, string> = { SELF: 'Self', OTHER: 'Other' };

export const TIERS: LocationTier[] = ['TIER_1', 'TIER_2', 'TIER_3'];
export const TIER_LABELS: Record<LocationTier, string> = {
  TIER_1: 'Tier 1 - Airport', TIER_2: 'Tier 2 - Metro', TIER_3: 'Tier 3 - Industrial belt'
};

/** "15:30:00" → "3:30 PM". */
export function cutoff(t: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  if (!m) return '—';
  const h = +m[1];
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

export const SERVICE_LABELS: Record<PartnerService, string> = {
  DOCUMENT: 'Premium / Document', PARCEL: 'Non-document', REVERSE_PICKUP: 'Reverse pickup'
};

/**
 * Statuses an application in {@code current} can be moved to by hand — mirrors PartnerApplicationStatus.canMoveTo.
 * APPROVED is not offered for a franchise: it follows the three department approvals.
 */
export function nextStatuses(current: PartnerApplicationStatus, kind: PartnerApplicationKind = 'FRANCHISE'): PartnerApplicationStatus[] {
  if (current === 'APPROVED') return [];
  return STATUSES.filter((s) => s !== 'NEW' && s !== current && (s !== 'APPROVED' || kind !== 'FRANCHISE'));
}

/** "Sunil Ramesh More" → the name fields of a Create form. */
export function splitName(full: string): { firstName: string; middleName: string; lastName: string } {
  const p = full.trim().split(/\s+/);
  return { firstName: p[0] ?? '', middleName: p.slice(1, -1).join(' '), lastName: p.length > 1 ? p[p.length - 1] : '' };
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

/** What New User starts with, from an approved delivery partner's application. */
export function userPrefill(a: PartnerApplication): Record<string, unknown> {
  return { ...splitName(a.ownerName), mobile: a.mobile, email: a.email ?? '', remarks: `From application ${a.referenceNo}` };
}

/** What New Customer starts with, from an approved business client's application. */
export function customerPrefill(a: PartnerApplication): Record<string, unknown> {
  const address = a.officeAddress ?? '';
  return {
    ...splitName(a.ownerName), companyName: a.firmName ?? '', mobile: a.mobile, email: a.email ?? '', contactPerson: a.ownerName,
    gstNumber: a.gstNumber ?? '', billingAddressLine1: address.slice(0, 255), billingAddressLine2: address.slice(255),
    billingCity: (a.officeCity ?? '').slice(0, 100), billingState: (a.officeState ?? '').slice(0, 100), billingPincode: a.officePincode ?? ''
  };
}

// ------------------------------------------------------------------ approved application → branch

export const SERVICES: PartnerService[] = ['DOCUMENT', 'PARCEL', 'REVERSE_PICKUP'];

/** A PIN code of the master, with the branch it is mapped to today (null when none). */
export interface Place {
  pincode: string;
  area: string | null;
  taluka: string | null;
  district: string | null;
  state: string | null;
  serviceable: boolean;
  holderBranchId: string | null;
  holderBranchName: string | null;
}

export interface ServiceCutoffs {
  service: PartnerService;
  /** "HH:mm" (the server answers "HH:mm:ss"). */
  firstCutoff: string | null;
  secondCutoff: string | null;
}

export interface BranchSetup {
  branchType: 'HUB' | 'CP' | 'PICKUP_DELIVERY_PARTNER';
  branchName: string;
  loginEmail: string | null;
  loginEmailTaken: boolean;
  gstNumber: string | null;
  /** `place` is null when the PIN code is not in the master. */
  pincodes: { pincode: string; place: Place | null; services: ServiceCutoffs[] }[];
}

export interface CreateFranchiseBranch {
  branchCode: string;
  branchName: string;
  loginEmail: string | null;
  gstNumber: string | null;
  hubId: string | null;
  pincodes: { pincode: string; services: ServiceCutoffs[] }[];
}

export interface FranchiseBranch {
  branchId: string;
  branchCode: string;
  branchName: string;
  loginEmail: string;
  temporaryPassword: string | null;
  deliveryPincodes: string[];
  movedFromHub: string[];
  keptByOther: string[];
}

export interface CutoffCell { on: boolean; first: string; second: string }

export interface SetupRow { pincode: string; place: Place | null; cells: Record<PartnerService, CutoffCell> }

export function setupRow(pincode: string, place: Place | null, services: ServiceCutoffs[] = []): SetupRow {
  const cell = (s: PartnerService): CutoffCell => {
    const x = services.find((v) => v.service === s);
    return { on: !!x, first: x?.firstCutoff?.slice(0, 5) ?? '', second: x?.secondCutoff?.slice(0, 5) ?? '' };
  };
  return { pincode, place, cells: { DOCUMENT: cell('DOCUMENT'), PARCEL: cell('PARCEL'), REVERSE_PICKUP: cell('REVERSE_PICKUP') } };
}

/** What will happen to a PIN code when the branch is saved; `bad` stops the save. Mirrors FranchiseBranchService. */
export function pincodeOutcome(type: FranchiseType | null, place: Place | null, hubId: string | null): { text: string; tone: 'ok' | 'info' | 'bad' } {
  if (!place) return { text: 'Not in the PIN code master', tone: 'bad' };
  const holder = place.holderBranchName;
  if (type === 'BOOKING') {
    return { text: holder ? `Delivery stays with ${holder}` : 'Booking only. No delivery branch yet', tone: 'info' };
  }
  if (!place.holderBranchId) return { text: 'Free', tone: 'ok' };
  if (type === 'SUPER') return { text: `Delivery stays with ${holder}`, tone: 'info' };
  if (hubId && place.holderBranchId === hubId) return { text: `Moves here from ${holder}`, tone: 'info' };
  return { text: `Already with ${holder}`, tone: 'bad' };
}

/** The first thing wrong with a row, or null. */
export function rowProblem(row: SetupRow): string | null {
  const on = SERVICES.filter((s) => row.cells[s].on);
  if (!on.length) return 'Choose at least one service';
  for (const s of on) {
    const c = row.cells[s];
    if (!c.first || !c.second) return `${SERVICE_LABELS[s]}: enter both cut-off times`;
    if (c.second <= c.first) return `${SERVICE_LABELS[s]}: the 2nd cut-off must be later than the 1st`;
  }
  return null;
}

// ------------------------------------------------------------------ a franchise's own PIN codes

export interface FranchiseAreas {
  branchId: string;
  branchCode: string;
  branchName: string;
  franchiseType: FranchiseType;
  /** The franchise's hub, sent to the office only: a PIN code can move over from it. */
  hubId?: string | null;
  /** Opened by a company admin, who alone may remove PIN codes. */
  office: boolean;
  /** No `services`: given to the branch by the office, still to be filled in. */
  pincodes: { pincode: string; place?: Place | null; services: ServiceCutoffs[] }[];
}

export interface PincodeServices { pincode: string; services: ServiceCutoffs[] }

export interface SaveFranchiseAreas { added: PincodeServices[]; changed: PincodeServices[]; removed: string[] }

/** What the row sends: the ticked services with their times. */
export function rowServices(row: SetupRow): PincodeServices {
  return {
    pincode: row.pincode,
    services: SERVICES.filter((s) => row.cells[s].on).map((s) => ({ service: s, firstCutoff: row.cells[s].first, secondCutoff: row.cells[s].second }))
  };
}

/** Who delivers at a PIN code the franchise already has. */
export function deliveredBy(type: FranchiseType | null, place: Place | null | undefined, branchId: string): { text: string; tone: 'ok' | 'info' | 'bad' } {
  if (!place) return { text: 'Not in the PIN code master', tone: 'bad' };
  if (place.holderBranchId === branchId) return { text: 'Delivered by this branch', tone: 'ok' };
  if (place.holderBranchId) return { text: `Delivered by ${place.holderBranchName}`, tone: 'info' };
  return { text: 'No delivery branch yet', tone: type === 'DELIVERY' ? 'bad' : 'info' };
}
