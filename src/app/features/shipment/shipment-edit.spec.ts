import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { signal } from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentEditForm, ShipmentResponse } from '@core/models/shipment.model';
import { DomesticCashBooking } from './domestic-cash-booking';
import { QuickBooking, readLocked } from './quick-booking';
import { ShipmentCreate, changedEwayBill, savedItems } from './shipment-create';
import { ShipmentEdit, editScreen } from './shipment-edit';
import { EditSave, SHIPMENT_EDIT, ShipmentEditContext } from './shipment-edit-context';

const shipment = (over: Partial<ShipmentResponse> = {}) => ({
  id: 's1', shipmentNumber: 'PUN-1', bookingBranchId: 'b9', bookingDate: '2026-12-01', pickupPincode: '411001', deliveryPincode: '400001', destinationAreaId: 'a2',
  senderName: 'Ravi', senderAddress: 'FC Road', senderContact: '+91 98220 12345', receiverName: 'Anita', receiverAddress: 'Marine Drive', receiverContact: '9819098765',
  serviceTypeId: 'svc', packageTypeId: 'nd', paymentModeId: 'tbb', shipmentType: 'NON_DOCUMENT', declaredValue: 500, numberOfPackages: 3, actualWeight: 1.5,
  volumetricWeight: 0, chargeableWeight: 1.5, items: [{ itemName: 'Books', quantity: 3, weight: 1, declaredValue: 400, fragile: true, dangerousGoods: false },
    { itemName: 'Pens', quantity: 1, weight: 0.5, declaredValue: 100, fragile: false, dangerousGoods: false }],
  remarks: 'Ref: R-9 · Call first', appointmentDelivery: false, insuranceApplicable: true, deliveryType: 'DOOR', status: 'BOOKED', version: 4, ewayBillRequired: false, ...over
}) as unknown as ShipmentResponse;
const form = (over: Partial<ShipmentEditForm> = {}): ShipmentEditForm => ({ screen: 'CREDIT', priceKept: false, locks: {}, warnings: [], businessCustomerId: 'c1',
  businessCustomerName: 'Sai Pharma', chargeLines: [], typedOtherCharges: 0, netAmount: 300, crossingBranchIds: [], ...over });

function context(s: ShipmentResponse, f: ShipmentEditForm) {
  const saved: EditSave[] = [];
  const ctx: ShipmentEditContext = { shipment: s, form: f, charge: null, document: false, branchId: signal(s.bookingBranchId), bookingDate: signal(s.bookingDate),
    remarks: signal('Call first'), saving: signal(false), saveLabel: signal('Save Changes'), save: (e) => saved.push(e) };
  return { ctx, saved };
}
const providers = [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations()];

