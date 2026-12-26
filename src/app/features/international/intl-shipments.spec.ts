import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { MasterDataService } from '@features/masters/master-data.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { IntlShipments } from './intl-shipments';

const ROW = { id: 's1', bookingDate: '2026-12-10', awbNo: 'AWB123', forwardNo: null, courierName: 'DHL', direction: 'EXPORT',
  consignerName: 'Ravi', consigneeName: 'John', countryName: 'United Kingdom', totalBoxes: 3, chargeableWeight: 11.8,
  grandTotal: 1675.32, billType: 'CASH', payBy: 'CASH', status: 'BOOKED', cancelReason: null };

function create(roles: AppRole[]) {
  const dialogs = { prompt: vi.fn(() => of('Customer changed mind')), confirm: vi.fn() };
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
      { provide: AuthService, useValue: { roles: () => roles, hasAnyRole: (r: string[]) => r.some((x) => roles.includes(x as AppRole)), companyName: () => 'OCCPL' } },
      { provide: DialogService, useValue: dialogs },
      { provide: MasterDataService, useValue: { options: () => of([{ value: 'b1', label: 'Pune' }]) } }]
  });
  const fixture = TestBed.createComponent(IntlShipments);
  fixture.detectChanges();
  return { fixture, dialogs, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

describe('IntlShipments', () => {
  it('lists the period with its totals and cancels a booking with a reason', () => {
    const { fixture, http, el, dialogs } = create([AppRole.BOOKING_OPERATOR]);
    const list = http.expectOne((r) => r.url.endsWith('/international/shipments'));
    expect(list.request.params.has('from')).toBe(true);
    expect(list.request.params.has('branchId')).toBe(false);
    list.flush({ success: true, data: [ROW, { ...ROW, id: 's2', awbNo: 'AWB124', status: 'CANCELLED', grandTotal: 100 }] });
    fixture.detectChanges();
    expect(el.querySelector('[data-summary]')!.textContent).toContain('1 booked');
    expect(el.querySelector('[data-summary]')!.textContent).toContain('1,675.32');
    expect(el.querySelectorAll('[data-cancel]').length).toBe(1);
    expect(Array.from(el.querySelectorAll('[data-edit]')).map((a) => a.getAttribute('href'))).toEqual(['/shipments/international/s1/edit']);

    el.querySelector<HTMLButtonElement>('[data-cancel]')!.click();
    expect(dialogs.prompt).toHaveBeenCalled();
    const cancel = http.expectOne((r) => r.url.endsWith('/international/shipments/s1/cancel'));
    expect(cancel.request.body).toEqual({ reason: 'Customer changed mind' });
    cancel.flush({ success: true, data: { ...ROW, status: 'CANCELLED' } });
    http.expectOne((r) => r.url.endsWith('/international/shipments')).flush({ success: true, data: [] });
    fixture.detectChanges();
    expect(el.querySelector('[data-empty]')).not.toBeNull();
  });

  it('links the AWB to its shipment in a new tab, shows the live status, and only a booking still at its branch can be cancelled', () => {
    const { fixture, http, el } = create([AppRole.BOOKING_OPERATOR]);
    http.expectOne((r) => r.url.endsWith('/international/shipments')).flush({ success: true,
      data: [{ ...ROW, shipmentStatus: 'IN_TRANSIT' }] });
    fixture.detectChanges();
    const link = el.querySelector<HTMLAnchorElement>('[data-awb-link]')!;
    expect(link.getAttribute('href')).toBe('/shipments/s1');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(el.querySelector('[data-status]')!.textContent).toContain('In transit');
    expect(el.querySelector('[data-cancel]')).toBeNull();
  });

  it('a viewer without booking rights sees no cancel button', () => {
    const { fixture, http, el } = create([AppRole.ACCOUNTS]);
    http.expectOne((r) => r.url.endsWith('/international/shipments')).flush({ success: true, data: [ROW] });
    fixture.detectChanges();
    expect(el.querySelector('[data-cancel]')).toBeNull();
  });

  it('IS028: typing searches after a pause, sends the trimmed term, and says when nothing matches', async () => {
    vi.useFakeTimers();
    try {
      const { fixture, http, el } = create([AppRole.BRANCH_MANAGER]);
      http.expectOne((r) => r.url.endsWith('/international/shipments')).flush({ success: true, data: [ROW, { ...ROW, id: 's2', awbNo: 'ZZ9' }] });
      fixture.detectChanges();
      const box = el.querySelector<HTMLInputElement>('[data-search]')!;
      box.value = '  awb12';
      box.dispatchEvent(new Event('input'));
      box.value = '  awb123 ';
      box.dispatchEvent(new Event('input'));
      http.expectNone((r) => r.url.endsWith('/international/shipments'));
      vi.advanceTimersByTime(300);
      const req = http.expectOne((r) => r.url.endsWith('/international/shipments'));
      expect(req.request.params.get('q')).toBe('awb123');
      req.flush({ success: true, data: [ROW] });
      fixture.detectChanges();
      expect(el.querySelectorAll('tr[data-awb]').length).toBe(1);
      expect(el.querySelector('[data-search-note]')!.textContent).toContain("'awb123'");

      box.value = 'nobody';
      box.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(300);
      http.expectOne((r) => r.params.get('q') === 'nobody').flush({ success: true, data: [] });
      fixture.detectChanges();
      expect(el.querySelector('[data-empty]')!.textContent).toContain("No international shipments match 'nobody'");

      box.value = '';
      box.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(300);
      const all = http.expectOne((r) => r.url.endsWith('/international/shipments'));
      expect(all.request.params.has('q')).toBe(false);
      all.flush({ success: true, data: [] });
      fixture.detectChanges();
      expect(el.querySelector('[data-empty]')!.textContent).toContain('No international bookings in this period');
    } finally {
      vi.useRealTimers();
    }
  });

  it('IS028: only the latest search lands: an older, slower answer is dropped', () => {
    const { fixture, http, el } = create([AppRole.BRANCH_MANAGER]);
    http.expectOne((r) => r.url.endsWith('/international/shipments')).flush({ success: true, data: [] });
    const box = el.querySelector<HTMLInputElement>('[data-search]')!;
    box.value = 'old';
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    box.value = 'AWB123';
    box.dispatchEvent(new Event('input'));
    box.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    const [older, latest] = http.match((r) => r.url.endsWith('/international/shipments'));
    expect(older.cancelled).toBe(true);
    latest.flush({ success: true, data: [ROW] });
    fixture.detectChanges();
    expect(el.querySelector('tr[data-awb="AWB123"]')).not.toBeNull();
  });
});
