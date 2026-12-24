import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';

export type PartnerRole = 'VENDOR' | 'CO_LOADER';

/** A user who works for a vendor or co-loader; staff users have none. */
export interface PartnerLink {
  userId: string; /** Missing from an older server. */ userName?: string | null; role: PartnerRole; coLoaderId: string | null; vendorBranchId: string | null; partnerName: string | null; from: string;
}
export interface PartnerLinkRequest {
  role: PartnerRole; coLoaderId: string | null; newCoLoaderName: string | null; vendorBranchId: string | null; from: string;
}
/** `priced` / `unpriced`: activity lines written now for deliveries already made. */
export interface PartnerLinkResult { link: PartnerLink; priced: number; unpriced: number; }

const BASE = '/partner-users';

/** Users → Change to vendor / co-loader (company admins). */
@Injectable({ providedIn: 'root' })
export class PartnerUserService {
  private readonly api = inject(ApiService);
  list() { return this.api.get<PartnerLink[]>(BASE); }
  link(userId: string, body: PartnerLinkRequest) { return this.api.put<PartnerLinkResult>(`${BASE}/${userId}`, body); }
  unlink(userId: string) { return this.api.delete<void>(`${BASE}/${userId}`); }
}

/** "Co-loader: On Time Express" */
export function partnerText(l: PartnerLink): string {
  return `${l.role === 'VENDOR' ? 'Vendor' : 'Co-loader'}: ${l.partnerName ?? '—'}`;
}
