import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentView } from './shipment-view';

/** The "Default rate" badge beside the Payment Mode in the booking summary. */
describe('ShipmentView — Default rate badge', () => {
  const render = (s: Partial<ShipmentResponse>) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(ShipmentView);
    f.detectChanges();   // ngOnInit starts loading; set the shipment after it
    const c = f.componentInstance as unknown as Record<string, any>;
    c['loading'].set(false);
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'BOOKED', items: [], ...s } as ShipmentResponse);
    f.detectChanges();
    return (f.nativeElement as HTMLElement).querySelector('[data-bs-payment] [data-default-rate]');
  };

  it('shows the badge, with the explanation, when the shipment was priced at the default rate', () => {
    const badge = render({ defaultRate: true });
    expect(badge?.textContent?.trim()).toBe('Default rate');
    expect(badge?.getAttribute('title')).toBe("No rate set up for this customer on this service — priced at the company's default rate.");
  });

  it('shows Rate pending for a booking saved without a rate', () => {
    render({ ratePending: true });
    expect(document.querySelector('[data-bs-payment] [data-rate-pending]')?.textContent?.trim()).toBe('Rate pending');
  });

  it('shows nothing when false or absent (older server)', () => {
    expect(render({ defaultRate: false })).toBeNull();
    TestBed.resetTestingModule();
    expect(render({})).toBeNull();
  });
});
