import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { CardSummary, CardView, CopyReport, PlaceRef, RateCardRequest, SimRequest, SimResult } from './rate-card.model';

const BASE = '/rate-cards';

/** Vendor Billing → Rate cards (company admins; approvers may open and simulate a card waiting for them). */
@Injectable({ providedIn: 'root' })
export class RateCardService {
  private readonly api = inject(ApiService);
  list() { return this.api.get<CardSummary[]>(BASE); }
  get(id: string) { return this.api.get<CardView>(`${BASE}/${id}`); }
  create(body: RateCardRequest) { return this.api.post<CardView>(BASE, body); }
  update(id: string, body: RateCardRequest) { return this.api.put<CardView>(`${BASE}/${id}`, body); }
  delete(id: string) { return this.api.delete<void>(`${BASE}/${id}`); }
  submit(id: string) { return this.api.post<CardView>(`${BASE}/${id}/submit`, {}); }
  newVersion(id: string) { return this.api.post<CardView>(`${BASE}/${id}/new-version`, {}); }
  simulate(id: string, body: SimRequest) { return this.api.post<SimResult>(`${BASE}/${id}/simulate`, body); }
  copyFromPdp() { return this.api.post<CopyReport>(`${BASE}/copy-from-pdp`, {}); }
  lookup(pincode: string) { return this.api.get<PlaceRef>(`${BASE}/lane-lookup`, { pincode }); }
}
