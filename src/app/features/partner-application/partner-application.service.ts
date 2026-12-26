import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { Branch } from '@core/models/branch.model';
import { Page } from '@core/models/page.model';
import {
  ApprovalDecision, ApprovalStep, ApprovalStepView, BranchSetup, CreateFranchiseBranch, FranchiseAreas, FranchiseBranch, FranchiseOwnership,
  FranchiseType, LocationTier, Onboarding, OnboardingStep, Place, SaveFranchiseAreas, SaveOnboardingStep, PartnerApplication, PartnerApplicationFilter, PartnerApplicationHistory, PartnerApplicationKind, PartnerApplicationStatus
} from './partner-application.models';

/** Join with us — the admin side: review applications from the website. */
@Injectable({ providedIn: 'root' })
export class PartnerApplicationService {
  private readonly api = inject(ApiService);

  list(f: PartnerApplicationFilter, size = 20): Observable<Page<PartnerApplication>> {
    return this.api.page<PartnerApplication>(API.partnerApplications, {
      page: f.page ?? 0, size, sort: 'createdAt,desc',
      kind: f.kind ?? undefined, status: f.status ?? undefined, franchiseType: f.franchiseType ?? undefined,
      ownership: f.ownership ?? undefined, locationTier: f.locationTier ?? undefined, q: f.q?.trim() || undefined
    });
  }
  /** The filtered list as an Excel file: the same filters the list sends, without paging. */
  export(f: PartnerApplicationFilter): Observable<Blob> {
    return this.api.getBlob(`${API.partnerApplications}/export`, {
      kind: f.kind ?? undefined, status: f.status ?? undefined, franchiseType: f.franchiseType ?? undefined,
      ownership: f.ownership ?? undefined, locationTier: f.locationTier ?? undefined, q: f.q?.trim() || undefined
    });
  }
  summary(kind: PartnerApplicationKind): Observable<Record<PartnerApplicationStatus, number>> {
    return this.api.get<Record<PartnerApplicationStatus, number>>(`${API.partnerApplications}/summary`, { kind });
  }
  /** How many of each kind are still New. */
  newByKind(): Observable<Record<PartnerApplicationKind, number>> {
    return this.api.get<Record<PartnerApplicationKind, number>>(`${API.partnerApplications}/summary/new`);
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
  changeDetails(id: string, ownership: FranchiseOwnership, locationTier: LocationTier | null, franchiseType: FranchiseType): Observable<PartnerApplication> {
    return this.api.patch<PartnerApplication>(`${API.partnerApplications}/${encodeURIComponent(id)}/details`,
      { ownership, locationTier, franchiseType });
  }
  /** The onboarding steps, from the screening call to go-live. */
  onboarding(id: string): Observable<Onboarding> {
    return this.api.get<Onboarding>(`${API.partnerApplications}/${encodeURIComponent(id)}/onboarding`);
  }
  saveOnboardingStep(id: string, step: OnboardingStep, body: SaveOnboardingStep): Observable<Onboarding> {
    return this.api.put<Onboarding>(`${API.partnerApplications}/${encodeURIComponent(id)}/onboarding/${step}`, body);
  }
  reopenOnboardingStep(id: string, step: OnboardingStep, reason: string): Observable<Onboarding> {
    return this.api.post<Onboarding>(`${API.partnerApplications}/${encodeURIComponent(id)}/onboarding/${step}/reopen`, { reason });
  }
  /** What the Create branch page starts with. */
  branchSetup(id: string): Observable<BranchSetup> {
    return this.api.get<BranchSetup>(`${API.partnerApplications}/${encodeURIComponent(id)}/branch-setup`);
  }
  /** PIN codes by number, area, taluka or district. */
  places(id: string, q: string): Observable<{ places: Place[]; more: boolean }> {
    return this.api.get<{ places: Place[]; more: boolean }>(`${API.partnerApplications}/${encodeURIComponent(id)}/branch-setup/places`, { q });
  }
  createBranch(id: string, body: CreateFranchiseBranch): Observable<FranchiseBranch> {
    return this.api.post<FranchiseBranch>(`${API.partnerApplications}/${encodeURIComponent(id)}/branch`, body);
  }
  /** A franchise's own PIN codes; the office names the branch. */
  areas(branchId?: string): Observable<FranchiseAreas> {
    return this.api.get<FranchiseAreas>(API.franchiseAreas, { branchId });
  }
  areaPlaces(q: string, branchId?: string): Observable<{ places: Place[]; more: boolean }> {
    return this.api.get<{ places: Place[]; more: boolean }>(`${API.franchiseAreas}/places`, { q, branchId });
  }
  saveAreas(body: SaveFranchiseAreas, branchId?: string): Observable<FranchiseAreas> {
    return this.api.put<FranchiseAreas>(API.franchiseAreas + (branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''), body);
  }
  hubs(): Observable<Page<Branch>> {
    return this.api.page<Branch>(API.branches, { branchType: 'HUB', status: 'ACTIVE', page: 0, size: 200, sort: 'branchName,asc' });
  }
  addNote(id: string, note: string): Observable<PartnerApplicationHistory> {
    return this.api.post<PartnerApplicationHistory>(`${API.partnerApplications}/${encodeURIComponent(id)}/notes`, { note });
  }
}
