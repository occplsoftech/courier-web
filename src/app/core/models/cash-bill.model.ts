/** The GST bill of a cash (Paid) booking without a business customer. */
export interface CashBillLine { label: string; amount: number; }

export interface CashBillIssuer {
  name: string | null; address: string | null; gstNumber: string | null; panNumber: string | null;
  state: string | null; stateCode: string | null; phone: string | null; email: string | null; website: string | null;
  sacCode: string; serviceDescription: string; stampDataUrl: string | null;
}

export interface CashBill {
  id: string; billNumber: string; billDate: string; shipmentNumber: string;
  customerName: string; customerAddress: string | null; customerMobile: string | null; customerGstin: string | null;
  supplyStateCode: string | null; supplyState: string | null;
  lines: CashBillLine[]; taxableAmount: number; nonTaxableAmount: number; gstPercent: number;
  cgstAmount: number; sgstAmount: number; igstAmount: number; roundOff: number; totalAmount: number;
  issuer: CashBillIssuer;
  /** Set when the booking changed after the bill was issued. */
  changed: string | null;
}

/** Halves within the company's state, or one amount to another state. */
export type CashBillGstType = 'CGST_SGST' | 'IGST';

/** The issued bill, or (none yet) what one would show; `notAllowed` says why none can be issued. */
export interface CashBillState {
  bill: CashBill | null; notAllowed: string | null;
  customerName: string; customerAddress: string | null; customerMobile: string | null;
  taxableAmount: number | null; gstAmount: number | null; totalAmount: number | null;
  /** GST was charged at booking, so the bill must show it. */
  gstCharged: boolean;
  gstType: CashBillGstType;
  /** The rate on the bill, or the one that would be added. */
  gstPercent: number; destinationState: string | null;
  nonTaxableAmount: number | null; cgstAmount: number | null; sgstAmount: number | null; igstAmount: number | null;
  roundOff: number | null;
  /** What the customer was charged at booking (and additional charges since). */
  bookedTotal: number | null;
}
