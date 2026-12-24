/** The GST bill of one or more cash (Paid) bookings without a business customer. */
export interface CashBillLine { label: string; amount: number; }

export interface CashBillIssuer {
  name: string | null; address: string | null; gstNumber: string | null; panNumber: string | null;
  state: string | null; stateCode: string | null; phone: string | null; email: string | null; website: string | null;
  sacCode: string; serviceDescription: string; stampDataUrl: string | null;
}

/** A shipment on the bill, as billed; `amount` is without GST. */
export interface CashBillShipment {
  shipmentId: string; shipmentNumber: string; bookingDate: string; fromCity: string | null; toCity: string | null;
  receiverName: string; numberOfPackages: number; chargeableWeight: number; amount: number;
}

export interface CashBill {
  id: string; billNumber: string; billDate: string; shipmentNumber: string;
  customerName: string; customerAddress: string | null; customerMobile: string | null; customerGstin: string | null;
  supplyStateCode: string | null; supplyState: string | null;
  lines: CashBillLine[]; taxableAmount: number; nonTaxableAmount: number; gstPercent: number;
  cgstAmount: number; sgstAmount: number; igstAmount: number; roundOff: number; totalAmount: number;
  issuer: CashBillIssuer;
  /** Set when a booking changed after the bill was issued. */
  changed: string | null;
  shipments: CashBillShipment[];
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

/** A shipment chosen for one bill; `problem` says why it cannot be on it. */
export interface CashBillPreviewShipment {
  shipmentId: string; shipmentNumber: string; customerName: string | null; destinationState: string | null;
  amount: number | null; problem: string | null;
}

/** What one bill for several shipments would show; `differentCustomers`: the bookings name more than one sender. */
export interface CashBillPreview { shipments: CashBillPreviewShipment[]; differentCustomers: boolean; state: CashBillState; }
