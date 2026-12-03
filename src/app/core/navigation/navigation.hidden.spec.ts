import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { NavigationService } from './navigation.service';
import { NavNode } from './navigation.model';

const tree: NavNode[] = [
  { id: 'msrtc', title: 'MSRTC', children: [{ id: 'msrtc-divisions', title: 'Divisions', route: '/msrtc/divisions' }] },
  { id: 'occpl-operation', title: 'OCCPL Operation', children: [
    { id: 'credit-booking', title: 'Credit Shipment', route: '/shipments/credit' },
    { id: 'scan', title: 'Scan', route: '/movement/scan' }] }
];

describe('Sidebar leaves out the menus the role hides', () => {
  it('hides by menu code and by route; every other menu stays', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const nav = TestBed.inject(NavigationService);
    nav.setMenuFromApi(tree.flatMap((g) => [{ ...g, children: undefined }, ...(g.children ?? []).map((c) => ({ ...c, parentId: g.id }))]));
    nav.loadHiddenMenus();
    TestBed.inject(HttpTestingController).expectOne(`${environment.apiBaseUrl}/menu-visibility/me`)
      .flush({ success: true, data: [{ code: 'msrtc', route: null }, { code: 'old-credit-code', route: '/shipments/credit' }] });
    const ids = nav.menu().flatMap((n) => [n.id, ...(n.children ?? []).map((c) => c.id)]);
    expect(ids).toEqual(['occpl-operation', 'scan']);
  });

  it("keeps a hidden group when a menu in it was shown again (saved before groups were un-hidden with it)", () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const nav = TestBed.inject(NavigationService);
    const reports: NavNode[] = [{ id: 'reports', title: 'Reports', children: [
      { id: 'booking-report', title: 'Booking Report', route: '/reports/bookings' },
      { id: 'user-performance-report', title: 'User Performance', route: '/reports/user-performance' }] }];
    nav.setMenuFromApi(reports.flatMap((g) => [{ ...g, children: undefined }, ...(g.children ?? []).map((c) => ({ ...c, parentId: g.id }))]));
    nav.loadHiddenMenus();
    TestBed.inject(HttpTestingController).expectOne(`${environment.apiBaseUrl}/menu-visibility/me`)
      .flush({ success: true, data: [{ code: 'reports', route: null }, { code: 'booking-report', route: '/reports/bookings' }] });
    const ids = nav.menu().flatMap((n) => [n.id, ...(n.children ?? []).map((c) => c.id)]);
    expect(ids).toEqual(['reports', 'user-performance-report']);
  });

  it('still hides a group whose every menu is hidden', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const nav = TestBed.inject(NavigationService);
    nav.setMenuFromApi(tree.flatMap((g) => [{ ...g, children: undefined }, ...(g.children ?? []).map((c) => ({ ...c, parentId: g.id }))]));
    nav.loadHiddenMenus();
    TestBed.inject(HttpTestingController).expectOne(`${environment.apiBaseUrl}/menu-visibility/me`)
      .flush({ success: true, data: [{ code: 'occpl-operation', route: null }, { code: 'credit-booking', route: null }, { code: 'scan', route: null }] });
    expect(nav.menu().map((n) => n.id)).toEqual(['msrtc']);
  });
});
