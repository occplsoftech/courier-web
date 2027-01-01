import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { Page } from '@core/models/page.model';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { Customer } from '@core/models/customer.model';
import {
  CalculateRateRequest, CalculateRateResponse, CreateZoneRequest, CustomerRate, LocationRequest,
  BusinessDashboard, PricingZone, SaveRateRequest, UpdateZoneRequest, ZoneStatus
} from '@core/models/pricing-zone.model';

export interface RateImportRow { row: number; zone: string | null; districts: string[]; serviceType: string; ok: boolean; error: string | null; slabsSummary: string | null; }
export interface RateImportPreview { rows: RateImportRow[]; okCount: number; errorCount: number; zoneCount: number; }
export interface RateImportResult { zonesCreated: number; zonesReused: number; cardsSaved: number; }

/** The service types the rate structure's tables price (any may be empty when that table is absent). */
export interface StructureServices { airCourier: string; cargoSurface: string; cargoAir: string; }
export interface StructureIssue { row: number | null; message: string; }
export interface StructureAirRate { group: string; groupLabel: string; ratePerKg: number; }
export interface StructureCargoRate { origin: string; originLabel: string; group: string; groupLabel: string; surface: number | null; air: number | null; }
export interface StructurePreview {
  airCourier: StructureAirRate[]; cargo: StructureCargoRate[]; cargoMinChargeableKg: number | null;
  errors: StructureIssue[]; warnings: StructureIssue[];
}
export interface StructureImportResult { ratesSaved: number; airCourierRates: number; cargoSurfaceRates: number; cargoAirRates: number; }

/** A business customer's own rate card, uploaded in the old software's rate sheet layout. */
export interface CustomerTariffCard {
  id: string; code: string; name: string; fromZoneId: string; fromZoneCode: string | null;
  effectiveFrom: string; effectiveTo: string | null; status: 'ACTIVE' | 'INACTIVE'; laneCount: number;
}
export interface TariffSheetIssue { row: number | null; message: string; }
export interface TariffSheetLane {
  toZoneId: string; toZoneCode: string; serviceTypeId: string; serviceTypeCode: string;
  packageTypeId: string; packageTypeCode: string; slabCount: number; summary: string; replaces: boolean;
  /** The lane's from zone: a sheet can list several (one card each). */
  fromZoneCode?: string | null;
  /** The rate is for this city, or with no city for this whole state; neither: the whole to zone. */
  stateName?: string | null; districtName?: string | null; cityName?: string | null;
}
export interface TariffSheetResult {
  rateCardCode: string; fromZoneCode: string | null; rowsRead: number; duplicateRows: number; skippedRows: number;
  lanes: TariffSheetLane[]; errors: TariffSheetIssue[]; warnings: TariffSheetIssue[]; imported: boolean;
}
export interface CustomerTariffUpload {
  customerId: string; customerName: string; rateCardId: string | null; newCard: boolean; fromZoneId: string;
  additionStepKg: number; chargesFrom: string | null; sheet: TariffSheetResult;
  /** One per from zone in the sheet: the customer's card for it (null id on a preview before it exists). */
  cards?: CustomerTariffCardUpload[];
}
export interface CustomerTariffCardUpload {
  fromZoneId: string; fromZoneCode: string; rateCardId: string | null; rateCardCode: string; newCard: boolean;
  chargesFrom: string | null; lanes: number;
}
/** {@code fromZoneId} empty: the sheet's. {@code additionStepKg}: what one "Addition 500GM" rate buys. */
export interface CustomerTariffOptions { fromZoneId?: string | null; additionStepKg: 0.5 | 1; }

function tariffQuery(o: CustomerTariffOptions): string {
  const q = new URLSearchParams({ additionStepKg: String(o.additionStepKg) });
  if (o.fromZoneId) q.set('fromZoneId', o.fromZoneId);
  return q.toString();
}

function structureQuery(customerId: string, s: StructureServices): string {
  const q = new URLSearchParams({ customerId });
  if (s.airCourier) q.set('airCourierServiceTypeId', s.airCourier);
  if (s.cargoSurface) q.set('cargoSurfaceServiceTypeId', s.cargoSurface);
  if (s.cargoAir) q.set('cargoAirServiceTypeId', s.cargoAir);
  return q.toString();
}

/** What rates of their own a customer has; `extraCharges` counts their Charges Master values. */
export interface CustomerRatesView {
  customerId: string; customerName: string; cards: { code: string; fromZoneCode: string | null; lanes: number }[];
  pricingZones: number; structureRates: number; extraCharges: number;
}
/** `problem`: why nothing can be copied. */
export interface RateCopyPreview { from: CustomerRatesView; to: CustomerRatesView; problem?: string | null; }
export interface RateCopyRequest { fromCustomerId: string; startDate: string; includeCharges: boolean; replace: boolean; }

