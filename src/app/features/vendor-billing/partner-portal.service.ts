import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { Page } from '@core/models/page.model';
import { CostFilter, CostLineDetail, toQuery } from './cost-line.model';
import { PortalLinePage, PortalMe } from './partner-portal.model';
import { StatementDetail, StatementRow } from './statement.model';

const BASE = '/partner-portal';

/** The partner portal: a partner branch's own cost lines and statements. The API scopes everything to the caller's partner. */
@Injectable({ providedIn: 'root' })
export class PartnerPortalService {
  private readonly api = inject(ApiService);
  me() { return this.api.get<PortalMe>(`${BASE}/me`); }
  lines(f: CostFilter) {
    const q = toQuery(f);
    delete q['partnerId'];
    return this.api.get<PortalLinePage>(`${BASE}/cost-lines`, q);
  }
  line(id: string) { return this.api.get<CostLineDetail>(`${BASE}/cost-lines/${id}`); }
  statements(page = 0) { return this.api.get<Page<StatementRow>>(`${BASE}/statements`, { page, size: 25 }); }
  /** The statement itself is read through the shared endpoint, which lets the owning partner in once it is sent. */
  statement(id: string) { return this.api.get<StatementDetail>(`/statements/${id}`); }
  accept(id: string) { return this.api.post<StatementDetail>(`${BASE}/statements/${id}/accept`, {}); }
  dispute(id: string, lineId: string, body: FormData) {
    return this.api.post<StatementDetail>(`${BASE}/statements/${id}/lines/${lineId}/dispute`, body);
  }
  invoice(id: string, body: FormData) { return this.api.post<StatementDetail>(`${BASE}/statements/${id}/invoice`, body); }
  invoiceFile(id: string) { return this.api.get<{ url: string }>(`/statements/${id}/invoice-file`); }
  evidence(disputeId: string) { return this.api.get<{ url: string }>(`/line-disputes/${disputeId}/evidence`); }
}
