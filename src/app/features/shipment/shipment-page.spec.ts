import { Component, OnInit, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { NotificationService } from '@core/services/notification.service';
import { ShipmentPage } from './shipment-page';
import { ShipmentService } from './shipment.service';
import { ShipmentView } from './shipment-view';

/** Reads its shipment once, as the real one does. */
@Component({ selector: 'app-shipment-view', standalone: true, template: `<p class="open">{{ id }}</p>` })
class ViewStub implements OnInit {
  private readonly route = inject(ActivatedRoute);
  id = '';
  ngOnInit(): void { this.id = this.route.snapshot.paramMap.get('id') ?? ''; }
}

describe('ShipmentPage', () => {
  it('tracks the next shipment from an open one, and opens it in place of the first', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'shipments/:id', component: ShipmentPage }]),
      { provide: ShipmentService, useValue: { getByTrackingNumber: () => of({ id: 's2' }) } },
      { provide: NotificationService, useValue: { error: vi.fn(), success: vi.fn() } }] });
    TestBed.overrideComponent(ShipmentPage, { remove: { imports: [ShipmentView] }, add: { imports: [ViewStub] } });
    const h = await RouterTestingHarness.create('/shipments/s1');
    const el = h.routeNativeElement!;
    expect(el.querySelector('.open')!.textContent).toBe('s1');

    const box = el.querySelector('input')!;
    box.value = '759253';
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await h.fixture.whenStable();
    h.detectChanges();
    expect(el.querySelectorAll('.open')).toHaveLength(1);
    expect(el.querySelector('.open')!.textContent).toBe('s2');
    expect(el.querySelector('input')).toBe(box); // the same box, still there for the next number
  });
});
