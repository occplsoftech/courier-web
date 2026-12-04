import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { BulkBookingDateDialog } from './bulk-booking-date-dialog';

function create() {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: MatDialogRef, useValue: { close } },
      { provide: MAT_DIALOG_DATA, useValue: { shipmentIds: ['a', 'b', 'c'], today: '2026-12-04' } }]
  });
  const fixture = TestBed.createComponent(BulkBookingDateDialog);
  fixture.detectChanges();
  return { fixture, close, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

describe('BulkBookingDateDialog', () => {
  it('sends the selected ids with the new date, then lists what could not change', () => {
    const { fixture, close, http, el } = create();
    const input = el.querySelector<HTMLInputElement>('input[aria-label="New booking date"]')!;
    expect(input.max).toBe('2026-12-04');
    input.value = '2026-12-01';
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Change date'))!.click();

    const req = http.expectOne((r) => r.url.endsWith('/shipments/booking-date'));
    expect(req.request.body).toEqual({ shipmentIds: ['a', 'b', 'c'], bookingDate: '2026-12-01' });
    req.flush({ success: true, data: [
      { shipmentId: 'a', shipmentNumber: 'PUN-1', outcome: 'CHANGED', message: '2026-12-03 → 2026-12-01' },
      { shipmentId: 'b', shipmentNumber: 'PUN-2', outcome: 'UNCHANGED', message: 'Already on this date.' },
      { shipmentId: 'c', shipmentNumber: 'PUN-3', outcome: 'REFUSED', message: 'Cancelled.' }] });
    fixture.detectChanges();

    expect(el.textContent).toContain('1 changed');
    expect(el.textContent).toContain('1 already on that date');
    expect(el.textContent).toContain('PUN-3 — Cancelled.');
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Done'))!.click();
    expect(close).toHaveBeenCalledWith(true);
  });
});
