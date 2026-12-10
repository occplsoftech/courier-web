import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { IntlBooking } from './intl-booking';

const DHL = { id: 'c-dhl', name: 'DHL', forwarder: 'DHL Express', fuelSurchargePercent: 18.5, active: true };
const FEDEX = { id: 'c-fedex', name: 'FedEx', forwarder: null, fuelSurchargePercent: 10, active: true };

function create(roles: AppRole[] = [AppRole.BOOKING_OPERATOR]) {
  const notify = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
      { provide: AuthService, useValue: { roles: () => roles, hasAnyRole: (r: string[]) => r.some((x) => roles.includes(x as AppRole)), companyName: () => 'OCCPL' } },
      { provide: NotificationService, useValue: notify },
      { provide: MasterDataService, useValue: { options: () => of([{ value: 'b1', label: 'Pune' }]),
        pincodeGeo: () => of({ matched: true, areaName: 'Camp', cityName: 'Pune', districtName: 'Pune', stateName: 'Maharashtra' }) } }]
  });
  const fixture = TestBed.createComponent(IntlBooking);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  return { fixture, http, notify, navigate, el: fixture.nativeElement as HTMLElement };
}

function fill(el: HTMLElement, selector: string, value: string) {
  const input = el.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
}

function byLabel(el: HTMLElement, section: string, label: string): string {
  const sec = el.querySelector(`section[aria-label="${section}"]`)!;
  const lab = Array.from(sec.querySelectorAll('label')).find((l) => l.querySelector('.f__l')?.textContent?.trim().startsWith(label))!;
  const input = lab.querySelector('input, select')!;
  input.setAttribute('data-test', `${section}-${label}`);
  return `[data-test="${section}-${label}"]`;
}

describe('IntlBooking', () => {
  it('fills the forwarder and fuel % from the courier and books a cash shipment with the server-matching sums', () => {
    const { fixture, http, el, notify, navigate } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers') && r.params.get('activeOnly') === 'true')
      .flush({ success: true, data: [DHL, FEDEX] });
    fixture.detectChanges();

    fill(el, '#ib-courier', 'c-dhl');
    fill(el, '#ib-awb', 'awb 123');
    fill(el, byLabel(el, 'Consigner', 'Name'), 'Ravi Shah');
    fill(el, byLabel(el, 'Consigner', 'Contact'), '9876543210');
    fill(el, byLabel(el, 'Consigner', 'Address'), '12 MG Road');
    fill(el, byLabel(el, 'Consigner', 'Pincode'), '411001');
    fill(el, byLabel(el, 'Consignee', 'Name'), 'John Smith');
    fill(el, '#ib-country', 'GB');
    fill(el, byLabel(el, 'Consignee', 'Address'), '1 High St');
    fill(el, byLabel(el, 'Consignee', 'Contact'), '20 7946 0000');
    fill(el, 'tr[data-row="0"] input[aria-label="Boxes"]', '2');
    fill(el, 'tr[data-row="0"] input[aria-label="Weight per box"]', '3.5');
    el.querySelector<HTMLButtonElement>('[data-add-row]')!.click();
    fixture.detectChanges();
    fill(el, 'tr[data-row="1"] input[aria-label="Weight per box"]', '1');
    fill(el, 'tr[data-row="1"] input[aria-label="Length"]', '40');
    fill(el, 'tr[data-row="1"] input[aria-label="Width"]', '30');
    fill(el, 'tr[data-row="1"] input[aria-label="Height"]', '20');
    fill(el, '[data-charge="freight"]', '1000');
    fill(el, '[data-charge="other"]', '200');
    fill(el, '[data-charge="cgst"]', '126.66');
    fill(el, '[data-charge="sgst"]', '126.66');
    fixture.detectChanges();

    expect(el.querySelector<HTMLInputElement>(byLabel(el, 'Shipment', 'Forwarder'))!.value).toBe('DHL Express');
    expect(el.querySelector<HTMLInputElement>(byLabel(el, 'Consigner', 'City'))!.value).toBe('Pune');
    expect(el.querySelector('[data-total-boxes]')!.textContent).toBe('3');
    expect(el.querySelector('[data-total-chargeable]')!.textContent).toBe('11.8');
    expect(el.querySelector('[data-fuel]')!.textContent).toContain('222.00');
    expect(el.querySelector('[data-grand]')!.textContent).toContain('1,675.32');
    expect(el.querySelector('[data-petty]')).not.toBeNull();

    el.querySelector<HTMLElement>('[data-book] button')!.click();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/international/shipments'));
    expect(req.request.body).toMatchObject({
      branchId: null, direction: 'EXPORT', billType: 'CASH', courierId: 'c-dhl', awbNo: 'AWB123', customerId: null,
      consignerName: 'Ravi Shah', consignerPincode: '411001', consignerCity: 'Pune', consignerState: 'Maharashtra',
      countryCode: 'GB', countryName: 'United Kingdom', consigneeContact: '+44 20 7946 0000', payBy: 'CASH',
      packages: [{ boxes: 2, weightPerBox: 3.5, lengthCm: null, widthCm: null, heightCm: null, chargeableWeight: null },
        { boxes: 1, weightPerBox: 1, lengthCm: 40, widthCm: 30, heightCm: 20, chargeableWeight: null }],
      charges: { freight: 1000, destination: null, other: 200, cgst: 126.66, sgst: 126.66, igst: null }
    });
    req.flush({ success: true, data: { id: 's1', awbNo: 'AWB123', grandTotal: 1675.32 } });
    expect(notify.success).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/shipments/international']);
  });

  it('sends nothing until the courier, AWB and the rest are there; credit needs a customer', () => {
    const { fixture, http, el, notify } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [DHL, FEDEX] });
    fixture.detectChanges();
    el.querySelector<HTMLElement>('[data-book] button')!.click();
    expect(notify.error).toHaveBeenLastCalledWith('Choose the courier.');
    fill(el, '#ib-courier', 'c-fedex');
    fill(el, '#ib-awb', 'AB1');
    el.querySelector<HTMLElement>('[data-book] button')!.click();
    expect(notify.error.mock.lastCall![0]).toContain('airway number');
    fill(el, '#ib-awb', 'FX10001');
    el.querySelector<HTMLButtonElement>('[data-bill="CREDIT"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLElement>('[data-book] button')!.click();
    expect(notify.error).toHaveBeenLastCalledWith('A credit booking needs the customer.');
    http.expectNone((r) => r.method === 'POST');
  });

  it('tells the user when there are no couriers, with the master link for an admin', () => {
    const { fixture, http, el } = create([AppRole.COMPANY_ADMIN]);
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [] });
    fixture.detectChanges();
    expect(el.querySelector('[data-no-couriers]')!.textContent).toContain('International Couriers');
    expect(el.querySelector('#ib-branch')).not.toBeNull();
  });
});
