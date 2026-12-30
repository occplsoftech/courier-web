import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { BookingChargeRate, NO_SETTINGS } from './booking-charge.service';
import { CustomerCharges } from './customer-charges';
import { cellsOf, chargeText, inheritedCell, parseCharge, parseSlabs, rowInput, slabsText } from './customer-charge-cells';

const API = environment.apiBaseUrl;
const rate = (code: string, calc: string, value: number, minAmount: number | null = null, active = true) =>
  ({ code, name: code, calc, value, minAmount, active }) as BookingChargeRate;

describe('customer charge cells', () => {
  it('writes a charge as text and reads the same charge back', () => {
    const all = [rate('AWB', 'FIXED', 50), rate('APPOINTMENT', 'PER_KG', 30, 300), rate('HANDLING', 'PER_PIECE', 1.5),
      rate('REVERSE_PICKUP', 'PERCENT_OF_FREIGHT', 5, 100, false), rate('COD', 'PERCENT_OF_COD', 0, 150)];
    expect(all.map(chargeText)).toEqual(['50', '30/kg min 300', '1.5/pc', '5% min 100 off', '0% min 150']);
    for (const r of all) {
      expect(parseCharge(r.code, chargeText(r))).toEqual({ calc: r.calc, value: r.value, minAmount: r.minAmount, active: r.active });
    }
  });

  it('empty = none; COD is always a %, a minimum alone is enough for it; anything else is refused', () => {
    expect(parseCharge('AWB', '  ')).toBeNull();
    expect(parseCharge('COD', '2 min 100')).toEqual({ calc: 'PERCENT_OF_COD', value: 2, minAmount: 100, active: true });
    expect(parseCharge('COD', 'min 150')).toEqual({ calc: 'PERCENT_OF_COD', value: 0, minAmount: 150, active: true });
    for (const [code, text] of [['COD', '5/kg'], ['AWB', 'min 100'], ['AWB', 'abc'], ['AWB', '-5'], ['AWB', 'off']] as const) {
      expect(parseCharge(code, text)).toBeInstanceOf(Error);
    }
  });

  it('COD slabs both ways', () => {
    const slabs = [{ from: 1, to: 100, percent: 10 }, { from: 100, to: 200, percent: 1.5 }];
    expect(slabsText(slabs)).toBe('1-100 10%; 100-200 1.5%');
    expect(parseSlabs(slabsText(slabs))).toEqual(slabs);
    expect(parseSlabs('')).toBeNull();
    expect(parseSlabs('100 2%')).toBeInstanceOf(Error);
  });

  it('sends only what changed', () => {
    const before = cellsOf({ settings: { ...NO_SETTINGS, fuelPercent: 20, fuelOn: 'FREIGHT', cftAir: 5000 }, charges: [rate('AWB', 'FIXED', 50), rate('PICKUP', 'FIXED', 100)] });
    expect(rowInput(before, { ...before, AWB: '', PICKUP: '1500' }))
      .toEqual({ charges: { AWB: null, PICKUP: { calc: 'FIXED', value: 1500, minAmount: null, active: true } } });
    expect(rowInput(before, { ...before, fovPercent: '0.2' }))
      .toEqual({ settings: { ...NO_SETTINGS, fuelPercent: 20, fuelOn: 'FREIGHT', cftAir: 5000, fovPercent: 0.2 } });
    expect(rowInput(before, { ...before, minChargeableWeight: '7.5' }))
      .toEqual({ settings: { ...NO_SETTINGS, fuelPercent: 20, fuelOn: 'FREIGHT', cftAir: 5000, minChargeableWeight: 7.5 } });
    expect(rowInput(before, { ...before, cftAir: 'x' })).toBe('CFT air: enter a number.');
  });

  it('insurance: a % of the value in four cells, or a flat amount, never both', () => {
    const none = cellsOf({ settings: NO_SETTINGS, charges: [] });
    const tiers = { calc: 'PERCENT_OF_VALUE', value: 0.5, minAmount: 200, valueLimit: 50000, percentAbove: 0.3, active: true } as const;
    const typed = { ...none, insurancePercent: '0.5', insuranceLimit: '50,000', insurancePercentAbove: '0.3', insuranceMin: '200' };
    expect(rowInput(none, typed)).toEqual({ charges: { INSURANCE: tiers } });
    const saved = cellsOf({ settings: NO_SETTINGS, charges: [{ ...tiers, code: 'INSURANCE', name: 'Insurance' }] });
    expect(saved).toEqual({ ...typed, insuranceLimit: '50000' });
    expect(rowInput(saved, { ...none, INSURANCE: '150' })).toEqual({ charges: { INSURANCE: { calc: 'FIXED', value: 150, minAmount: null, active: true } } });
    expect(rowInput(saved, none)).toEqual({ charges: { INSURANCE: null } });
    expect(rowInput(none, { ...typed, INSURANCE: '150' })).toContain('not both');
    expect(rowInput(none, { ...none, insuranceMin: '200' })).toContain('Insurance %: enter it first');
    expect(rowInput(none, { ...typed, insuranceLimit: '' })).toContain('Insurance limit');
    expect(rowInput(none, { ...typed, insuranceMin: 'x' })).toBe('Insurance min: enter a number.');
    expect(inheritedCell(none, [saved], 'insuranceMin')).toBe('200');
    expect(inheritedCell({ ...none, INSURANCE: '0' }, [saved], 'insuranceMin')).toBe('');
  });
});

