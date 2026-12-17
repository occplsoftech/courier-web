import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { Page } from '@core/models/page.model';
import {
  DisputeRow, DisputeStatus, Generated, InvoiceCmd, NoteCmd, NoteRow, NoteStatus, PaymentCmd, ResolveCmd, StatementDetail,
  StatementRow, StatementStatus, TdsRow, ToPay
} from './statement.model';
import { RefreshResult } from './cost-line.model';

const BASE = '/statements';

function clean(q: Record<string, string | number | null | undefined>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(q)) if (v !== '' && v != null) out[k] = v;
  return out;
}

/** Vendor Billing → Statements, adjustment notes and line disputes. */
@Injectable({ providedIn: 'root' })
export class StatementService {
  private readonly api = inject(ApiService);

  search(f: { period: string; status: StatementStatus | ''; partnerId: string; page: number }) {
    return this.api.get<Page<StatementRow>>(BASE, clean({ ...f, size: 25 }));
  }
  generate(period: string, partnerId?: string) {
    return this.api.post<Generated>(`${BASE}/generate?${new URLSearchParams(clean({ period, partnerId }) as Record<string, string>)}`, {});
  }
  get(id: string) { return this.api.get<StatementDetail>(`${BASE}/${id}`); }
  send(id: string) { return this.api.post<StatementDetail>(`${BASE}/${id}/send`, {}); }
  dispute(id: string, costLineId: string, reason: string, partnerAmount: number | null) {
    return this.api.post<StatementDetail>(`${BASE}/${id}/dispute`, { costLineId, reason, partnerAmount });
  }
  accept(id: string) { return this.api.post<StatementDetail>(`${BASE}/${id}/accept`, {}); }
  invoice(id: string, cmd: InvoiceCmd) { return this.api.post<StatementDetail>(`${BASE}/${id}/invoice`, cmd); }
  submit(id: string) { return this.api.post<StatementDetail>(`${BASE}/${id}/submit`, {}); }
  pay(id: string, cmd: PaymentCmd) { return this.api.post<StatementDetail>(`${BASE}/${id}/pay`, cmd); }
  receive(id: string, cmd: PaymentCmd) { return this.api.post<StatementDetail>(`${BASE}/${id}/receive`, cmd); }
  refreshRates(id: string) {
    return this.api.post<{ result: RefreshResult; statement: StatementDetail }>(`${BASE}/${id}/refresh-rates`, {});
  }
  withdraw(id: string) { return this.api.delete<void>(`${BASE}/${id}`); }
  toPay() { return this.api.get<ToPay[]>(`${BASE}/to-pay`); }
  bankFile(ids: string[]) { return this.api.postBlob(`${BASE}/bank-file`, { ids }); }
  /** A short-lived link to the partner's invoice copy. */
  invoiceFile(id: string) { return this.api.get<{ url: string }>(`${BASE}/${id}/invoice-file`); }
  /** A short-lived link to the photo or PDF attached to a dispute. */
  evidence(disputeId: string) { return this.api.get<{ url: string }>(`/line-disputes/${disputeId}/evidence`); }
  tds(fy: number) { return this.api.get<TdsRow[]>(`${BASE}/tds-register`, { fy }); }

  notes(f: { partnerId: string; status: NoteStatus | ''; page: number }) {
    return this.api.get<Page<NoteRow>>('/adjustment-notes', clean({ ...f, size: 25 }));
  }
  note(id: string) { return this.api.get<NoteRow>(`/adjustment-notes/${id}`); }
  raiseNote(cmd: NoteCmd) { return this.api.post<NoteRow>('/adjustment-notes', cmd); }
  disputes(status: DisputeStatus | '', partnerId = '') { return this.api.get<DisputeRow[]>('/line-disputes', clean({ status, partnerId })); }
  resolve(id: string, cmd: ResolveCmd) { return this.api.post<DisputeRow[]>(`/line-disputes/${id}/resolve`, cmd); }
}