describe('Cash and Credit Booking editing a saved shipment', () => {
  const make = (s: ShipmentResponse, f: ShipmentEditForm) => {
    const { ctx, saved } = context(s, f);
    TestBed.configureTestingModule({ providers: [...providers, { provide: SHIPMENT_EDIT, useValue: ctx }] });
    const fx = TestBed.createComponent(DomesticCashBooking);
    fx.detectChanges();
    return { fx, el: fx.nativeElement as HTMLElement, c: fx.componentInstance as unknown as Record<string, any>, saved };
  };

  it('opens filled with the saved values on one page, and sends them back unchanged', () => {
    const { c, el } = make(shipment(), form());
    expect(c['view']()).toBe('single');
    expect(c['credit']).toBe(true);
    expect(el.querySelector('h1')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('[data-awb]')!.value).toBe('PUN-1');
    expect(el.textContent).toContain('Save Changes');
    expect(el.querySelector('[data-book-print]')).toBeNull();
    c['toInfo'].set({ state: 'ok', areaId: 'a2' });
    const b = c['buildEdit']();
    expect(b).toMatchObject({ bookingBranchId: 'b9', senderContact: '+91 98220 12345', remarks: 'Ref: R-9 · Call first', numberOfPackages: 3, businessCustomerId: 'c1',
      packageTypeId: 'nd', paymentModeId: 'tbb', insuranceApplicable: true });
    expect(b.items.map((i: any) => [i.itemName, i.quantity, i.weight, i.declaredValue, i.fragile])).toEqual([['Books', 3, 1, 400, true], ['Pens', 1, 0.5, 100, false]]);
  });

  it('opens a laptop as Laptop, keeps its package type, and changes it with the type', () => {
    const { ctx } = context(shipment({ packageTypeId: 'l' }), form());
    TestBed.configureTestingModule({ providers: [...providers, { provide: SHIPMENT_EDIT, useValue: { ...ctx, laptop: true } }] });
    const fx = TestBed.createComponent(DomesticCashBooking);
    fx.detectChanges();
    const c = fx.componentInstance as unknown as Record<string, any>;
    c['packageTypeOptions'].set([{ value: 'd', label: 'Document (DOC)' }, { value: 'l', label: 'Laptop (LAPTOP)' }, { value: 'nd', label: 'Non Document (NONDOC)' }]);
    expect(c['itemType']()).toBe('LAPTOP');
    expect(c['buildEdit']().packageTypeId).toBe('l');
    c['setItemType']('PARCEL');
    expect(c['buildEdit']().packageTypeId).toBe('nd');
  });

  it('does not let the first price clear a typed final amount, but a change here does', () => {
    const { c, fx } = make(shipment({ paymentModeId: 'paid' }), form({ screen: 'CASH', businessCustomerId: null, systemNetAmount: 320, finalAmountReason: 'Agreed' }));
    c['modes'].set([{ serviceTypeId: 'svc', label: 'Surface', total: 271, freight: 271, oda: 0, extras: 0, gst: 0, estimate: 271, days: 2, chargeable: 1.5 }]);
    fx.detectChanges();
    expect(c['editedAmount']()).toBe(300);
    expect(c['amountReason']()).toBe('Agreed');
    c['rows'].update((r: any[]) => r.map((x) => ({ ...x, weightGrams: 900 })));
    fx.detectChanges();
    expect(c['editedAmount']()).toBeNull();
  });

  const signIn = () => (TestBed.inject(AuthService) as unknown as { _user: { set: (u: unknown) => void } })._user
    .set({ userId: 'u', companyId: 'c', email: 'x@y.z', displayName: 'X', roles: ['COMPANY_ADMIN'] });
  const type = (box: HTMLInputElement, v: string) => { box.value = v; box.dispatchEvent(new Event('input')); };

  it('the freight can be typed: GST and the total follow it, a reason is needed, and it is what is saved', () => {
    const { c, el, fx, saved } = make(shipment({ insuranceApplicable: false }), form());
    signIn();
    c['companyGst'].set(18);
    c['amountMaxUp'].set(300);
    c['roundOffRule'].set('NEAREST_FIVE');
    c['modes'].set([{ serviceTypeId: 'svc', label: 'Air', total: 885, freight: 750, oda: 0, extras: 0, gst: 135, estimate: 885, days: 1, chargeable: 10 }]);
    fx.detectChanges();
    const freight = () => el.querySelector<HTMLInputElement>('[data-freight]')!;
    const gst = () => Array.from(el.querySelectorAll('[data-gst-row] span:last-child')).reduce((t, x) => t + Number(x.textContent!.replace(/[₹,]/g, '')), 0);
    expect(freight().value).toBe('750.00');

    type(freight(), '900.50');
    fx.detectChanges();
    expect(gst()).toBeCloseTo(162.09, 2);
    expect(c['finalAmount']()).toBe(1065); // 1,062.59
    expect(el.querySelector<HTMLInputElement>('[data-final-amount]')!.value).toBe('1065');
    expect(c['amountError']()).toContain('Enter the reason');
    c['amountReason'].set('Agreed on call');
    expect(c['amountError']()).toBeNull();
    expect(c['buildEdit']()).toMatchObject({ freightAmount: 900.5, finalAmount: null, finalAmountReason: 'Agreed on call' });

    type(freight(), '');
    expect(c['amountError']()).toContain('Enter the freight');
    type(freight(), '751'); // the total rounds to the same amount: still a changed freight
    fx.detectChanges();
    expect(c['buildEdit']().freightAmount).toBe(751);

    type(el.querySelector<HTMLInputElement>('[data-final-amount]')!, '1003'); // typing the final amount takes over: +118 is 100 and 18
    fx.detectChanges();
    expect(freight().value).toBe('850.00');
    expect(gst()).toBeCloseTo(153, 2);
    expect(c['buildEdit']()).toMatchObject({ finalAmount: 1003 });
    expect(c['buildEdit']().freightAmount).toBeUndefined();

    type(freight(), '750');
    fx.detectChanges();
    expect(c['amountEdited']()).toBe(false);
    expect(c['buildEdit']()).toMatchObject({ finalAmount: null, finalAmountReason: null });
    expect(saved).toEqual([]);
  });

  it('opens with the freight and GST saved with an agreed amount', () => {
    const { ctx } = context(shipment(), form({ netAmount: 2800, systemNetAmount: 1000, finalAmountReason: 'Agreed' }));
    TestBed.configureTestingModule({ providers: [...providers, { provide: SHIPMENT_EDIT, useValue: { ...ctx, charge: { freight: 2275.42, gstAmount: 427.12 } } }] });
    signIn();
    const fx = TestBed.createComponent(DomesticCashBooking);
    fx.detectChanges();
    const c = fx.componentInstance as unknown as Record<string, any>;
    c['modes'].set([{ serviceTypeId: 'svc', label: 'Air', total: 885, freight: 750, oda: 0, extras: 0, gst: 135, estimate: 885, days: 1, chargeable: 10 }]);
    fx.detectChanges();
    expect((fx.nativeElement as HTMLElement).querySelector<HTMLInputElement>('[data-freight]')!.value).toBe('2275.42');
    expect(c['shownGst'](c['chosen']())).toBe(427.12);
    expect(c['buildEdit']()).toMatchObject({ finalAmount: 2800, finalAmountReason: 'Agreed' });
  });

  it('keeps a typed rate per kg and typed Other Charges in the price', () => {
    const { c } = make(shipment(), form({ typedOtherCharges: 50, ratePerKgOverride: 100 }));
    const rate = (id: string) => ({ serviceTypeId: id, label: id, total: 90, freight: 90, oda: 0, extras: 30, gst: 0, estimate: 120, days: null, chargeable: 1.5 });
    const [saved, other] = c['withSavedPrice']([rate('svc'), rate('air')]);
    expect([saved.freight, saved.extras]).toEqual([150, 50]);
    expect([other.freight, other.extras]).toEqual([90, 50]);
  });

  it('keeps an ODA charge typed at booking, without clearing the agreed final amount', () => {
    const { c, fx } = make(shipment(), form({ odaCharge: 75, systemNetAmount: 320, finalAmountReason: 'Agreed' }));
    const rate = { serviceTypeId: 'svc', label: 'svc', total: 90, freight: 90, oda: 0, extras: 0, gst: 0, estimate: 90, days: null, chargeable: 1.5 };
    c['modes'].set(c['withSavedPrice']([rate]));
    fx.detectChanges();
    expect(c['typedOda']()).toBe('75');
    expect(c['buildEdit']().odaCharge).toBe(75);
    expect(c['editedAmount']()).toBe(300);
    c['typedOda'].set(null);
    fx.detectChanges();
    expect(c['editedAmount']()).toBeNull();
    expect(c['buildEdit']().odaCharge).toBeNull();
  });

  it('shows a kept price on every service without asking for rates', () => {
    const { c } = make(shipment(), form({ priceKept: true, locks: { charges: 'Imported from the old software: its price is kept.' } }));
    c['serviceOptions'].set([{ value: 'svc', label: 'Surface (S)' }, { value: 'air', label: 'Air (A)' }]);
    c['loadRates']();
    expect(c['modes']().length).toBe(2);
    expect(c['systemAmount']()).toBe(300);
    TestBed.inject(HttpTestingController).expectNone((r) => r.url.includes('freight'));
  });

  describe('an old-software import', () => {
    const imported = () => make(shipment({ actualWeight: 7, chargeableWeight: 115, numberOfPackages: 6, items: [] }),
      form({ priceKept: true, bookedVia: 'OLD_SOFTWARE' }));
    const type = (el: HTMLElement, v: string) => {
      const i = el.querySelector<HTMLInputElement>('[data-charged-weight]')!;
      i.value = v;
      i.dispatchEvent(new Event('input'));
    };

    it('shows the charged weight it was imported with, and what its packages come to', () => {
      const { c, el } = imported();
      expect(el.querySelector<HTMLInputElement>('[data-charged-weight]')!.value).toBe('115');
      expect(el.querySelector('[data-charged-note]')!.textContent).toContain('come to 7 kg');
      expect(c['weights']()).toEqual({ actual: 7, volumetric: 0, chargeable: 115 });
      expect(c['minimumRaised']()).toBe(false);
    });

    it('charges what is typed, never below the packages, on the next full kg', () => {
      const { c, el, fx } = imported();
      for (const [typed, charged] of [['7', 7], ['3', 7], ['8.2', 9], ['', 7]] as const) {
        type(el, typed);
        fx.detectChanges();
        expect(c['weights']().chargeable).toBe(charged);
      }
      expect(el.querySelector('[data-charged-note]')!.textContent).not.toContain('come to');
    });

    it('shows the typed weight on the modes too', () => {
      const { c, el, fx } = imported();
      c['fromInfo'].set({ state: 'ok' });
      c['toInfo'].set({ state: 'ok', areaId: 'a2' });
      fx.detectChanges();
      c['modes'].set([{ serviceTypeId: 'svc', label: 'Surface', total: 300, freight: 300, oda: 0, extras: 0, gst: 0, estimate: 300, days: 2, chargeable: 115 }]);
      fx.detectChanges();
      expect(el.querySelector('.mode__meta--cw')!.textContent).toContain('115.000 kg');
      type(el, '7');
      fx.detectChanges();
      expect(el.querySelector('.mode__meta--cw')!.textContent).toContain('Chargeable Weight: 7.000 kg');
    });

    it('is not offered on a portal booking', () => {
      const { el } = make(shipment(), form({ priceKept: true, bookedVia: 'PORTAL' }));
      expect(el.querySelector('[data-charged-weight]')).toBeNull();
    });
  });

  it('a portal booking (kept price) shows its saved charges read-only in the Booking Summary, only to someone who sees rates', () => {
    const charge = { freight: 200, fuelCharge: 20, insuranceCharge: 10, odaCharge: 0, handlingCharge: 15, applicableCharges: 0, applicableChargeLines: [],
      otherCharges: 5, gstAmount: 45, discountAmount: 0, roundOff: 0.5, doorDeliveryCharge: 0, appointmentDeliveryCharge: 0, toPayCharge: 0, netAmount: 295.5 };
    const render = (roles: string[], hidden = false) => {
      const { ctx } = context(shipment(), form({ priceKept: true, bookedVia: 'PORTAL' as any, netAmount: 295.5 }));
      TestBed.configureTestingModule({ providers: [...providers, { provide: SHIPMENT_EDIT, useValue: { ...ctx, charge: { ...charge, amountsHidden: hidden } } }] });
      (TestBed.inject(AuthService) as unknown as { _user: { set: (u: unknown) => void } })._user
        .set({ userId: 'u', companyId: 'c', email: 'x@y.z', displayName: 'X', roles });
      const fx = TestBed.createComponent(DomesticCashBooking);
      fx.detectChanges();
      const box = (fx.nativeElement as HTMLElement).querySelector('[data-kept-breakdown]');
      TestBed.resetTestingModule();
      return box ? Array.from(box.querySelectorAll('.sum__row, .sum__tot')).map((r) => Array.from(r.children).map((x) => x.textContent!.trim()).join(' ')).join(' | ') : null;
    };
    const text = render(['COMPANY_ADMIN'])!;
    for (const part of ['Freight ₹200.00', 'Fuel Surcharge ₹20.00', 'FOV / Insurance ₹10.00', 'Handling ₹15.00', 'Other Charges ₹5.00', 'GST ₹45.00',
      'Round Off ₹0.50', 'Net Total ₹295.5']) expect(text).toContain(part);
    expect(text).not.toContain('ODA'); // nothing charged
    expect(render(['BRANCH_MANAGER'])).toBeNull(); // credit rates are company admin only
    expect(render(['COMPANY_ADMIN'], true)).toBeNull(); // the server withheld the amounts
  });

  it('changes the customer on Cash too: pick one, or clear the name for none', () => {
    const { c, el, fx } = make(shipment({ paymentModeId: 'paid' }), form({ screen: 'CASH', businessCustomerId: 'c1' }));
    const input = el.querySelector<HTMLInputElement>('[data-client-input]')!;
    const type = (v: string) => { input.value = v; input.dispatchEvent(new Event('input')); fx.detectChanges(); };
    expect(input.value).toBe('Sai Pharma');
    type('Orb');
    expect(c['stepError'](0)).toBe('Pick the customer from the list, or clear the name.');
    c['pickClient']('c2');
    TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/customers/c2'))
      .flush({ success: true, data: { id: 'c2', displayName: 'Orbit', customerCode: 'ORB', mobile: '9811100002', addresses: [] } });
    expect(c['client']().id).toBe('c2');
    expect(c['modeId']()).toBe('svc');
    expect(c['buildEdit']().businessCustomerId).toBe('c2');
    type('');
    expect(c['stepError'](0)).not.toContain('Pick the customer');
    expect(c['buildEdit']().businessCustomerId).toBeNull();
  });

  it('shows a locked field disabled, with the reason', () => {
    const { el } = make(shipment(), form({ locks: { shipmentNumber: 'Only the company admin can change this.' } }));
    expect(el.querySelector<HTMLInputElement>('[data-awb]')!.disabled).toBe(true);
    expect(el.querySelector('[data-lock="shipmentNumber"]')!.textContent).toContain('Only the company admin can change this.');
  });
});

