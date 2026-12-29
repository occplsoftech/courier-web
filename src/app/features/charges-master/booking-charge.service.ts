import { Injectable, inject } from '@angular/core';
import { HttpContext } from '@angular/common/http';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';

export type BookingChargeCode = 'HANDLING' | 'PICKUP' | 'DELIVERY' | 'AWB' | 'GREEN_TAX' | 'REVERSE_PICKUP' | 'REVERSE_PACKING' | 'COD' | 'OTHER'
  | 'INSURANCE' | 'APPOINTMENT' | 'TO_PAY' | 'INSTALLATION';
export type BookingChargeCalc = 'FIXED' | 'PER_KG' | 'PER_PIECE' | 'PERCENT_OF_FREIGHT' | 'PERCENT_OF_COD';

export interface BookingChargeRate {
  code: BookingChargeCode; name: string; calc: BookingChargeCalc; value: number; minAmount: number | null; active: boolean;
}
export interface CustomerChargeRate { code: BookingChargeCode; name: string; company: BookingChargeRate; override: BookingChargeRate | null; }
export interface ChargeRateInput { calc: BookingChargeCalc; value: number; minAmount: number | null; active: boolean; }
export interface ChargeQuoteLine {
  code: BookingChargeCode; name: string; calc: BookingChargeCalc; value: number; minAmount: number | null; amount: number; customerRate: boolean;
  /** false: not set (or off) in the Charges Master, offered at 0 for the clerk to type; missing on an older server = active. */
  active?: boolean;
}
export interface ChargeQuoteRequest {
  customerId: string | null; serviceTypeId?: string | null; packageTypeId?: string | null; freight: number; chargeableWeight: number; pieces: number; codAmount: number | null;
  /** Booked as a Reverse Shipment: only then the reverse pick up and packing charges are offered to a customer. */
  returnPickup?: boolean;
}
export interface CodSlab { from: number; to: number; percent: number; }
/** A business customer's automatic settings (V195); null fields = not set / the system's rule. */
export interface CustomerChargeSettings {
  fuelPercent: number | null; fuelOn: 'FREIGHT' | 'TOTAL' | null;
  fovPercent: number | null; fovValueLimit: number | null; fovPercentAbove: number | null; fovMin: number | null;
  cftSurface: number | null; cftAir: number | null; codSlabs: CodSlab[] | null;
  /** A parcel is charged on at least this many kg; 0 on a service type = no minimum there. Missing on an older server. */
  minChargeableWeight?: number | null;
}
export const NO_SETTINGS: CustomerChargeSettings = {
  fuelPercent: null, fuelOn: null, fovPercent: null, fovValueLimit: null, fovPercentAbove: null, fovMin: null,
  cftSurface: null, cftAir: null, codSlabs: null, minChargeableWeight: null
};
/** One line of Customer Charges: what a customer has of their own for All Modes (`serviceTypeId` null) or one service type, for every
 *  package type (`packageTypeId` null or, from an older server, absent) or one. */
export interface CustomerChargeRow {
  customerId: string; customerCode: string; customerName: string; serviceTypeId: string | null; packageTypeId?: string | null;
  settings: CustomerChargeSettings; charges: BookingChargeRate[];
}
/** `settings` left out = unchanged; `charges` holds only the changed ones, null removes the customer's own charge. */
export interface CustomerChargeRowInput {
  settings?: CustomerChargeSettings; charges?: Partial<Record<BookingChargeCode, ChargeRateInput | null>>;
}
export interface ChargeQuote { lines: ChargeQuoteLine[]; settings: CustomerChargeSettings | null; }

/** Tiered FOV, as the server: % up to the limit, the other % above it, at least the minimum; null without a rule. */
export function customerFov(s: CustomerChargeSettings | null | undefined, value: number): number | null {
  if (!s || s.fovPercent == null) return null;
  const v = Number(value) || 0;
  const limit = Number(s.fovValueLimit) || 0;
  const raw = !limit || v <= limit ? v * s.fovPercent / 100
    : limit * s.fovPercent / 100 + (v - limit) * (s.fovPercentAbove ?? s.fovPercent) / 100;
  return Math.round(Math.max(raw, Number(s.fovMin) || 0) * 100) / 100;
}

/** The customer's CFT (kg = L x W x H / CFT) for a mode's effective settings, as the server: air for Air / Air Cargo
 *  service types, else surface; null = the service type's own divisor. */
export function customerCft(s: CustomerChargeSettings | null | undefined, air: boolean): number | null {
  return (air ? s?.cftAir : s?.cftSurface) || null;
}

/** The customer's fuel surcharge: % of freight, or of the total (before GST); 0 without one. */
export function customerFuel(s: CustomerChargeSettings | null | undefined, freight: number, total: number): number {
  if (!s || !s.fuelPercent) return 0;
  return Math.round((s.fuelOn === 'FREIGHT' ? freight : total) * s.fuelPercent) / 100;
}

