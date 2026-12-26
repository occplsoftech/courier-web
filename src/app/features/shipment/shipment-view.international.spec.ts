import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentResponse } from '@core/models/shipment.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentView } from './shipment-view';

/** An international booking is a shipment like any other, but it is edited on its own international form. */
describe('ShipmentView — international booking', () => {
  const make = (s: Partial<ShipmentResponse>) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { hasAnyRole: () => true, roles: () => ['COMPANY_ADMIN'], hasPermission: () => true,
        permissions: () => ['SHIPMENT_UPDATE'], companyName: () => 'OCCPL', user: () => null, currentUser: () => null } },
      { provide: DialogService, useValue: { prompt: vi.fn(), confirm: vi.fn() } }] });
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['shipment'].set({ id: 's1', shipmentNumber: '708909', status: 'BOOKED', items: [], ...s } as unknown as ShipmentResponse);
    return c;
  };

  it('edits an international booking on its own form, only while it is Booked (also for the admin)', () => {
    const international = { direction: 'EXPORT', courierName: 'Aramax', forwarder: null, countryCode: 'AE',
      countryName: 'United Arab Emirates', consigneeCompany: null, consigneeEmail: null, consigneeZipcode: null,
      billType: 'CASH', payBy: 'CASH' } as ShipmentResponse['international'];
    const c = make({ international });
    expect(c['canEdit']()).toBe(true);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c['id'] = 's1';
    c['edit']();
    expect(navigate).toHaveBeenCalledWith(['/shipments/international', 's1', 'edit']);
    c['shipment'].set({ id: 's1', shipmentNumber: '708909', status: 'IN_TRANSIT', items: [], international } as unknown as ShipmentResponse);
    expect(c['canEdit']()).toBe(false);
  });
});
