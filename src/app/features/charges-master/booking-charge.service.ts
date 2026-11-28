import { Injectable, inject } from '@angular/core';
import { HttpContext } from '@angular/common/http';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';

export type BookingChargeCode = 'HANDLING' | 'PICKUP' | 'DELIVERY' | 'AWB' | 'GREEN_TAX' | 'REVERSE_PICKUP' | 'COD' | 'OTHER';
export type BookingChargeCalc = 'FIXED' | 'PER_KG' | 'PER_PIECE' | 'PERCENT_OF_FREIGHT' | 'PERCENT_OF_COD';

export interface BookingChargeRate {
  code: BookingChargeCode; name: string; calc: BookingChargeCalc; value: number; minAmount: number | null; active: boolean;
}
export interface CustomerChargeRate { code: BookingChargeCode; name: string; company: BookingChargeRate; override: BookingChargeRate | null; }
export interface ChargeRateInput { calc: BookingChargeCalc; value: number; minAmount: number | null; active: boolean; }
export interface ChargeQuoteLine {
  code: BookingChargeCode; name: string; calc: BookingChargeCalc; value: number; minAmount: number | null; amount: number; customerRate: boolean;
}
export interface ChargeQuoteRequest { customerId: string | null; freight: number; chargeableWeight: number; pieces: number; codAmount: number | null; }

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

@Injectable({ providedIn: 'root' })
export class BookingChargeService {
  private readonly api = inject(ApiService);

  company() { return this.api.get<BookingChargeRate[]>(API.bookingCharges); }
  saveCompany(code: BookingChargeCode, body: ChargeRateInput) { return this.api.put<BookingChargeRate>(`${API.bookingCharges}/${code}`, body); }
  customer(customerId: string) { return this.api.get<CustomerChargeRate[]>(`${API.bookingCharges}/customers/${customerId}`); }
  saveCustomer(customerId: string, code: BookingChargeCode, body: ChargeRateInput) {
    return this.api.put<BookingChargeRate>(`${API.bookingCharges}/customers/${customerId}/${code}`, body);
  }
  resetCustomer(customerId: string, code: BookingChargeCode) { return this.api.delete<void>(`${API.bookingCharges}/customers/${customerId}/${code}`); }
  /** Silent: an older server without the Charges Master just means no extra charges (COD as before). */
  quote(body: ChargeQuoteRequest) {
    return this.api.post<ChargeQuoteLine[]>(`${API.bookingCharges}/quote`, body, new HttpContext().set(SILENT_ERRORS, true));
  }
}
