import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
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

function create(roles: AppRole[] = [AppRole.BOOKING_OPERATOR], editId: string | null = null) {
  const notify = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
      { provide: AuthService, useValue: { roles: () => roles, hasAnyRole: (r: string[]) => r.some((x) => roles.includes(x as AppRole)), companyName: () => 'OCCPL' } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(editId ? { id: editId } : {}) } } },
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
    fill(el, byLabel(el, 'Shipment', 'Content description'), 'Cotton shirts');
    fill(el, byLabel(el, 'Shipment', 'Declared value'), '5000');
    fill(el, byLabel(el, 'Consigner', 'Name'), 'Ravi Shah');
    fill(el, byLabel(el, 'Consigner', 'Contact'), '9876543210');
    fill(el, byLabel(el, 'Consigner', 'Address'), '12 MG Road');
    fill(el, byLabel(el, 'Consigner', 'Pincode'), '411001');
    fill(el, byLabel(el, 'Consignee', 'Name'), 'John Smith');
    fill(el, '#ib-country', 'GB');
    fill(el, byLabel(el, 'Consignee', 'Address'), '1 High St');
    fill(el, byLabel(el, 'Consignee', 'City'), 'London');
    fill(el, byLabel(el, 'Consignee', 'Zip code'), 'SW1A 1AA');
    fill(el, byLabel(el, 'Consignee', 'Contact'), '20 7946 0000');
    fill(el, 'tr[data-row="0"] input[aria-label="Boxes"]', '2');
    fill(el, 'tr[data-row="0"] input[aria-label="Weight per box in grams"]', '3500');
    el.querySelector<HTMLButtonElement>('[data-add-row]')!.click();
    fixture.detectChanges();
    fill(el, 'tr[data-row="1"] input[aria-label="Weight per box in grams"]', '1000');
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
    expect(el.querySelector('tr[data-row="0"] [data-box-kg]')!.textContent).toBe('3.5 kg');
    expect(el.querySelector<HTMLInputElement>('tr[data-row="1"] input[aria-label="Chargeable weight in grams"]')!.placeholder).toBe('4800');
    expect(el.querySelector('[data-total-chargeable]')!.textContent).toBe('12');
    expect(el.querySelector('[data-fuel]')!.textContent).toContain('222.00');
    expect(el.querySelector('[data-grand]')!.textContent).toContain('1,675.32');
    expect(el.querySelector('[data-petty]')).not.toBeNull();

    el.querySelector<HTMLElement>('[data-book] button')!.click();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/international/shipments'));
    expect(req.request.body).toMatchObject({
      branchId: null, direction: 'EXPORT', billType: 'CASH', courierId: 'c-dhl', awbNo: 'AWB123', customerId: null,
      description: 'Cotton shirts', declaredValue: 5000, consigneeCity: 'London', consigneeZipcode: 'SW1A 1AA',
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

  it('IS027: an empty form is refused with an inline message per field, the summary, disabled Book and focus on the first', async () => {
    const { fixture, http, el, notify } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [DHL, FEDEX] });
    fixture.detectChanges();
    expect(el.querySelector('[data-err]')).toBeNull();

    el.querySelector<HTMLElement>('[data-book] button')!.click();
    fixture.detectChanges();
    expect(notify.error.mock.lastCall![0]).toContain('Choose the courier.');
    for (const k of ['courier', 'awb', 'description', 'declaredValue', 'cnName', 'cnContact', 'cnAddress', 'cnPincode', 'cnCity',
      'ceName', 'country', 'ceAddress', 'ceCity', 'ceZip', 'ceContact', 'row0', 'charges']) {
      expect(el.querySelector(`[data-err="${k}"]`), k).not.toBeNull();
    }
    expect(el.querySelector('#ib-courier')!.getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('[data-error-summary]')!.textContent).toContain('17 fields');
    expect(el.querySelector<HTMLButtonElement>('[data-book] button')!.disabled).toBe(true);
    await new Promise((r) => setTimeout(r));
    expect(document.activeElement).toBe(el.querySelector('#ib-courier'));
    http.expectNone((r) => r.method === 'POST');
  });

  it('IS027: formats are checked as fields are left: mobile, pincode, phone, email, KYC, zip by country, box rows', () => {
    const { fixture, http, el } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [DHL] });
    fixture.detectChanges();
    const leave = (sel: string, value: string) => {
      fill(el, sel, value);
      el.querySelector(sel)!.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
    };
    const errOf = (k: string) => el.querySelector(`[data-err="${k}"]`)?.textContent?.trim() ?? null;

    leave(byLabel(el, 'Consigner', 'Contact'), '12345');
    expect(errOf('cnContact')).toContain('10-digit Indian mobile');
    leave(byLabel(el, 'Consigner', 'Contact'), '+91 98765 43210');
    expect(errOf('cnContact')).toBeNull();
    leave(byLabel(el, 'Consigner', 'Pincode'), '01100');
    expect(errOf('cnPincode')).toContain('6 digits');
    leave('#ib-awb', 'AB1');
    expect(errOf('awb')).toContain('4 to 30');

    fill(el, '#ib-country', 'US');
    leave(byLabel(el, 'Consignee', 'Contact'), '12 34');
    expect(errOf('ceContact')).toContain('7 to 15 digits');
    leave(byLabel(el, 'Consignee', 'Contact'), '212 555 0100');
    expect(errOf('ceContact')).toBeNull();
    leave(byLabel(el, 'Consignee', 'Email'), 'john@example');
    expect(errOf('ceEmail')).toContain('valid email');
    leave(byLabel(el, 'Consignee', 'Zip code'), '');
    expect(errOf('ceZip')).toContain('zip');
    fill(el, '#ib-country', 'AE');
    fixture.detectChanges();
    expect(errOf('ceZip')).toBeNull();

    fill(el, 'select[aria-label="KYC type"]', 'PAN');
    fixture.detectChanges();
    leave('input[aria-label="KYC number"]', 'ABC12');
    expect(errOf('kycNumber')).toContain('ABCDE1234F');
    leave('input[aria-label="KYC number"]', 'abcde1234f');
    expect(errOf('kycNumber')).toBeNull();

    fill(el, 'tr[data-row="0"] input[aria-label="Weight per box in grams"]', '2000');
    fill(el, 'tr[data-row="0"] input[aria-label="Length"]', '10');
    el.querySelector<HTMLElement>('[data-book] button')!.click();
    fixture.detectChanges();
    expect(errOf('row0')).toContain('length, width and height');
    http.expectNone((r) => r.method === 'POST');
  });

  it('takes weights in whole grams and charges a higher typed weight', () => {
    const { fixture, http, el } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [DHL] });
    fixture.detectChanges();
    const box = 'tr[data-row="0"] input[aria-label="Weight per box in grams"]';
    fill(el, box, '1a250');
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>(box)!.value).toBe('1250');
    expect(el.querySelector('[data-box-kg]')!.textContent).toBe('1.25 kg');
    fill(el, 'tr[data-row="0"] input[aria-label="Chargeable weight in grams"]', '2500');
    fixture.detectChanges();
    expect(el.querySelector('[data-row-chargeable]')!.textContent).toBe('2.5 kg');
    expect(el.querySelector('[data-total-chargeable]')!.textContent).toBe('3');
  });

  it('IS027: a document needs no declared value; credit needs a customer; a server 400 shows its first field message', () => {
    const { fixture, http, el, notify } = create();
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [DHL] });
    fixture.detectChanges();
    fill(el, byLabel(el, 'Shipment', 'Product'), 'DOCUMENT');
    fill(el, '#ib-awb', 'DOC12345');
    fill(el, byLabel(el, 'Shipment', 'Content description'), 'Papers');
    fill(el, byLabel(el, 'Consigner', 'Name'), 'Ravi');
    fill(el, byLabel(el, 'Consigner', 'Contact'), '9876543210');
    fill(el, byLabel(el, 'Consigner', 'Address'), '12 MG Road');
    fill(el, byLabel(el, 'Consigner', 'Pincode'), '411001');
    fill(el, byLabel(el, 'Consignee', 'Name'), 'Ali');
    fill(el, '#ib-country', 'AE');
    fill(el, byLabel(el, 'Consignee', 'Address'), 'Tower 1');
    fill(el, byLabel(el, 'Consignee', 'City'), 'Dubai');
    fill(el, byLabel(el, 'Consignee', 'Contact'), '4 123 4567');
    fill(el, 'tr[data-row="0"] input[aria-label="Weight per box in grams"]', '500');
    fill(el, '[data-charge="freight"]', '800');
    el.querySelector<HTMLButtonElement>('[data-bill="CREDIT"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLElement>('[data-book] button')!.click();
    fixture.detectChanges();
    expect(notify.error).toHaveBeenLastCalledWith('A credit booking needs the customer.');
    http.expectNone((r) => r.method === 'POST');

    el.querySelector<HTMLButtonElement>('[data-bill="CASH"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-err]')).toBeNull();
    el.querySelector<HTMLElement>('[data-book] button')!.click();
    const req = http.expectOne((r) => r.method === 'POST');
    expect(req.request.body).toMatchObject({ product: 'DOCUMENT', declaredValue: null, consigneeZipcode: null,
      consigneeContact: '+971 4 123 4567', consignerCity: 'Pune' });
    req.flush({ success: false, message: 'Request validation failed', errors: [{ field: 'consigneeContact', message: 'Enter the consignee phone number with 7 to 15 digits.' }] },
      { status: 400, statusText: 'Bad Request' });
    expect(notify.error).toHaveBeenLastCalledWith('Enter the consignee phone number with 7 to 15 digits.');
  });

  it('tells the user when there are no couriers, with the master link for an admin', () => {
    const { fixture, http, el } = create([AppRole.COMPANY_ADMIN]);
    http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [] });
    fixture.detectChanges();
    expect(el.querySelector('[data-no-couriers]')!.textContent).toContain('International Couriers');
    expect(el.querySelector('#ib-branch')).not.toBeNull();
  });

  describe('editing a booking', () => {
    const SAVED = {
      id: 's1', branchId: 'b1', bookingDate: '2026-12-10', direction: 'IMPORT', billType: 'CASH', product: 'DOCUMENT',
      courierId: 'c-old', courierName: 'Aramex', forwarder: 'Aramex Intl', awbNo: 'AWB123', forwardNo: 'FW1', description: 'Papers', customerId: null,
      consignerName: 'Ravi', consignerContact: '9876543210', consignerAddress: '12 MG Road', consignerPincode: '411001',
      consignerState: 'Maharashtra', consignerCity: 'Pune', kycType: 'PAN', kycNumber: 'ABCDE1234F',
      consigneeName: 'John', consigneeCompany: null, consigneeAddress: '1 High St', consigneeCity: 'London', consigneeZipcode: 'SW1A 1AA',
      countryCode: 'GB', countryName: 'United Kingdom', consigneeContact: '+44 20 7946 0000', consigneeEmail: null,
      totalBoxes: 3, actualWeight: 8, chargeableWeight: 9, freight: 1000, destination: 0, ess: 0, transport: 0, clearance: 0, other: 200,
      total: 1200, fuelPercent: 12, fuelAmount: 144, subTotal: 1344, cgst: 0, sgst: 0, igst: 100, grandTotal: 1444, payBy: 'UPI', refNo: 'UTR9',
      status: 'BOOKED', shipmentStatus: 'BOOKED', cancelReason: null, createdAt: '', createdBy: null, declaredValue: 1444, version: 4, invoiceNumber: null,
      packages: [{ lineNo: 1, boxes: 2, weightPerBox: 3.5, actualWeight: 7, lengthCm: null, widthCm: null, heightCm: null, chargeableWeight: 7 },
        { lineNo: 2, boxes: 1, weightPerBox: 1, actualWeight: 1, lengthCm: null, widthCm: null, heightCm: null, chargeableWeight: 1 }]
    };
    const open = (over: object = {}, roles?: AppRole[]) => {
      const x = create(roles, 's1');
      x.http.expectOne((r) => r.url.endsWith('/international/shipments/s1')).flush({ success: true, data: { ...SAVED, ...over } });
      x.http.expectOne((r) => r.url.endsWith('/international/couriers')).flush({ success: true, data: [DHL] });
      x.fixture.detectChanges();
      return x;
    };

    it('opens filled in, keeps the booked courier and fuel %, and saves with the opened version', () => {
      const { fixture, http, el, notify, navigate } = open();
      expect(el.querySelector('h1')!.textContent).toContain('Edit International Booking');
      expect(el.querySelector<HTMLInputElement>('#ib-awb')!.readOnly).toBe(true);
      expect(el.querySelector<HTMLSelectElement>('#ib-courier')!.value).toBe('c-old');
      expect(el.querySelector<HTMLSelectElement>('#ib-country')!.value).toBe('GB');
      expect(el.querySelector<HTMLSelectElement>('#ib-payby')!.value).toBe('UPI');
      expect(el.querySelector('[data-total-chargeable]')!.textContent).toBe('9');
      const typed = (label: string) => Array.from(el.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"]`), (x) => x.value);
      expect(typed('Weight per box in grams')).toEqual(['3500', '1000']);
      expect(typed('Chargeable weight in grams')).toEqual(['', '2000']);
      expect(el.querySelector('[data-grand]')!.textContent).toContain('1,444.00');

      fill(el, byLabel(el, 'Consignee', 'Name'), 'John Smith');
      fill(el, '[data-charge="freight"]', '1100');
      fixture.detectChanges();
      el.querySelector<HTMLElement>('[data-book] button')!.click();
      const req = http.expectOne((r) => r.method === 'PUT');
      expect(req.request.url).toContain('/international/shipments/s1?version=4');
      expect(req.request.body).toMatchObject({ awbNo: 'AWB123', direction: 'IMPORT', courierId: 'c-old', bookingDate: '2026-12-10',
        consigneeName: 'John Smith', consigneeContact: '+44 20 7946 0000', declaredValue: null, payBy: 'UPI', refNo: 'UTR9', kycNumber: 'ABCDE1234F' });
      expect(req.request.body.charges).toMatchObject({ freight: 1100, other: 200, igst: 100 });
      expect(req.request.body.packages.map((p: { weightPerBox: number }) => p.weightPerBox)).toEqual([3.5, 1]);
      expect(req.request.body.packages.map((p: { chargeableWeight: number | null }) => p.chargeableWeight)).toEqual([null, 2]);
      req.flush({ success: true, data: { ...SAVED, grandTotal: 1556 } });
      expect(notify.success).toHaveBeenCalledWith(expect.stringContaining('Saved AWB123'));
      expect(navigate).toHaveBeenCalledWith(['/shipments/international']);
    });

    it("uses another courier's own fuel %, and keeps the branch fixed for an admin", () => {
      const { fixture, el } = open({}, [AppRole.COMPANY_ADMIN]);
      expect(el.querySelector<HTMLSelectElement>('#ib-branch')!.disabled).toBe(true);
      expect(el.querySelector<HTMLSelectElement>('#ib-branch')!.value).toBe('b1');
      fill(el, '#ib-courier', 'c-dhl');
      fixture.detectChanges();
      expect(el.querySelector('[data-fuel]')!.textContent).toContain('222.00');
    });

    it('cannot be saved once it has left Booked, and says which invoice it is on', () => {
      const { http, el } = open({ shipmentStatus: 'IN_TRANSIT', invoiceNumber: 'PF/1' });
      expect(el.querySelector('[data-edit-blocked]')).not.toBeNull();
      expect(el.querySelector('[data-edit-invoice]')!.textContent).toContain('PF/1');
      expect(el.querySelector<HTMLButtonElement>('[data-book] button')!.disabled).toBe(true);
      http.expectNone((r) => r.method === 'PUT');
    });

    it("shows the server's reason when the booking cannot be opened", () => {
      const { fixture, http, el } = create(undefined, 's1');
      http.expectOne((r) => r.url.endsWith('/international/shipments/s1')).flush({ message: 'International shipment not found' }, { status: 404, statusText: 'Not Found' });
      fixture.detectChanges();
      expect(el.querySelector('[data-edit-loading]')!.textContent).toContain('not found');
      expect(el.querySelector('[data-book]')).toBeNull();
    });
  });
});
