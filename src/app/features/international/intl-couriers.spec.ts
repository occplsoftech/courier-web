import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { NotificationService } from '@core/services/notification.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { IntlCouriers } from './intl-couriers';

const DHL = { id: 'c-dhl', name: 'DHL', forwarder: 'DHL Express', fuelSurchargePercent: 18.5, active: true };

function create() {
  const notify = { success: vi.fn(), error: vi.fn() };
  const dialogs = { confirm: vi.fn(() => of(true)) };
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: NotificationService, useValue: notify }, { provide: DialogService, useValue: dialogs }]
  });
  const fixture = TestBed.createComponent(IntlCouriers);
  fixture.detectChanges();
  return { fixture, notify, dialogs, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

function fill(el: HTMLElement, selector: string, value: string) {
  const input = el.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('IntlCouriers', () => {
  it('adds a courier with its forwarder and fuel %, and switches one off', () => {
    const { fixture, http, el } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [DHL] });
    fixture.detectChanges();
    expect(el.textContent).toContain('DHL Express');

    fill(el, '#ic-name', ' FedEx ');
    fill(el, '#ic-fwd', 'FedEx Intl');
    fill(el, '#ic-fuel', '12.5');
    el.querySelector<HTMLElement>('[data-save] button')!.click();
    const add = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/international/couriers'));
    expect(add.request.body).toEqual({ name: 'FedEx', forwarder: 'FedEx Intl', fuelSurchargePercent: 12.5, active: true });
    add.flush({ success: true, data: { ...DHL, id: 'c2' } });
    http.expectOne((r) => r.method === 'GET').flush({ success: true, data: [DHL] });
    fixture.detectChanges();

    Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('Switch off'))!.click();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/international/couriers/c-dhl'));
    expect(put.request.body).toEqual({ name: 'DHL', forwarder: 'DHL Express', fuelSurchargePercent: 18.5, active: false });
  });

  it('refuses a fuel % over 100 without calling the server', () => {
    const { fixture, http, el, notify } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [] });
    fixture.detectChanges();
    fill(el, '#ic-name', 'UPS');
    fill(el, '#ic-fuel', '120');
    el.querySelector<HTMLElement>('[data-save] button')!.click();
    expect(notify.error).toHaveBeenCalledWith('The fuel surcharge must be between 0 and 100 %.');
    http.expectNone((r) => r.method === 'POST');
  });
});