/** One business customer a branch may see. */
export interface BranchCustomerAssignment { branchId: string; customerId: string; }

function formOf(file: File): FormData { const f = new FormData(); f.append('file', file); return f; }

/** Pricing zones and per-zone rate cards — mirrors the backend endpoints one-to-one. */
@Injectable({ providedIn: 'root' })
export class BusinessCustomerService {
  private readonly api = inject(ApiService);

  // ---- customers (pickers) ---------------------------------------------------
  /** Every active BUSINESS customer for the customer pickers, A to Z by name: page by page (100 at a time), all pages joined into one. */
  businessCustomers(): Observable<Page<Customer>> {
    const pageOf = (page: number) => this.api.page<Customer>(API.customers, {
      page, size: 100, sort: 'displayName,asc',
      customerType: ['BUSINESS'] as unknown as string, status: ['ACTIVE'] as unknown as string
    });
    return pageOf(0).pipe(switchMap((first) => {
      if (!(first.totalPages > 1)) return of(first);
      const rest = Array.from({ length: first.totalPages - 1 }, (_, i) => pageOf(i + 1));
      return forkJoin(rest).pipe(map((pages) => {
        const content = [first, ...pages].flatMap((p) => p.content);
        return { ...first, content, size: content.length, totalPages: 1, last: true, hasNext: false };
      }));
    }));
  }

  /** Every BUSINESS customer, active or not, A to Z: for the Branch Customers screen. */
  allBusinessCustomers(): Observable<Customer[]> {
    const pageOf = (page: number) => this.api.page<Customer>(API.customers, {
      page, size: 100, sort: 'displayName,asc', customerType: ['BUSINESS'] as unknown as string
    });
    return pageOf(0).pipe(switchMap((first) => first.totalPages > 1
      ? forkJoin(Array.from({ length: first.totalPages - 1 }, (_, i) => pageOf(i + 1)))
        .pipe(map((pages) => [first, ...pages].flatMap((p) => p.content)))
      : of(first.content)));
  }

  /** Company admin: every branch ↔ business customer assignment. */
  branchAssignments() { return this.api.get<BranchCustomerAssignment[]>(API.branchCustomers); }

  /** Company admin: the list becomes exactly the business customers this branch may see. */
  saveBranchCustomers(branchId: string, customerIds: string[]) {
    return this.api.put<{ branchId: string; added: number; removed: number; customerIds: string[] }>(
      `${API.branchCustomers}/${branchId}`, { customerIds });
  }

  dashboard() { return this.api.get<BusinessDashboard>(API.businessDashboard); }

  // ---- zones --------------------------------------------------------------------
  zones(filter: { customerId?: string; status?: ZoneStatus; search?: string } = {}) {
    return this.api.get<PricingZone[]>(API.pricingZones, filter);
  }
  zone(id: string) { return this.api.get<PricingZone>(`${API.pricingZones}/${id}`); }
  createZone(body: CreateZoneRequest) { return this.api.post<PricingZone>(API.pricingZones, body); }
  updateZone(id: string, body: UpdateZoneRequest) { return this.api.put<PricingZone>(`${API.pricingZones}/${id}`, body); }
  addLocation(zoneId: string, body: LocationRequest) {
    return this.api.post<PricingZone>(`${API.pricingZones}/${zoneId}/locations`, body);
  }
  removeLocation(zoneId: string, locationId: string) {
    return this.api.delete<PricingZone>(`${API.pricingZones}/${zoneId}/locations/${locationId}`);
  }
  activateZone(id: string) { return this.api.patch<PricingZone>(`${API.pricingZones}/${id}/activate`, {}); }
  deactivateZone(id: string) { return this.api.patch<PricingZone>(`${API.pricingZones}/${id}/deactivate`, {}); }
  deleteZone(id: string) { return this.api.delete<void>(`${API.pricingZones}/${id}`); }