describe('Quick Booking editing a saved shipment', () => {
  it('fills the fields, leaves the batch locks of this tab alone and keeps the sender as saved', () => {
    sessionStorage.clear();
    const s = shipment({ items: [{ itemName: 'Parcel', quantity: 2, weight: 1.5, lengthCm: 10, widthCm: 12, heightCm: 14, fragile: false, dangerousGoods: false }], remarks: 'Quick Booking' });
    const { ctx, saved } = context(s, form({ screen: 'QUICK' }));
    TestBed.configureTestingModule({ providers: [...providers, { provide: SHIPMENT_EDIT, useValue: ctx }] });
    const fx = TestBed.createComponent(QuickBooking);
    fx.detectChanges();
    const c = fx.componentInstance as unknown as Record<string, any>;
    expect(c['v']()).toMatchObject({ clientId: 'c1', awbNumber: 'PUN-1', pieces: '2', weightGrams: '1500', consigneeName: 'Anita', serviceTypeId: 'svc' });
    expect((fx.nativeElement as HTMLElement).querySelector('.lock')).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect(readLocked().values).toEqual({});
    c['from'].set({ state: 'ok' });
    c['to'].set({ state: 'ok', areaId: 'a2' });
    c['services'].set([{ value: 'svc', label: 'Surface' }]);
    c['rates'].set([{ id: 'svc', label: 'Surface', estimate: 300, extras: 0 }]);
    c['set']('consigneeName', 'Anita K');
    c['generate']();
    expect(c['error']()).toBeNull();
    expect(saved[0].body).toMatchObject({ receiverName: 'Anita K', senderAddress: 'FC Road', senderContact: '+91 98220 12345', paymentModeId: 'tbb', remarks: 'Call first' });
    expect(saved[0].body.items![0]).toMatchObject({ itemName: 'Parcel', lengthCm: 10, widthCm: 12, heightCm: 14, weight: 1.5, quantity: 2 });
    sessionStorage.clear();
  });
});