describe('Customer Charges', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(CustomerCharges);
    f.detectChanges();
    http.expectOne(`${API}/booking-charges/customers`).flush({ success: true, data: [
      { customerId: 'a', customerCode: 'C1', customerName: 'Alpha', serviceTypeId: null, settings: { ...NO_SETTINGS, fuelPercent: 20, fuelOn: 'TOTAL' }, charges: [] },
      { customerId: 'a', customerCode: 'C1', customerName: 'Alpha', serviceTypeId: 'train', settings: NO_SETTINGS, charges: [rate('PICKUP', 'FIXED', 1500)] },
      { customerId: 'b', customerCode: 'C2', customerName: 'Beta', serviceTypeId: null, settings: NO_SETTINGS, charges: [] }] });
    const c = f.componentInstance as unknown as Record<string, any>;
    c['serviceOpts'].set([{ value: 'train', label: 'TRAIN' }, { value: 'air', label: 'AIR' }]);
    f.detectChanges();
    const type = (label: string, v: string) => {
      const el = (f.nativeElement as HTMLElement).querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
      el.value = v; el.dispatchEvent(new Event('input')); f.detectChanges();
    };
    return { http, f, c, type, el: f.nativeElement as HTMLElement };
  };

  it('shows a row per customer and mode, with what applies in empty cells', () => {
    const { el } = setup();
    expect(el.querySelectorAll('tbody tr').length).toBe(3);
    const cell = (l: string) => el.querySelector<HTMLInputElement>(`[aria-label="${l}"]`)!;
    expect(cell('Fuel % Alpha All Modes').value).toBe('20');
    expect(cell('Fuel % Alpha TRAIN').placeholder).toBe('20');
    expect(cell('FOV % Beta All Modes').placeholder).toBe('0.2');
    expect(cell('Pick up Alpha TRAIN').value).toBe('1500');
  });

  it('saves each changed row to its own scope; a refused row keeps what was typed', () => {
    const { http, c, type, el, f } = setup();
    type('Pick up Alpha TRAIN', '1600');
    type('Fuel % Beta All Modes', '10');
    expect(c['dirtyCount']()).toBe(2);
    c['saveAll']();
    const first = http.expectOne(`${API}/booking-charges/customers/a/row?serviceTypeId=train`);
    expect(first.request.body).toEqual({ charges: { PICKUP: { calc: 'FIXED', value: 1600, minAmount: null, active: true } } });
    first.flush({ success: true, data: { customerId: 'a', customerCode: 'C1', customerName: 'Alpha', serviceTypeId: 'train', settings: NO_SETTINGS, charges: [rate('PICKUP', 'FIXED', 1600)] } });
    const second = http.expectOne(`${API}/booking-charges/customers/b/row`);
    expect(second.request.body.settings).toEqual({ ...NO_SETTINGS, fuelPercent: 10, fuelOn: 'TOTAL' });
    second.flush({ success: false, message: 'Pick an active business customer.' }, { status: 422, statusText: 'x' });
    f.detectChanges();
    expect(c['dirtyCount']()).toBe(1);
    expect(el.textContent).toContain('Pick an active business customer.');
    expect(el.querySelector<HTMLInputElement>('[aria-label="Fuel % Beta All Modes"]')!.value).toBe('10');
  });

  it('a wrongly typed cell is named and nothing is sent', () => {
    const { http, c, type, el, f } = setup();
    type('AWB Beta All Modes', 'abc');
    c['saveAll']();
    http.expectNone((r) => r.method === 'PUT');
    f.detectChanges();
    expect(el.textContent).toContain('AWB: type it as 150');
  });

  it('adds a mode row under its customer, and filters', () => {
    const { c } = setup();
    const alpha = c['rows']()[0];
    expect(c['freeModes'](alpha)).toEqual([{ value: 'air', label: 'AIR' }]);
    c['addMode'](alpha, { target: { value: 'air' } });
    expect(c['rows']().map((r: { id: string }) => r.id)).toEqual(['a||', 'a|train|', 'a|air|', 'b||']);
    c['show'].set('none');
    expect(c['filtered']().map((r: { id: string }) => r.id)).toEqual(['a|air|', 'b||']);
    c['show'].set('all'); c['search'].set('c2');
    expect(c['filtered']().length).toBe(1);
  });

  it('a package type gets its own row under its mode: grey text from the mode, then the package type, then All Modes; saved to its own scope', () => {
    const { http, c, f, el, type } = setup();
    c['packageOpts'].set([{ value: 'doc', label: 'Document' }, { value: 'nondoc', label: 'Non Document' }]);
    c['addPackage'](c['rows']()[1], { target: { value: 'doc' } });
    c['addPackage'](c['rows']()[0], { target: { value: 'doc' } });
    f.detectChanges();
    expect(c['rows']().map((r: { id: string }) => r.id)).toEqual(['a||', 'a||doc', 'a|train|', 'a|train|doc', 'b||']);
    expect(c['freePackages'](c['rows']()[2])).toEqual([{ value: 'nondoc', label: 'Non Document' }]);
    const grey = (l: string) => el.querySelector<HTMLInputElement>(`[aria-label="${l}"]`)!.placeholder;
    expect(grey('Pick up Alpha TRAIN Document')).toBe('1500');
    expect(grey('Fuel % Alpha TRAIN Document')).toBe('20');
    type('Fuel % Alpha All Modes Document', '12');
    expect(grey('Fuel % Alpha TRAIN Document')).toBe('12');
    expect(grey('Fuel % Alpha TRAIN')).toBe('20');

    type('Pick up Alpha TRAIN Document', '900');
    c['saveAll']();
    http.expectOne(`${API}/booking-charges/customers/a/row?packageTypeId=doc`).flush({ success: true, data: {
      customerId: 'a', customerCode: 'C1', customerName: 'Alpha', serviceTypeId: null, packageTypeId: 'doc', settings: { ...NO_SETTINGS, fuelPercent: 12, fuelOn: 'TOTAL' }, charges: [] } });
    const put = http.expectOne(`${API}/booking-charges/customers/a/row?serviceTypeId=train&packageTypeId=doc`);
    expect(put.request.body).toEqual({ charges: { PICKUP: { calc: 'FIXED', value: 900, minAmount: null, active: true } } });
    c['pack'].set('ALL');
    expect(c['filtered']().map((r: { id: string }) => r.id)).toEqual(['a||', 'a|train|', 'b||']);
  });
});
