import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { ShipmentView } from './shipment-view';

/** Recalculate charges from the shipment page: opens Recalculate Charges on this one booking. */
describe('ShipmentView — Recalculate charges', () => {
  const make = (roles: string[], over: Record<string, unknown> = {}) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    vi.spyOn(TestBed.inject(AuthService), 'hasAnyRole').mockImplementation((asked: unknown) =>
      (asked as string[]).some((r) => roles.includes(r)));
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['id'] = 's1';
    c['shipment'].set({ id: 's1', status: 'DELIVERED', bookingDate: '2026-12-02', items: [], ...over } as unknown as ShipmentResponse);
    return { c, http: TestBed.inject(HttpTestingController), go: vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true) };
  };

  it('is the company admin\'s, and not for a cancelled or international booking', () => {
    const shown = (roles: string[], over = {}) => { TestBed.resetTestingModule(); return make(roles, over).c['canRecalculate'](); };
    expect(shown(['COMPANY_ADMIN'])).toBe(true);
    expect(shown(['BRANCH_MANAGER'])).toBe(false);
    expect(shown(['COMPANY_ADMIN'], { status: 'CANCELLED' })).toBe(false);
    expect(shown(['COMPANY_ADMIN'], { international: {} })).toBe(false);
  });

  it('opens the page on this shipment, for its customer and booking day', () => {
    const { c, http, go } = make(['COMPANY_ADMIN']);
    c['recalculate']();
    http.expectOne((r) => r.url.endsWith('/shipments/s1/edit-form')).flush({ success: true, data: { businessCustomerId: 'aex' } });
    expect(go).toHaveBeenCalledWith(['/business-customer/recalculate-charges'],
      { queryParams: { customerId: 'aex', from: '2026-12-02', to: '2026-12-02', shipmentId: 's1' } });
  });

  it('a booking without a business customer is explained, not opened', () => {
    const { c, http, go } = make(['COMPANY_ADMIN']);
    const told = vi.spyOn(TestBed.inject(NotificationService), 'error').mockImplementation(() => undefined);
    c['recalculate']();
    http.expectOne((r) => r.url.endsWith('/shipments/s1/edit-form')).flush({ success: true, data: { businessCustomerId: null } });
    expect(told).toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });
});
