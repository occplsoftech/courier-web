/**
 * Business Customer Billing — mirrors backend `com.courier.modules.customerbilling`
 * (`CustomerBillingDtos`). An invoice bills one business customer for every non-cancelled booking
 * not already on a live invoice; balance = total - prepaid (paid at the counter) - receipts.
 */

export type InvoiceStatus = 'UNPAID' | 'PARTLY_PAID' | 'PAID' | 'CANCELLED';
export type InvoiceSource = 'AUTO' | 'MANUAL';
export type ApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED';
export type EmailStatus = 'NOT_SENT' | 'SENDING' | 'SENT' | 'FAILED' | 'NO_EMAIL';
/** A pending invoice is a proforma; "Create invoice" turns it into the final tax invoice. */
export const APPROVAL_LABELS: Record<ApprovalStatus, string> = { PENDING_APPROVAL: 'Proforma', APPROVED: 'Final invoice' };
export const EMAIL_LABELS: Record<EmailStatus, string> = {
  NOT_SENT: 'Not sent', SENDING: 'Sending mail…', SENT: 'E-mailed', FAILED: 'E-mail failed', NO_EMAIL: 'No e-mail on file'
};
export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';

export const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash', UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', OTHER: 'Other'
};
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  UNPAID: 'Unpaid', PARTLY_PAID: 'Partly paid', PAID: 'Paid', CANCELLED: 'Cancelled'
};

export interface InvoiceSummary {
  id: string; invoiceNumber: string; customerId: string; customerName?: string | null;
  invoiceDate: string; periodFrom: string; periodTo: string; status: InvoiceStatus; approvalStatus: ApprovalStatus;
  emailStatus: EmailStatus; source: InvoiceSource;
  shipmentsCount: number; totalQuantity: number; totalWeight: number; totalAmount: number;
  prepaidAmount: number; amountPaid: number; balance: number;
  /** Not yet a final tax invoice; `invoiceNumber` is then the PF number. */
  proforma?: boolean; proformaNumber?: string | null; plannedInvoiceNumber?: string | null;
  customerCode?: string | null; customerGstNumber?: string | null; supplyState?: string | null;
  /** GST on the invoice; null on invoices raised before the GST split. */
  taxableAmount?: number | null; expenseAmount?: number | null; cgstAmount?: number | null; sgstAmount?: number | null;
  igstAmount?: number | null; gstAmount?: number | null; roundOff?: number | null; dueDate?: string | null; finalizedAt?: string | null;
}

export interface InvoiceLine {
  id: string; shipmentId: string; shipmentNumber: string; bookingDate?: string | null; consignee?: string | null;
  destinationPincode?: string | null; quantity: number; actualWeight: number; paymentMode?: string | null;
  prepaid: boolean; gstAmount: number;
  /** Additional charges added after booking (no GST), included in `amount`, and their reasons. */
  expenseAmount?: number; expenseNote?: string | null;
  amount: number;
  /** The pickup pincode's city. */
  originCity?: string | null;
  /** "TO" and "MODE" on the invoice, and the freight charge before GST ("Freight Ch."). */
  destinationCity?: string | null; mode?: string | null; taxableAmount?: number | null;
  /** The charges in the invoice's columns, adding up to `taxableAmount`; null on lines raised before the breakup. */
  charges?: InvoiceLineCharges | null;
}

/** A line's charges before GST. `other` = what the named charges leave over (an older booking's docket/mathadi/packing included). */
export interface InvoiceLineCharges {
  freight: number; docket?: number | null; mathadi?: number | null; packing?: number | null;
  fuel: number; fov: number; oda: number; other: number;
}

/**
 * IS015: a proforma line's booking as it is to be (PATCH …/lines/{lineId}/booking). Null or missing keeps a field (or a
 * charge column) as booked; `weight` is the actual weight in kg; `reason` is needed when a charge changes.
 */
export interface InvoiceLineBookingEdit {
  consignee?: string | null; deliveryPincode?: string | null; weight?: number | null; pieces?: number | null;
  charges?: { [K in keyof InvoiceLineCharges]?: number | null } | null; reason?: string | null;
}

/** What "Send mail" opens with; `html` is the body as the customer will see it. */
export interface InvoiceMailDraft { to: string; cc: string; subject: string; html: string; }

/** "Send mail" for several invoices: each one's address and subject, and the Cc for all. */
export interface InvoiceMailDrafts {
  cc: string; invoices: { id: string; invoiceNumber: string; customerName?: string | null; to: string; subject: string }[];
}
export interface InvoiceMailsRequest { invoices: { id: string; to: string[] }[]; cc: string[]; pdf: boolean; excel: boolean; }
export interface InvoiceMailState {
  id: string; emailStatus: EmailStatus; emailTo?: string | null; emailSentAt?: string | null; emailError?: string | null;
}

export interface InvoiceMailRequest { to: string[]; cc: string[]; subject: string; pdf: boolean; excel: boolean; }

export interface InvoicePayment {
  id: string; amount: number; paidOn: string; method: PaymentMethod; reference?: string | null;
  remarks?: string | null; proofName?: string | null; proofLink?: string | null; createdDate?: string | null;
}

