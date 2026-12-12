import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { Page } from '@core/models/page.model';
import { ApprovalPolicy, ApprovalRequest, ApprovalStatus, ApprovalSubjectType } from './approval.model';

/** Approvals inbox and approval settings. */
@Injectable({ providedIn: 'root' })
export class ApprovalService {
  private readonly api = inject(ApiService);
  /** Open requests the signed-in user may decide now. */
  mine() { return this.api.get<ApprovalRequest[]>('/approvals', { mine: true, size: 200 }); }
  search(status: ApprovalStatus | null, page = 0, size = 50) {
    return this.api.get<Page<ApprovalRequest>>('/approvals', { ...(status ? { status } : {}), page, size });
  }
  approve(id: string, comment: string | null) { return this.api.post<ApprovalRequest>(`/approvals/${id}/approve`, { comment }); }
  reject(id: string, comment: string) { return this.api.post<ApprovalRequest>(`/approvals/${id}/reject`, { comment }); }
  cancel(id: string) { return this.api.post<ApprovalRequest>(`/approvals/${id}/cancel`, {}); }
  policies() { return this.api.get<ApprovalPolicy[]>('/approval-policies'); }
  setPolicy(type: ApprovalSubjectType, stepRoles: string[], adminMayDecideAnyStep: boolean) {
    return this.api.put<ApprovalPolicy>(`/approval-policies/${type}`, { stepRoles, adminMayDecideAnyStep });
  }
}
