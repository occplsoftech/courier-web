import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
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
    c['v'].set({ clientId: 'cust-1', consignorName: 'Sai Pharma', fromPincode: '411026', parcelType: 'PARCEL', pieces: '2', weightGrams: '1500',
      awbNumber: ' AWB77 ', declaredValue: '4000', consigneeName: 'City Care', toPincode: '400050', consigneeAddress: '12 Hill Rd', consigneePhone: '9819012345' });
    c['setSizes']([{ pcs: '2', grams: '750', l: '', b: '', h: '' }]);
    const body = c['buildRequest']('svc-1');
    expect(body).toMatchObject({ manualShipmentNumber: 'AWB77', businessCustomerId: 'cust-1', paymentModeId: 'pm-tbb', serviceTypeId: 'svc-1',
      senderContact: '9890011122', senderAddress: 'MIDC Bhosari, Pune', destinationAreaId: 'area-9', declaredValue: 4000, numberOfPackages: 2 });
    expect(body.items).toEqual([{ itemName: 'Parcel', quantity: 2, weight: 1.5, declaredValue: 4000 }]);
  });

  it('size rows: an item per row with its size; Pieces and Weight are the rows\' sums', () => {
    const { c } = make();
    c['tbbModeId'] = 'pm-tbb';
    c['branchId'] = 'br-1';
    c['to'].set({ state: 'ok', city: 'Mumbai', areaId: 'area-9' });
    c['v'].update((v: Record<string, string>) => ({ ...v, declaredValue: '4000' }));
    c['setSizes']([{ pcs: '2', grams: '750', l: '40', b: '30', h: '20' }, { pcs: '1', grams: '2000', l: '', b: '', h: '' }]);
    expect(c['v']().pieces).toBe('3');
    expect(c['v']().weightGrams).toBe('3500');
    const body = c['buildRequest']('svc-1');
    expect(body.numberOfPackages).toBe(3);
    expect(body.items).toEqual([
      { itemName: 'Parcel', quantity: 2, weight: 1.5, lengthCm: 40, widthCm: 30, heightCm: 20, declaredValue: 4000 },
      { itemName: 'Parcel', quantity: 1, weight: 2, declaredValue: null }
    ]);
  });

  it('rates use the higher of actual and volumetric, with each service\'s divisor or the client\'s CFT', () => {
    const { c } = make();
    c['divisors'].set(new Map([['sfc', 4000], ['air', null]]));
    c['airTypes'].set(new Set(['air']));
    c['setSizes']([{ pcs: '2', grams: '500', l: '50', b: '40', h: '30' }]);   // actual 1 kg; 60000 cm³ × 2
    expect(c['chargeableKg']('sfc')).toBe(30);    // ÷4000
    expect(c['chargeableKg']('air')).toBe(24);    // ÷5000 default
    c['clientSettings'].set({ cftAir: 6000, cftSurface: null });
    expect(c['chargeableKg']('air')).toBe(20);    // the client's air CFT first
    expect(c['sizeSummary']()).toBe('Total 2 pcs · 1.000 kg');   // no volumetric under the rows: it depends on the service
    expect(c['volumetricLine']('sfc')).toBe('Vol. 30.000 kg (÷4000)');
    expect(c['volumetricLine']('air')).toBe('Vol. 20.000 kg (÷6000)');
    c['set']('parcelType', 'DOCUMENT');
    expect(c['chargeableKg']('air')).toBe(1);     // a document has no volumetric weight
  });

  it('every started size row needs pieces and weight, and L, B and H together or none', () => {
    const { c } = make();
    ready(c);
    c['rates'].set(RATES);
    c['set']('serviceTypeId', 'air');
    c['setSizes']([{ pcs: '1', grams: '1500', l: '', b: '', h: '' }, { pcs: '2', grams: '', l: '', b: '', h: '' }]);
    expect(c['missing']()).toBe('Weight is required on every size row.');
    c['setSizes']([{ pcs: '1', grams: '1500', l: '30', b: '', h: '' }]);
    expect(c['missing']()).toBe('Enter L, B and H on a size row, or leave all three empty.');
    c['setSizes']([{ pcs: '1', grams: '1500', l: '30', b: '20', h: '10' }, { pcs: '', grams: '', l: '', b: '', h: '' }]);
    expect(c['missing']()).toBeNull();   // an untouched extra row is ignored
  });

  it('refuses a parcel over 1000 kg: the weight is in grams', () => {
    const { c } = make();
    ready(c);
    c['rates'].set(RATES);
    c['set']('serviceTypeId', 'air');
    c['setSizes']([{ pcs: '39', grams: '517000', l: '', b: '', h: '' }]);
    expect(c['missing']()).toBe('Weight 20,163 kg looks wrong: one Quick Booking can be at most 1,000 kg. Weight / pc is in grams.');
    c['setSizes']([{ pcs: '2', grams: '500000', l: '', b: '', h: '' }]);   // exactly 1000 kg is allowed
    expect(c['missing']()).toBeNull();
    c['setSizes']([{ pcs: '39', grams: '517', l: '', b: '', h: '' }]);
    expect(c['missing']()).toBeNull();
  });

  it('Add size adds a row (L, B, H hidden for a document); rows clear for the next parcel unless locked', () => {
    const { f, c } = make();
    const el = f.nativeElement as HTMLElement;
    (el.querySelector('[data-sz-add]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelectorAll('[data-sz-row]').length).toBe(2);
    expect(el.querySelectorAll('[data-sz-row]')[0].querySelectorAll('input').length).toBe(5);
    c['set']('parcelType', 'DOCUMENT');
    f.detectChanges();
    expect(el.querySelectorAll('[data-sz-row]')[0].querySelectorAll('input').length).toBe(2);
    c['setSizes']([{ pcs: '2', grams: '500', l: '', b: '', h: '' }, { pcs: '1', grams: '900', l: '', b: '', h: '' }]);
    c['clearForNext']();
    expect(c['sizes']().length).toBe(1);
    expect(c['v']().pieces).toBe('');
    c['setSizes']([{ pcs: '2', grams: '500', l: '', b: '', h: '' }]);
    c['toggleLock']('pieces');
    c['clearForNext']();
    expect(c['sizes']()).toEqual([{ pcs: '2', grams: '500', l: '', b: '', h: '' }]);
    expect(c['v']().weightGrams).toBe('1000');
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
    c['v'].set({ clientId: 'cust-1', consignorName: 'Sai Pharma', fromPincode: '411026', parcelType: 'PARCEL', pieces: '1', weightGrams: '1500',
      awbNumber: '', declaredValue: '4000', consigneeName: 'City Care', toPincode: '400050', consigneeAddress: '12 Hill Rd', consigneePhone: '9819012345',
      serviceTypeId: '' });
    c['setSizes']([{ pcs: '1', grams: '1500', l: '', b: '', h: '' }]);
  };
  const RATES = [
    { id: 'air', label: 'AIR', estimate: 640, days: 2 },
    { id: 'sfc', label: 'SURFACE CARGO', estimate: 210, days: 5 },
    { id: 'prm', label: 'PRM', estimate: null, error: 'No rate for this destination.' }
  ];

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
      .toBe("No rate set up for this customer on this mode \u2014 priced at the company's default rate.");
    c['pickService']('air');
    expect(c['missing']()).toBeNull();
    let sent: any;
    c['shipments'].create = (b: unknown) => { sent = b; return { subscribe: (o: any) => o.next({ id: 's1', shipmentNumber: 'OC1' }) }; };
    c['generate']();
    expect(sent.serviceTypeId).toBe('air');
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
    expect(c['missing']()).toBe('Choose a mode.');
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
