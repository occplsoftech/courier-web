import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { environment } from '@env/environment';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { OdaCard } from './oda-charge.service';
import { OdaCharges } from './oda-charges';
import { addDistance, addWeight, gridOf, removeDistance, removeWeight, slabLabel, tableOf, validRate } from './oda-table';

const URL = environment.apiBaseUrl + '/oda-rates';
const table = { distances: [50, null], weights: [20, null], rates: [['300', '8/kg min 500'], ['600', '0']] };
const card = (over: Partial<OdaCard>): OdaCard => ({ customerId: null, customerCode: null, customerName: null, serviceTypeId: null, serviceTypeCode: null,
  serviceTypeName: null, mode: 'TABLE', percent: null, table, updatedAt: null, ...over });

describe('ODA table', () => {
  it('reads and writes the same table, and names its slabs', () => {
    expect(tableOf(gridOf(table))).toEqual(table);
    expect([0, 1, 2].map((i) => slabLabel(['50', '100'], i, 'km'))).toEqual(['Up to 50 km', '51 to 100 km', 'Above 100 km']);
  });
  it('knows a rate', () => {
    for (const ok of ['300', '₹1,000', '7/kg', '7.5 / KG min 500', '0']) expect(validRate(ok), ok).toBe(true);
    for (const bad of ['', 'abc', '-5', '300 min 500', '7/pc', '1.234']) expect(validRate(bad), bad).toBe(false);
  });
  it('a new slab goes before the last one and must be filled; removing takes its amounts with it', () => {
    const g = addDistance(addWeight(gridOf(table)));
    expect(g.cells).toEqual([['300', '', '8/kg min 500'], ['', '', ''], ['600', '', '0']]);
    expect(tableOf(g)).toContain('Distance slabs');
    expect(tableOf({ ...g, distances: ['50', '100'], weights: ['20', '50'] })).toBe('Up to 50 km, 21 to 50 kg: fill the amount (0 for no charge).');
    expect(tableOf(removeDistance(removeWeight(g, 1), 1))).toEqual(table);
    expect(tableOf({ ...gridOf(table), weights: ['0'] })).toContain('Weight slabs');
  });
});

describe('ODA Charges page', () => {
  let http: HttpTestingController;
  const confirm = vi.fn();

  function open(cards: OdaCard[]) {
    confirm.mockReset();
    TestBed.configureTestingModule({
      imports: [OdaCharges],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
        { provide: DialogService, useValue: { confirm } },
        { provide: BusinessCustomerService, useValue: { businessCustomers: () => of({ content: [{ id: 'c1', displayName: 'Acme', customerCode: '0008' }, { id: 'c2', displayName: 'Beta', customerCode: '0118' }] }) } },
        { provide: MasterDataService, useValue: { options: () => of([{ value: 's1', label: 'Surface' }]) } }]
    });
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(OdaCharges);
    f.detectChanges();
    http.expectOne(URL).flush({ success: true, data: cards });
    f.detectChanges();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { f, c: f.componentInstance as any, el: f.nativeElement as HTMLElement };
  }

  it('shows the company table and saves a changed amount', () => {
    const { f, c, el } = open([card({})]);
    const cells = Array.from(el.querySelectorAll<HTMLInputElement>('.slabs td input'));
    expect(cells.map((x) => x.value)).toEqual(['300', '8/kg min 500', '600', '0']);
    cells[0].value = '350';
    cells[0].dispatchEvent(new Event('input'));
    f.detectChanges();
    c.save();
    const r = http.expectOne({ method: 'PUT', url: URL });
    expect(r.request.body).toEqual({ customerId: null, serviceTypeId: null, mode: 'TABLE', percent: null, table: { ...table, rates: [['350', '8/kg min 500'], ['600', '0']] } });
    r.flush({ success: true, data: card({}) });
    http.expectOne(URL).flush({ success: true, data: [card({})] });
    expect(c.dirty()).toBe(false);
  });

  it('empty fields left out by the server still read as the company and all services', () => {
    const { c } = open([{ mode: 'TABLE', table } as unknown as OdaCard]);
    expect(c.grid().cells[0][0]).toBe('300');
    c.customerCtl.setValue('c1');
    expect(c.companyTable()).toEqual(table);
  });

  it('an unfilled table is not sent', () => {
    const { c } = open([]);
    c.pickChoice('TABLE');
    c.save();
    http.expectNone({ method: 'PUT', url: URL });
    expect(c.error()).toContain('fill the amount');
  });

  it('a customer starts as Same as company; percent is saved, and going back to company removes it', () => {
    const { c } = open([card({})]);
    c.customerCtl.setValue('c1');
    expect(c.choice()).toBe('INHERIT');
    c.pickChoice('PERCENT');
    c.percent.set('-20%');
    c.save();
    const r = http.expectOne({ method: 'PUT', url: URL });
    expect(r.request.body).toEqual({ customerId: 'c1', serviceTypeId: null, mode: 'PERCENT', percent: -20, table: null });
    const own = card({ customerId: 'c1', customerCode: '0008', customerName: 'Acme', mode: 'PERCENT', percent: -20, table: null });
    r.flush({ success: true, data: own });
    http.expectOne(URL).flush({ success: true, data: [card({}), own] });
    expect(c.describe(own)).toBe('Company rate − 20%');
    expect(c.ownRates().length).toBe(1);
    c.pickChoice('INHERIT');
    c.save();
    http.expectOne({ method: 'DELETE', url: URL + '?customerId=c1' }).flush({ success: true, data: null });
    http.expectOne(URL).flush({ success: true, data: [card({})] });
  });

  it('asks before leaving unsaved changes, and stays on No', () => {
    const { c } = open([card({})]);
    c.setCell(0, 0, { target: { value: '1' } });
    confirm.mockReturnValue(of(false));
    c.customerCtl.setValue('c1');
    expect(c.customerId()).toBeNull();
    expect(c.customerCtl.value).toBeNull();
    expect(c.grid().cells[0][0]).toBe('1');
    confirm.mockReturnValue(of(true));
    c.customerCtl.setValue('c1');
    expect(c.customerId()).toBe('c1');
  });

  it('an Excel is checked first and saved only after the click', () => {
    const { f, c, el } = open([]);
    c.choose(new File(['x'], 'oda.xlsx'));
    http.expectOne(URL + '/excel?apply=false').flush({ success: true, data: { saved: false, companyCards: 1, customers: 2, customerCards: 3, errors: [] } });
    f.detectChanges();
    expect(el.textContent).toContain('3 rate(s) of 2 customer(s)');
    c.applyUpload();
    http.expectOne(URL + '/excel?apply=true').flush({ success: true, data: { saved: true, companyCards: 1, customers: 2, customerCards: 3, errors: [] } });
    http.expectOne(URL).flush({ success: true, data: [] });
    expect(c.upload()).toBeNull();
  });

  it('an Excel that changes nothing has no Save, and the template is its own download', () => {
    const { f, c, el } = open([]);
    c.choose(new File(['x'], 'oda.xlsx'));
    http.expectOne(URL + '/excel?apply=false').flush({ success: true, data: { saved: false, companyCards: 0, customers: 0, customerCards: 0, errors: [] } });
    f.detectChanges();
    expect(el.textContent).toContain('Nothing to save');
    expect(el.textContent).not.toContain('Save these rates');
    c.download(true);
    http.expectOne(URL + '/excel?template=true');
  });
});
