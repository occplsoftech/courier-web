import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';

export interface PartnerSettings {
  customerId: string; customerCode: string | null; customerName: string; configured: boolean; enabled: boolean;
  bookingBranchId: string | null; awbPrefix: string; awbNext: number; nextAwb: string; webhookUrl: string | null;
  webhookEnabled: boolean; webhookSecretSet: boolean; serviceablePincodes: number;
}
export interface SavePartnerSettings {
  enabled?: boolean; bookingBranchId?: string | null; awbPrefix?: string; awbNext?: number; webhookUrl?: string; webhookEnabled?: boolean;
}
export interface PartnerKey { id: string; name: string; accessKey: string; status: 'ACTIVE' | 'REVOKED'; createdAt: string; lastUsedAt?: string | null; revokedAt?: string | null; }
export interface CreatedPartnerKey { key: PartnerKey; secret: string; }
export interface PartnerArea { id: string; kind: 'PINCODE' | 'CITY'; pincode?: string | null; cityId?: string | null; cityName?: string | null; }
export interface AddedAreas { added: number; alreadyThere: number; unknownPincodes: string[]; }
export interface PartnerEvent {
  id: string; awb: string | null; event: string; occurredAt: string; state: 'PENDING' | 'SENT' | 'FAILED'; attempts: number;
  lastHttpStatus?: number | null; lastError?: string | null; sentAt?: string | null; nextAttemptAt?: string | null;
}
export interface WebhookAttempt { ok: boolean; httpStatus?: number | null; error?: string | null; }

/** Business Customer → API & Webhooks: /api/v1/partner-api/customers/{id} (company admin). */
@Injectable({ providedIn: 'root' })
export class PartnerApiService {
  private readonly api = inject(ApiService);
  private base(id: string) { return `/partner-api/customers/${id}`; }

  settings(id: string) { return this.api.get<PartnerSettings>(this.base(id)); }
  save(id: string, body: SavePartnerSettings) { return this.api.put<PartnerSettings>(this.base(id), body); }
  newWebhookSecret(id: string) { return this.api.post<{ secret: string }>(`${this.base(id)}/webhook-secret`, {}); }
  testWebhook(id: string) { return this.api.post<WebhookAttempt>(`${this.base(id)}/webhook-test`, {}); }
  keys(id: string) { return this.api.get<PartnerKey[]>(`${this.base(id)}/keys`); }
  createKey(id: string, name: string) { return this.api.post<CreatedPartnerKey>(`${this.base(id)}/keys`, { name }); }
  revokeKey(id: string, keyId: string) { return this.api.post<PartnerKey>(`${this.base(id)}/keys/${keyId}/revoke`, {}); }
  areas(id: string) { return this.api.get<PartnerArea[]>(`${this.base(id)}/areas`); }
  addAreas(id: string, pincodes: string[], cityIds: string[]) { return this.api.post<AddedAreas>(`${this.base(id)}/areas`, { pincodes, cityIds }); }
  removeArea(id: string, areaId: string) { return this.api.delete<void>(`${this.base(id)}/areas/${areaId}`); }
  events(id: string, limit = 100) { return this.api.get<PartnerEvent[]>(`${this.base(id)}/events`, { limit }); }
  resend(id: string, eventId: string) { return this.api.post<WebhookAttempt>(`${this.base(id)}/events/${eventId}/resend`, {}); }
}
