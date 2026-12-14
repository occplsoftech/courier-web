import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentResponse } from '@core/models/shipment.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentView } from './shipment-view';

/** A shipment handed to a co-loader that Shipway tracks shows the courier's latest status. */
describe('ShipmentView — partner status', () => {
  const make = (s: Partial<ShipmentResponse>) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { hasAnyRole: () => true, roles: () => ['COMPANY_ADMIN'], hasPermission: () => true,
        permissions: () => [], companyName: () => 'OCCPL', user: () => null, currentUser: () => null } },
      { provide: DialogService, useValue: { prompt: vi.fn(), confirm: vi.fn() } }] });
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['shipment'].set({ id: 's1', shipmentNumber: '708909', status: 'OUT_FOR_DELIVERY', items: [], ...s } as unknown as ShipmentResponse);
    return c;
  };

  it('has no partner line when the shipment is not tracked', () => {
    expect(make({})['partnerLine']()).toBeNull();
  });

  it('shows the courier, status and when it was checked', () => {
    const line = make({ partnerStatus: { courier: 'Bluedart', code: 'INT', text: 'In Transit, Pune hub', at: '2026-12-14 09:10',
      checkedAt: '2026-12-14T04:00:00Z', outcome: 'NONE', error: null } })['partnerLine']();
    expect(line.text).toBe('Bluedart: In Transit, Pune hub');
    expect(line.flagged).toBe(false);
  });

  it('flags Cancelled / Lost at the courier for staff', () => {
    const line = make({ partnerStatus: { courier: 'Delhivery', code: 'LOST', text: 'Shipment Lost', at: null,
      checkedAt: '2026-12-14T04:00:00Z', outcome: 'FLAGGED', error: null } })['partnerLine']();
    expect(line.flagged).toBe(true);
    expect(line.note).toContain('update by hand');
  });
});
