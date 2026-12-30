import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Route, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { permissionGuard } from '@core/guards/permission.guard';
import { routes } from '../../app.routes';
import { NavigationService } from './navigation.service';
import { NavNode } from './navigation.model';

/** A company-created role (e.g. CRM) holding SHIPMENT_CREATE gets Credit Shipment; built-in roles keep their own rules. */
describe('Credit Shipment access', () => {
  const find = (list: Route[], path: string): Route | undefined => {
    for (const r of list) {
      if (r.path === path) return r;
      const hit = r.children && find(r.children, path);
      if (hit) return hit;
    }
    return undefined;
  };
  const access = (roles: string[], permissions: string[] = []) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { roles: signal(roles), permissions: signal(permissions), isAuthenticated: signal(true),
          hasAnyRole: (wanted: string[]) => wanted.length === 0 || wanted.some((r) => roles.includes(r)) } }]
    });
    const route = find(routes, 'shipments/credit')!;
    expect(route.canActivate).toEqual([permissionGuard]);
    const open = TestBed.runInInjectionContext(() =>
      permissionGuard({ data: route.data } as never, { url: '/shipments/credit' } as never)) === true;
    const menu = TestBed.inject(NavigationService).menu().find((n: NavNode) => n.id === 'occpl-operation')?.children
      ?.some((c) => c.id === 'credit-booking') ?? false;
    return { open, menu };
  };
  const allowed = { open: true, menu: true };
  const refused = { open: false, menu: false };

  it('admits a created role that holds SHIPMENT_CREATE', () => {
    expect(access(['CRM'], ['SHIPMENT_CREATE', 'SHIPMENT_READ', 'SHIPMENT_UPDATE'])).toEqual(allowed);
  });

  it('refuses a created role without SHIPMENT_CREATE', () => {
    expect(access(['CRM'])).toEqual(refused);
    expect(access(['CRM'], ['SHIPMENT_READ', 'SHIPMENT_UPDATE'])).toEqual(refused);
  });

  it('keeps the built-in roles as they were', () => {
    for (const role of ['COMPANY_ADMIN', 'BRANCH_MANAGER', 'BOOKING_OPERATOR']) {
      expect(access([role], ['SHIPMENT_CREATE']).open, role).toBe(true);
    }
    for (const role of ['DELIVERY_OPERATOR', 'ACCOUNTS', 'CUSTOMER_SERVICE', 'VIEWER', 'CUSTOMER']) {
      expect(access([role], ['SHIPMENT_CREATE']), role).toEqual(refused);
    }
    expect(access(['CRM', 'VIEWER'], ['SHIPMENT_CREATE'])).toEqual(refused);
  });
});
