import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentList } from './shipment-list';

/** The list's buttons follow the role, and a created role's per-menu ticks only where the server and target page admit them. */
describe('Shipment list buttons', () => {
  const buttons = (roles: string[], permissions: string[]) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { roles: signal(roles), permissions: signal(permissions), user: signal(null),
        hasAnyRole: (r: string[]) => r.some((x) => roles.includes(x)) } }] });
    return (TestBed.createComponent(ShipmentList).componentInstance as unknown as { can: () => Record<string, boolean> }).can();
  };
  const created = (...perms: string[]) => buttons(['JYOTI_ROLE'], perms);

  it('gives a created role with only the Search READ tick no action buttons', () => {
    expect(created('OPS_SHIPMENT_SEARCH_READ')).toEqual({ create: false, update: false, cancel: false, changeDate: false, export: false });
  });

  it('adds Cancel for the Cancel tick', () => {
    expect(created('OPS_SHIPMENT_SEARCH_READ', 'OPS_SHIPMENT_SEARCH_CANCEL')).toMatchObject({ cancel: true, update: false, changeDate: false });
  });

  it('adds booking-date selection for the Update tick, but never the full edit', () => {
    expect(created('OPS_SHIPMENT_SEARCH_READ', 'OPS_SHIPMENT_SEARCH_UPDATE')).toMatchObject({ changeDate: true, update: false });
  });

  it('shows New Shipment only when the Booking page it opens is also ticked', () => {
    expect(created('OPS_BOOKING_CREATE')['create']).toBe(false);
    expect(created('OPS_BOOKING_CREATE', 'OPS_BOOKING_READ')['create']).toBe(true);
  });

  it('ignores OPS ticks held by a built-in role', () => {
    expect(buttons(['BOOKING_OPERATOR'], ['OPS_BOOKING_CREATE', 'OPS_BOOKING_READ'])['create']).toBe(false);
  });

  it('leaves a booking operator on exactly the buttons it had', () => {
    const legacy = ['SHIPMENT_CREATE', 'SHIPMENT_UPDATE', 'SHIPMENT_DELETE', 'SHIPMENT_READ'];
    expect(buttons(['BOOKING_OPERATOR'], legacy)).toEqual({ create: true, update: true, cancel: true, changeDate: true, export: true });
    expect(buttons(['BOOKING_OPERATOR'], ['SHIPMENT_READ', 'SHIPMENT_CREATE']))
      .toEqual({ create: true, update: false, cancel: false, changeDate: false, export: true });
    expect(buttons(['DELIVERY_OPERATOR'], ['SHIPMENT_READ'])).toEqual({ create: false, update: false, cancel: false, changeDate: false, export: true });
  });

  it('shows Export to a created role only with the Search EXPORT tick', () => {
    expect(created('OPS_SHIPMENT_SEARCH_READ')['export']).toBe(false);
    expect(created('OPS_SHIPMENT_SEARCH_READ', 'OPS_SHIPMENT_SEARCH_EXPORT')['export']).toBe(true);
  });

  it('keeps Export for a built-in role, with or without the EXPORT tick, and for a created role mixed with a built-in one', () => {
    expect(buttons(['BOOKING_OPERATOR'], ['SHIPMENT_READ'])['export']).toBe(true);
    expect(buttons(['JYOTI_ROLE', 'BRANCH_MANAGER'], ['OPS_SHIPMENT_SEARCH_READ'])['export']).toBe(true);
  });

  it('Edit follows SHIPMENT_UPDATE for Customer Service and a created role such as CRM (ISO49, ISO63), never Cancel', () => {
    for (const role of ['CUSTOMER_SERVICE', 'CRM']) {
      expect(buttons([role], ['SHIPMENT_READ', 'SHIPMENT_UPDATE']), role).toMatchObject({ update: true, changeDate: true, cancel: false, create: false });
    }
    expect(buttons(['CUSTOMER_SERVICE'], ['SHIPMENT_READ'])).toMatchObject({ update: false, changeDate: false, export: true });
    expect(buttons(['DELIVERY_OPERATOR'], ['SHIPMENT_READ', 'SHIPMENT_UPDATE'])['update']).toBe(false);
  });

  it('keeps the company commission from head-office Customer Service; the company admin still sees it', () => {
    const shows = (role: string) => {
      buttons([role], ['SHIPMENT_READ']);
      return (TestBed.createComponent(ShipmentList).componentInstance as unknown as { showsCompanyCommission: boolean }).showsCompanyCommission;
    };
    expect(shows('CUSTOMER_SERVICE')).toBe(false);
    expect(shows('COMPANY_ADMIN')).toBe(true);
  });
});
