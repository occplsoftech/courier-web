import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { PortalShipmentBackfillCard } from './portal-shipment-backfill-card';

function create(confirmed = true) {
  const dialogs = { confirm: vi.fn(() => of(confirmed)) };
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(), { provide: DialogService, useValue: dialogs }]
  });
  const fixture = TestBed.createComponent(PortalShipmentBackfillCard);
  fixture.componentRef.setInput('customerId', 'c-13');
  fixture.componentRef.setInput('customerName', 'OCCPL0013 Traders');
  fixture.detectChanges();
  return { fixture, dialogs, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

const press = (el: HTMLElement) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Generate'))!.click();

describe('PortalShipmentBackfillCard', () => {
  it('asks first, then issues the numbers and lists each booking with its number or reason', () => {
    const { fixture, dialogs, http, el } = create();
    press(el);
    expect(dialogs.confirm).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('OCCPL0013 Traders') }));
    const req = http.expectOne((r) => r.url.endsWith('/customers/c-13/portal-bookings/issue-shipments'));
    expect(req.request.method).toBe('POST');
    req.flush({ success: true, data: [
      { bookingId: 'b1', pickupNo: 'PU-1', issued: true, shipmentNumber: 'OCCPL00130001', message: 'Shipment OCCPL00130001 issued at Baramati.' },
      { bookingId: 'b2', pickupNo: 'PU-2', issued: false, shipmentNumber: null, message: 'No shipment number: no home branch is set for this customer.' }
    ] });
    fixture.detectChanges();
    const table = el.querySelector('table[aria-label="Shipment numbers issued"]')!;
    expect(table.textContent).toContain('OCCPL00130001');
    expect(table.textContent).toContain('no home branch');
    expect(table.querySelectorAll('tr.bad').length).toBe(1);
    expect(el.textContent).toContain('1 of 2 now have a shipment number');
  });

  it('says so when nothing is waiting', () => {
    const { fixture, http, el } = create();
    press(el);
    http.expectOne((r) => r.url.endsWith('/issue-shipments')).flush({ success: true, data: [] });
    fixture.detectChanges();
    expect(el.textContent).toContain('No booking of this customer is waiting');
  });

  it('does nothing when the confirmation is cancelled', () => {
    const { http, el } = create(false);
    press(el);
    http.expectNone(() => true);
  });
});
