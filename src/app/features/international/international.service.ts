import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';

export type IntlDirection = 'EXPORT' | 'IMPORT';
export type IntlBillType = 'CASH' | 'CREDIT';
export type IntlProduct = 'DOCUMENT' | 'NON_DOCUMENT';
export type IntlPayBy = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT';
export type IntlKycType = 'GSTIN' | 'AADHAAR' | 'PAN' | 'PASSPORT' | 'IEC';

/** International courier master (V248): its forwarder and fuel surcharge %. */
export interface IntlCourier {
  id: string; name: string; forwarder: string | null; fuelSurchargePercent: number; active: boolean;
}

export interface IntlCourierRequest {
  name: string; forwarder: string | null; fuelSurchargePercent: number; active?: boolean;
}

export interface IntlPackageLine {
  boxes: number; weightPerBox: number;
  lengthCm: number | null; widthCm: number | null; heightCm: number | null; chargeableWeight: number | null;
}

export interface IntlPackage extends IntlPackageLine { lineNo: number; actualWeight: number; chargeableWeight: number; }

export interface IntlCharges {
  freight: number | null; destination: number | null; ess: number | null; transport: number | null;
  clearance: number | null; other: number | null; cgst: number | null; sgst: number | null; igst: number | null;
}

export interface IntlBookRequest {
  branchId: string | null; bookingDate: string | null; direction: IntlDirection; billType: IntlBillType; product: IntlProduct;
  courierId: string; awbNo: string; forwardNo: string | null; description: string | null; customerId: string | null;
  /** Declared (customs) value in rupees; required for a non-document (IS027). */
  declaredValue: number | null;
  consignerName: string; consignerContact: string; consignerAddress: string; consignerPincode: string | null;
  consignerState: string | null; consignerCity: string | null; kycType: IntlKycType | null; kycNumber: string | null;
  consigneeName: string; consigneeCompany: string | null; consigneeAddress: string; consigneeCity: string | null;
  consigneeZipcode: string | null; countryCode: string; countryName: string; consigneeContact: string | null;
  consigneeEmail: string | null; packages: IntlPackageLine[]; charges: IntlCharges; payBy: IntlPayBy; refNo: string | null;
}

/** An international booking as the server keeps it; totals are the server's own sums. */
export interface IntlShipment {
  id: string; branchId: string; bookingDate: string; direction: IntlDirection; billType: IntlBillType; product: IntlProduct;
  courierId: string; courierName: string; forwarder: string | null; awbNo: string; forwardNo: string | null;
  description: string | null; customerId: string | null;
  consignerName: string; consignerContact: string; consignerAddress: string; consignerPincode: string | null;
  consignerState: string | null; consignerCity: string | null; kycType: IntlKycType | null; kycNumber: string | null;
  consigneeName: string; consigneeCompany: string | null; consigneeAddress: string; consigneeCity: string | null;
  consigneeZipcode: string | null; countryCode: string; countryName: string; consigneeContact: string | null;
  consigneeEmail: string | null; totalBoxes: number; actualWeight: number; chargeableWeight: number;
  freight: number; destination: number; ess: number; transport: number; clearance: number; other: number; total: number;
  fuelPercent: number; fuelAmount: number; subTotal: number; cgst: number; sgst: number; igst: number; grandTotal: number;
  payBy: IntlPayBy; refNo: string | null; status: 'BOOKED' | 'CANCELLED';
  /** The shipment's own status (BOOKED, MANIFEST_CREATED, IN_TRANSIT, DELIVERED…): a booking is a shipment, so it is tracked,
   *  out-scanned and delivered as one. Missing from an older backend. */
  shipmentStatus?: string | null;
  cancelReason: string | null;
  createdAt: string; createdBy: string | null; packages: IntlPackage[] | null;
  /** Declared (customs) value; a document booked without one holds its grand total. */
  declaredValue?: number | null;
  /** Sent back with an edit, so a copy opened before someone else's save is refused. */
  version?: number | null;
  /** The customer invoice it is on (only when one booking is read). */
  invoiceNumber?: string | null;
}

export interface IntlSearch { branchId?: string | null; from?: string | null; to?: string | null; q?: string | null; }

@Injectable({ providedIn: 'root' })
export class InternationalService {
  private readonly api = inject(ApiService);
  private readonly base = '/international';

  couriers(activeOnly = false) {
    return this.api.get<IntlCourier[]>(`${this.base}/couriers`, { activeOnly });
  }

  createCourier(body: IntlCourierRequest) {
    return this.api.post<IntlCourier>(`${this.base}/couriers`, body);
  }

  updateCourier(id: string, body: IntlCourierRequest) {
    return this.api.put<IntlCourier>(`${this.base}/couriers/${id}`, body);
  }

  deleteCourier(id: string) {
    return this.api.delete<void>(`${this.base}/couriers/${id}`);
  }

  book(body: IntlBookRequest) {
    return this.api.post<IntlShipment>(`${this.base}/shipments`, body);
  }

  list(q: IntlSearch) {
    const query = Object.fromEntries(Object.entries(q).filter(([, v]) => v !== null && v !== undefined && v !== ''));
    return this.api.get<IntlShipment[]>(`${this.base}/shipments`, query);
  }

  get(id: string) {
    return this.api.get<IntlShipment>(`${this.base}/shipments/${id}`);
  }

  update(id: string, version: number | null, body: IntlBookRequest) {
    return this.api.put<IntlShipment>(`${this.base}/shipments/${id}${version === null ? '' : `?version=${version}`}`, body);
  }

  cancel(id: string, reason: string) {
    return this.api.post<IntlShipment>(`${this.base}/shipments/${id}/cancel`, { reason });
  }
}

/** Volumetric weight in kg = L x W x H (cm) / 5000 per box, as the server works it out. */
export const VOLUMETRIC_DIVISOR = 5000;

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

/** A box row's actual and chargeable weight: the larger of actual, volumetric (all three sizes) and a typed one. */
export function lineWeights(l: Partial<IntlPackageLine>): { actual: number; chargeable: number } {
  const boxes = num(l.boxes);
  const actual = r3(boxes * num(l.weightPerBox));
  const L = num(l.lengthCm), W = num(l.widthCm), H = num(l.heightCm);
  const volumetric = L && W && H ? r3((L * W * H * boxes) / VOLUMETRIC_DIVISOR) : 0;
  return { actual, chargeable: Math.max(actual, volumetric, r3(num(l.chargeableWeight))) };
}

export interface IntlTotals { total: number; fuel: number; subTotal: number; gst: number; grandTotal: number; }

/** The charges panel's sums, as the server works them out (fuel % from the courier master). */
export function chargeTotals(c: Partial<IntlCharges>, fuelPercent: number): IntlTotals {
  const total = r2(num(c.freight) + num(c.destination) + num(c.ess) + num(c.transport) + num(c.clearance) + num(c.other));
  const fuel = r2((total * num(fuelPercent)) / 100);
  const subTotal = r2(total + fuel);
  const gst = r2(num(c.cgst) + num(c.sgst) + num(c.igst));
  return { total, fuel, subTotal, gst, grandTotal: r2(subTotal + gst) };
}
