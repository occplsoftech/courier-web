import { HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import {
  AppUser, UserProfile, CreateUserRequest, UpdateUserRequest
} from '@core/models/user.model';
import { CompanyRole } from '@core/models/role.model';
import { Branch, BranchType } from '@core/models/branch.model';
import { Department } from '@core/models/department.model';
import { Page, PageQuery } from '@core/models/page.model';

/** A minimal option for placement/manager/role dropdowns. */
export interface Lookup { id: string; label: string; hint?: string; branchType?: BranchType; /** A user's home branch. */ branchId?: string | null; }

/**
 * Company user administration — talks to /api/v1/users via ApiService. Mirrors the 15
 * backend endpoints one-to-one; no mock data. The optimistic-lock `version` travels in
 * the PUT body, matching UserController.
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);

  // ---- reads ----------------------------------------------------------------
  /** `silent: true` skips the global error toast (the caller handles a refusal itself). */
  list(query: PageQuery, opts?: { silent?: boolean }) {
    const context = opts?.silent ? new HttpContext().set(SILENT_ERRORS, true) : undefined;
    return this.api.page<AppUser>(API.users, query, context);
  }

  /**
   * Every user matching the query, for pickers (DRS delivery boy, assignees, filters): the server returns at most 100
   * a page, so this reads page by page and joins them. `size`/`page` in the query are ignored.
   */
  listAll(query: PageQuery = {}, opts?: { silent?: boolean }): Observable<Page<AppUser>> {
    const pageOf = (page: number) => this.list({ ...query, page, size: 100 }, opts);
    return pageOf(0).pipe(switchMap((first) => {
      if (!(first.totalPages > 1)) return of(first);
      const rest = Array.from({ length: first.totalPages - 1 }, (_, i) => pageOf(i + 1));
      return forkJoin(rest).pipe(map((pages) => {
        const content = [first, ...pages].flatMap((p) => p.content);
        return { ...first, content, size: content.length, totalPages: 1 };
      }));
    }));
  }
  /** `silent: true` for a best-effort lookup where a miss (e.g. a platform-tier actor,
   *  not a company user) is expected and handled by the caller — no error toast. */
  get(id: string, opts?: { silent?: boolean }) {
    const context = opts?.silent ? new HttpContext().set(SILENT_ERRORS, true) : undefined;
    return this.api.get<UserProfile>(`${API.users}/${id}`, undefined, context);
  }

  // ---- writes ---------------------------------------------------------------
  create(body: CreateUserRequest) { return this.api.post<UserProfile>(API.users, body); }
  update(id: string, body: UpdateUserRequest) { return this.api.put<UserProfile>(`${API.users}/${id}`, body); }
  /** Company admins: correct the email (it is a sign-in address; must be free in the company). */
  changeEmail(id: string, email: string) { return this.api.patch<UserProfile>(`${API.users}/${id}/email`, { email }); }
  remove(id: string) { return this.api.delete<void>(`${API.users}/${id}`); }

  // ---- lifecycle ------------------------------------------------------------
  activate(id: string) { return this.api.patch<UserProfile>(`${API.users}/${id}/activate`, {}); }
  deactivate(id: string) { return this.api.patch<UserProfile>(`${API.users}/${id}/deactivate`, {}); }
  lock(id: string, reason: string) { return this.api.patch<UserProfile>(`${API.users}/${id}/lock`, { reason }); }
  unlock(id: string) { return this.api.patch<UserProfile>(`${API.users}/${id}/unlock`, {}); }
  /** Unlocks every locked user of the company (admin lock or the automatic one after wrong passwords). */
  unlockAllLocked() { return this.api.patch<{ unlocked: number }>(`${API.users}/unlock-locked`, {}); }

  // ---- passwords ------------------------------------------------------------
  resetPassword(id: string, newPassword: string, mustChangeOnNextLogin: boolean) {
    return this.api.patch<void>(`${API.users}/${id}/reset-password`, { newPassword, mustChangeOnNextLogin });
  }
  changePassword(id: string, currentPassword: string, newPassword: string) {
    return this.api.patch<void>(`${API.users}/${id}/change-password`, { currentPassword, newPassword });
  }

  // ---- roles & placement ----------------------------------------------------
  /** Returns the user's full role-code list after the add. */
  assignRole(id: string, roleId: string) { return this.api.post<string[]>(`${API.users}/${id}/roles`, { roleId }); }
  removeRole(id: string, roleId: string) { return this.api.delete<void>(`${API.users}/${id}/roles/${roleId}`); }
  assignBranch(id: string, branchId: string | null) { return this.api.patch<UserProfile>(`${API.users}/${id}/branch`, { id: branchId }); }
  assignHub(id: string, hubId: string | null) { return this.api.patch<UserProfile>(`${API.users}/${id}/hub`, { id: hubId }); }

  // ---- lookups for dropdowns (live list endpoints, no mock) -----------------
  /** `/roles/assignable` — the picker endpoint, not the paged admin search: a company's
   *  ACTIVE roles only, and the one role-read a BRANCH_MANAGER is granted (they staff
   *  their own branch and need a role to assign). */
  roles() {
    return this.api.get<CompanyRole[]>(`${API.roles}/assignable`);
  }
  /** `/departments/assignable` — ACTIVE departments with the roles each offers, for the
   *  department picker on user creation. Same BRANCH_MANAGER bridge as `roles()`. */
  departments() {
    return this.api.get<Department[]>(`${API.departments}/assignable`);
  }
  branches() {
    return this.api
      .page<Branch>(API.branches, { page: 0, size: 100, sort: 'branchName,asc' })
      .pipe(map((p): Lookup[] => p.content.map((b) =>
        ({ id: b.id, label: `${b.branchName} (${b.branchCode})`, branchType: b.branchType }))));
  }
  /** No Hub module exists yet (`GET /hubs` 404s — see app.routes.ts's commented-out hubs
   *  route) — calling it anyway meant every `/users` page load, for every role, toasted a
   *  spurious "Endpoint not found" via the global 404 branch of `error.interceptor.ts`,
   *  even though this lookup's own caller already degrades empty lookups silently.
   *  Empty until the module ships, same honesty pattern as the dashboard's hub summary. */
  hubs() {
    return of<Lookup[]>([]);
  }
  /** Active company users as reporting-manager options; excludes `self` when editing. */
  managers(self?: string) {
    return this.api
      .page<AppUser>(API.users, { page: 0, size: 100, sort: 'firstName,asc', status: 'ACTIVE' })
      .pipe(map((p): Lookup[] => p.content
        .filter((u) => u.id !== self)
        .map((u) => ({ id: u.id, label: u.displayName, hint: u.designation || u.email }))));
  }
}
