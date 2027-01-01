import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import {
  ChargeRequest, CreateTariffZoneRequest, LaneRequest, OptionsRequest, OptionsResponse, QuoteRequest, QuoteResponse, RateCard, RateCardRequest, TariffImportResult,
  TariffLocation, TariffLocationRequest, TariffStatus, TariffZone, TariffZoneStatus, UpdateTariffZoneRequest, ZoneResolution, ZoneUsage
} from '@core/models/zone-tariff.model';

/** Zone tariff zones, rate cards (lanes, charges) and quotes — mirrors the backend endpoints one-to-one. */
export type CardOwner = 'ALL' | 'COMPANY' | 'CUSTOMER';

@Injectable({ providedIn: 'root' })
export class ZoneTariffService {
  private readonly api = inject(ApiService);

  // ---- zones --------------------------------------------------------------------
  zones(filter: { usage?: ZoneUsage; status?: TariffZoneStatus; search?: string } = {}) {
    return this.api.get<TariffZone[]>(API.tariffZones, filter);
  }
  zone(id: string) { return this.api.get<TariffZone>(`${API.tariffZones}/${id}`); }
  /** One page of a zone's places (the zone itself carries only `locationCount`). */
  zoneLocations(id: string, page: number, size = 50) {
    return this.api.page<TariffLocation>(`${API.tariffZones}/${id}/locations`, { page, size });
  }
  createZone(body: CreateTariffZoneRequest) { return this.api.post<TariffZone>(API.tariffZones, body); }
  updateZone(id: string, body: UpdateTariffZoneRequest) { return this.api.put<TariffZone>(`${API.tariffZones}/${id}`, body); }
  addLocations(zoneId: string, locations: TariffLocationRequest[]) {
    return this.api.post<TariffZone>(`${API.tariffZones}/${zoneId}/locations`, { locations });
  }
  removeLocation(zoneId: string, locationId: string) {
    return this.api.delete<TariffZone>(`${API.tariffZones}/${zoneId}/locations/${locationId}`);
  }
  activateZone(id: string) { return this.api.patch<TariffZone>(`${API.tariffZones}/${id}/activate`, {}); }
  deactivateZone(id: string) { return this.api.patch<TariffZone>(`${API.tariffZones}/${id}/deactivate`, {}); }
  deleteZone(id: string) { return this.api.delete<void>(`${API.tariffZones}/${id}`); }
  resolve(pincode: string, direction: 'FROM' | 'TO') {
    return this.api.get<ZoneResolution>(`${API.tariffZones}/resolve`, { pincode, direction });
  }

  // ---- rate cards ----------------------------------------------------------------
  /** owner: COMPANY (the server default), CUSTOMER (business customers' own cards) or ALL. */
  cards(filter: { fromZoneId?: string; status?: TariffStatus; search?: string; owner?: CardOwner } = {}) {
    return this.api.get<RateCard[]>(API.tariffRateCards, filter);
  }
  card(id: string) { return this.api.get<RateCard>(`${API.tariffRateCards}/${id}`); }
  createCard(body: RateCardRequest) { return this.api.post<RateCard>(API.tariffRateCards, body); }
  updateCard(id: string, body: RateCardRequest) { return this.api.put<RateCard>(`${API.tariffRateCards}/${id}`, body); }
  activateCard(id: string) { return this.api.patch<RateCard>(`${API.tariffRateCards}/${id}/activate`, {}); }
  deactivateCard(id: string) { return this.api.patch<RateCard>(`${API.tariffRateCards}/${id}/deactivate`, {}); }
  deleteCard(id: string) { return this.api.delete<void>(`${API.tariffRateCards}/${id}`); }

  /** Replaces every slab of one lane. */
  saveLane(cardId: string, body: LaneRequest) { return this.api.put<RateCard>(`${API.tariffRateCards}/${cardId}/lanes`, body); }
  deleteLane(cardId: string, lane: { toZoneId: string; toStateId?: string | null; toDistrictId?: string | null; toCityId?: string | null; serviceTypeId: string; packageTypeId: string }) {
    const q = new URLSearchParams({ toZoneId: lane.toZoneId, serviceTypeId: lane.serviceTypeId, packageTypeId: lane.packageTypeId });
    if (lane.toStateId) q.set('toStateId', lane.toStateId);
    if (lane.toDistrictId) q.set('toDistrictId', lane.toDistrictId);
    if (lane.toCityId) q.set('toCityId', lane.toCityId);
    return this.api.delete<RateCard>(`${API.tariffRateCards}/${cardId}/lanes?${q}`);
  }

  /** Reads the rate sheet and reports what it would do; nothing is saved. */
  previewImport(cardId: string, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<TariffImportResult>(`${API.tariffRateCards}/${cardId}/import/preview`, body);
  }
  /** All or nothing: refused while the sheet has problems; otherwise replaces every lane it contains. */
  importSheet(cardId: string, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<TariffImportResult>(`${API.tariffRateCards}/${cardId}/import`, body);
  }

  addCharge(cardId: string, body: ChargeRequest) { return this.api.post<RateCard>(`${API.tariffRateCards}/${cardId}/charges`, body); }
  updateCharge(cardId: string, chargeId: string, body: ChargeRequest) {
    return this.api.put<RateCard>(`${API.tariffRateCards}/${cardId}/charges/${chargeId}`, body);
  }
  deleteCharge(cardId: string, chargeId: string) {
    return this.api.delete<RateCard>(`${API.tariffRateCards}/${cardId}/charges/${chargeId}`);
  }

  quote(body: QuoteRequest) { return this.api.post<QuoteResponse>(`${API.tariffRateCards}/quote`, body); }
  /** Every service and package type the applicable card has to the delivery zone, cheapest first. */
  quoteOptions(body: OptionsRequest) { return this.api.post<OptionsResponse>(`${API.tariffRateCards}/quote/options`, body); }
}
