import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { NOT_COMPANY_STAFF, PermissionService } from '../auth/permission.service';

/** Permission-based routing: a route lists `data.roles`; the guard admits any-of.
 *  Empty or missing means "any authenticated user". */
export const roleGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const required = (route.data?.['roles'] as string[] | undefined) ?? [];
  if (auth.hasAnyRole(required)) return true;
  return router.createUrlTree(['/unauthorized']);
};

/** Any company staff user, whatever their role is called (custom roles included); not platform admins or customers. */
export const companyStaffGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const roles = auth.roles();
  if (roles.length > 0 && !roles.some((r) => NOT_COMPANY_STAFF.has(r))) return true;
  return inject(Router).createUrlTree(['/unauthorized']);
};

/** Tracking a shipment: any company user, with or without a role; not platform admins or customers. */
export const trackGuard: CanActivateFn = () =>
  inject(PermissionService).mayTrack() || inject(Router).createUrlTree(['/unauthorized']);