describe('Shipment Booking editing a saved shipment', () => {
  it('fills the form from the shipment, with its own branch, date and crossing', () => {
    const { ctx } = context(shipment({ appointmentDelivery: true, appointmentDate: '2026-12-09', appointmentTimeSlot: '1-2' }),
      form({ screen: 'SHIPMENT_BOOKING', businessCustomerId: null, typedOtherCharges: 25, appointmentDeliveryCharge: 70, crossingBranchIds: ['x1', 'x2'], crossingCharge: 15,
        locks: { paymentModeId: 'Already paid by Razorpay.' } }));
    TestBed.configureTestingModule({ providers: [...providers, { provide: SHIPMENT_EDIT, useValue: ctx }] });
    const fx = TestBed.createComponent(ShipmentCreate);
    fx.detectChanges();
    const c = fx.componentInstance as unknown as Record<string, any>;
    const v = c['form'].getRawValue();
    expect(v).toMatchObject({ bookingBranchId: 'b9', bookingDate: '2026-12-01', manualShipmentNumber: 'PUN-1', serviceTypeId: 'svc', crossing: true, crossingBranchIds: ['x1', 'x2'],
      crossingCharge: 15, appointmentDate: '2026-12-09', declaredValue: 500 });
    expect(c['otherCharges']()).toBe(25);
    expect(c['appointmentDeliveryCharge']()).toBe(70);
    expect(c['c']('paymentModeId').disabled).toBe(true);
    expect(c['c']('bookingDate').enabled).toBe(true);
  });

  it('puts a value saved only on the shipment on the first parcel, so the total stays', () => {
    const items = savedItems(shipment({ items: [{ itemName: 'A', quantity: 1, weight: 1 }, { itemName: 'B', quantity: 1, weight: 1, declaredValue: 100 }] as any }));
    expect(items.map((i) => i.declaredValue)).toEqual([400, 100]);
  });

  it('sends the E-Way Bill only when its details changed', () => {
    const bill = { invoiceNumber: 'INV1', invoiceDate: '2026-12-01', documentType: 'CHALLAN', transporterId: 'T' };
    expect(changedEwayBill({ invoiceNumber: 'INV1', invoiceDate: '2026-12-01', documentType: 'INVOICE' }, bill)).toBeNull();
    expect(changedEwayBill({ invoiceNumber: 'INV2', invoiceDate: '2026-12-01', documentType: 'INVOICE' }, bill))
      .toMatchObject({ invoiceNumber: 'INV2', documentType: 'CHALLAN', transporterId: 'T' });
  });
});

