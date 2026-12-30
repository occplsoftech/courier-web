import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { environment } from '@env/environment';
import { NotificationService } from '@core/services/notification.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { BookingChargeRate, NO_SETTINGS } from './booking-charge.service';
import { CustomerChargeSheet } from './customer-charge-sheet';

const URL = `${environment.apiBaseUrl}/booking-charges`;
const rate = (code: string, value: number) => ({ code, name: code, calc: 'FIXED', value, minAmount: null, active: true }) as BookingChargeRate;
const row = (serviceTypeId: string | null, packageTypeId: string | null, charges: BookingChargeRate[], settings = {}) =>
  ({ customerId: 'a', customerCode: 'C1', customerName: 'Alpha', serviceTypeId, packageTypeId, settings: { ...NO_SETTINGS, ...settings }, charges });
const ALL = 'All package types';

describe('Customer charge sheet', () => {
  const setup = (rows = [row(null, null, [rate('AWB', 50)], { fuelPercent: 10, fuelOn: 'TOTAL' }), row('air', null, [rate('AWB', 40)]), row('air', 'doc', [rate('AWB', 25)])]) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(CustomerChargeSheet);
    f.componentRef.setInput('customerId', 'a');
    f.componentRef.setInput('customerName', 'Alpha (C1)');
    f.componentRef.setInput('company', [rate('PICKUP', 120)]);
    f.componentRef.setInput('services', [{ value: 'air', label: 'Air' }, { value: 'sur', label: 'Surface' }]);
    f.componentRef.setInput('packages', [{ value: 'doc', label: 'Document' }]);
    f.detectChanges();
    // A server without the filter answers with every customer's rows.
    http.expectOne(`${URL}/customers?customerId=a`).flush({ success: true, data: [...rows, { ...row(null, null, [rate('AWB', 999)]), customerId: 'b' }] });
    f.detectChanges();
    const cell = (label: string) => f.nativeElement.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
    const type = (label: string, text: string) => {
      cell(label).value = text;
      cell(label).dispatchEvent(new Event('input'));
      f.detectChanges();
    };
    const error = vi.spyOn(TestBed.inject(NotificationService), 'error').mockReturnValue();
    const success = vi.spyOn(TestBed.inject(NotificationService), 'success').mockReturnValue();
    const c = f.componentInstance as unknown as Record<string, any>;
    return { http, f, c, cell, type, error, success };
  };
  const puts = (http: HttpTestingController) => http.match((r) => r.method === 'PUT');
  const paste = (el: HTMLElement, text: string) => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => text } });
    el.dispatchEvent(e);
  };

  it('has service types across the top, package types under each, and grey text for what applies', () => {
    const { f, cell } = setup();
    const heads = [...f.nativeElement.querySelectorAll('.svc')].map((x) => [(x as HTMLElement).textContent!.trim(), x.getAttribute('colspan')]);
    expect(heads).toEqual([['All Modes', '2'], ['Air', '2'], ['Surface', '2']]);
    expect(cell(`AWB, All Modes, ${ALL}`).value).toBe('50');
    expect(cell('AWB, Air, Document').value).toBe('25');
    expect([cell(`AWB, Surface, ${ALL}`).value, cell(`AWB, Surface, ${ALL}`).placeholder]).toEqual(['', '50']);
    expect(cell('Pick up, Air, Document').placeholder).toBe('120');
    expect(cell('FOV %, Air, Document').placeholder).toBe('0.2');
    expect(cell('Fuel %, Air, Document').placeholder).toBe('10');
  });

  it('leaves the code out of a column name unless two types share the name', () => {
    const { f } = setup();
    f.componentRef.setInput('services', [{ value: 'air', label: 'Air (AIR)' }, { value: 'x', label: 'Van (V1)' }, { value: 'y', label: 'Van (V2)' }]);
    f.detectChanges();
    expect([...f.nativeElement.querySelectorAll('.svc')].map((x) => (x as HTMLElement).textContent!.trim())).toEqual(['All Modes', 'Air', 'Van (V1)', 'Van (V2)']);
  });

  it('saves only the changed columns, each with only what changed', () => {
    const { http, f, c, type, success } = setup();
    type('AWB, Surface, Document', '30/kg min 300');
    type(`AWB, Air, ${ALL}`, '');
    expect(c['changeCount']()).toBe(2);
    c['save']();
    const first = http.expectOne((r) => r.method === 'PUT');
    expect(first.request.url).toBe(`${URL}/customers/a/row?serviceTypeId=air`);
    expect(first.request.body).toEqual({ charges: { AWB: null } });
    first.flush({ success: true, data: row('air', null, []) });
    const second = http.expectOne((r) => r.method === 'PUT');
    expect(second.request.url).toBe(`${URL}/customers/a/row?serviceTypeId=sur&packageTypeId=doc`);
    expect(second.request.body).toEqual({ charges: { AWB: { calc: 'PER_KG', value: 30, minAmount: 300, active: true } } });
    second.flush({ success: true, data: row('sur', 'doc', [{ ...rate('AWB', 30), calc: 'PER_KG', minAmount: 300 }]) });
    f.detectChanges();
    expect(c['changeCount']()).toBe(0);
    expect(success).toHaveBeenCalled();
  });

  it('saves nothing while a cell cannot be read, and says which', () => {
    const { http, f, c, type } = setup();
    type(`AWB, Air, ${ALL}`, '45');
    type('AWB, Surface, Document', 'abc');
    c['save']();
    f.detectChanges();
    expect(puts(http).length).toBe(0);
    expect(f.nativeElement.querySelector('.bad').textContent).toContain('Surface, Document: AWB');
    type('AWB, Surface, Document', '');
    expect(f.nativeElement.querySelector('.bad')).toBeNull();
  });

  it('keeps the changes of a column the server refuses', () => {
    const { http, f, c, type } = setup();
    type(`AWB, Air, ${ALL}`, '45');
    c['save']();
    http.expectOne((r) => r.method === 'PUT').flush({ success: false, message: 'Too much' }, { status: 422, statusText: 'x' });
    f.detectChanges();
    expect(c['changeCount']()).toBe(1);
    expect(f.nativeElement.querySelector('.bad').textContent).toContain(`Air, ${ALL}: Too much`);
  });

  it('pastes a block from Excel over the columns shown; fuel on follows the fuel %', () => {
    const { f, c, cell, error } = setup();
    c['toggle'](c['hiddenPacks'], 'doc');
    f.detectChanges();
    paste(cell(`Fuel %, Air, ${ALL}`), '5%\t6\t7\r\nFreight only\t\t\r\n');
    f.detectChanges();
    expect(cell(`Fuel %, Air, ${ALL}`).value).toBe('5');
    expect(cell(`Fuel on, Air, ${ALL}`).value).toBe('FREIGHT');
    expect(cell(`Fuel on, Surface, ${ALL}`).value).toBe('TOTAL');
    expect(error).toHaveBeenCalledExactlyOnceWith('1 pasted cell did not fit in the sheet.');
  });

  it('Enter goes down a row', () => {
    const { f, cell } = setup();
    document.body.appendChild(f.nativeElement);
    const el = cell(`AWB, Air, ${ALL}`);
    el.focus();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(document.activeElement).toBe(cell(`Pick up, Air, ${ALL}`));
  });

  describe('Excel', () => {
    /** The sheet as it would be downloaded. */
    const sheet = (c: Record<string, any>, http: HttpTestingController): string[][] => {
      c['download']();
      return http.expectOne(`${URL}/sheet`).request.body.rows;
    };

    it('a downloaded sheet uploaded unchanged changes nothing; edited cells become changes to save', () => {
      const { http, f, c, cell, success } = setup();
      const rows = sheet(c, http);
      expect(rows[0]).toEqual(['Customer', 'Alpha (C1)']);
      expect(rows[1].slice(0, 4)).toEqual(['Service type', 'All Modes', 'All Modes', 'Air']);
      c['fill'](rows);
      expect(c['changeCount']()).toBe(0);
      const awb = rows.findIndex((r) => r[0] === 'AWB');
      const edited = rows.map((r) => [...r]);
      edited[awb][6] = '35';
      edited[awb][4] = '';
      c['fill'](edited);
      f.detectChanges();
      expect(cell('AWB, Surface, Document').value).toBe('35');
      expect(cell('AWB, Air, Document').value).toBe('');
      expect(success).toHaveBeenCalledWith('2 changes filled in, 1 of them empties a cell. Check the yellow cells, then Save.');
      expect(puts(http).length).toBe(0);
    });

    it('takes a sheet downloaded before Insurance had its own % rows', () => {
      const { http, f, c, cell } = setup();
      const old = sheet(c, http).filter((r) => !/^Insurance (%|limit|min)/.test(r[0])).map((r) => r[0] === 'Insurance flat' ? ['Insurance', '75'] : r);
      c['fill'](old);
      f.detectChanges();
      expect(cell(`Insurance flat, All Modes, ${ALL}`).value).toBe('75');
      expect(c['changeCount']()).toBe(1);
    });

    it('fills in nothing from another file or an unknown service type', () => {
      const { http, c, error } = setup();
      const rows = sheet(c, http);
      c['fill']([['Name', 'Rate'], ['x', '5']]);
      rows[1][3] = 'Rocket';
      c['fill'](rows);
      expect(c['changeCount']()).toBe(0);
      expect(error.mock.lastCall![0]).toContain(`Rocket / ${ALL}`);
    });

    it("asks before using another customer's sheet", () => {
      const { http, c } = setup();
      const rows = sheet(c, http);
      rows[0][1] = 'Beta (C2)';
      rows[3][1] = '12';
      const confirm = vi.spyOn(TestBed.inject(DialogService), 'confirm').mockReturnValueOnce(of(false)).mockReturnValueOnce(of(true));
      c['fill'](rows);
      expect(c['changeCount']()).toBe(0);
      c['fill'](rows);
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(c['changeCount']()).toBe(1);
    });
  });
});
