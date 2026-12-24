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
  /** A created role's per-menu ticks (e.g. `OPS_TRACK_READ`). Let in whatever `roles`/`permissions` say, but only for a caller whose roles are all company-created. */
  orPermissions?: string[];
  /** Built-in roles let in only while they hold the right, beside whoever `roles`/`permissions` already admits. */
  orRight?: { roles: string[]; permission: string };
}

/** At least one role and none of them built-in (a `ROLE_` prefix is ignored, as on the server). */
export function onlyCreatedRoles(roles: ReadonlySet<string>): boolean {
  return roles.size > 0 && [...roles].every((r) => !BUILT_IN_ROLE_CODES.has(r.startsWith('ROLE_') ? r.slice(5) : r));
}

/** A company's own staff: any role but the platform's admins and customers, custom roles included. */
export function isCompanyStaff(roles: ReadonlySet<string>): boolean {
  return roles.size > 0 && ![...roles].some((r) => NOT_COMPANY_STAFF.has(r));
}

/** Who may track a shipment: every company user, one with no role at all included; not the platform's admins or customers. */
export function mayTrack(roles: ReadonlySet<string>): boolean {
  return ![...roles].some((r) => NOT_COMPANY_STAFF.has(r));
}

/**
 * Whether someone holding `roles` and the permissions `holds` answers for meets `req`. See
 * {@link PermissionService.canAccess} for the rule; also used to tell an admin what another user's roles allow.
 */
export function meetsAccess(req: AccessRequirement, roles: ReadonlySet<string>, holds: (code: string) => boolean): boolean {
  if (req.orRoles?.some((r) => roles.has(r))) return true;
  if (onlyCreatedRoles(roles) && req.orPermissions?.some(holds)) return true;
  if (req.orRight && holds(req.orRight.permission) && req.orRight.roles.some((r) => roles.has(r))) return true;
  const needRoles = req.roles ?? [];
  const needPerms = req.permissions ?? [];
  const roleOk = needRoles.length === 0 || needRoles.some((r) => roles.has(r));
  const permOk = needPerms.length === 0 || needPerms.some(holds);
  return roleOk && permOk;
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
    return isCompanyStaff(this.roleSet());
  }

  /** See {@link mayTrack}. */
  mayTrack(): boolean {
    return mayTrack(this.roleSet());
  }

  /** At least one role and none of them built-in (a `ROLE_` prefix is ignored, as on the server). */
  onlyCreatedRoles(): boolean {
    return onlyCreatedRoles(this.roleSet());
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
    return meetsAccess(req, this.roleSet(), (code) => this.permissionSet().has(code));
  }
}
