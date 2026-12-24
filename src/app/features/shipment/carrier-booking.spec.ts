import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CarrierOptions } from '@core/models/shipment.model';
import { DomesticCashBooking } from './domestic-cash-booking';
import { ShipmentForwardDialog } from './shipment-forward-dialog';
import { ShipmentService } from './shipment.service';

const option = (service: string, freight: number, quoteId: string, mode = 'SURFACE') => ({ quoteId, providerCode: 'DELHIVERY', providerName: 'Delhivery',
  serviceName: service, transportMode: mode, etaMinDays: 5, etaMaxDays: 7, chargeableWeightKg: 2, freight, note: null });
const answer = (options = [option('Delhivery Surface', 220, 'q1'), option('Delhivery Air', 550, 'q2', 'AIR')], more: Partial<CarrierOptions> = {}): CarrierOptions =>
  ({ blocker: null, expiresAt: new Date(Date.now() + 1_800_000).toISOString(), options, unavailable: [], ...more });

/** Booking to a pincode we do not deliver to: partner carriers in place of our modes. */
describe('Booking for a partner carrier', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  });
  afterEach(() => vi.useRealTimers());

  const make = () => {
    const f = TestBed.createComponent(DomesticCashBooking);
    const c = f.componentInstance as unknown as Record<string, any>;
    const quotes = vi.spyOn(TestBed.inject(ShipmentService), 'carrierQuotes').mockImplementation(() => of(answer()));
    f.detectChanges();
    c['pickedBranchId'].set('b1');
    c['serviceOptions'].set([{ value: 'svc-air', label: 'Air (AIR)' }, { value: 'svc-surface', label: 'Surface (SUR)' }]);
    c['itemType'].set('PARCEL');
    c['fromPincode'].set('411001'); c['fromInfo'].set({ state: 'ok' });
    c['toPincode'].set('744101'); c['toInfo'].set({ state: 'ok', areaId: 'a1', city: 'Port Blair', unserved: 'We do not deliver to 744101.' });
    c['numPieces'].set(2);
    c['rows'].set([{ length: 20, width: 10, height: 10, weightGrams: 1000, pieces: 2 }]);
    const settle = () => { f.detectChanges(); vi.advanceTimersByTime(700); f.detectChanges(); };
    settle();
    return { f, c, quotes, settle };
  };

  it('asks the carriers for these parcels and books the one picked, under our service of its transport mode', () => {
    const { c, quotes } = make();
    expect(c['carrierMode']()).toBe(true);
    expect(quotes).toHaveBeenCalledTimes(1);
    expect(quotes.mock.calls[0][0]).toMatchObject({ bookingBranchId: 'b1', deliveryPincode: '744101', destinationAreaId: 'a1', numberOfPackages: 2,
      parcels: [{ weightKg: 2, lengthCm: 20, widthCm: 10, heightCm: 10, pieces: 2 }] });
    expect(c['stepError'](2)).toBe('Please select a partner carrier.');

    c['pickCarrier'](c['carriers']().options[0]);
    expect(c['stepError'](2)).toBeNull();
    expect(c['chosen']()).toMatchObject({ label: 'Delhivery Surface', freight: 220, days: 7 });
    expect(c['buildRequest']()).toMatchObject({ carrierQuoteId: 'q1', serviceTypeId: 'svc-surface' });
  });

  it('asks again when the parcels change, keeps the carrier picked and books its new price', () => {
    const { f, c, quotes, settle } = make();
    c['pickCarrier'](c['carriers']().options[0]);
    quotes.mockReturnValue(of(answer([option('Delhivery Surface', 300, 'q9')])));
    c['rows'].set([{ length: 20, width: 10, height: 10, weightGrams: 2000, pieces: 2 }]);
    f.detectChanges();
    expect(c['stepError'](2)).toContain('being asked'); // never the old price for the new parcels
    settle();
    expect(c['chosen']().freight).toBe(300);
    expect(c['buildRequest']().carrierQuoteId).toBe('q9');
  });

  it('keeps our own modes while any of them delivers there', () => {
    const { c } = make();
    c['toInfo'].set({ state: 'ok', areaId: 'a1' });
    const refused = { serviceTypeId: 'svc-air', label: 'Air', total: null, error: 'Air service does not deliver to pincode 744101.' };
    c['unavailable'].set([refused]);
    c['modes'].set([{ serviceTypeId: 'svc-surface', label: 'Surface', total: 100, estimate: 100 }]);
    expect(c['carrierMode']()).toBe(false);
    c['modes'].set([]);
    expect(c['carrierMode']()).toBe(true);
  });

  it('says why none is offered, e.g. To Pay', () => {
    const { c, quotes, settle } = make();
    quotes.mockReturnValue(of(answer([], { blocker: 'To Pay is not possible with a partner carrier.' })));
    c['paymentModeId'].set('to-pay');
    settle();
    expect(c['stepError'](4)).toBe('To Pay is not possible with a partner carrier.');
  });

  it('does not book a price that ran out: asks again first', () => {
    const { c, quotes } = make();
    c['pickCarrier'](c['carriers']().options[0]);
    vi.setSystemTime(Date.now() + 1_900_000);
    expect(c['carriersExpired']()).toBe(true);
    expect(quotes).toHaveBeenCalledTimes(2);
    expect(c['carriersExpired']()).toBe(false);
  });

  it('goes back to our own modes, and sends no carrier, on a pincode we deliver to', () => {
    const { c, settle } = make();
    c['pickCarrier'](c['carriers']().options[0]);
    c['toPincode'].set('400001'); c['toInfo'].set({ state: 'ok', areaId: 'a2', city: 'Mumbai' });
    settle();
    expect(c['carrierMode']()).toBe(false);
    expect(c['chosen']()).toBeNull();
    expect(c['buildRequest']()).not.toHaveProperty('carrierQuoteId');
  });
});

describe('Forward dialog for a shipment booked for a partner carrier', () => {
  const open = (options: unknown[]) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: MAT_DIALOG_DATA, useValue: { shipmentId: 's1', shipmentNumber: 'OC1' } }, { provide: MatDialogRef, useValue: { close: () => undefined } }] });
    const f = TestBed.createComponent(ShipmentForwardDialog);
    f.detectChanges();
    TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/forwarding/options')).flush({ success: true, data: { shipmentId: 's1', shipmentNumber: 'OC1',
      blocker: null, collectFrom: null, unavailable: [], options, bookedFor: { providerCode: 'DELHIVERY', serviceCode: 'S', serviceName: 'Delhivery Surface' } } });
    f.detectChanges();
    return (f.nativeElement as HTMLElement).querySelector('[data-booked-for]')!.textContent!.trim();
  };
  const o = (serviceCode: string) => ({ providerCode: 'DELHIVERY', providerName: 'Delhivery', serviceCode, serviceName: serviceCode, transportMode: null,
    etaMinDays: null, etaMaxDays: null, chargeableWeightKg: null, cost: 1, breakdown: [] });

  it('names the booked carrier, and says when it cannot take it', () => {
    expect(open([o('S'), o('E')])).toBe('Booked for Delhivery Surface.');
    TestBed.resetTestingModule();
    expect(open([o('E')])).toBe('Booked for Delhivery Surface, which cannot take it now: choose another.');
  });
});
