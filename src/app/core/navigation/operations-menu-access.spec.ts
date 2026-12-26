import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CanActivateFn, Route, Router, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { routes } from '../../app.routes';
import { NavigationService } from './navigation.service';
import { NavNode } from './navigation.model';
import { NAVIGATION } from './navigation.config';

/** A company-created role sees Operations menus (and opens their pages) through its own per-menu READ tick. */
describe('Operations menus follow their per-menu ticks', () => {
  const setup = (roles: string[], permissions: string[] = []) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { roles: signal(roles), permissions: signal(permissions), isAuthenticated: signal(true) } }]
    });
  };
  const operationsFor = (roles: string[], permissions: string[] = []) => {
    setup(roles, permissions);
    const ops = TestBed.inject(NavigationService).menu().find((n: NavNode) => n.id === 'operations');
    return (ops?.children ?? []).map((c) => c.id);
  };
  const find = (list: Route[], path: string): Route | undefined => {
    for (const r of list) {
      if (r.path === path) return r;
      const hit = r.children && find(r.children, path);
      if (hit) return hit;
    }
    return undefined;
  };
  const canOpen = (path: string): boolean => {
    const route = find(routes, path)!;
    const result = TestBed.runInInjectionContext(() =>
      (route.canActivate as CanActivateFn[]).map((guard) => guard({ data: route.data } as never, { url: '/' + path } as never)));
    return result.every((r) => r === true);
  };

  it('shows a created role only the menu it is ticked for', () => {
    expect(operationsFor(['JYOTI_ROLE'], ['OPS_TRACK_READ'])).toEqual(['track']);
  });

  it('shows a created role with no ticks only Track, which every staff user has', () => {
    expect(operationsFor(['JYOTI_ROLE'])).toEqual(['track']);
  });

  it('keeps a built-in role on its own rules (a booking operator without any OPS tick)', () => {
    expect(operationsFor(['BOOKING_OPERATOR'], ['SHIPMENT_CREATE'])).toEqual(['booking', 'business-booking', 'track']);
  });

  it('admits the ticked page and rejects the others', () => {
    setup(['JYOTI_ROLE'], ['OPS_TRACK_READ']);
    expect(canOpen('track')).toBe(true);
    expect(canOpen('shipments/new')).toBe(false);
    expect(canOpen('movement/pod-review')).toBe(false);
  });

  it('opens Track and the shipment it leads to for every staff user, with no tick or right; editing still needs one', () => {
    for (const role of ['JYOTI_ROLE', 'VIEWER', 'CUSTOMER_SERVICE', 'BRANCH_MANAGER', 'DELIVERY_PERSON']) {
      setup([role]);
      expect(canOpen('track'), role).toBe(true);
      expect(canOpen('shipments/:id'), role).toBe(true);
    }
    setup(['JYOTI_ROLE']);
    expect(canOpen('shipments/:id/edit')).toBe(false);
    for (const role of ['CUSTOMER', 'SUPER_ADMIN', 'PLATFORM_ADMIN']) {
      setup([role], ['SHIPMENT_READ']);
      expect(canOpen('track'), role).toBe(false);
      expect(canOpen('shipments/:id'), role).toBe(false);
    }
  });

  it('still admits built-in roles by role on a ticked page', () => {
    setup(['BOOKING_OPERATOR'], ['SHIPMENT_CREATE']);
    expect(canOpen('shipments/new')).toBe(true);
    expect(canOpen('movement/pod-review')).toBe(false);
  });

  it('ties every Operations leaf to its own module READ tick', () => {
    const expected: Record<string, string> = {
      'booking': 'OPS_BOOKING_READ', 'business-booking': 'OPS_BUSINESS_BOOKING_READ',
      'shipment-search': 'OPS_SHIPMENT_SEARCH_READ', 'track': 'OPS_TRACK_READ',
      'manifest': 'OPS_LOADING_SHEET_READ', 'weigh-boxes': 'OPS_WEIGH_BOXES_READ', 'dispatch': 'OPS_THC_READ',
      'receive': 'OPS_IN_SCAN_READ', 'pending-delivery': 'OPS_PENDING_DELIVERY_READ', 'out-for-delivery': 'OPS_DRS_READ',
      'delivery': 'OPS_DELIVERY_READ', 'undelivered': 'OPS_UNDELIVERED_READ', 'returns': 'OPS_RETURNS_READ',
      'delivery-tracking': 'DELIVERY_TRACKING_READ', 'pod-review': 'OPS_POD_REVIEW_READ',
      'pod-company-upload': 'OPS_POD_COMPANY_UPLOAD_READ', 'pod-bulk-upload': 'OPS_POD_BULK_UPLOAD_READ',
    };
    const leaves = NAVIGATION.find((n) => n.id === 'operations')!.children!.filter((c) => c.route);
    expect(Object.fromEntries(leaves.map((l) => [l.id, l.orPermission]))).toEqual(expected);
  });

  it('ignores the ticks of a built-in role: a booking operator with OPS_POD_REVIEW_READ gets no POD Review menu or page', () => {
    expect(operationsFor(['BOOKING_OPERATOR'], ['SHIPMENT_CREATE', 'OPS_POD_REVIEW_READ'])).toEqual(['booking', 'business-booking', 'track']);
    setup(['BOOKING_OPERATOR'], ['OPS_POD_REVIEW_READ']);
    expect(canOpen('movement/pod-review')).toBe(false);
  });

  it('treats a created role mixed with a built-in role exactly like the built-in role', () => {
    const codes = ['OPS_TRACK_READ', 'OPS_THC_READ', 'OPS_POD_REVIEW_READ', 'OPS_WEIGH_BOXES_READ'];
    const mixed = operationsFor(['JYOTI_ROLE', 'BRANCH_MANAGER'], codes);
    expect(mixed).toEqual(operationsFor(['BRANCH_MANAGER'], codes));
    setup(['JYOTI_ROLE', 'HUB_MANAGER'], ['OPS_POD_REVIEW_READ']);
    const mixedOpen = canOpen('movement/pod-review');
    setup(['HUB_MANAGER'], ['OPS_POD_REVIEW_READ']);
    expect(mixedOpen).toBe(canOpen('movement/pod-review'));
  });

  it('gives a user with no roles only Track, even when it holds an OPS tick, and ignores a ROLE_ prefix on built-in roles', () => {
    expect(operationsFor([], ['OPS_TRACK_READ', 'OPS_POD_REVIEW_READ'])).toEqual(['track']);
    setup([], ['OPS_POD_REVIEW_READ']);
    expect(canOpen('track')).toBe(true);
    expect(canOpen('shipments/:id')).toBe(true);
    expect(canOpen('shipments/:id/edit')).toBe(false);
    expect(canOpen('movement/pod-review')).toBe(false);
    setup(['ROLE_BOOKING_OPERATOR'], ['OPS_POD_REVIEW_READ']);
    expect(canOpen('movement/pod-review')).toBe(false);
  });
});