export const CALC_LABEL: Record<BookingChargeCalc, string> = {
  FIXED: 'Fixed ₹ per shipment', PER_KG: '₹ per kg', PER_PIECE: '₹ per piece', PERCENT_OF_FREIGHT: '% of freight',
  PERCENT_OF_COD: '% of COD amount, or the minimum — whichever is higher'
};

/** "₹5 per kg, min ₹50" — one charge's setting in words. */
export function describeRate(r: { calc: BookingChargeCalc; value: number; minAmount: number | null }): string {
  const v = Number(r.value) || 0;
  const main = r.calc === 'FIXED' ? `₹${v} per shipment` : r.calc === 'PER_KG' ? `₹${v} per kg` : r.calc === 'PER_PIECE'
    ? `₹${v} per piece` : r.calc === 'PERCENT_OF_FREIGHT' ? `${v}% of freight` : `${v}% of COD amount`;
  return r.minAmount ? `${main}, min ₹${r.minAmount}` : main;
}

/** Where a customer's value is set: one service type (null = All Modes) and one package type (null = every one). */
const scope = (serviceTypeId: string | null, packageTypeId: string | null) => {
  const parts = [serviceTypeId && `serviceTypeId=${serviceTypeId}`, packageTypeId && `packageTypeId=${packageTypeId}`].filter(Boolean);
  return parts.length ? `?${parts.join('&')}` : '';
};

@Injectable({ providedIn: 'root' })
export class BookingChargeService {
  private readonly api = inject(ApiService);

  company() { return this.api.get<BookingChargeRate[]>(API.bookingCharges); }
  saveCompany(code: BookingChargeCode, body: ChargeRateInput) { return this.api.put<BookingChargeRate>(`${API.bookingCharges}/${code}`, body); }
  /** Every active business customer's own charges (company admin). */
  customerRows() { return this.api.get<CustomerChargeRow[]>(`${API.bookingCharges}/customers`); }
  /** Saves one line, all or nothing. */
  saveCustomerRow(customerId: string, serviceTypeId: string | null, packageTypeId: string | null, body: CustomerChargeRowInput) {
    return this.api.put<CustomerChargeRow>(`${API.bookingCharges}/customers/${customerId}/row${scope(serviceTypeId, packageTypeId)}`, body);
  }
  /** `serviceTypeId` null = All Modes; `packageTypeId` null = every package type. */
  customer(customerId: string, serviceTypeId: string | null = null, packageTypeId: string | null = null) {
    return this.api.get<CustomerChargeRate[]>(`${API.bookingCharges}/customers/${customerId}${scope(serviceTypeId, packageTypeId)}`);
  }
  saveCustomer(customerId: string, code: BookingChargeCode, body: ChargeRateInput, serviceTypeId: string | null = null, packageTypeId: string | null = null) {
    return this.api.put<BookingChargeRate>(`${API.bookingCharges}/customers/${customerId}/${code}${scope(serviceTypeId, packageTypeId)}`, body);
  }
  resetCustomer(customerId: string, code: BookingChargeCode, serviceTypeId: string | null = null, packageTypeId: string | null = null) {
    return this.api.delete<void>(`${API.bookingCharges}/customers/${customerId}/${code}${scope(serviceTypeId, packageTypeId)}`);
  }
  /** This scope's own settings and the effective ones a booking uses. */
  settings(customerId: string, serviceTypeId: string | null = null, packageTypeId: string | null = null, opts: { silent?: boolean } = {}) {
    return this.api.get<{ own: CustomerChargeSettings; effective: CustomerChargeSettings }>(
      `${API.bookingCharges}/customers/${customerId}/settings${scope(serviceTypeId, packageTypeId)}`, undefined,
      opts.silent ? new HttpContext().set(SILENT_ERRORS, true) : undefined);
  }
  saveSettings(customerId: string, body: CustomerChargeSettings, serviceTypeId: string | null = null, packageTypeId: string | null = null) {
    return this.api.put<CustomerChargeSettings>(`${API.bookingCharges}/customers/${customerId}/settings${scope(serviceTypeId, packageTypeId)}`, body);
  }
  resetSettings(customerId: string, serviceTypeId: string | null = null, packageTypeId: string | null = null) {
    return this.api.delete<void>(`${API.bookingCharges}/customers/${customerId}/settings${scope(serviceTypeId, packageTypeId)}`);
  }
  /** Silent: an older server without the Charges Master just means no extra charges (COD as before). */
  quote(body: ChargeQuoteRequest) {
    return this.api.post<ChargeQuote>(`${API.bookingCharges}/quote`, body, new HttpContext().set(SILENT_ERRORS, true));
  }
}
