import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentResponse } from '@core/models/shipment.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentView } from './shipment-view';

/** A Razorpay payment still due puts its Pay button at the top of the shipment page. */
describe('ShipmentView — Razorpay payment due', () => {
  const make = (status: string, payment: Record<string, unknown> | null) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { hasAnyRole: () => true, roles: () => ['COMPANY_ADMIN'], hasPermission: () => true,
        permissions: () => [], companyName: () => 'OCCPL', user: () => null, currentUser: () => null } },
      { provide: DialogService, useValue: { prompt: vi.fn(), confirm: vi.fn() } }] });
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['shipment'].set({ id: 's1', shipmentNumber: '708909', status, items: [] } as unknown as ShipmentResponse);
    c['counterPayment'].set(payment);
    return c;
  };
  const pending = { method: 'RAZORPAY', status: 'PENDING', amount: 150 };

  it('shows the banner for a pending Razorpay payment', () => {
    expect(make('BOOKED', pending)['razorpayDue']()).toEqual(pending);
  });

  it('hides it once paid, for cash, or on a cancelled shipment', () => {
    expect(make('BOOKED', { ...pending, status: 'PAID' })['razorpayDue']()).toBeNull();
    TestBed.resetTestingModule();
    expect(make('BOOKED', { ...pending, method: 'CASH' })['razorpayDue']()).toBeNull();
    TestBed.resetTestingModule();
    expect(make('CANCELLED', pending)['razorpayDue']()).toBeNull();
    TestBed.resetTestingModule();
    expect(make('BOOKED', null)['razorpayDue']()).toBeNull();
  });
});
