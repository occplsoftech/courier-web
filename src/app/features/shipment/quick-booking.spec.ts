import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { QuickBooking, readLocked } from './quick-booking';

describe('QuickBooking', () => {
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  });
  afterEach(() => sessionStorage.clear());

  const make = () => {
    const f = TestBed.createComponent(QuickBooking);
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any> };
  };

  it('starts with the batch (client, consignor, sender pincode, parcel type) locked', () => {
    const { c } = make();
    expect(['clientId', 'consignorName', 'fromPincode', 'parcelType'].every((k) => c['isLocked'](k))).toBe(true);
    expect(c['isLocked']('pieces')).toBe(false);
  });

  it('"This parcel" starts with the Shipment No, then Pieces and Weight', () => {
    const f = TestBed.createComponent(QuickBooking);
    f.detectChanges();
    const ids = Array.from((f.nativeElement as HTMLElement).querySelectorAll('section[aria-label="This parcel"] input[data-qi]')).map((e) => e.id);
    expect(ids.slice(0, 3)).toEqual(['qi-awbNumber', 'qi-pieces', 'qi-weightGrams']);
  });

  it('keeps only locked fields in this tab\'s session storage, and brings them back on the next visit', () => {
    const { f, c } = make();
    c['set']('consignorName', 'Sai Pharma');
    c['set']('consigneeName', 'City Care');
    c['toggleLock']('clientId');
    f.detectChanges();
    expect(readLocked().values).toEqual({ consignorName: 'Sai Pharma', fromPincode: '', parcelType: 'PARCEL' });
    expect(readLocked().locks['clientId']).toBe(false);

    const again = make().c;
    expect(again['v']().consignorName).toBe('Sai Pharma');
    expect(again['v']().consigneeName).toBe('');
    expect(again['isLocked']('clientId')).toBe(false);
  });

  it('clears unlocked fields for the next parcel; Unlock all forgets every lock', () => {
    const { f, c } = make();
    c['set']('consignorName', 'Sai Pharma');
    c['set']('pieces', '2');
    c['clearForNext']();
    expect(c['v']().consignorName).toBe('Sai Pharma');
    expect(c['v']().pieces).toBe('');
    c['unlockAll']();
    f.detectChanges();
    expect(c['lockedCount']()).toBe(0);
  });

  it('asks for what is missing, in form order, before booking', () => {
    const { c } = make();
    expect(c['missing']()).toBe('Select the credit client.');
    c['set']('clientId', 'cust-1');
    c['set']('consignorName', 'Sai Pharma');
    c['from'].set({ state: 'ok', city: 'Pune' });
    expect(c['missing']()).toBe('No of Pieces is required.');
  });

  it('books To Be Billed for the client: one item, weight in kg, typed AWB', () => {
    const { c } = make();
    c['tbbModeId'] = 'pm-tbb';
    c['branchId'] = 'br-1';
    c['client'].set({ id: 'cust-1', displayName: 'Sai Pharma', mobile: '+91 98900 11122', billingAddressLine1: 'MIDC Bhosari', billingCity: 'Pune' });
    c['to'].set({ state: 'ok', city: 'Mumbai', areaId: 'area-9' });
    c['v'].set({ clientId: 'cust-1', consignorName: 'Sai Pharma', fromPincode: '411026', parcelType: 'PARCEL', pieces: '2', weightGrams: '1500', lengthCm: '', widthCm: '', heightCm: '',
      awbNumber: ' AWB77 ', declaredValue: '4000', consigneeName: 'City Care', toPincode: '400050', consigneeAddress: '12 Hill Rd', consigneePhone: '9819012345' });
    const body = c['buildRequest']('svc-1');
    expect(body.codAmount).toBeNull();
    c['from'].set({ state: 'ok', city: 'Pune' });
    c['set']('collectAmount', '981901234');
    expect(c['missing']()).toContain('mobile number');
    c['set']('collectAmount', '3500');
    expect(c['collectError']()).toBeNull();
    expect(c['buildRequest']('svc-1')).toMatchObject({ codAmount: 3500, paymentModeId: body.paymentModeId });
    expect(body).toMatchObject({ manualShipmentNumber: 'AWB77', businessCustomerId: 'cust-1', paymentModeId: 'pm-tbb', serviceTypeId: 'svc-1',
      senderContact: '9890011122', senderAddress: 'MIDC Bhosari, Pune', destinationAreaId: 'area-9', declaredValue: 4000, numberOfPackages: 2 });
    expect(body.items).toEqual([{ itemName: 'Parcel', quantity: 2, weight: 1.5, declaredValue: 4000 }]);
    c['client'].set({ ...c['client'](), fromAddress: 'Gate 4, Chakan' });
    expect(c['buildRequest']('svc-1').senderAddress).toBe('Gate 4, Chakan');
  });

  it('books a laptop on the Laptop package type, offered only when the company has it', () => {
    const { f, c } = make();
    const shown = () => Array.from((f.nativeElement as HTMLElement).querySelectorAll('[aria-label="Parcel type"] [role="radio"]')).some((b) => b.textContent!.includes('Laptop'));
    f.detectChanges();
    expect(shown()).toBe(false);
    c['packageTypes'].set([{ value: 'd', label: 'Document (DOC)' }, { value: 'l', label: 'Laptop (LAPTOP)' }, { value: 'nd', label: 'Non Document (NONDOC)' }]);
    f.detectChanges();
    expect(shown()).toBe(true);
    c['set']('parcelType', 'LAPTOP');
    c['set']('pieces', '1');
    const body = c['buildRequest']('svc-1');
    expect(body.packageTypeId).toBe('l');
    expect(body.items[0].itemName).toBe('Laptop');
  });

  it('the credit client is picked by typing part of the name or code, then arrows and Enter', () => {
    const { f, c } = make();
    c['clients'].set([{ value: 'cust-1', label: 'Sai Pharma (OCCPL0001)' }, { value: 'cust-2', label: 'Schindler India (OCCPL0002)' },
      { value: 'cust-3', label: 'City Care (OCCPL0003)' }]);
    c['pickClient'] = (id: string) => c['set']('clientId', id);
    const input = (f.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#qi-clientId')!;
    expect(input.tagName).toBe('INPUT');
    input.value = 'occpl000';
    input.dispatchEvent(new Event('input'));
    f.detectChanges();
    expect(c['clientMatches']().length).toBe(3);
    input.value = 'sch';
    input.dispatchEvent(new Event('input'));
    f.detectChanges();
    expect(c['clientMatches']().map((o: { value: string }) => o.value)).toEqual(['cust-2']);
    expect((f.nativeElement as HTMLElement).querySelectorAll('.cb__opt').length).toBe(1);
    c['onClientKey'](new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(c['v']().clientId).toBe('cust-2');
    expect(c['clientQuery']()).toBe('Schindler India (OCCPL0002)');
  });

  it('typing over the picked client un-picks it; Enter with no match stays on the box', () => {
    const { c } = make();
    c['clients'].set([{ value: 'cust-1', label: 'Sai Pharma (OCCPL0001)' }]);
    c['pickClient'] = (id: string) => c['set']('clientId', id);
    c['chooseClient']({ value: 'cust-1', label: 'Sai Pharma (OCCPL0001)' });
    c['onClientQuery']({ target: { value: 'zzz' } });
    expect(c['v']().clientId).toBe('');
    const e = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    c['onClientKey'](e);
    expect(e.defaultPrevented).toBe(true);
  });

  it('the address is a text box: Enter moves on, Shift+Enter keeps a new line', () => {
    const { f, c } = make();
    const ta = (f.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>('#qi-consigneeAddress')!;
    expect(ta.tagName).toBe('TEXTAREA');
    const shift = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true });
    Object.defineProperty(shift, 'target', { value: ta });
    c['onKey'](shift);
    expect(shift.defaultPrevented).toBe(false);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    Object.defineProperty(enter, 'target', { value: ta });
    c['onKey'](enter);
    expect(enter.defaultPrevented).toBe(true);
  });

  it('"Booked this session" shows 20 at a time and the next 20 when the list is scrolled to its bottom', () => {
    const rows = Array.from({ length: 45 }, (_, i) => ({ awb: 'AWB' + (45 - i), id: 's' + i, consignee: 'C' + i, to: 'Pune 411001', pieces: 1, kg: 1, at: '10:00' }));
    sessionStorage.setItem('cs.quickBooking.done', JSON.stringify(rows));
    const { f } = make();
    const el = f.nativeElement as HTMLElement;
    const count = () => el.querySelectorAll('[data-qb-list] tbody tr').length;
    expect(count()).toBe(20);
    expect(el.querySelector('[data-qb-pager]')?.textContent).toContain('Showing 20 of 45');

    const list = el.querySelector('[data-qb-list]') as HTMLElement;
    Object.defineProperty(list, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(list, 'clientHeight', { value: 500, configurable: true });
    list.scrollTop = 200;                                              // not at the bottom yet
    list.dispatchEvent(new Event('scroll'));
    f.detectChanges();
    expect(count()).toBe(20);
    list.scrollTop = 480;                                              // at the bottom: the next 20
    list.dispatchEvent(new Event('scroll'));
    f.detectChanges();
    expect(count()).toBe(40);
    list.dispatchEvent(new Event('scroll'));                           // the last 5
    f.detectChanges();
    expect(count()).toBe(45);
    expect(el.querySelector('[data-qb-pager]')?.textContent).toContain('All 45 shown');
    expect(el.querySelector('[data-qb-list] tbody tr td a')?.textContent).toBe('AWB45');   // newest first
  });


  /** A parcel ready to book except for the service. */
  const ready = (c: Record<string, any>) => {
    c['tbbModeId'] = 'pm-tbb';
    c['branchId'] = 'br-1';
    c['client'].set({ id: 'cust-1', displayName: 'Sai Pharma', mobile: '9890011122' });
    c['from'].set({ state: 'ok', city: 'Pune' });
    c['to'].set({ state: 'ok', city: 'Mumbai', areaId: 'area-9' });
    c['v'].set({ clientId: 'cust-1', consignorName: 'Sai Pharma', fromPincode: '411026', parcelType: 'PARCEL', pieces: '1', weightGrams: '1500', lengthCm: '', widthCm: '', heightCm: '',
      awbNumber: '', declaredValue: '4000', consigneeName: 'City Care', toPincode: '400050', consigneeAddress: '12 Hill Rd', consigneePhone: '9819012345',
      serviceTypeId: '' });
  };
  const RATES = [
    { id: 'air', label: 'AIR', estimate: 640, days: 2 },
    { id: 'sfc', label: 'SURFACE CARGO', estimate: 210, days: 5 },
    { id: 'prm', label: 'PRM', estimate: null, error: 'No rate for this destination.' }
  ];

  it('works out L x B x H weight per service (the client\'s CFT first), prices the higher one and books the size', () => {
    const { f, c } = make();
    ready(c);
    const sent: any[] = [];
    c['freight'].calculate = (r: any) => { sent.push(r); return of({ baseFreight: 100, totalFreight: 100 }); };
    c['services'].set([{ value: 'air', label: 'Air' }, { value: 'sfc', label: 'Surface' }]);
    f.detectChanges();   // the client's settings are asked for (and reset) here
    c['volumetrics'].set(new Map([['air', { divisor: 5000, air: true }], ['sfc', { divisor: 4500, air: false }]]));
    c['cfts'].set(new Map([['', { cftSurface: 4000 }]]));
    c['v'].update((v: any) => ({ ...v, pieces: '2', lengthCm: '40', widthCm: '30', heightCm: '20' }));
    c['priceServices'](c['rateSeq']);
    // 40 x 30 x 20 x 2 = 48,000: / 5000 = 9.6 kg by air, / 4000 = 12 kg on the client's surface CFT.
    expect(sent.map((r) => [r.serviceTypeId, r.chargeableWeight, r.originPincode])).toEqual([['air', 10, '411026'], ['sfc', 12, '411026']]);
    expect(c['weightsFor']('air')).toMatchObject({ actual: 1.5, volumetric: 9.6, chargeable: 10 });
    expect(c['buildRequest']('air').items[0]).toMatchObject({ quantity: 2, weight: 1.5, lengthCm: 40, widthCm: 30, heightCm: 20 });
    c['set']('serviceTypeId', 'air');
    f.detectChanges();
    const line = (f.nativeElement as HTMLElement).querySelector('[data-qb-weights]')!.textContent!.replace(/\s+/g, ' ');
    expect(line).toContain('9.600 kg');
    expect(line).toContain('Chargeable: 10 kg');
  });

  it('the size is optional, but not half typed; a heavy parcel stays on its actual weight and a document has no size', () => {
    const { f, c } = make();
    ready(c);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('#qi-lengthCm')).not.toBeNull();
    expect(c['sizeError']()).toBeNull();
    expect(c['buildRequest']('air').items[0].lengthCm).toBeUndefined();
    c['set']('lengthCm', '10');
    expect(c['missing']()).toBe('Enter length, breadth and height, or leave all three empty.');
    c['set']('widthCm', '10');
    c['set']('heightCm', '10');
    expect(c['sizeError']()).toBeNull();
    expect(c['weights']()).toMatchObject({ volumetric: 0.2, chargeable: 2 });
    c['set']('parcelType', 'DOCUMENT');
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('#qi-lengthCm')).toBeNull();
    expect(c['weights']()).toMatchObject({ volumetric: 0, chargeable: 1.5 });
    expect(c['buildRequest']('air').items[0].lengthCm).toBeUndefined();
  });

  it('shows every rated service as a card, cheapest first, and the ones with no rate below', () => {
    vi.spyOn(TestBed.inject(AuthService), 'seesCreditAmounts').mockReturnValue(true);
    const { f, c } = make();
    ready(c);
    c['rates'].set(RATES);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const cards = Array.from(el.querySelectorAll('[data-svc]')).map((b) => b.querySelector('.svc__name')?.textContent?.trim());
    expect(cards).toEqual(['inventory_2SURFACE CARGO', 'flightAIR']);
    expect(el.querySelector('[data-svc] .svc__low')?.textContent).toContain('Lowest');
    expect(el.querySelector('.svc__off')?.textContent).toContain('PRM');
  });

  it('with no service rated, says why under the list, one line per reason', () => {
    const { f, c } = make();
    ready(c);
    c['rates'].set([
      { id: 'air', label: 'AIR', estimate: null, error: 'Rate card CUST01 has no AIR NON_DOC rate to zone X_PUNE or WEST.' },
      { id: 'sfc', label: 'SURFACE', estimate: null, error: 'Rate card CUST01 has no SURFACE NON_DOC rate to zone X_PUNE or WEST.' },
      { id: 'trn', label: 'TRAIN', estimate: null, error: 'Rate card CUST01 has no AIR NON_DOC rate to zone X_PUNE or WEST.' }
    ]);
    f.detectChanges();
    const why = Array.from((f.nativeElement as HTMLElement).querySelectorAll('[data-no-rate-why] li')).map((li) => li.textContent?.trim());
    expect(why).toEqual(['AIR, TRAIN: Rate card CUST01 has no AIR NON_DOC rate to zone X_PUNE or WEST.',
      'SURFACE: Rate card CUST01 has no SURFACE NON_DOC rate to zone X_PUNE or WEST.']);

    c['rates'].set(RATES);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('[data-no-rate-why]')).toBeNull();
  });

  it('shows the rate (always To Be Billed) only to a user who sees credit amounts', () => {
    const asUser = (sees: boolean) => {
      vi.spyOn(TestBed.inject(AuthService), 'seesCreditAmounts').mockReturnValue(sees);
      const { f, c } = make();
      ready(c);
      c['rates'].set(RATES);
      f.detectChanges();
      return f.nativeElement as HTMLElement;
    };
    const el = asUser(false);
    expect(el.querySelectorAll('[data-svc]').length).toBe(2);           // the services can still be picked
    expect(el.querySelector('[data-svc-price]')).toBeNull();
    expect(el.querySelector('[data-qb-services]')!.textContent).not.toContain('₹');
    expect(el.querySelector('.svc__low')).toBeNull();
    vi.restoreAllMocks();
    const admin = asUser(true);
    expect(admin.querySelector('[data-svc-price]')?.textContent).toContain('₹210');
  });

  it('selects the cheapest service by default when the rates arrive; another card can be picked', () => {
    const { c } = make();
    ready(c);
    c['services'].set([{ value: 'air', label: 'AIR' }, { value: 'sfc', label: 'SURFACE CARGO' }, { value: 'prm', label: 'PRM' }]);
    const price: Record<string, number> = { air: 540, sfc: 180, prm: 0 };
    c['freight'].calculate = (r: { serviceTypeId: string }) =>
      of({ baseFreight: price[r.serviceTypeId], odaCharge: 0, customerExtraCharges: 0, totalFreight: price[r.serviceTypeId] });
    c['priceServices'](c['rateSeq']);
    expect(c['availableRates']().map((r: { id: string }) => r.id)).toEqual(['sfc', 'air']);
    expect(c['availableRates']()[0].estimate).toBe(212);                     // 180 + 18% GST
    expect(c['v']().serviceTypeId).toBe('sfc');
    c['pickService']('air');
    c['priceServices'](c['rateSeq']);                                        // re-priced (e.g. weight changed): the pick stays
    expect(c['v']().serviceTypeId).toBe('air');
  });

  it('prices with the client\'s own GST %, and says IGST or CGST + SGST', () => {
    const { f, c } = make();
    ready(c);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match((r) => r.url.includes('/customer-gst/')).forEach((r) => r.flush({ success: true, data: { gstPercent: 12, intraState: true } }));
    c['services'].set([{ value: 'sfc', label: 'SURFACE' }]);
    c['freight'].calculate = () => of({ baseFreight: 100, odaCharge: 0, customerExtraCharges: 0, totalFreight: 100 });
    c['priceServices'](c['rateSeq']);
    expect(c['rates']()[0].estimate).toBe(112);
    expect(c['gstNote']()).toBe('CGST 6% + SGST 6%');
  });

  it('tags the service priced at the default rate, not the others, and it can still be booked', () => {
    vi.spyOn(TestBed.inject(AuthService), 'seesCreditAmounts').mockReturnValue(true);
    const { f, c } = make();
    ready(c);
    c['services'].set([{ value: 'air', label: 'AIR' }, { value: 'sfc', label: 'SURFACE CARGO' }]);
    c['freight'].calculate = (r: { serviceTypeId: string }) =>
      of({ baseFreight: 100, odaCharge: 0, customerExtraCharges: 0, totalFreight: 100, defaultRate: r.serviceTypeId === 'air' });
    c['priceServices'](c['rateSeq']);
    f.detectChanges();
    const cards = Array.from((f.nativeElement as HTMLElement).querySelectorAll('[data-svc]'));
    const tagged = cards.filter((b) => b.querySelector('[data-default-rate]'));
    expect(tagged.length).toBe(1);
    expect(tagged[0].textContent).toContain('AIR');
    expect(tagged[0].querySelector('[data-default-rate]')?.textContent?.trim()).toBe('Default rate');
    expect(tagged[0].querySelector('[data-default-rate]')?.getAttribute('title'))
      .toBe("No rate set up for this customer on this service \u2014 priced at the company's default rate.");
    c['pickService']('air');
    expect(c['missing']()).toBeNull();
    let sent: any;
    c['shipments'].create = (b: unknown) => { sent = b; return { subscribe: (o: any) => o.next({ id: 's1', shipmentNumber: 'OC1' }) }; };
    c['generate']();
    expect(sent.serviceTypeId).toBe('air');
  });

  it('offers a service without a rate as Rate pending when the server allows it, never picked by itself; one that does not deliver stays out', () => {
    vi.spyOn(TestBed.inject(AuthService), 'seesCreditAmounts').mockReturnValue(true);
    const { f, c } = make();
    ready(c);
    c['services'].set([{ value: 'air', label: 'AIR' }, { value: 'sfc', label: 'SURFACE CARGO' }, { value: 'prm', label: 'PREMIUM' }]);
    c['freight'].calculate = (r: { serviceTypeId: string }) => r.serviceTypeId === 'prm'
      ? throwError(() => ({ error: { message: 'Premium service does not deliver to pincode 416101.' } }))
      : of(r.serviceTypeId === 'air' ? { baseFreight: 0, odaCharge: 0, customerExtraCharges: 0, totalFreight: 0, ratePending: true, ratePendingReason: 'Rate card X has no AIR rate.' }
        : { baseFreight: 100, odaCharge: 0, customerExtraCharges: 0, totalFreight: 100, ratePending: false });
    c['set']('serviceTypeId', '');
    c['priceServices'](c['rateSeq']);
    f.detectChanges();
    expect(c['availableRates']().map((r: { id: string }) => r.id)).toEqual(['sfc', 'air']);
    expect(c['unavailableRates']().map((r: { id: string }) => r.id)).toEqual(['prm']);
    expect(c['v']().serviceTypeId).toBe('sfc');
    const card = (f.nativeElement as HTMLElement).querySelector('[data-rate-pending]')?.closest('[data-svc]');
    expect(card?.textContent).toContain('AIR');
    expect(card?.querySelector('[data-svc-price]')).toBeNull();
    c['pickService']('air');
    expect(c['missing']()).toBeNull();

    c['services'].set([{ value: 'air', label: 'AIR' }]);
    c['set']('serviceTypeId', '');
    c['priceServices'](c['rateSeq']);
    expect(c['v']().serviceTypeId).toBe('');
    expect(c['missing']()).toBe('Choose a service.');
  });

  it('shows no tag when the server does not say defaultRate (older server)', () => {
    const { f, c } = make();
    ready(c);
    c['services'].set([{ value: 'air', label: 'AIR' }]);
    c['freight'].calculate = () => of({ baseFreight: 100, odaCharge: 0, customerExtraCharges: 0, totalFreight: 100 });
    c['priceServices'](c['rateSeq']);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('[data-default-rate]')).toBeNull();
  });

  it('asks for a service before booking when none is selected', () => {
    const { c } = make();
    ready(c);
    c['rates'].set(RATES);
    expect(c['missing']()).toBe('Choose a service.');
    c['pickService']('air');
    expect(c['missing']()).toBeNull();
    c['pickService']('prm');
    expect(c['missing']()).toContain('has no rate');
  });

  it('books on the service picked, not the cheapest, and lists it', () => {
    const { c } = make();
    ready(c);
    c['rates'].set(RATES);
    c['pickService']('air');
    let sent: any;
    c['shipments'].create = (b: unknown) => { sent = b; return { subscribe: (o: any) => o.next({ id: 's1', shipmentNumber: 'OC1' }) }; };
    c['generate']();
    expect(sent.serviceTypeId).toBe('air');
    expect(c['done']()[0]).toMatchObject({ awb: 'OC1', service: 'AIR' });
  });

  it('Enter on a service card picks it and books; a locked service stays for the next parcel', () => {
    const { f, c } = make();
    ready(c);
    c['rates'].set(RATES);
    f.detectChanges();
    let booked = 0;
    c['generate'] = () => { booked++; };
    const card = (f.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[data-svc]')[1];
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true }));
    expect(c['v']().serviceTypeId).toBe('air');
    expect(booked).toBe(1);
    c['toggleLock']('serviceTypeId');
    c['clearForNext']();
    expect(c['v']().serviceTypeId).toBe('air');
  });
});