describe('ShipmentEdit', () => {
  const setup = async (s: ShipmentResponse, f: ShipmentEditForm, roles = ['COMPANY_ADMIN']) => {
    const params = convertToParamMap({ id: 's1' });
    TestBed.configureTestingModule({ providers: [...providers,
      { provide: ActivatedRoute, useValue: { paramMap: of(params), snapshot: { paramMap: params, queryParamMap: convertToParamMap({}), data: {} } } }] });
    const auth = TestBed.inject(AuthService);
    vi.spyOn(auth, 'hasAnyRole').mockImplementation((r) => r.some((x) => roles.includes(x as string)));
    const fx = TestBed.createComponent(ShipmentEdit);
    fx.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const c = fx.componentInstance as unknown as Record<string, any>;
    const flush = (end: string, data: unknown) => http.match((r) => r.url.endsWith(end)).forEach((r) => r.flush({ success: true, data }));
    const open = async () => {
      flush('/shipments/s1', s); flush('/edit-form', f); flush('/charges', null);
      http.match((r) => r.url.includes('payment-modes')).forEach((r) => r.flush({ success: true,
        data: { content: [{ id: 'tbb', name: 'To Be Billed', code: 'TBB' }], totalPages: 1, totalElements: 1 } }));
      http.match((r) => r.url.includes('package-types')).forEach((r) => r.flush({ success: true, data: { content: [], totalPages: 1, totalElements: 0 } }));
      await vi.waitFor(() => expect(c['loading']()).toBe(false));
      fx.detectChanges();
    };
    await open();
    return { fx, el: fx.nativeElement as HTMLElement, http, c, open };
  };

  it.each(['QUICK', 'CREDIT', 'SHIPMENT_BOOKING', 'BUSINESS_BOOKING', 'MSRTC', 'CASH'] as const)('opens a shipment billed to a client, booked on %s, on Credit Shipment', async (screen) => {
    const { el, c } = await setup(shipment(), form({ screen }));
    expect(el.querySelector('h1')!.textContent).toContain('Editing shipment');
    expect(el.querySelector('[data-edit-number]')!.textContent).toBe('PUN-1');
    expect(el.querySelector('app-domestic-cash-booking.credit')).not.toBeNull();
    expect(c['form']().screen).toBe('CREDIT');
  });

  it('a paid or walk-in shipment gets the same page with its payment section, never billed to a client', () => {
    expect(editScreen(form({ screen: 'CASH', businessCustomerId: null }), 'Paid (PAID)')).toBe('CASH');
    expect(editScreen(form({ screen: 'SHIPMENT_BOOKING', businessCustomerId: null }), 'To Pay (TOPAY)')).toBe('CASH');
    expect(editScreen(form({ screen: 'BUSINESS_BOOKING' }), 'Paid (PAID)')).toBe('CASH');
    expect(editScreen(form({ screen: 'BUSINESS_BOOKING' }), 'To Be Billed (TBB)')).toBe('CREDIT');
  });

  it('a shipment booked on Shipment Booking can still be opened there; one from Quick Booking has no such button', async () => {
    const { el, c, open } = await setup(shipment(), form({ screen: 'SHIPMENT_BOOKING' }));
    expect(el.querySelector('[data-edit-full]')!.textContent).toContain('Open in Shipment Booking');
    c['openFull']();
    await open();
    expect(el.querySelector('app-shipment-create')).not.toBeNull();
    expect(el.querySelector('[data-edit-full]')).toBeNull();
    TestBed.resetTestingModule();
    expect((await setup(shipment(), form({ screen: 'QUICK' }))).el.querySelector('[data-edit-full]')).toBeNull();
  });

  it('updates the shipment with its version, never books a new one, and opens it', async () => {
    const { c, http } = await setup(shipment(), form());
    const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c['save']({ body: { ...shipment(), businessCustomerId: 'c1' }, amount: 300 });
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/shipments/s1'));
    expect(put.request.body).toMatchObject({ version: 4, form: { bookingBranchId: 'b9', businessCustomerId: 'c1' } });
    put.flush({ success: true, data: shipment() });
    http.expectNone((r) => r.method === 'POST' && r.url.endsWith('/shipments'));
    expect(go).toHaveBeenCalledWith(['/shipments', 's1']);
  });

  it('loads the shipment again when someone else changed it first', async () => {
    const { c, http, open } = await setup(shipment(), form());
    c['save']({ body: { ...shipment(), businessCustomerId: 'c1' }, amount: 300 });
    http.expectOne((r) => r.method === 'PUT').flush({ success: false, errorCode: 'CONCURRENT_MODIFICATION' }, { status: 409, statusText: 'Conflict' });
    expect(c['loading']()).toBe(true);
    await open();
    expect(c['shipment']().shipmentNumber).toBe('PUN-1');
  });

  it('a kept price needs a reason for another amount', async () => {
    const { c, http } = await setup(shipment(), form({ priceKept: true }));
    c['keptAmount'].set('350');
    c['save']({ body: { ...shipment(), businessCustomerId: 'c1' } });
    http.expectNone((r) => r.method === 'PUT');
    c['keptReason'].set('Corrected');
    c['save']({ body: { ...shipment(), businessCustomerId: 'c1' } });
    expect(http.expectOne((r) => r.method === 'PUT').request.body.form).toMatchObject({ finalAmount: 350, finalAmountReason: 'Corrected' });
  });

  it('a kept price can be changed by its freight', async () => {
    const { c, http, fx, el } = await setup(shipment(), form({ priceKept: true }));
    expect(el.querySelector('[data-kept-freight]')).toBeNull(); // no charge on file
    c['savedFreight'].set(250);
    c['keptFreight'].set('320');
    fx.detectChanges();
    expect(el.querySelector<HTMLInputElement>('[data-kept-amount]')!.disabled).toBe(true);
    c['save']({ body: { ...shipment(), businessCustomerId: 'c1' } });
    http.expectNone((r) => r.method === 'PUT');
    c['keptReason'].set('Corrected');
    c['save']({ body: { ...shipment(), businessCustomerId: 'c1' } });
    expect(http.expectOne((r) => r.method === 'PUT').request.body.form).toMatchObject({ freightAmount: 320, finalAmount: null, finalAmountReason: 'Corrected' });
  });

  it('tells branch staff that only the company admin edits after BOOKED', async () => {
    const { el } = await setup(shipment({ status: 'IN_TRANSIT' as any }), form(), ['BRANCH_MANAGER']);
    expect(el.textContent).toContain('After BOOKED only the company admin can edit it.');
    expect(el.querySelector('app-domestic-cash-booking')).toBeNull();
  });
});