  // ---- rates ---------------------------------------------------------------------
  rates(customerId?: string) { return this.api.get<CustomerRate[]>(API.customerRates, { customerId }); }
  /** Emits `undefined` when the zone has no rate card yet (the backend omits `data`). */
  rateSource(customerId: string) { return this.api.get<{ customerId: string; useBusinessRates: boolean }>(`${API.customerRates}/customer/${customerId}/source`); }
  setRateSource(customerId: string, useBusinessRates: boolean) { return this.api.put<{ customerId: string; useBusinessRates: boolean }>(`${API.customerRates}/customer/${customerId}/source`, { useBusinessRates }); }
  /** The zone's card for one service type (`serviceTypeId` omitted = the card for every service). */
  rate(zoneId: string, serviceTypeId?: string | null) { return this.api.get<CustomerRate | undefined>(`${API.customerRates}/zone/${zoneId}`, { serviceTypeId: serviceTypeId ?? undefined }); }
  /** Every card of a zone: the all-services card and one per service type. */
  cards(zoneId: string) { return this.api.get<CustomerRate[]>(`${API.customerRates}/zone/${zoneId}/cards`); }
  saveRate(zoneId: string, body: SaveRateRequest, serviceTypeId?: string | null) { return this.api.put<CustomerRate>(`${API.customerRates}/zone/${zoneId}${qs(serviceTypeId)}`, body); }
  activateRate(zoneId: string, serviceTypeId?: string | null) { return this.api.patch<CustomerRate>(`${API.customerRates}/zone/${zoneId}/activate${qs(serviceTypeId)}`, {}); }
  deactivateRate(zoneId: string, serviceTypeId?: string | null) { return this.api.patch<CustomerRate>(`${API.customerRates}/zone/${zoneId}/deactivate${qs(serviceTypeId)}`, {}); }
  deleteRate(zoneId: string, serviceTypeId?: string | null) { return this.api.delete<void>(`${API.customerRates}/zone/${zoneId}${qs(serviceTypeId)}`); }
  /** The company's active service types (AIR, SURFACE, CARGO, PREMIUM...) a rate card can be set for. */
  serviceTypes() { return this.api.page<{ id: string; code: string; name: string }>('/master/service-types', { page: 0, size: 100, sort: 'name,asc', status: ['ACTIVE'] as unknown as string }); }
  // ---- import from Excel ------------------------------------------------------------
  importTemplate() { return this.api.getBlob(`${API.customerRates}/import/template`); }
  importPreview(customerId: string, file: File) { return this.api.post<RateImportPreview>(`${API.customerRates}/import/preview?customerId=${customerId}`, formOf(file)); }
  importApply(customerId: string, file: File) { return this.api.post<RateImportResult>(`${API.customerRates}/import?customerId=${customerId}`, formOf(file)); }
  structureTemplate() { return this.api.getBlob(`${API.customerRates}/structure/template`); }
  structurePreview(customerId: string, services: StructureServices, file: File) {
    return this.api.post<StructurePreview>(`${API.customerRates}/structure/preview?${structureQuery(customerId, services)}`, formOf(file));
  }
  structureApply(customerId: string, services: StructureServices, file: File) {
    return this.api.post<StructureImportResult>(`${API.customerRates}/structure?${structureQuery(customerId, services)}`, formOf(file));
  }
  // ---- the customer's own rate card (old-software sheet layout) ------------------------
  /** The Upload Rates sheet with example rows and the zones, modes and products to choose from. */
  tariffTemplate() { return this.api.getBlob(`${API.customerTariff}/template`); }
  /** One customer's rates (or every customer's when none) in the upload layout, with Rate Cards and Charges sheets. */
  tariffExport(customerId?: string | null) {
    return this.api.getBlob(`${API.customerTariff}/export`, customerId ? { customerId } : undefined);
  }
  copyPreview(toCustomerId: string, fromCustomerId: string) {
    return this.api.get<RateCopyPreview>(`${API.customerTariff}/${toCustomerId}/copy/preview`, { fromCustomerId });
  }
  copyRates(toCustomerId: string, body: RateCopyRequest) {
    return this.api.post<CustomerRatesView>(`${API.customerTariff}/${toCustomerId}/copy`, body);
  }
  tariffCards(customerId: string) { return this.api.get<CustomerTariffCard[]>(`${API.customerTariff}/${customerId}/cards`); }
  tariffPreview(customerId: string, o: CustomerTariffOptions, file: File) {
    return this.api.post<CustomerTariffUpload>(`${API.customerTariff}/${customerId}/upload/preview?${tariffQuery(o)}`, formOf(file));
  }
  tariffUpload(customerId: string, o: CustomerTariffOptions, file: File) {
    return this.api.post<CustomerTariffUpload>(`${API.customerTariff}/${customerId}/upload?${tariffQuery(o)}`, formOf(file));
  }
  customer(id: string) { return this.api.get<Customer>(`${API.customers}/${id}`); }
    calculate(body: CalculateRateRequest) { return this.api.post<CalculateRateResponse>(`${API.customerRates}/calculate`, body); }
}

function qs(serviceTypeId?: string | null): string { return serviceTypeId ? `?serviceTypeId=${encodeURIComponent(serviceTypeId)}` : ''; }
