import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { BankRequest, BillingPartner, ImportReport, LinkOptions, PartnerRequest } from './vendor-billing.model';

const BASE = '/billing-partners';

function form(file: File): FormData {
  const f = new FormData();
  f.append('file', file);
  return f;
}

/** Vendor Billing → Partners: the payee master (company admins). */
@Injectable({ providedIn: 'root' })
export class VendorBillingService {
  private readonly api = inject(ApiService);
  list() { return this.api.get<BillingPartner[]>(BASE); }
  get(id: string) { return this.api.get<BillingPartner>(`${BASE}/${id}`); }
  create(body: PartnerRequest) { return this.api.post<BillingPartner>(BASE, body); }
  update(id: string, body: PartnerRequest) { return this.api.put<BillingPartner>(`${BASE}/${id}`, body); }
  setActive(id: string, active: boolean) { return this.api.post<BillingPartner>(`${BASE}/${id}/${active ? 'activate' : 'deactivate'}`, {}); }
  /** A new bank account waits for approval; returns the approval request. */
  proposeBank(id: string, body: BankRequest) { return this.api.post<{ approvalRequestId: string }>(`${BASE}/${id}/bank`, body); }
  linkOptions() { return this.api.get<LinkOptions>(`${BASE}/link-options`); }
  previewImport(file: File) { return this.api.post<ImportReport>(`${BASE}/import/preview`, form(file)); }
  applyImport(file: File) { return this.api.post<ImportReport>(`${BASE}/import`, form(file)); }
}
