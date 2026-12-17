import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { Page } from '@core/models/page.model';
import {
  ApprovalDecision, ApprovalStep, ApprovalStepView, PartnerApplication, PartnerApplicationFilter, PartnerApplicationHistory, PartnerApplicationStatus
} from './partner-application.models';

/** Join with us — the admin side: review applications from the website. */
@Injectable({ providedIn: 'root' })
export class PartnerApplicationService {
  private readonly api = inject(ApiService);

  list(f: PartnerApplicationFilter, size = 20): Observable<Page<PartnerApplication>> {
    return this.api.page<PartnerApplication>(API.partnerApplications, {
      page: f.page ?? 0, size, sort: 'createdAt,desc',
      status: f.status ?? undefined, franchiseType: f.franchiseType ?? undefined, q: f.q?.trim() || undefined
    });
  }
  /** The filtered list as an Excel file: the same filters the list sends, without paging. */
  export(f: PartnerApplicationFilter): Observable<Blob> {
    return this.api.getBlob(`${API.partnerApplications}/export`, {
      status: f.status ?? undefined, franchiseType: f.franchiseType ?? undefined, q: f.q?.trim() || undefined
    });
  }
  summary(): Observable<Record<PartnerApplicationStatus, number>> {
    return this.api.get<Record<PartnerApplicationStatus, number>>(`${API.partnerApplications}/summary`);
  }
  get(id: string): Observable<PartnerApplication> {
    return this.api.get<PartnerApplication>(`${API.partnerApplications}/${encodeURIComponent(id)}`);
  }
  history(id: string): Observable<PartnerApplicationHistory[]> {
    return this.api.get<PartnerApplicationHistory[]>(`${API.partnerApplications}/${encodeURIComponent(id)}/history`);
  }
  changeStatus(id: string, status: PartnerApplicationStatus, note: string | null): Observable<PartnerApplication> {
    return this.api.patch<PartnerApplication>(`${API.partnerApplications}/${encodeURIComponent(id)}/status`, { status, note });
  }
  /** The three department approvals, in order. */
  approvals(id: string): Observable<ApprovalStepView[]> {
    return this.api.get<ApprovalStepView[]>(`${API.partnerApplications}/${encodeURIComponent(id)}/approvals`);
  }
  decide(id: string, step: ApprovalStep, decision: ApprovalDecision, remarks: string | null): Observable<ApprovalStepView[]> {
    return this.api.post<ApprovalStepView[]>(`${API.partnerApplications}/${encodeURIComponent(id)}/approvals`,
      { step, decision, remarks });
  }
  addNote(id: string, note: string): Observable<PartnerApplicationHistory> {
    return this.api.post<PartnerApplicationHistory>(`${API.partnerApplications}/${encodeURIComponent(id)}/notes`, { note });
  }
}
