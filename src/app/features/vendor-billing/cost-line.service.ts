import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { Backfill, RefreshResult, CostFilter, CostLineDetail, CostLinePage, PriceResult, toQuery } from './cost-line.model';

const BASE = '/cost-lines';

/** Vendor Billing → Cost lines (company admins). */
@Injectable({ providedIn: 'root' })
export class CostLineService {
  private readonly api = inject(ApiService);
  search(f: CostFilter) { return this.api.get<CostLinePage>(BASE, toQuery(f)); }
  get(id: string) { return this.api.get<CostLineDetail>(`${BASE}/${id}`); }
  priceUnpriced() { return this.api.post<PriceResult>(`${BASE}/price-unpriced`, {}); }
  refresh(from: string, to: string, partnerId: string) {
    const q = new URLSearchParams({ from, ...(to ? { to } : {}), ...(partnerId ? { partnerId } : {}) });
    return this.api.post<RefreshResult>(`${BASE}/refresh?${q}`, {});
  }
  backfill(from: string) { return this.api.post<Backfill>(`${BASE}/backfill?from=${encodeURIComponent(from)}`, {}); }
}
