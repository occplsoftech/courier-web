import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentResponse } from '@core/models/shipment.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentView } from './shipment-view';

/** An international booking is a shipment like any other, but no domestic booking screen can edit it. */
describe('ShipmentView — international booking', () => {
  const make = (s: Partial<ShipmentResponse>) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { hasAnyRole: () => true, roles: () => ['COMPANY_ADMIN'], hasPermission: () => true,
        permissions: () => [], companyName: () => 'OCCPL', user: () => null, currentUser: () => null } },
      { provide: DialogService, useValue: { prompt: vi.fn(), confirm: vi.fn() } }] });
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['shipment'].set({ id: 's1', shipmentNumber: '708909', status: 'BOOKED', items: [], ...s } as unknown as ShipmentResponse);
    return c;
  };

  it('offers no Edit for an international booking', () => {
    const c = make({ international: { direction: 'EXPORT', courierName: 'Aramax', forwarder: null, countryCode: 'AE',
      countryName: 'United Arab Emirates', consigneeCompany: null, consigneeEmail: null, consigneeZipcode: null,
      billType: 'CASH', payBy: 'CASH' } });
    expect(c['canEdit']()).toBe(false);
  });
});
