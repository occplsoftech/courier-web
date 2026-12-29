import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationService } from '@core/services/notification.service';
import { DomesticCashBooking } from './domestic-cash-booking';
import { joinPrintPages } from './print-together.util';
import { QuickBooking } from './quick-booking';
import { ShipmentCreate } from './shipment-create';
import { ShipmentPrintService } from './shipment-print.service';
import { ShipmentService } from './shipment.service';

type Any = Record<string, any>;
const BOOKED = { id: 's1', shipmentNumber: 'OC1' };

/** Every booking screen offers Book, and Book & Print (Shipment Copy + DLC 2 in one print job). */
describe('Book / Book & Print', () => {
  let printed: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  });
  afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });

  const stub = () => {
    printed = vi.fn();
    TestBed.inject(ShipmentPrintService).printBooked = printed as never;
    vi.spyOn(TestBed.inject(ShipmentService), 'create').mockReturnValue(of(BOOKED) as never);
    return vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  };
  const button = (el: HTMLElement, text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.querySelector('span:last-child')?.textContent?.trim() === text)!;

  const booking = (credit: boolean, view: 'single' | 'steps' = 'single') => {
    TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: credit ? { credit: true } : {}, queryParamMap: { get: () => null } } } });
    const nav = stub();
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Any;
    c['stepError'] = () => null;
    c['carriersExpired'] = () => false;
    c['buildRequest'] = () => ({});
    c['view'].set(view);
    if (view === 'steps') c['active'].set(c['steps'].length - 1);
    f.detectChanges();
    return { f, c, nav, el: f.nativeElement as HTMLElement };
  };

  it.each(['single', 'steps'] as const)('Credit (%s view): Book books without printing, Book & Print prints the booked shipment', (view) => {
    const { f, c, el } = booking(true, view);
    button(el, 'Book').click();
    expect(c['booked']()).toEqual({ id: 's1', number: 'OC1' });
    expect(printed).not.toHaveBeenCalled();
    c['booked'].set(null);
    f.detectChanges();
    button(el, 'Book & Print').click();
    expect(printed).toHaveBeenCalledExactlyOnceWith(BOOKED);
  });

  it('Credit: a typed Shipment No is checked first, and the choice to print survives the check', () => {
    const { c, el } = booking(true);
    c['awbNumber'].set('OC1');
    vi.spyOn(TestBed.inject(ShipmentService), 'list').mockReturnValue(of({ content: [] }) as never);
    button(el, 'Book & Print').click();
    expect(printed).toHaveBeenCalledExactlyOnceWith(BOOKED);
  });

  it('Cash: both choices are in the invoice preview', () => {
    const { f, c, el, nav } = booking(false);
    expect(button(el, 'Book & Print')).toBeUndefined();
    c['previewOpen'].set(true);
    f.detectChanges();
    button(el, 'Book').click();
    expect(nav).toHaveBeenCalledWith(['/shipments', 's1']);
    expect(printed).not.toHaveBeenCalled();
    c['previewOpen'].set(true);
    f.detectChanges();
    button(el, 'Book & Print').click();
    expect(printed).toHaveBeenCalledExactlyOnceWith(BOOKED);
  });

  it.each([['PAID', 1], [undefined, 0]])('Cash by Razorpay: result %s prints %i time(s)', (result, times) => {
    const { c } = booking(false);
    c['isPaidMode'] = () => true;
    c['payMethod'].set('RAZORPAY');
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(result) } as never);
    c['confirm'](true);
    expect(printed).toHaveBeenCalledTimes(times);
  });

  it('Quick Booking: Book and Ctrl+Enter do not print; Book & Print does', () => {
    stub();
    const f = TestBed.createComponent(QuickBooking);
    const c = f.componentInstance as unknown as Any;
    c['missing'] = () => null;
    c['buildRequest'] = () => ({});
    c['branchId'] = 'b1'; c['tbbModeId'] = 'tbb';
    c['client'].set({ id: 'c1', mobile: '9890011122' });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    button(el, 'Book').click();
    c['success'].set(null);
    el.querySelector('#qi-pieces')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(c['done']().length).toBe(2);
    expect(printed).not.toHaveBeenCalled();
    c['success'].set(null);
    f.detectChanges();
    button(el, 'Book & Print').click();
    expect(c['success']()).toBe('OC1');
    expect(printed).toHaveBeenCalledExactlyOnceWith(BOOKED);
  });

  it('New Shipment: prints only when asked', () => {
    const nav = stub();
    const c = TestBed.createComponent(ShipmentCreate).componentInstance as unknown as Any;
    c['pricing'] = () => ({}); c['freightCalc'] = () => ({}); c['form'] = { invalid: false, getRawValue: () => ({ declaredValue: 100 }) };
    c['ewayBillReason'] = () => null; c['collectError'] = () => null; c['items'] = () => [];
    c['isPaidMode'] = () => false; c['collectAmount'] = () => null;
    c['book']();
    expect(nav).toHaveBeenCalledWith(['/shipments', 's1']);
    expect(printed).not.toHaveBeenCalled();
    c['book'](true);
    expect(printed).toHaveBeenCalledExactlyOnceWith(BOOKED);
  });

  it('says the shipment is booked when only the print failed', () => {
    const error = vi.spyOn(TestBed.inject(NotificationService), 'error').mockReturnValue(undefined as never);
    vi.spyOn(TestBed.inject(ShipmentService), 'get').mockReturnValue(throwError(() => new Error('x')));
    TestBed.inject(ShipmentPrintService).printBooked(BOOKED);
    TestBed.inject(HttpTestingController).match(() => true);
    expect(error).toHaveBeenCalledWith('Shipment OC1 is booked, but it could not be printed. Print it from the shipment.');
  });
});

describe('joinPrintPages', () => {
  const page = (css: string, body: string) =>
    `<!doctype html><html><head><style>${css}</style></head><body>${body}<script>window.print()</script></body></html>`;

  it('makes one job: each page keeps its own margin and styles, and prints once', () => {
    const html = joinPrintPages('A <1>', [
      page('@page { size: A4; margin: 6mm; } body { margin: 0; } .goods th, .c { color: red; }', '<p class="goods">ONE</p>'),
      page('@page { margin: 12mm; } .goods { color: blue; }', '<p class="goods">TWO</p>')
    ]);
    expect(html).toContain('<title>A &lt;1&gt;</title>');
    expect(html).toContain('@page sheet1 { size: A4; margin: 6mm; }');
    expect(html).toContain('@page sheet2 { margin: 12mm; }');
    expect(html).toContain('.sheet1 { margin: 0; }');
    expect(html).toContain('.sheet1 .goods th, .sheet1 .c { color: red; }');
    expect(html).toContain('.sheet2 .goods { color: blue; }');
    expect(html).toContain('.sheet2 { break-before: page; }');
    expect(html.indexOf('ONE')).toBeLessThan(html.indexOf('TWO'));
    expect(html.match(/window\.print\(\)/g)).toHaveLength(1);
  });
});
