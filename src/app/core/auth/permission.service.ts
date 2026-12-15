import { Injectable, computed, inject } from '@angular/core';
import { AuthService } from './auth.service';

/** Roles that are not a company's own staff. */
export const NOT_COMPANY_STAFF = new Set(['SUPER_ADMIN', 'PLATFORM_ADMIN', 'CUSTOMER']);

/**
 * Built-in role codes: mirrors the server's CreatedRoles.BUILT_IN_ROLE_CODES, i.e. every role-name constant in
 * shared/security/Roles.java (SUPER_ADMIN, PLATFORM_ADMIN, COMPANY_ADMIN, BRANCH_MANAGER, HUB_MANAGER, OPERATOR,
 * DRIVER, DELIVERY_PERSON, DELIVERY_OPERATOR, CUSTOMER, VIEWER) plus every DefaultRoleCatalog definition code
 * (COMPANY_ADMIN, BRANCH_MANAGER, HUB_MANAGER, BOOKING_OPERATOR, DELIVERY_OPERATOR, DELIVERY_PERSON, ACCOUNTS,
 * FINANCE_USER, CUSTOMER_SERVICE, VIEWER). Any other role is company-created.
 */
export const BUILT_IN_ROLE_CODES: ReadonlySet<string> = new Set([
  'SUPER_ADMIN', 'PLATFORM_ADMIN', 'COMPANY_ADMIN', 'BRANCH_MANAGER', 'HUB_MANAGER', 'OPERATOR', 'DRIVER',
  'DELIVERY_PERSON', 'DELIVERY_OPERATOR', 'CUSTOMER', 'VIEWER',
  'BOOKING_OPERATOR', 'ACCOUNTS', 'FINANCE_USER', 'CUSTOMER_SERVICE']);

/** What a guard or template asks about: any-of roles and/or any-of permission codes. */
export interface AccessRequirement {
  roles?: string[];
  permissions?: string[];
  /** Roles let in whatever `roles`/`permissions` say: e.g. admins, while everyone else needs the permission. */
  orRoles?: string[];
  /** Honoured only for a caller whose roles are all company-created. Permission codes let in whatever `roles`/`permissions` say: a created role's per-menu tick (e.g. `OPS_TRACK_READ`). */
  orPermissions?: string[];
}

/**
 * Authorisation queries for the UI. This gates *what the user sees*; the backend
 * remains the real enforcement point. Roles come from the JWT today; permission codes
 * are consumed once the backend authorises on permissions — until then `permissions()`
 * is empty and role checks carry access, so nothing here fabricates rights.
 */
@Injectable({ providedIn: 'root' })
export class PermissionService {
  private readonly auth = inject(AuthService);

  private readonly roleSet = computed(() => new Set(this.auth.roles()));
  private readonly permissionSet = computed(() => new Set(this.auth.permissions()));

  hasRole(role: string): boolean { return this.roleSet().has(role); }
  hasAnyRole(roles: string[]): boolean {
    return roles.length === 0 || roles.some((r) => this.roleSet().has(r));
  }

  /** Signed in as a company's own staff — any role but the platform's admins and customers, custom roles included. */
  isCompanyStaff(): boolean {
    const roles = this.roleSet();
    return roles.size > 0 && ![...roles].some((r) => NOT_COMPANY_STAFF.has(r));
  }

  /** At least one role and none of them built-in (a `ROLE_` prefix is ignored, as on the server). */
  onlyCreatedRoles(): boolean {
    const roles = [...this.roleSet()];
    return roles.length > 0 && roles.every((r) => !BUILT_IN_ROLE_CODES.has(r.startsWith('ROLE_') ? r.slice(5) : r));
  }

  hasPermission(code: string): boolean { return this.permissionSet().has(code); }
  hasAnyPermission(codes: string[]): boolean {
    return codes.length === 0 || codes.some((c) => this.permissionSet().has(c));
  }
  hasAllPermissions(codes: string[]): boolean {
    return codes.every((c) => this.permissionSet().has(c));
  }

  /**
   * Admits when there are no requirements. When only one of roles/permissions is given,
   * that one alone decides — keeps role-only routes (nothing granular to check) and
   * permission-only checks both working standalone. When both are given, both must pass:
   * role narrows to who could ever have this, permission is the per-user grant (role
   * default, overridable per user) that decides whether *this* user still does — a role
   * match alone must not resurrect a menu/action a user's permission was revoked from.
   */
  canAccess(req: AccessRequirement): boolean {
    if (req.orRoles?.some((r) => this.roleSet().has(r))) return true;
    if (this.onlyCreatedRoles() && req.orPermissions?.some((c) => this.permissionSet().has(c))) return true;
    const roles = req.roles ?? [];
    const perms = req.permissions ?? [];
    if (roles.length === 0 && perms.length === 0) return true;
    const roleOk = roles.length === 0 || this.hasAnyRole(roles);
    const permOk = perms.length === 0 || this.hasAnyPermission(perms);
    return roleOk && permOk;
  }
}