export interface InvoiceCustomer {
  id: string; code?: string | null; name?: string | null; mobile?: string | null; email?: string | null;
  gstNumber?: string | null; billingAddress?: string | null; billingState?: string | null;
}

/** GST worked out on the invoice: CGST + SGST (same state) or IGST. Amounts null on invoices raised before the split. */
export interface InvoiceTax {
  taxableAmount?: number | null; expenseAmount?: number | null; gstPercent?: number | null; intraState: boolean;
  cgstAmount?: number | null; sgstAmount?: number | null; igstAmount?: number | null; gstAmount?: number | null;
  roundOff?: number | null; grandTotal: number; supplyState?: string | null; supplyStateCode?: string | null;
}

/** The company as the tax invoice prints it. */
export interface InvoiceIssuer {
  name?: string | null; address?: string | null; gstNumber?: string | null; panNumber?: string | null; state?: string | null;
  stateCode?: string | null; phone?: string | null; email?: string | null; website?: string | null; msmeRegNo?: string | null;
  bankAccountNo?: string | null; bankIfsc?: string | null; bankName?: string | null; bankBranch?: string | null;
  sacCode?: string | null; serviceDescription?: string | null; terms?: string[] | null;
  /** The company stamp printed above "Authorised Signature" (a data: URL), from Invoice settings. */
  stampDataUrl?: string | null;
}

export interface ProformaEdit {
  invoiceNumber?: string | null; invoiceDate?: string | null; poNumber?: string | null; poDate?: string | null;
  vendorCode?: string | null; creditDays?: number | null; remarks?: string | null;
  irn?: string | null; ackNo?: string | null; ackDate?: string | null; signedQr?: string | null;
}

export interface InvoiceSettings {
  nextInvoiceNo: number; nextInvoiceFy?: string | null; defaultCreditDays: number; msmeRegNo?: string | null;
  bankAccountNo?: string | null; bankIfsc?: string | null; bankName?: string | null; bankBranch?: string | null;
  sacCode?: string | null; serviceDescription?: string | null; terms?: string | null;
  /** The company PAN printed on the invoice; empty = the company profile's. */
  panNumber?: string | null;
  /** The company GSTIN printed on the invoice; empty = the company profile's. */
  gstNumber?: string | null;
  /** Read-only: what the next final invoice would be numbered today. */
  nextInvoiceNumber?: string | null;
  /** The invoice footer's contact; empty = the company profile's. */
  invoicePhone?: string | null; invoiceEmail?: string | null; invoiceWebsite?: string | null;
  /** Read-only here (upload / remove through the stamp endpoints). */
  stampDataUrl?: string | null;
}

export interface Invoice {
  id: string; invoiceNumber: string; invoiceDate: string; periodFrom: string; periodTo: string;
  status: InvoiceStatus; approvalStatus: ApprovalStatus; approvedAt?: string | null; emailStatus: EmailStatus;
  emailTo?: string | null; emailSentAt?: string | null; emailError?: string | null;
  source: InvoiceSource; billingFrequency: string; shipmentsCount: number;
  totalQuantity: number; totalWeight: number; gstAmount: number; totalAmount: number; prepaidAmount: number;
  amountPaid: number; balance: number; customer: InvoiceCustomer; lines: InvoiceLine[];
  payments: InvoicePayment[]; createdDate?: string | null; version: number;
  /** Why it was cancelled and what replaced it, or which invoice it replaces (Recalculate charges). */
  remarks?: string | null;
  proforma?: boolean; proformaNumber?: string | null; plannedInvoiceNumber?: string | null;
  /** The number "Create invoice" will give: the one chosen on Edit, else the next in the series. */
  suggestedInvoiceNumber?: string | null;
  seriesFy?: string | null; seriesNo?: number | null; finalizedAt?: string | null;
  poNumber?: string | null; poDate?: string | null; vendorCode?: string | null; creditDays?: number; dueDate?: string | null;
  /** e-Invoice details from the GST portal, typed on the proforma. */
  irn?: string | null; ackNo?: string | null; ackDate?: string | null;
  /** The signed QR text the portal gave with the IRN: printed as the e-invoice QR code. */
  signedQr?: string | null;
  tax?: InvoiceTax | null; issuer?: InvoiceIssuer | null;
}

export interface UnbilledSummary {
  customerId: string; shipments: number; quantity: number; weight: number; amount: number; prepaid: number;
  /** Unbilled bookings before the chosen start date (left out of this invoice). */
  olderUnbilled?: number;
  /** Bookings of the period with no rate yet: left out until they are priced. */
  ratePending?: number;
}

export interface RecordPaymentRequest {
  amount: number; paidOn?: string | null; method: PaymentMethod; reference?: string | null; remarks?: string | null;
  proofUrl?: string | null; proofName?: string | null;
}

export interface MarkPaidRequest {
  paidOn?: string | null; method: PaymentMethod; reference?: string | null; remarks?: string | null;
  proofUrl?: string | null; proofName?: string | null;
}

export interface UploadedProof { url: string; name: string; }
