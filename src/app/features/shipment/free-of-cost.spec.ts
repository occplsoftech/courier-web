import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { DomesticCashBooking } from './domestic-cash-booking';
import { isFreeOption } from './fov';
import { ShipmentCreate } from './shipment-create';

const MODES = [{ value: 'paid', label: 'Paid (PAID)' }, { value: 'foc', label: 'FOC (FOC)' }];

describe('Free of cost (FOC) bookings', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  it('knows FOC by its code only', () => {
    expect(isFreeOption('Free (FOC)')).toBe(true);
    expect(isFreeOption('Paid (PAID)')).toBe(false);
    expect(isFreeOption('FOC team (TBB)')).toBe(false);
    expect(isFreeOption(null)).toBe(false);
  });

  it('cash booking: total 0, no amount box and no typed amount sent; back on Paid the price returns', () => {
    TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { data: {} } } });
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    const el = f.nativeElement as HTMLElement;
    const priced = () => {   // a change on the screen asks for the rates again
      c['modes'].set([{ serviceTypeId: 'air', label: 'AIR', total: 90, freight: 90, oda: 0, extras: 0, gst: 0, days: 1, estimate: 90, chargeable: 1 }]);
      c['modeId'].set('air');
      c['active'].set(4);
      f.detectChanges();
    };
    c['paymentOptions'].set(MODES);
    c['paymentModeId'].set('paid');
    c['view'].set('steps');
    f.detectChanges();
    priced();
    c['editedAmount'].set(88);
    f.detectChanges();
    expect(c['finalAmount']()).toBe(88);
    expect(el.querySelector('input[data-final-amount]')).not.toBeNull();

    c['paymentModeId'].set('foc');
    f.detectChanges();
    priced();
    expect(c['finalAmount']()).toBe(0);
    expect(el.querySelector('input[data-final-amount]')).toBeNull();
    c['view'].set('single');   // the one-page view has the summary
    f.detectChanges();
    priced();
    expect(el.querySelector('input[data-final-amount]')).toBeNull();
    expect(el.querySelector('[data-free-note]')).not.toBeNull();
    expect(el.querySelector('.sum__tot')!.textContent).toContain('₹0');
    expect(c['buildRequest']()).toMatchObject({ paymentModeId: 'foc', finalAmount: null, finalAmountReason: null });

    c['paymentModeId'].set('paid');
    expect(c['finalAmount']()).toBe(90);
  });

  it('shipment booking: net amount 0 and a typed amount is dropped', () => {
    const c = TestBed.createComponent(ShipmentCreate).componentInstance as unknown as Record<string, any>;
    TestBed.tick();
    c['paymentModeOptions'].set(MODES);
    c['c']('paymentModeId').setValue('paid');
    c['pricing'].set({ chargeBreakup: { netAmount: 118, roundOff: 0, freight: 100, gstAmount: 18 } });
    c['freightCalc'].set({ baseFreight: 100, ratePerKg: 100, odaCharge: 0 });
    c['manualNetAmount'].set(120);
    expect(c['computedNetAmount']()).toBeGreaterThan(0);
    expect(c['agreedAmount']()).toBe(120);
    c['c']('paymentModeId').setValue('foc');
    c['pricing'].set({ chargeBreakup: { netAmount: 118, roundOff: 0, freight: 100, gstAmount: 18 } });
    c['manualNetAmount'].set(120);
    expect(c['computedNetAmount']()).toBe(0);
    expect(c['agreedAmount']()).toBeNull();
  });
});
