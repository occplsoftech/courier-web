import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { ShipmentCharge, ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentView } from './shipment-view';

/** Owner, 2026-12-10: a branch login sees no amount of a credit (To Be Billed) shipment; the server withholds them. */
describe('ShipmentView — credit shipment amounts', () => {
  const render = (charge: Partial<ShipmentCharge>) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(ShipmentView);
    const c = f.componentInstance as unknown as Record<string, any>;
    f.detectChanges();   // ngOnInit starts the load; its results are set below
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'BOOKED', items: [], paymentModeId: 'tbb' } as unknown as ShipmentResponse);
    c['loading'].set(false);
    c['loadingDetails'].set(false);
    c['charge'].set({ shipmentId: 's1', ...charge } as ShipmentCharge);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  };

  it('shows a note instead of the charge breakup when the amounts are withheld', () => {
    const el = render({ amountsHidden: true, netAmount: null as unknown as number });
    expect(el.querySelector('[data-amounts-hidden]')?.textContent).toContain('company admin only');
    expect(el.querySelector('app-charge-summary')).toBeNull();
  });

  it('shows the breakup as before otherwise', () => {
    const el = render({ amountsHidden: false, freight: 400, netAmount: 590, gstAmount: 90 } as Partial<ShipmentCharge>);
    expect(el.querySelector('[data-amounts-hidden]')).toBeNull();
    expect(el.querySelector('app-charge-summary')).not.toBeNull();
  });
});
