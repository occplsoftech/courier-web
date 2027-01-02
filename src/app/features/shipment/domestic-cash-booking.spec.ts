import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { DomesticCashBooking, ModeRate, actualKg, noServiceMessage, pricedModes, unavailableModes, volumetricKg } from './domestic-cash-booking';

describe('DomesticCashBooking', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  const make = () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    return f.componentInstance as unknown as Record<string, any>;
  };

  it('works out actual (per-piece grams × pieces) and volumetric (L×W×H/5000 × pieces) weight in kg', () => {
    const rows = [
      { length: 30, width: 20, height: 15, weightGrams: 800, pieces: 2 },
      { length: null, width: 10, height: 10, weightGrams: 500, pieces: 1 }
    ];
    expect(actualKg(rows)).toBeCloseTo(2.1);
    expect(volumetricKg(rows)).toBeCloseTo(3.6);
  });

  it('offers Laptop when the company has that package type, and books it on it, weighed like a parcel', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    const types = () => Array.from((f.nativeElement as HTMLElement).querySelectorAll('[aria-label="Type"] [role="radio"]')).map((b) => b.textContent!.replace(/\s+/g, ' ').trim());
    f.detectChanges();
    expect(types().some((t) => t.includes('Laptop'))).toBe(false);
    c['packageTypeOptions'].set([{ value: 'd', label: 'Document (DOC)' }, { value: 'l', label: 'Laptop (LAPTOP)' }, { value: 'nd', label: 'Non Document (NONDOC)' }]);
    f.detectChanges();
    expect(types().filter((t) => t.includes('Laptop')).length).toBe(1);

    c['setItemType']('LAPTOP');
    c['rows'].set([{ length: 40, width: 40, height: 20, weightGrams: 2300, pieces: 1 }]);
    expect(c['weightsFor'](null)).toMatchObject({ actual: 2.3, volumetric: 6.4, chargeable: 7 });
    const body = c['buildRequest']();
    expect(body.packageTypeId).toBe('l');
    expect(body.items[0]).toMatchObject({ itemName: 'Laptop', lengthCm: 40, weight: 2.3 });
    c['view'].set('single');
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('Volumetric');
    c['setItemType']('PARCEL');
    expect(c['buildRequest']().packageTypeId).toBe('nd');
  });

  it('divides L×W×H by each service type\'s own divisor, 5000 when it has none', () => {
    const rows = [{ length: 40, width: 40, height: 40, weightGrams: 2000, pieces: 1 }];
    expect(volumetricKg(rows, 4000)).toBeCloseTo(16);
    const c = make();
    c['itemType'].set('PARCEL');
    c['rows'].set(rows);
    c['divisors'].set(new Map([['svc-surface', 4000], ['svc-air', null]]));
    expect(c['weightsFor']('svc-surface').chargeable).toBeCloseTo(16);
    expect(c['weightsFor']('svc-air').chargeable).toBe(13);
    expect(c['weights']().chargeable).toBe(13); // no mode chosen yet
    c['modeId'].set('svc-surface');
    expect(c['weights']().volumetric).toBeCloseTo(16);
    c['itemType'].set('DOCUMENT');
    c['docWeightGrams'].set(250);
    expect(c['weights']().chargeable).toBe(0.25); // a document keeps its grams
  });

  it('will not leave Package Details until the size rows add up to the number of pieces', () => {
    const c = make();
    c['itemType'].set('PARCEL');
    c['numPieces'].set(3);
    c['rows'].set([{ length: 10, width: 10, height: 10, weightGrams: 400, pieces: 2 }]);
    expect(c['stepError'](1)).toBe('Pieces of same size add up to 2, but Number of Pieces is 3.');
    c['rows'].update((rs: any[]) => [...rs, { length: null, width: null, height: null, weightGrams: 300, pieces: 1 }]);
    expect(c['stepError'](1)).toBeNull();
  });

  it('tells the clerk why rates are not showing instead of a generic hint', () => {
    const c = make();
    c['itemType'].set('PARCEL');
    c['numPieces'].set(16);
    c['rows'].set([{ length: 35, width: 26, height: 28, weightGrams: 2800, pieces: 10 }]);
    vi.spyOn(c as any, 'stepError').mockImplementation(((step: number) =>
      step === 0 ? null : 'Pieces of same size add up to 10, but Number of Pieces is 16.') as any);
    expect(c['ratesBlockedBy']()).toBe('Pieces of same size add up to 10, but Number of Pieces is 16.');
  });

  it('asks for the required shipment details and 10-digit contact numbers', () => {
    const c = make();
    expect(c['stepError'](3)).toBe('Package Description is required.');
    c['d'].set({ packageDescription: 'Books', packageValue: '500', pickupName: 'A', pickupAddress: 'X', pickupContact: '98220',
      pickupAltContact: '', pickupEmail: '', deliveryName: 'B', deliveryAddress: 'Y', deliveryContact: '9819098765', deliveryAltContact: '', deliveryEmail: '' });
    expect(c['stepError'](3)).toBe('Pickup Contact Number must be exactly 10 digits.');
  });

  it('books with the typed AWB, the chosen mode and one item per size (weight in kg)', () => {
    const c = make();
    c['itemType'].set('PARCEL');
    c['awbNumber'].set(' AWB123 ');
    c['fromPincode'].set('411001');
    c['toPincode'].set('400001');
    c['toInfo'].set({ state: 'ok', areaId: 'area-1' });
    c['numPieces'].set(3);
    c['rows'].set([{ length: 30, width: 20, height: 15, weightGrams: 800, pieces: 2 }, { length: null, width: null, height: null, weightGrams: 500, pieces: 1 }]);
    c['modeId'].set('svc-air');
    c['paymentModeId'].set('pm-paid');
    c['referenceId'].set('REF-9');
    c['d'].set({ packageDescription: 'Spares', packageValue: '4500', pickupName: 'Ravi', pickupAddress: 'FC Road', pickupContact: '9822012345',
      pickupAltContact: '', pickupEmail: '', deliveryName: 'Anita', deliveryAddress: 'Marine Drive', deliveryContact: '9819098765', deliveryAltContact: '', deliveryEmail: '' });
    const body = c['buildRequest']();
    expect(body).toMatchObject({ manualShipmentNumber: 'AWB123', pickupPincode: '411001', deliveryPincode: '400001', destinationAreaId: 'area-1',
      serviceTypeId: 'svc-air', paymentModeId: 'pm-paid', declaredValue: 4500, numberOfPackages: 3, remarks: 'Ref: REF-9' });
    expect(body.items.map((i: any) => [i.quantity, i.weight])).toEqual([[2, 1.6], [1, 0.5]]);
  });

  it('QR/UPI: the company admin it was paid into is required and sent; other methods send none', () => {
    const c = make();
    c['paymentOptions'].set([{ value: 'pm-paid', label: 'Paid (PAID)' }]);
    c['paymentModeId'].set('pm-paid');
    c['upiAdmins'].set([{ userId: 'adm-1', name: 'Owner' }]);
    c['payMethod'].set('UPI_QR');
    expect(c['stepError'](4)).toContain('company admin');
    c['upiReceivedBy'].set('adm-1');
    expect(c['stepError'](4)).toBeNull();
    expect(c['upiAdminName']()).toBe('Owner');
    c['itemType'].set('PARCEL'); c['fromPincode'].set('411001'); c['toPincode'].set('400001'); c['numPieces'].set(1);
    c['rows'].set([{ length: null, width: null, height: null, weightGrams: 500, pieces: 1 }]);
    c['modeId'].set('svc-air');
    c['d'].set({ packageDescription: 'x', packageValue: '1', pickupName: 'a', pickupAddress: 'b', pickupContact: '9822012345',
      pickupAltContact: '', pickupEmail: '', deliveryName: 'c', deliveryAddress: 'd', deliveryContact: '9819098765', deliveryAltContact: '', deliveryEmail: '' });
    expect(c['buildRequest']()).toMatchObject({ paymentMethod: 'UPI_QR', paymentReceivedBy: 'adm-1' });
    c['payMethod'].set('CASH');
    expect(c['buildRequest']().paymentReceivedBy).toBeNull();
  });

  it('sends the U Code typed with the package (DLC 2), trimmed; none when blank', () => {
    const c = make();
    c['itemType'].set('PARCEL');
    c['fromPincode'].set('411001');
    c['toPincode'].set('400001');
    c['numPieces'].set(1);
    c['rows'].set([{ length: null, width: null, height: null, weightGrams: 500, pieces: 1 }]);
    c['modeId'].set('svc-air');
    c['paymentModeId'].set('pm-paid');
    const d = { packageDescription: 'Fire Extinguisher Ball', packageValue: '900', ucode: ' 1234567890 ', pickupName: 'Priya', pickupAddress: 'Pune',
      pickupContact: '9822268680', pickupAltContact: '', pickupEmail: '', deliveryName: 'Client', deliveryAddress: 'Full Address',
      deliveryContact: '9527369211', deliveryAltContact: '', deliveryEmail: '' };
    c['d'].set(d);
    expect(c['buildRequest']().ucode).toBe('1234567890');
    c['d'].set({ ...d, ucode: '  ' });
    expect(c['buildRequest']().ucode).toBeNull();
  });

  it('charges GST at the company rate from Settings (0% here), not the branch\'s', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match((r) => r.url.endsWith('/company-settings')).forEach((r) => r.flush({ success: true, data: { finance: { gstPercentage: 0 } } }));
    expect((f.componentInstance as unknown as Record<string, any>)['gstPercent']()).toBe(0);
  });

  it('shows 0% GST until the company setting loads, and stays 0% if it cannot load', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    expect(c['gstPercent']()).toBe(0);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match((r) => r.url.endsWith('/company-settings')).forEach((r) => r.flush({ success: false }, { status: 500, statusText: 'Error' }));
    expect(c['gstPercent']()).toBe(0);
  });

  it('uses the company GST % once Settings says so (18% here)', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match((r) => r.url.endsWith('/company-settings')).forEach((r) => r.flush({ success: true, data: { finance: { gstPercentage: 18 } } }));
    expect((f.componentInstance as unknown as Record<string, any>)['gstPercent']()).toBe(18);
  });

  const mode = (id: string, total: number | null, estimate: number, extra: Partial<ModeRate> = {}): ModeRate => ({
    serviceTypeId: id, label: id, total, freight: 0, oda: 0, extras: 0, gst: 0, estimate, days: null, chargeable: 5, ...extra });

  it('a cash booking still shows the rate on the modes and the money in the summary', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    c['modes'].set([mode('svc-srf', 450, 450, { label: 'Surface', freight: 400 })]);
    c['modeId'].set('svc-srf');
    c['active'].set(2);
    c['view'].set('steps');
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('Rate:');
    c['view'].set('single');
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Freight');
    expect(text).toContain('Total');
  });

  it('shows the modes that are not available under the priced ones, with the reason', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    c['modes'].set([mode('svc-srf', 450, 450, { label: 'Surface' })]);
    c['unavailable'].set(unavailableModes([mode('svc-sc', null, 0, { label: 'Surface Cargo',
      error: 'Surface Cargo service does not deliver to pincode 422009.' })]));
    c['active'].set(2);
    c['view'].set('steps');
    f.detectChanges();
    const box = (f.nativeElement as HTMLElement).querySelector('details.unavail') as HTMLDetailsElement;
    expect(box).toBeTruthy();
    expect(box.open).toBe(false);
    expect(box.textContent).toContain('Not available for this booking (1)');
    expect(box.textContent).toContain('SURFACE CARGO');
    expect(box.textContent).toContain('does not deliver to pincode 422009');
    c['modes'].set([]);
    f.detectChanges();
    expect(((f.nativeElement as HTMLElement).querySelector('details.unavail') as HTMLDetailsElement).open).toBe(true);
  });

  it('offers only the services with charges set up, cheapest first', () => {
    const shown = pricedModes([mode('air', 300, 300), mode('none', null, 0, { error: 'No rate' }), mode('zero', 0, 0), mode('surface', 120, 120)]);
    expect(shown.map((m) => m.serviceTypeId)).toEqual(['surface', 'air']);
  });

  it('lists the modes left out, by name, each with the reason', () => {
    const rates = [mode('air', 300, 300), mode('surface cargo', null, 0, { label: 'Surface Cargo', error: 'Surface Cargo service does not deliver to pincode 422009.' }),
      mode('zero', 0, 0, { label: 'Air Cargo' })];
    expect(unavailableModes(rates).map((m) => [m.label, m.error])).toEqual([
      ['Air Cargo', 'No charges set up for this destination and weight.'],
      ['Surface Cargo', 'Surface Cargo service does not deliver to pincode 422009.']]);
  });

  it('says plainly there is no service when no mode delivers to the pincode', () => {
    const off = (label: string, net: string) => mode(label, null, 0, { label, error: `${net} service does not deliver to pincode 413109.` });
    const docs = [off('Air', 'Document'), off('Surface', 'Document'), off('Premium', 'Premium')];
    expect(noServiceMessage(docs, 'DOCUMENT', '413109', 'Malshiras')).toBe(
      'No service: documents are not delivered to 413109 (Malshiras). Book it as Non-Document (Parcel), or ask an admin to switch on Document service for this pincode in the pincode master.');
    expect(noServiceMessage([off('Air', 'Air'), off('Surface', 'Surface')], 'PARCEL', '413109', null)).toBe(
      'No service: no delivery mode delivers parcels to 413109.');
    // Some other reason (no charges set up): not a "no service" case.
    expect(noServiceMessage([off('Air', 'Document'), mode('Surface', 0, 0)], 'DOCUMENT', '413109', null)).toBeNull();
    expect(noServiceMessage([], 'DOCUMENT', '413109', null)).toBeNull();
  });

  it('notes on Cargo that up to 20 kg costs the same, only below 20 kg', () => {
    const c = make();
    expect(c['cargoNote'](mode('cargo', 500, 500, { cargo: true, chargeable: 7 }))).toBe(true);
    expect(c['cargoNote'](mode('cargo', 500, 500, { cargo: true, chargeable: 20 }))).toBe(false);
    expect(c['cargoNote'](mode('air', 500, 500, { chargeable: 7 }))).toBe(false);
  });

  it('adds FOV only when ticked: 0.2% of the package value, at least ₹100, with GST, and books it', () => {
    const c = make();
    c['companyGst'].set(18);
    c['d'].update((d: any) => ({ ...d, packageValue: '125000' }));
    const m = mode('air', 1000, 1180, { freight: 1000, gst: 180 });
    expect(c['totalOf'](m)).toBe(1180);
    c['fovOn'].set(true);
    expect(c['fov']()).toBe(250);
    expect(c['totalOf'](m)).toBe(1180 + 250 + 45);
    c['d'].update((d: any) => ({ ...d, packageValue: '5000' }));
    expect(c['fov']()).toBe(100);
    expect(c['buildRequest']().insuranceApplicable).toBe(true);
  });

  it('a document has no FOV and no ODA: not ticked, not typed, not from the client\'s rule; the boxes are not offered', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    const has = (sel: string) => (f.nativeElement as HTMLElement).querySelector(sel) !== null;
    c['companyGst'].set(18);
    c['d'].update((d: any) => ({ ...d, packageValue: '125000' }));
    const m = mode('air', 1000, 1180, { freight: 1000, gst: 180 });
    c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
    c['view'].set('single');
    const fill = () => {
      c['modes'].set([m]); c['modeId'].set('air');
      f.detectChanges();
      c['modeSettings'].set({ fuelPercent: null, fuelOn: null, fovPercent: 0.2, fovValueLimit: null, fovPercentAbove: null, fovMin: 150,
        cftSurface: null, cftAir: null, codSlabs: null, minChargeableWeight: null });
      c['fovOn'].set(true); c['typedFov'].set('80'); c['typedOda'].set('250');
      f.detectChanges();
    };
    fill();
    expect(c['totalOf'](m)).toBeGreaterThan(1180);       // a parcel: both are charged
    expect(has('[data-fov]')).toBe(true);

    c['setItemType']('DOCUMENT');
    fill();
    expect(c['fovApplied']()).toBe(false);
    expect(c['fov']()).toBe(0);
    expect(c['odaOf'](m)).toBe(0);
    expect(c['totalOf'](m)).toBe(1180);
    expect(c['buildRequest']()).toMatchObject({ insuranceApplicable: null, odaCharge: null, fovCharge: null });
    expect(has('[data-fov]')).toBe(false);
    expect(has('[data-typed="oda"]')).toBe(false);
    expect(has('[data-typed="fov"]')).toBe(false);
  });

  it('ODA, FOV and fuel: filled in by the system, typed amounts replace them (with GST) and are booked; empty goes back', () => {
    const c = make();
    c['companyGst'].set(18);
    c['d'].update((d: any) => ({ ...d, packageValue: '5000' }));
    const m = mode('air', 1000, 1180, { freight: 1000, gst: 180 });
    c['modes'].set([m]); c['modeId'].set('air');
    expect(c['odaOf'](m)).toBe(0);                       // not an ODA pincode
    expect(c['buildRequest']()).toMatchObject({ odaCharge: null, fovCharge: null, fuelCharge: null });

    c['typedOda'].set('250');                             // ODA typed on a pincode that is not ODA
    expect(c['odaOf'](m)).toBe(250);
    expect(c['gstOf'](m)).toBe(225);                      // 18% of 1000 + 250
    expect(c['totalOf'](m)).toBe(1000 + 250 + 225);

    c['typedFov'].set('80');                              // FOV typed without ticking: on, at the typed amount
    expect(c['fovApplied']()).toBe(true);
    expect(c['fov']()).toBe(80);
    c['typedFuel'].set('50');
    expect(c['fuelOf'](m)).toBe(50);
    expect(c['totalOf'](m)).toBe(Math.round(1000 + 250 + 225 + 80 + 50 + (80 + 50) * 0.18));
    expect(c['buildRequest']()).toMatchObject({ odaCharge: 250, fovCharge: 80, fuelCharge: 50, insuranceApplicable: true });

    const box = { value: '' } as HTMLInputElement;         // clearing a box goes back to the system's amount
    c['setTyped'](c['typedFov'], { target: box } as unknown as Event);
    expect(c['typedFov']()).toBeNull();
    expect(c['fovApplied']()).toBe(false);
    box.value = '12a.345';
    c['setTyped'](c['typedFuel'], { target: box } as unknown as Event);
    expect(c['typedFuel']()).toBe('12.34');
  });

  it('COD: asks for the collection amount, adds 2% (min ₹100) with GST, and books the amount', () => {
    const c = make();
    c['companyGst'].set(18);
    c['paymentOptions'].set([{ value: 'pm-paid', label: 'Paid (PAID)' }, { value: 'pm-cod', label: 'Cash on Delivery (COD)' }]);
    c['paymentModeId'].set('pm-cod');
    expect(c['stepError'](4)).toBe('Enter the COD collection amount.');
    c['codAmount'].set('200001');
    expect(c['stepError'](4)).toContain('₹2,00,000');
    c['codAmount'].set('12500');
    expect(c['stepError'](4)).toBeNull();
    expect(c['codFee']()).toBe(250);
    const m = mode('air', 1000, 1180, { freight: 1000, gst: 180 });
    expect(c['totalOf'](m)).toBe(1180 + 250 + 45);
    expect(c['buildRequest']().codAmount).toBe(12500);
    c['codAmount'].set('900');
    expect(c['codFee']()).toBe(100);
    c['paymentModeId'].set('pm-paid');
    expect(c['codFee']()).toBe(0);
    expect(c['buildRequest']().codAmount).toBeNull();
  });

  it('Charges Master: ticked charges (typed amounts kept), COD from the master and untickable, all with GST, and booked', () => {
    const c = make();
    c['companyGst'].set(18);
    c['paymentOptions'].set([{ value: 'pm-paid', label: 'Paid (PAID)' }, { value: 'pm-cod', label: 'Cash on Delivery (COD)' }]);
    c['paymentModeId'].set('pm-cod');
    c['codAmount'].set('8000');
    c['chargeLines'].set([
      { code: 'HANDLING', name: 'Handling Charges', calc: 'PER_KG', value: 5, minAmount: 50, amount: 50, customerRate: false },
      { code: 'PICKUP', name: 'Pick up Charges', calc: 'FIXED', value: 100, minAmount: null, amount: 100, customerRate: false },
      { code: 'COD', name: 'COD', calc: 'PERCENT_OF_COD', value: 3, minAmount: 100, amount: 240, customerRate: true }
    ]);
    const m = mode('air', 1000, 1180, { freight: 1000, gst: 180 });
    expect(c['codFee']()).toBe(240); // the master's COD, ticked by default on COD
    expect(c['pickedCharges']()).toEqual([]);
    c['toggleCharge']('HANDLING', true);
    c['toggleCharge']('PICKUP', true);
    c['setChargeAmount']('PICKUP', { target: { value: '80' } } as unknown as Event);
    expect(c['pickedTotal']()).toBe(130);
    expect(c['totalOf'](m)).toBe(Math.round(1180 + 240 + 130 + (240 + 130) * 0.18));
    expect(c['buildRequest']().additionalCharges).toEqual([
      { code: 'HANDLING', amount: 50 }, { code: 'PICKUP', amount: 80 }, { code: 'COD', amount: null }]);
    c['toggleCharge']('COD', false);
    expect(c['codFee']()).toBe(0);
    expect(c['buildRequest']().additionalCharges).toEqual([{ code: 'HANDLING', amount: 50 }, { code: 'PICKUP', amount: 80 }]);
  });

  it('a charge not set in the Charges Master is offered at 0; typed, it is charged with GST and booked (COD too)', () => {
    const c = make();
    c['companyGst'].set(18);
    c['paymentOptions'].set([{ value: 'pm-paid', label: 'Paid (PAID)' }, { value: 'pm-cod', label: 'Cash on Delivery (COD)' }]);
    c['paymentModeId'].set('pm-cod');
    c['codAmount'].set('8000');
    c['chargeLines'].set([
      { code: 'GREEN_TAX', name: 'Green Tax', calc: 'FIXED', value: 0, minAmount: null, amount: 0, customerRate: false, active: false },
      { code: 'COD', name: 'COD', calc: 'PERCENT_OF_COD', value: 0, minAmount: null, amount: 0, customerRate: false, active: false }
    ]);
    expect(c['codFee']()).toBe(0);
    expect(c['buildRequest']().additionalCharges).toEqual([]);          // nothing typed: nothing sent
    c['toggleCharge']('GREEN_TAX', true);
    c['setChargeAmount']('GREEN_TAX', { target: { value: '60' } } as unknown as Event);
    c['setChargeAmount']('COD', { target: { value: '150' } } as unknown as Event);
    expect(c['codFee']()).toBe(150);
    const m = mode('air', 1000, 1180, { freight: 1000, gst: 180 });
    expect(c['totalOf'](m)).toBe(Math.round(1180 + 60 + 150 + (60 + 150) * 0.18));
    expect(c['buildRequest']().additionalCharges).toEqual([{ code: 'GREEN_TAX', amount: 60 }, { code: 'COD', amount: 150 }]);
  });

  it('a server without the Charges Master: COD stays 2% (min ₹100) and no additionalCharges are sent', () => {
    const c = make();
    c['paymentOptions'].set([{ value: 'pm-cod', label: 'Cash on Delivery (COD)' }]);
    c['paymentModeId'].set('pm-cod');
    c['codAmount'].set('8000');
    c['chargeLines'].set(null);
    expect(c['codFee']()).toBe(160);
    expect(c['buildRequest']().additionalCharges).toBeUndefined();
  });

  it('a credit client\'s own CFT, FOV and fuel (V195) price the booking', () => {
    const c = make();
    c['companyGst'].set(18);
    c['itemType'].set('PARCEL');
    c['rows'].set([{ length: 50, width: 40, height: 30, weightGrams: 8000, pieces: 1 }]);
    c['divisors'].set(new Map([['srf', 4000], ['air', 5000]]));
    c['airTypes'].set(new Set(['air']));
    c['clientSettings'].set({ fuelPercent: null, fuelOn: null, fovPercent: null, fovValueLimit: null, fovPercentAbove: null, fovMin: null,
      cftSurface: 2700, cftAir: 6000, codSlabs: null });
    expect(c['weightsFor']('srf').chargeable).toBe(23);
    expect(c['weightsFor']('air').chargeable).toBe(10);
    c['modeSettings'].set({ fuelPercent: 20, fuelOn: 'TOTAL', fovPercent: 0.2, fovValueLimit: 50000, fovPercentAbove: 0.1, fovMin: 100,
      cftSurface: null, cftAir: null, codSlabs: null });
    c['d'].update((d: any) => ({ ...d, packageValue: '60000' }));
    c['fovOn'].set(true);
    expect(c['fov']()).toBe(110);
    const m = mode('srf', 1000, 1180, { freight: 1000, gst: 180 });
    c['modes'].set([m]);
    c['modeId'].set('srf');
    expect(c['fuel']()).toBe(222); // 20% of (1000 + 110)
    expect(c['totalOf'](m)).toBe(Math.round(1180 + 110 + 222 + (110 + 222) * 0.18));
  });

  it('a credit client\'s minimum weight per mode: raises a light parcel only, not a document nor a partner carrier', () => {
    const c = make();
    const s = { fuelPercent: null, fuelOn: null, fovPercent: null, fovValueLimit: null, fovPercentAbove: null, fovMin: null,
      cftSurface: null, cftAir: null, codSlabs: null };
    c['itemType'].set('PARCEL');
    c['rows'].set([{ length: null, width: null, height: null, weightGrams: 2300, pieces: 1 }]);
    c['clientSettings'].set({ ...s, minChargeableWeight: 5 });
    c['modeClientSettings'].set(new Map([['crg', { ...s, minChargeableWeight: 20 }], ['prm', { ...s, minChargeableWeight: 0 }]]));
    expect(c['weightsFor']('crg')).toEqual({ actual: 2.3, volumetric: 0, chargeable: 20 });
    expect(c['weightsFor']('prm').chargeable).toBe(3);   // 0 = no minimum on this mode
    expect(c['weightsFor']('air').chargeable).toBe(5);   // its settings did not load: All Modes
    c['modeId'].set('crg');
    expect(c['minimumRaised']()).toBe(true);
    c['rows'].set([{ length: null, width: null, height: null, weightGrams: 25500, pieces: 1 }]);
    expect(c['weightsFor']('crg').chargeable).toBe(26);
    expect(c['minimumRaised']()).toBe(false);
    c['rows'].set([{ length: null, width: null, height: null, weightGrams: 2300, pieces: 1 }]);
    c['carrierKey'].set('x');
    expect(c['weightsFor']('crg').chargeable).toBe(3);
    c['carrierKey'].set(null);
    c['itemType'].set('DOCUMENT');
    c['docWeightGrams'].set(250);
    expect(c['weightsFor']('crg').chargeable).toBe(0.25);
  });

  describe("a client's CFT per mode", () => {
    const none = { fuelPercent: null, fuelOn: null, fovPercent: null, fovValueLimit: null, fovPercentAbove: null, fovMin: null,
      cftSurface: null, cftAir: null, codSlabs: null };
    const settingsUrl = (id: string) => (r: { url: string }) => r.url.includes(`/customers/${id}/settings`);
    const open = () => {
      const f = TestBed.createComponent(DomesticCashBooking);
      const c = f.componentInstance as unknown as Record<string, any>;
      f.detectChanges();
      c['serviceOptions'].set([{ value: 'svc-srf', label: 'Surface' }, { value: 'svc-prm', label: 'Premium' }]);
      c['airTypes'].set(new Set());
      c['itemType'].set('PARCEL');
      c['rows'].set([{ length: 50, width: 50, height: 50, weightGrams: 10000, pieces: 1 }]);
      c['client'].set({ id: 'cust-1', displayName: 'TACO', addresses: [] });
      f.detectChanges();
      return { f, c, http: TestBed.inject(HttpTestingController) };
    };
    const answer = (http: HttpTestingController, premiumFails = false) =>
      http.match(settingsUrl('cust-1')).forEach((r) => {
        const premium = r.request.urlWithParams.includes('svc-prm');
        if (premium && premiumFails) { r.flush({}, { status: 500, statusText: 'x' }); return; }
        r.flush({ success: true, data: { own: none, effective: { ...none, cftSurface: premium ? 5000 : 2700, cftAir: 5000 } } });
      });

    it('weighs each mode with its own CFT, as the server does when it saves', () => {
      const { c, http } = open();
      answer(http);
      expect(c['weightsFor']('svc-srf').chargeable).toBe(47);
      expect(c['weightsFor']('svc-prm').chargeable).toBe(25);
    });

    it('loads the client\'s settings and charges for the package type booked, again when it changes', () => {
      const { f, c, http } = open();
      const quote = vi.spyOn(c['chargeMaster'], 'quote');
      c['packageTypeOptions'].set([{ value: 'doc', label: 'Document' }, { value: 'nondoc', label: 'Non Document' }]);
      f.detectChanges();
      const asked = () => http.match(settingsUrl('cust-1')).filter((r) => !r.cancelled).map((r) => new URLSearchParams(r.request.urlWithParams.split('?')[1]).get('packageTypeId'));
      expect(asked()).toEqual(['nondoc', 'nondoc', 'nondoc']);
      c['itemType'].set('DOCUMENT');
      f.detectChanges();
      expect(asked()).toEqual(['doc', 'doc', 'doc']);
      c['loadChargeLines']({ serviceTypeId: 'svc-srf', freight: 100, chargeable: 1 });
      expect(quote).toHaveBeenLastCalledWith(expect.objectContaining({ packageTypeId: 'doc' }));
      c['itemType'].set('PARCEL');
      c['loadChargeLines']({ serviceTypeId: 'svc-srf', freight: 100, chargeable: 1 });
      expect(quote).toHaveBeenLastCalledWith(expect.objectContaining({ packageTypeId: 'nondoc' }));
    });

    it('falls back to the All Modes CFT for a mode whose settings did not load', () => {
      const { c, http } = open();
      answer(http, true);
      expect(c['weightsFor']('svc-prm').chargeable).toBe(47);
    });

    it('re-prices when a mode\'s CFT arrives, and drops it with the client', () => {
      const { f, c, http } = open();
      const before = c['ratesKeyNow']();
      answer(http);
      expect(c['ratesKeyNow']()).not.toBe(before);
      c['client'].set(null);
      f.detectChanges();
      expect(c['weightsFor']('svc-prm').chargeable).toBe(25); // the system's 5000
      expect(c['weightsFor']('svc-srf').chargeable).toBe(25);
    });
  });

  it('starts on Non-Document (Parcel)', () => {
    const c = make();
    expect(c['itemType']()).toBe('PARCEL');
    expect(c['itemTypes'][1].label).toBe('Non-Document (Parcel)');
  });

  it('opens a row for the remaining pieces only when the last row is committed', () => {
    const c = make();
    c['numPieces'].set(3);
    c['rows'].set([{ length: 10, width: 10, height: 10, weightGrams: 400, pieces: 2 }]);
    c['fillRemainder'](0);
    expect(c['rows']().map((r: any) => r.pieces)).toEqual([2, 1]);
    c['fillRemainder'](0); // not the last row any more
    expect(c['rows']().length).toBe(2);
  });

  it('lets the pieces box be cleared while typing instead of forcing 1 back in', () => {
    const c = make();
    c['setRow'](0, 'pieces', { target: { value: '' } } as unknown as Event);
    expect(c['rows']()[0].pieces).toBe(0);
    c['setRow'](0, 'pieces', { target: { value: '2' } } as unknown as Event);
    expect(c['rows']()[0].pieces).toBe(2);
  });

  it('gives Tab focus to the chosen option of a group, or the first when none is chosen', () => {
    const c = make();
    expect(c['roving']('b', 'b', 'a')).toBe(0);
    expect(c['roving']('b', 'a', 'a')).toBe(-1);
    expect(c['roving'](null, 'a', 'a')).toBe(0);
  });

  it('the cash page\'s Reverse shipment switch opens the credit page in reverse mode (billed To Be Billed)', () => {
    const c = make();
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    expect(c['reverse']()).toBe(false);
    c['setReverse'](true);
    expect(nav).toHaveBeenCalledWith(['/shipments/credit'], { queryParams: { reverse: 1 } });
  });

  it('a cash booking for a business client adds their own charges and FOV without ticking', () => {
    const c = make() as unknown as Record<string, any>;
    c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
    c['chargeLines'].set([
      { code: 'REVERSE_PICKUP', name: 'Reverse Pick Up Charges', calc: 'FIXED', value: 300, minAmount: null, amount: 300, customerRate: true }
    ]);
    c['modeSettings'].set({ fuelPercent: null, fuelOn: null, fovPercent: 0.2, fovValueLimit: null, fovPercentAbove: null, fovMin: 150,
      cftSurface: null, cftAir: null, codSlabs: null });
    expect(c['autoCharge']('REVERSE_PICKUP')).toBe(true);
    expect(c['fovApplied']()).toBe(true);
    c['client'].set(null);
    expect(c['autoCharge']('REVERSE_PICKUP')).toBe(false);
  });

  describe('Default rate tag', () => {
    const TITLE = "No rate set up for this customer on this service \u2014 priced at the company's default rate.";
    const services = [{ value: 'svc-srf', label: 'Surface' }, { value: 'svc-air', label: 'Air' }];
    const price = (credit: boolean, withClient: boolean) => {
      if (credit) TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      const f = TestBed.createComponent(DomesticCashBooking);
      const c = f.componentInstance as unknown as Record<string, any>;
      if (withClient) c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      f.detectChanges();
      c['serviceOptions'].set(services);
      c['pickedBranchId'].set('br-1');
      c['toInfo'].set({ state: 'ok', areaId: 'area-1' });
      c['toPincode'].set('400050');
      c['freight'].calculate = (r: { serviceTypeId: string }) =>
        of({ baseFreight: 100, odaCharge: 0, customerExtraCharges: 0, totalFreight: 100, defaultRate: r.serviceTypeId === 'svc-srf' });
      c['loadRates']();
      c['active'].set(2);
      c['view'].set('steps');
      f.detectChanges();
      return (f.nativeElement as HTMLElement).querySelectorAll('[data-default-rate]');
    };

    it('the Credit Shipment screen tags the mode priced at the default rate, only that one', () => {
      const tags = price(true, true);
      expect(tags.length).toBe(1);
      expect(tags[0].textContent?.trim()).toBe('Default rate');
      expect(tags[0].getAttribute('title')).toBe(TITLE);
      expect(tags[0].closest('.mode')?.textContent).toContain('SURFACE');
    });

    it('the Credit Shipment screen shows nothing until a credit customer is selected', () => {
      expect(price(true, false).length).toBe(0);
    });

    it('a cash booking never shows it, even if the server says defaultRate', () => {
      expect(price(false, true).length).toBe(0);
    });
  });

  describe('Rate pending (no rate set up)', () => {
    const open = (credit: boolean) => {
      if (credit) TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      const f = TestBed.createComponent(DomesticCashBooking);
      const c = f.componentInstance as unknown as Record<string, any>;
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      f.detectChanges();
      c['serviceOptions'].set([{ value: 'svc-srf', label: 'Surface' }, { value: 'svc-air', label: 'Air' }]);
      c['pickedBranchId'].set('br-1');
      c['toInfo'].set({ state: 'ok', areaId: 'area-1' });
      c['toPincode'].set('400050');
      c['freight'].calculate = (r: { serviceTypeId: string }) => of(r.serviceTypeId === 'svc-air'
        ? { baseFreight: 0, odaCharge: 0, customerExtraCharges: 0, totalFreight: 0, ratePending: true, ratePendingReason: 'Rate card X has no AIR rate.' }
        : { baseFreight: 100, odaCharge: 0, customerExtraCharges: 0, totalFreight: 100 });
      c['loadRates']();
      c['active'].set(2);
      c['view'].set('steps');
      f.detectChanges();
      return { c, el: f.nativeElement as HTMLElement };
    };

    it('Credit Shipment offers the service last, tagged, and it can be chosen', () => {
      const { c, el } = open(true);
      expect(c['modes']().map((m: { serviceTypeId: string }) => m.serviceTypeId)).toEqual(['svc-srf', 'svc-air']);
      const tag = el.querySelector('[data-rate-pending]');
      expect(tag?.textContent?.trim()).toBe('Rate pending');
      expect((tag?.closest('.mode') as HTMLButtonElement).disabled).toBe(false);
      c['modeId'].set('svc-air');
      expect(c['chosen']()?.pending).toBe(true);
    });

    it('a cash booking still leaves it out, with the reason', () => {
      const { c } = open(false);
      expect(c['modes']().map((m: { serviceTypeId: string }) => m.serviceTypeId)).toEqual(['svc-srf']);
      expect(c['unavailable']()[0].error).toBe('Rate card X has no AIR rate.');
    });
  });

  describe('Credit Shipment', () => {
    const makeCredit = () => {
      TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      return TestBed.createComponent(DomesticCashBooking).componentInstance as unknown as Record<string, any>;
    };

    it('shows no rate or amount: not on the modes, the summary or the charges (owner: credit clients are billed)', () => {
      TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      const f = TestBed.createComponent(DomesticCashBooking);
      const c = f.componentInstance as unknown as Record<string, any>;
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      f.detectChanges();   // picking the client resets the modes; price them after
      c['modes'].set([{ serviceTypeId: 'svc-srf', label: 'Surface', total: 450, freight: 400, oda: 0, extras: 0, gst: 0, estimate: 450,
        days: 3, chargeable: 5 }]);
      c['modeId'].set('svc-srf');
      c['active'].set(2);
      for (const view of ['steps', 'single']) {
        c['view'].set(view);
        f.detectChanges();
        const text = (f.nativeElement as HTMLElement).textContent ?? '';
        if (view === 'steps') expect(text).toContain('Time to Deliver: 3 days');
        else expect(text).toContain('Surface · 3 days');   // the summary names the mode, without money
        expect(text).not.toContain('Rate:');
        expect(text).not.toContain('Freight');
        expect(text).not.toContain('Total');
        expect(text).not.toMatch(/₹\s?450/);
      }
    });

    it('a company admin sees the credit client\'s rates; a branch user does not (owner)', () => {
      TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      const render = (roles: string[]) => {
        const auth = TestBed.inject(AuthService) as unknown as { _user: { set: (u: unknown) => void } };
        auth._user.set({ userId: 'u', companyId: 'c', email: 'x@y.z', displayName: 'X', roles });
        const f = TestBed.createComponent(DomesticCashBooking);
        const c = f.componentInstance as unknown as Record<string, any>;
        c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
        f.detectChanges();
        c['modes'].set([{ serviceTypeId: 'svc-srf', label: 'Surface', total: 450, freight: 400, oda: 0, extras: 0, gst: 0, estimate: 450,
          days: 3, chargeable: 5 }]);
        c['modeId'].set('svc-srf');
        c['active'].set(2);
        c['view'].set('steps');
        f.detectChanges();
        return (f.nativeElement as HTMLElement).textContent ?? '';
      };
      expect(render(['COMPANY_ADMIN'])).toContain('Rate:');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
      TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      expect(render(['BRANCH_MANAGER'])).not.toContain('Rate:');
    });

    it('has no payment step and asks for the client first', () => {
      const c = makeCredit();
      expect(c['steps']).toEqual(['Serviceability Check', 'Package Details', 'Mode of Dispatch', 'Shipment Details']);
      expect(c['stepError'](0)).toBe('Select the credit client first.');
    });

    describe('Reverse shipment', () => {
      const cust = {
        id: 'cust-9', displayName: 'Sai Pharma', companyName: 'Sai Pharma Pvt Ltd', mobile: '+91 98900 11122', email: 'ops@sai.test',
        billingAddressLine1: 'Plot 4', billingAddressLine2: 'MIDC', billingPincode: '411019',
        addresses: [
          { id: 'a-pick', status: 'ACTIVE', addressUsage: 'PICKUP', addressLine1: 'Warehouse 1', isDefaultPickup: true, isDefaultDelivery: false },
          { id: 'a-ret2', status: 'ACTIVE', addressUsage: 'DELIVERY', addressLine1: 'Returns Bay 2', isDefaultPickup: false, isDefaultDelivery: false },
          { id: 'a-ret', status: 'ACTIVE', addressUsage: 'BOTH', addressLine1: 'Returns Bay 1', landmark: 'Gate 3', isDefaultPickup: false, isDefaultDelivery: true }
        ]
      };
      const makeReverse = () => {
        TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true }, queryParamMap: { get: (k: string) => k === 'reverse' ? '1' : null } } } });
        return TestBed.createComponent(DomesticCashBooking).componentInstance as unknown as Record<string, any>;
      };

      it('opens in reverse mode from ?reverse=1 and fills the client as the receiver, default delivery address first', () => {
        const c = makeReverse();
        expect(c['reverse']()).toBe(true);
        c['fillClientSide'](cust);
        expect(c['d']()).toMatchObject({ deliveryName: 'Sai Pharma Pvt Ltd', deliveryAddress: 'Returns Bay 1, Gate 3',
          deliveryContact: '9890011122', deliveryEmail: 'ops@sai.test', pickupName: '', pickupAddress: '' });
        expect(c['toPincode']()).toBe('411019');
        expect(c['returnAddresses']().map((a: any) => a.id)).toEqual(['a-ret', 'a-ret2']);
        c['pickReturnAddress']('a-ret2');
        expect(c['d']().deliveryAddress).toBe('Returns Bay 2');
      });

      it('uses the From address and its pincode, not the billing ones, when the client has no delivery address', () => {
        const c = makeReverse();
        c['fillClientSide']({ ...cust, addresses: [], fromAddress: 'Gate 4, Chakan', fromPincode: '410501' });
        expect(c['d']().deliveryAddress).toBe('Gate 4, Chakan');
        expect(c['toPincode']()).toBe('410501');
      });

      it('a forward booking starts at the From address, else the billing address', () => {
        const forward = makeCredit();
        forward['fillClientSide']({ ...cust, addresses: [], fromAddress: 'Gate 4, Chakan' });
        expect(forward['d']().pickupAddress).toBe('Gate 4, Chakan');
        forward['fillClientSide']({ ...cust, addresses: [] });
        expect(forward['d']().pickupAddress).toBe('Plot 4, MIDC');
      });

      it('books it as a return pickup, To Be Billed to the client', () => {
        const c = makeReverse();
        c['client'].set(cust);
        c['paymentModeId'].set('pm-tbb');
        c['modeId'].set('svc-srf');
        c['toInfo'].set({ state: 'ok', areaId: 'area-1' });
        c['numPieces'].set(1);
        c['rows'].set([{ length: null, width: null, height: null, weightGrams: 900, pieces: 1 }]);
        c['d'].set({ packageDescription: 'Return', packageValue: '500', pickupName: 'Ravi', pickupAddress: 'Kothrud', pickupContact: '9819012345',
          pickupAltContact: '', pickupEmail: '', deliveryName: 'Sai Pharma', deliveryAddress: 'Returns Bay 1', deliveryContact: '9890011122', deliveryAltContact: '', deliveryEmail: '' });
        expect(c['buildRequest']()).toMatchObject({ businessCustomerId: 'cust-9', paymentModeId: 'pm-tbb', returnPickup: true,
          senderName: 'Ravi', receiverName: 'Sai Pharma' });
      });

      it('asks for the reverse pickup price, and the normal one once switched off', () => {
        const c = makeReverse();
        const sent: any[] = [];
        c['freight'].calculate = (r: any) => { sent.push(r); return of({ baseFreight: 550, totalFreight: 550 }); };
        c['serviceOptions'].set([{ value: 'svc-srf', label: 'Surface' }]);
        c['pickedBranchId'].set('br-1');
        c['client'].set(cust);
        c['fromPincode'].set('490006');
        c['toPincode'].set('411019');
        c['toInfo'].set({ state: 'ok', areaId: 'area-1' });
        c['loadRates']();
        expect(sent.length).toBeGreaterThan(0);
        expect(sent.every((r) => r.reversePickup === true && r.originPincode === '490006')).toBe(true);
        sent.length = 0;
        c['reverse'].set(false);
        c['loadRates']();
        expect(sent.length).toBeGreaterThan(0);
        expect(sent.every((r) => r.reversePickup === false)).toBe(true);
      });

      it('switching it off moves the client back to the sender and clears the receiver', () => {
        const c = makeReverse();
        c['client'].set(cust);
        c['fillClientSide'](cust);
        c['setReverse'](false);
        expect(c['reverse']()).toBe(false);
        expect(c['d']()).toMatchObject({ pickupName: 'Sai Pharma Pvt Ltd', pickupAddress: 'Warehouse 1', deliveryName: '', deliveryAddress: '' });
        expect(c['fromPincode']()).toBe('411019');
        expect(c['toPincode']()).toBe('');
        expect(c['buildRequest']().returnPickup).toBeNull();
      });

      it('the next booking keeps the client as receiver and clears the sender', () => {
        const c = makeReverse();
        c['client'].set(cust);
        c['fillClientSide'](cust);
        c['d'].update((d: any) => ({ ...d, pickupName: 'Ravi', pickupContact: '9819012345' }));
        c['continueInscan']();
        expect(c['d']()).toMatchObject({ pickupName: '', pickupContact: '', deliveryName: 'Sai Pharma Pvt Ltd' });
        expect(c['toPincode']()).toBe('411019');
      });
    });

    it("starts from the client's From pincode, else the billing pincode", () => {
      const c = makeCredit();
      const cust = { id: 'cust-9', displayName: 'Sai Pharma', mobile: '9890011122', billingPincode: '411001', addresses: [] };
      c['fillClientSide']({ ...cust, fromPincode: '411019' });
      expect(c['fromPincode']()).toBe('411019');
      c['fillClientSide']({ ...cust, fromPincode: null });
      expect(c['fromPincode']()).toBe('411001');
    });

    it('books for the client, To Be Billed', () => {
      const c = makeCredit();
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      c['paymentModeId'].set('pm-tbb');
      c['modeId'].set('svc-srf');
      c['toInfo'].set({ state: 'ok', areaId: 'area-1' });
      c['numPieces'].set(1);
      c['rows'].set([{ length: null, width: null, height: null, weightGrams: 900, pieces: 1 }]);
      c['d'].set({ packageDescription: 'Medicines', packageValue: '18000', pickupName: 'Sai Pharma', pickupAddress: 'MIDC', pickupContact: '9890011122',
        pickupAltContact: '', pickupEmail: '', deliveryName: 'City Care', deliveryAddress: 'Bandra', deliveryContact: '9819012345', deliveryAltContact: '', deliveryEmail: '' });
      expect(c['buildRequest']()).toMatchObject({ businessCustomerId: 'cust-9', paymentModeId: 'pm-tbb', serviceTypeId: 'svc-srf' });
    });

    it('an amount to collect keeps a credit booking To Be Billed', () => {
      const c = makeCredit();
      c['paymentOptions'].set([{ value: 'pm-tbb', label: 'To Be Billed (TBB)' }, { value: 'pm-cod', label: 'Cash on Delivery (COD)' }]);
      c['paymentModeId'].set('pm-tbb');
      c['setCreditCod'](true);
      expect(c['paymentModeId']()).toBe('pm-tbb');
      expect(c['isCod']()).toBe(true);
      expect(c['codError']()).toBe('Enter the amount to collect from the receiver.');
      c['codAmount'].set('3500');
      expect(c['codError']()).toBeNull();
      c['setCreditCod'](false);
      expect(c['paymentModeId']()).toBe('pm-tbb');
      expect(c['isCod']()).toBe(false);
      // Older credit bookings were saved as COD: taking the amount off bills them again.
      c['paymentModeId'].set('pm-cod');
      expect(c['isCod']()).toBe(true);
      c['setCreditCod'](false);
      expect(c['paymentModeId']()).toBe('pm-tbb');
    });

    it('the client\'s own charges and FOV are on without ticking; company-only charges stay a choice', () => {
      const c = makeCredit();
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      c['chargeLines'].set([
        { code: 'REVERSE_PICKUP', name: 'Reverse Pick Up Charges', calc: 'FIXED', value: 300, minAmount: null, amount: 300, customerRate: true },
        { code: 'TO_PAY', name: 'To-Pay Charges', calc: 'FIXED', value: 40, minAmount: null, amount: 40, customerRate: true },
        { code: 'PICKUP', name: 'Pick up Charges', calc: 'FIXED', value: 100, minAmount: null, amount: 100, customerRate: false }
      ]);
      c['modeSettings'].set({ fuelPercent: null, fuelOn: null, fovPercent: 0.2, fovValueLimit: null, fovPercentAbove: null, fovMin: 150,
        cftSurface: null, cftAir: null, codSlabs: null });
      expect(c['autoCharge']('REVERSE_PICKUP')).toBe(true);
      c['toggleCharge']('REVERSE_PICKUP', false);
      expect(c['chargeOn']('REVERSE_PICKUP')).toBe(true);   // cannot be unticked
      expect(c['chargeOn']('TO_PAY')).toBe(false);
      expect(c['chargeOn']('PICKUP')).toBe(false);
      expect(c['pickedCharges']()).toEqual([{ code: 'REVERSE_PICKUP', name: 'Reverse Pick Up Charges', amount: 300 }]);
      expect(c['fovApplied']()).toBe(true);
      expect(c['fov']()).toBe(150);
    });

    it('asks for the reverse charges only on a reverse shipment, and drops old ones from a forward edit', () => {
      const c = makeCredit();
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      const quote = vi.spyOn(c['chargeMaster'], 'quote');
      const mode = { serviceTypeId: 'svc-air', freight: 1800, chargeable: 5 };
      c['loadChargeLines'](mode);
      expect(quote).toHaveBeenLastCalledWith(expect.objectContaining({ returnPickup: false }));
      c['edit'] = { shipment: { packageTypeId: 'pkg-1' }, form: { chargeLines: [{ code: 'REVERSE_PICKUP', amount: 300 }, { code: 'PICKUP', amount: 50 }] } };
      expect(c['withSavedCharges']([]).map((l: { code: string }) => l.code)).toEqual(['PICKUP']);
      c['reverse'].set(true);
      expect(c['withSavedCharges']([]).map((l: { code: string }) => l.code)).toEqual(['REVERSE_PICKUP', 'PICKUP']);
      c['loadChargeLines'](mode);
      expect(quote).toHaveBeenLastCalledWith(expect.objectContaining({ returnPickup: true }));
    });

    it('a branch user types FOV, pickup and delivery: the set charge is filled in, and only ticked ones show a box', () => {
      TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      const f = TestBed.createComponent(DomesticCashBooking);
      const c = f.componentInstance as unknown as Record<string, any>;
      const el = f.nativeElement as HTMLElement;
      const box = (sel: string) => el.querySelector<HTMLInputElement>(sel);
      const type = (sel: string, v: string) => { const i = box(sel)!; i.value = v; i.dispatchEvent(new Event('input')); f.detectChanges(); };
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      f.detectChanges();
      c['modes'].set([{ serviceTypeId: 'svc-srf', label: 'Surface', total: 450, freight: 400, oda: 0, extras: 0, gst: 0, estimate: 450,
        days: 3, chargeable: 5 }]);
      c['modeId'].set('svc-srf');
      c['view'].set('single');
      f.detectChanges();
      const line = (code: string, amount: number, more = {}) =>
        ({ code, name: code, calc: 'FIXED', value: amount, minAmount: null, amount, customerRate: false, active: true, ...more });
      c['chargeLines'].set([line('PICKUP', 100), line('DELIVERY', 0, { active: false }), line('HANDLING', 60, { customerRate: true }),
        line('AWB', 20, { calc: 'PERCENT_OF_FREIGHT', value: 5 })]);
      f.detectChanges();
      expect(c['showRates']()).toBe(false);
      expect(box('[data-typed="fov"]')).toBeNull();
      expect(box('[data-charge="PICKUP"]')).toBeNull();

      c['toggleFov'](true);
      for (const code of ['PICKUP', 'DELIVERY', 'AWB']) c['toggleCharge'](code, true);
      f.detectChanges();
      expect(box('[data-typed="fov"]')!.value).toBe('100');
      expect(box('[data-charge="PICKUP"]')!.value).toBe('100');
      expect(box('[data-charge="DELIVERY"]')!.value).toBe('');
      expect(el.textContent).toContain('Not added until an amount is typed');
      expect(box('[data-charge="AWB"]')!.value).toBe('');   // 5% of freight would tell the freight

      type('[data-typed="fov"]', '250');
      type('[data-charge="PICKUP"]', '175');
      type('[data-charge="DELIVERY"]', '80');
      type('[data-charge="HANDLING"]', '0');
      expect(c['fov']()).toBe(250);
      expect(el.textContent).not.toContain('Not added until an amount is typed');
      expect(c['additionalCharges']()).toEqual([{ code: 'PICKUP', amount: 175 }, { code: 'DELIVERY', amount: 80 },
        { code: 'AWB', amount: 20 }, { code: 'HANDLING', amount: 0 }]);

      c['toggleFov'](false);
      f.detectChanges();
      expect(c['fovApplied']()).toBe(false);
      expect(box('[data-typed="fov"]')).toBeNull();
    });

    it('a branch user types the fuel surcharge: the client\'s % is named, its amount (which would tell the freight) is not', () => {
      TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: { credit: true } } } });
      const f = TestBed.createComponent(DomesticCashBooking);
      const c = f.componentInstance as unknown as Record<string, any>;
      const el = f.nativeElement as HTMLElement;
      const box = () => el.querySelector<HTMLInputElement>('[data-typed="fuel"]')!;
      const type = (v: string) => { box().value = v; box().dispatchEvent(new Event('input')); f.detectChanges(); };
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      f.detectChanges();
      c['modes'].set([{ serviceTypeId: 'svc-srf', label: 'Surface', total: 450, freight: 400, oda: 0, extras: 0, gst: 0, estimate: 450,
        days: 3, chargeable: 5 }]);
      c['modeId'].set('svc-srf');
      c['view'].set('single');
      f.detectChanges();
      expect(el.textContent).toContain('No fuel % set for this client');
      c['modeSettings'].set({ fuelPercent: 10, fuelOn: 'FREIGHT', fovPercent: null, fovValueLimit: null, fovPercentAbove: null, fovMin: null,
        cftSurface: null, cftAir: null, codSlabs: null });
      f.detectChanges();
      expect(el.textContent).toContain('10% (client setting)');
      expect(box().value).toBe('');
      expect(c['fuel']()).toBe(40);
      type('55');
      expect(c['fuel']()).toBe(55);
      type('');
      expect(c['typedFuel']()).toBeNull();
      expect(c['fuel']()).toBe(40);
    });

    it('the client\'s Appointment charge is added only when the clerk ticks it', () => {
      const c = makeCredit();
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      c['chargeLines'].set([
        { code: 'APPOINTMENT', name: 'Appointment Charges', calc: 'FIXED', value: 500, minAmount: null, amount: 500, customerRate: true }
      ]);
      expect(c['autoCharge']('APPOINTMENT')).toBe(false);
      expect(c['chargeOn']('APPOINTMENT')).toBe(false);
      expect(c['pickedCharges']()).toEqual([]);
      c['toggleCharge']('APPOINTMENT', true);
      expect(c['pickedCharges']()).toEqual([{ code: 'APPOINTMENT', name: 'Appointment Charges', amount: 500 }]);
    });

    it('Continue Inscan keeps the client and sender but clears the shipment', () => {
      const c = makeCredit();
      c['client'].set({ id: 'cust-9', displayName: 'Sai Pharma', addresses: [] });
      c['toPincode'].set('400001');
      c['active'].set(3);
      c['booked'].set({ id: 's1', number: 'PNQ-1' });
      c['d'].update((d: any) => ({ ...d, pickupName: 'Sai Pharma', deliveryName: 'City Care' }));
      c['continueInscan']();
      expect(c['client']().id).toBe('cust-9');
      expect(c['d']().pickupName).toBe('Sai Pharma');
      expect(c['d']().deliveryName).toBe('');
      expect(c['toPincode']()).toBe('');
      expect(c['active']()).toBe(0);
      expect(c['booked']()).toBeNull();
    });
  });

  it('shows a pincode\'s zone, area and city, and lets the destination area be picked from the pincode\'s list', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    const http = TestBed.inject(HttpTestingController);
    c['lookup']('to', '411038');
    http.expectOne((r) => r.url.endsWith('/global-masters/pincodes') && r.params.get('search') === '411038')
      .flush({ success: true, data: { content: [{ id: 'pin-1', code: '411038', zone: 'PUNE' }], page: 0, size: 5, totalElements: 1, totalPages: 1 } });
    http.expectOne((r) => r.url.endsWith('/tariff-zones/resolve')).flush({ success: true, data: { pincode: '411038', direction: 'TO', place: null, zone: null, matchedBy: null } });
    http.expectOne((r) => r.url.endsWith('/global-masters/pincodes/pin-1/areas')).flush({ success: true, data: [
      { id: 'l2', areaId: 'a-erandwane', areaName: 'Erandwane', cityName: 'Pune City', primary: false, odaApplicable: false, odaAmount: null, serviceable: true },
      { id: 'l1', areaId: 'a-kothrud', areaName: 'Kothrud', cityName: 'Pune City', primary: true, odaApplicable: false, odaAmount: null, serviceable: true }] });
    http.expectOne((r) => r.url.includes('/global-masters/pincodes/411038/geo')).flush({ success: true, data: { matched: true, areaName: 'Kothrud', cityName: 'Pune City', districtName: 'Pune' } });
    http.expectOne((r) => r.url.endsWith('/serviceability/check') && r.params.get('areaId') === 'a-kothrud').flush({ success: true, data: { serviceable: true, cityName: 'Pune City' } });

    const info = c['toInfo']();
    expect(info.areaId).toBe('a-kothrud');
    expect(info.areas.map((a: any) => a.areaName)).toEqual(['Kothrud', 'Erandwane']); // primary first
    expect(c['placeLine'](info)).toBe('Zone PUNE · Area Kothrud · City Pune City'); // no tariff zone: the pincode's own

    c['selectToArea']('a-erandwane');
    http.expectOne((r) => r.url.includes('/global-masters/pincodes/411038/geo')).flush({ success: true, data: { matched: true, areaName: 'Erandwane', cityName: 'Pune City', districtName: 'Pune' } });
    http.expectOne((r) => r.url.endsWith('/serviceability/check') && r.params.get('areaId') === 'a-erandwane').flush({ success: true, data: { serviceable: true, cityName: 'Pune City' } });
    expect(c['toInfo']()).toMatchObject({ state: 'ok', areaId: 'a-erandwane', areaName: 'Erandwane', zone: 'PUNE' });
  });

  it('shows the Region and the pincode master Zone under the pincode (Lucknow: Region REST_OF_INDIA, Zone NORTH)', () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    const http = TestBed.inject(HttpTestingController);
    c['lookup']('to', '226019');
    http.expectOne((r) => r.url.endsWith('/global-masters/pincodes') && r.params.get('search') === '226019')
      .flush({ success: true, data: { content: [{ id: 'pin-2', code: '226019', zone: 'NORTH' }], page: 0, size: 5, totalElements: 1, totalPages: 1 } });
    http.expectOne((r) => r.url.endsWith('/tariff-zones/resolve')).flush({ success: true, data: { pincode: '226019', direction: 'TO', place: null,
      zone: { id: 'z-roi', code: 'REST_OF_INDIA', name: 'Rest of India' }, matchedBy: null } });
    http.expectOne((r) => r.url.endsWith('/global-masters/pincodes/pin-2/areas')).flush({ success: true, data: [
      { id: 'l1', areaId: 'a-chinhat', areaName: 'Industria Area Chinhat', cityName: 'Lucknow', primary: true, odaApplicable: false, odaAmount: null, serviceable: true }] });
    http.expectOne((r) => r.url.includes('/global-masters/pincodes/226019/geo')).flush({ success: true, data: { matched: true, areaName: 'Industria Area Chinhat', cityName: 'Lucknow', districtName: 'Lucknow' } });
    http.expectOne((r) => r.url.endsWith('/serviceability/check')).flush({ success: true, data: { serviceable: true, cityName: 'Lucknow' } });

    expect(c['placeLine'](c['toInfo']())).toBe('Region REST_OF_INDIA · Zone NORTH · Area Industria Area Chinhat · City Lucknow');
  });

  it('final amount box: clearing it stays empty (no snap back to the system amount) and saving is refused', () => {
    TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: {} } } });
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    c['modes'].set([{ serviceTypeId: 'svc-air', label: 'AIR', total: 90, freight: 90, oda: 0, extras: 0, gst: 0, days: 1, estimate: 90, chargeable: 1 }]);
    c['modeId'].set('svc-air');
    c['view'].set('steps');
    c['active'].set(4);
    f.detectChanges();
    const box = (f.nativeElement as HTMLElement).querySelector('input[data-final-amount]') as HTMLInputElement;
    expect(box.value).toBe('90');
    const type = (v: string) => { box.value = v; box.dispatchEvent(new Event('input')); f.detectChanges(); };

    type('9');                                    // backspace once
    type('');                                     // backspace again: the box stays empty
    expect(box.value).toBe('');
    expect(c['amountError']()).toContain('Enter the final amount');
    expect(c['stepError'](4)).toContain('Enter the final amount');
    type('88');                                   // typing now gives 88, not 9088
    expect(box.value).toBe('88');
    expect(c['finalAmount']()).toBe(88);
    // 88 is within the limit (at least 81): only the reason is missing, so the reason box is the one outlined.
    expect(box.classList).not.toContain('f__i--bad');
    const reason = (f.nativeElement as HTMLElement).querySelector('input[data-amount-reason]') as HTMLInputElement;
    expect(reason.classList).toContain('f__i--bad');
    type('50');                                   // too low: the amount box is outlined
    expect(box.classList).toContain('f__i--bad');
    expect(c['amountError']()).toContain('at least ₹81');
  });

  it('final amount: not a number, more than 2 decimals and a missing reason are each refused; the summary never shows NaN', () => {
    const c = make();
    c['modes'].set([{ serviceTypeId: 'svc-air', label: 'AIR', total: 500, freight: 500, oda: 0, extras: 0, gst: 0, days: 1, estimate: 500, chargeable: 1 }]);
    c['modeId'].set('svc-air');
    const type = (v: string) => c['setEditedAmount']({ target: { value: v } });
    type('4x0');
    expect(c['amountError']()).toContain('must be a number');
    expect(c['finalAmount']()).toBe(500);
    type('460.555');
    expect(c['amountError']()).toContain('at most 2 decimals');
    type('460.50');
    expect(c['amountError']()).toBe('Enter the reason for changing the final amount.');
    c['amountReason'].set('Regular customer');
    expect(c['amountError']()).toBeNull();
    expect(c['finalAmount']()).toBe(460.5);
    c['resetAmount']();
    expect(c['amountText']()).toBeNull();
    expect(c['finalAmount']()).toBe(500);
  });

  it('Confirm in the preview checks again and refuses a wrong final amount without booking', () => {
    const c = make();
    c['modes'].set([{ serviceTypeId: 'svc-air', label: 'AIR', total: 500, freight: 500, oda: 0, extras: 0, gst: 0, days: 1, estimate: 500, chargeable: 1 }]);
    c['modeId'].set('svc-air');
    c['previewOpen'].set(true);
    c['setEditedAmount']({ target: { value: '100' } });   // far below the 10% limit
    c['confirm']();
    expect(c['previewOpen']()).toBe(false);
    TestBed.inject(HttpTestingController).expectNone((r) => r.url.endsWith('/shipments'));
  });

  it('lets the final amount be typed within the company limits, with a reason, and books it', () => {
    const c = make();
    c['modes'].set([{ serviceTypeId: 'svc-air', label: 'AIR', total: 500, freight: 400, oda: 0, extras: 23.73, gst: 76.27, days: 1, estimate: 500, chargeable: 0.5 }]);
    c['modeId'].set('svc-air');
    c['companyGst'].set(18);
    expect(c['systemAmount']()).toBe(500);
    expect(c['amountMin']()).toBe(450);   // 10% below by default
    expect(c['amountMax']()).toBe(750);   // 50% above by default

    c['editedAmount'].set(449);
    expect(c['amountError']()).toContain('at least ₹450');
    c['editedAmount'].set(460);
    expect(c['amountError']()).toBe('Enter the reason for changing the final amount.');
    expect(c['stepError'](4)).toBe('Enter the reason for changing the final amount.');
    c['amountReason'].set('Regular customer');
    expect(c['amountError']()).toBeNull();
    expect(c['finalAmount']()).toBe(460);

    c['itemType'].set('DOCUMENT');
    c['docWeightGrams'].set(500);
    c['paymentModeId'].set('pm-paid');
    c['d'].set({ packageDescription: 'Docs', packageValue: '100', pickupName: 'A', pickupAddress: 'X', pickupContact: '9822012345',
      pickupAltContact: '', pickupEmail: '', deliveryName: 'B', deliveryAddress: 'Y', deliveryContact: '9819098765', deliveryAltContact: '', deliveryEmail: '' });
    expect(c['buildRequest']()).toMatchObject({ finalAmount: 460, finalAmountReason: 'Regular customer' });

    c['resetAmount']();
    expect(c['finalAmount']()).toBe(500);
    expect(c['buildRequest']()).toMatchObject({ finalAmount: null, finalAmountReason: null });
  });
});
