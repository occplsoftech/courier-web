/** Vendor and co-loader billing (phase 1): the partner payee master. Mirrors BillingPartnerController. */
export type PartnerStatus = 'ACTIVE' | 'INACTIVE';
export type PartnerRole = 'VENDOR' | 'CO_LOADER';
export type GstType = 'NONE' | 'RCM' | 'FORWARD';
export type Constitution = 'INDIVIDUAL' | 'HUF' | 'FIRM' | 'COMPANY' | 'OTHER';
export type BankStatus = 'PENDING' | 'ACTIVE' | 'REJECTED' | 'REPLACED';

export interface PartnerBank {
  id: string; accountHolder: string; accountNumber: string; ifsc: string; bankName: string | null; status: BankStatus;
}

export interface BillingPartner {
  id: string; name: string; status: PartnerStatus; roles: PartnerRole[];
  vendorBranchId: string | null; vendorBranchCode: string | null; vendorBranchName: string | null;
  coLoaderId: string | null; coLoaderName: string | null;
  contactPerson: string | null; mobile: string | null; email: string | null; city: string | null;
  pickupFromOffice: boolean; creditDays: number; notes: string | null;
  gstin: string | null; vendorGstType: GstType; vendorGstRate: number | null;
  coLoaderGstType: GstType; coLoaderGstRate: number | null;
  pan: string | null; constitution: Constitution | null;
  tdsSection: string | null; tdsRate: number | null; effectiveTdsRate: number;
  tdsSingleThreshold: number; tdsAnnualThreshold: number; tdsExempt: boolean; tdsExemptReason: string | null;
  carryNegativeBalance: boolean; bankReviewRequired: boolean;
  activeBank: PartnerBank | null; pendingBank: PartnerBank | null;
}

/** What the form sends (POST / PUT). */
export interface PartnerRequest {
  name: string; vendorBranchId: string | null; coLoaderId: string | null;
  contactPerson: string | null; mobile: string | null; email: string | null; city: string | null;
  pickupFromOffice: boolean; creditDays: number | null; notes: string | null;
  gstin: string | null; vendorGstType: GstType | null; vendorGstRate: number | null;
  coLoaderGstType: GstType | null; coLoaderGstRate: number | null;
  pan: string | null; constitution: Constitution | null;
  tdsSection: string | null; tdsRate: number | null; tdsSingleThreshold: number | null; tdsAnnualThreshold: number | null;
  tdsExempt: boolean; tdsExemptReason: string | null; carryNegativeBalance: boolean;
}

export interface BankRequest { accountHolder: string; accountNumber: string; ifsc: string; bankName: string | null; }

/** A PDP branch or co-loader that can be linked, with the partner it already belongs to. */
export interface LinkOption { id: string; code: string | null; name: string; active: boolean; partnerId: string | null; partnerName: string | null; }
export interface LinkOptions { vendorBranches: LinkOption[]; coLoaders: LinkOption[]; }

export type ImportAction = 'CREATE' | 'UPDATE' | 'ERROR';
export interface ImportLine { row: number; name: string | null; role: string | null; action: ImportAction; createsCoLoader: boolean; problems: string[]; }
export interface ImportReport { applied: boolean; rows: number; create: number; update: number; errors: number; lines: ImportLine[]; }

export const GST_TYPES: { value: GstType; label: string }[] = [
  { value: 'NONE', label: 'No GST (unregistered)' },
  { value: 'RCM', label: 'Reverse charge (we pay GST)' },
  { value: 'FORWARD', label: 'Charges GST on invoice' }
];
export const CONSTITUTIONS: { value: Constitution; label: string }[] = [
  { value: 'INDIVIDUAL', label: 'Individual' }, { value: 'HUF', label: 'HUF' }, { value: 'FIRM', label: 'Firm / LLP' },
  { value: 'COMPANY', label: 'Company' }, { value: 'OTHER', label: 'Other' }
];

export function rolesLabel(roles: PartnerRole[]): string {
  if (roles.includes('VENDOR') && roles.includes('CO_LOADER')) return 'Vendor + Co-loader';
  return roles.includes('VENDOR') ? 'Vendor' : roles.includes('CO_LOADER') ? 'Co-loader' : '—';
}

export function gstLabel(t: GstType | null, rate: number | null): string {
  if (!t || t === 'NONE') return 'No GST';
  return `${t === 'RCM' ? 'RCM' : 'GST'} ${rate ?? 0}%`;
}
