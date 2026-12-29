import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';

export type OdaMode = 'TABLE' | 'PERCENT' | 'COMPANY' | 'NONE';
/** Upper ends of the distance (km) and weight (kg) slabs, the last of each null = above; `rates[distance][weight]` as typed. */
export interface OdaTable { distances: (number | null)[]; weights: (number | null)[]; rates: string[][]; }
/** `customerId` null = the company, `serviceTypeId` null = all services. */
export interface OdaCard {
  customerId: string | null; customerCode: string | null; customerName: string | null;
  serviceTypeId: string | null; serviceTypeCode: string | null; serviceTypeName: string | null;
  mode: OdaMode; percent: number | null; table: OdaTable | null; updatedAt: string | null;
}
export interface OdaCardInput { customerId: string | null; serviceTypeId: string | null; mode: OdaMode; percent: number | null; table: OdaTable | null; }
export interface OdaCheck { configured: boolean; oda: boolean; distanceKm: number | null; chargeableKg: number; amount: number | null; note: string | null; }
export interface OdaImport { saved: boolean; companyCards: number; customers: number; customerCards: number; errors: string[]; }

@Injectable({ providedIn: 'root' })
export class OdaChargeService {
  private readonly api = inject(ApiService);

  /** The server leaves empty fields out; the company and all services are null here. */
  list(): Observable<OdaCard[]> {
    return this.api.get<OdaCard[]>(API.odaRates).pipe(map((cards) => (cards ?? []).map((c) => ({ ...c,
      customerId: c.customerId ?? null, serviceTypeId: c.serviceTypeId ?? null, percent: c.percent ?? null, table: c.table ?? null }))));
  }
  save(card: OdaCardInput): Observable<OdaCard> { return this.api.put<OdaCard>(API.odaRates, card); }
  remove(customerId: string | null, serviceTypeId: string | null): Observable<void> {
    const q = [customerId ? `customerId=${customerId}` : '', serviceTypeId ? `serviceTypeId=${serviceTypeId}` : ''].filter(Boolean).join('&');
    return this.api.delete<void>(API.odaRates + (q ? '?' + q : ''));
  }
  copy(fromCustomerId: string, toCustomerIds: string[]): Observable<number> {
    return this.api.post<number>(`${API.odaRates}/copy`, { fromCustomerId, toCustomerIds });
  }
  check(body: { customerId: string | null; serviceTypeId: string | null; pincode: string; weightKg: number }): Observable<OdaCheck> {
    return this.api.post<OdaCheck>(`${API.odaRates}/check`, body);
  }
  /** All rates and customers; {@code template}: the same sheet without amounts. */
  excel(template = false): Observable<Blob> { return this.api.getBlob(`${API.odaRates}/excel${template ? '?template=true' : ''}`); }
  upload(file: File, apply: boolean): Observable<OdaImport> {
    const form = new FormData();
    form.append('file', file);
    return this.api.post<OdaImport>(`${API.odaRates}/excel?apply=${apply}`, form);
  }
}
