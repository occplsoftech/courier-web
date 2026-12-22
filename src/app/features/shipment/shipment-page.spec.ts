import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { NotificationService } from '@core/services/notification.service';
import { TrackBox } from '@features/shipment-movement/components/track-box';
import { ShipmentPage } from './shipment-page';
import { ShipmentService } from './shipment.service';

/** Reads its id once, as the real view does. */
@Component({ selector: 'app-shipment-view', standalone: true, template: `Shipment {{ id }}` })
class ViewStub { readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id'); }

describe('ShipmentPage', () => {
  it('tracks another number from the shipment page and shows that shipment', async () => {
    const getByTrackingNumber = vi.fn().mockReturnValue(of({ id: 'b' }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'shipments/:id', component: ShipmentPage }]),
        { provide: ShipmentService, useValue: { getByTrackingNumber, list: vi.fn() } },
        { provide: NotificationService, useValue: { error: vi.fn(), success: vi.fn() } }
      ]
    }).overrideComponent(ShipmentPage, { set: { imports: [TrackBox, ViewStub] } });

    const harness = await RouterTestingHarness.create('/shipments/a');
    const page = harness.routeNativeElement!;
    expect(page.textContent).toContain('Shipment a');

    const input = page.querySelector<HTMLInputElement>('[data-track-another] input')!;
    input.value = 'FWD-77';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(getByTrackingNumber).toHaveBeenCalledWith('FWD-77');
    expect(page.textContent).toContain('Shipment b');
    expect(page.textContent).not.toContain('Shipment a');
    expect(input.value).toBe('');
  });
});
