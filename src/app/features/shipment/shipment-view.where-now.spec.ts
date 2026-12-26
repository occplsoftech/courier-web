import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentView } from './shipment-view';

/** The strip at the top of the shipment page: the branch the parcel is at, or who has it for delivery. */
describe('ShipmentView — where it is now', () => {
  const render = (s: Partial<ShipmentResponse>, more: Record<string, unknown> = {}) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(ShipmentView);
    f.detectChanges();   // ngOnInit starts loading; set the shipment after it
    const c = f.componentInstance as unknown as Record<string, any>;
    c['loading'].set(false);
    c['branchOptions'].set([{ value: 'pn', label: 'HO PUNE (PN)' }, { value: 'mb', label: 'Mumbai (MB)' }]);
    for (const [k, v] of Object.entries(more)) c[k].set(v);
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'BOOKED', items: [], bookingBranchId: 'pn', ...s } as ShipmentResponse);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const strip = el.querySelector('[data-where-now]');
    if (strip) expect(el.querySelector('.sv')!.firstElementChild).toBe(strip);
    return strip ? [strip.querySelector('strong')?.textContent, strip.querySelector('span')?.textContent ?? null] : null;
  };
  const weight = (s: Partial<ShipmentResponse>) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(ShipmentView);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    c['loading'].set(false);
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'DELIVERED', items: [], ...s } as ShipmentResponse);
    f.detectChanges();
    const box = (f.nativeElement as HTMLElement).querySelector('app-tracking-card [data-tc-weight]');
    return box && Array.from(box.querySelectorAll('span')).map((e) => e.textContent?.trim());
  };
  const drs = { deliveryUserId: 'u1', drsNumber: 'DRS000007', status: 'ASSIGNED', assignedAt: '2026-12-24T04:00:00Z' };

  it('shows the weight in the top card, and the charged weight only when it differs', () => {
    expect(weight({ actualWeight: 0.1, chargeableWeight: 0.1 })).toEqual(['Weight', '0.1 kg']);
    expect(weight({ actualWeight: 2.5, chargeableWeight: 4 })).toEqual(['Weight', '2.5 kg', 'Charged on 4 kg']);
    expect(weight({})).toBeNull();
  });

  it('names the branch the parcel is at', () => {
    expect(render({ status: 'IN_SCAN', currentLocationId: 'mb' })).toEqual(['Currently at Mumbai (MB)', null]);
    expect(render({ status: 'BOOKED' })).toEqual(['Currently at HO PUNE (PN)', null]);
  });

  it('on the road: where it is going and the branch it left', () => {
    expect(render({ status: 'DISPATCHED', currentLocationId: 'pn', nextLocationId: 'mb' })).toEqual(['In transit to Mumbai (MB)', 'Left HO PUNE (PN)']);
    expect(render({ status: 'DISPATCHED', currentLocationId: 'pn' })).toEqual(['In transit from HO PUNE (PN)', null]);
  });

  it('out for delivery: the delivery person first, then the branch and DRS', () => {
    const at = { status: 'OUT_FOR_DELIVERY', currentLocationId: 'mb' } as const;
    const sub = 'Current branch: Mumbai (MB) · DRS000007';
    expect(render(at, { drs: { ...drs, deliveryPerson: 'Ravi Kale' }, drsUser: { name: 'Ravi Kale', mobile: '9800000001' } }))
      .toEqual(['Out for delivery with Ravi Kale · 9800000001', sub]);
    // A role that may not read users, or a co-loader's run: the server's name alone.
    expect(render(at, { drs: { ...drs, deliveryUserId: null, deliveryPerson: 'DTDC' } })).toEqual(['Out for delivery with DTDC', sub]);
    // An older server sends no name.
    expect(render(at, { drs, drsUser: { name: 'Ravi', mobile: '—' } })).toEqual(['Out for delivery with Ravi', sub]);
    expect(render(at)).toEqual(['Out for delivery', 'Current branch: Mumbai (MB)']);
  });

  it('nothing once delivered or cancelled, or while the branch name is not known (even with an old DRS)', () => {
    expect(render({ status: 'DELIVERED', currentLocationId: 'mb' }, { drs: { ...drs, deliveryPerson: 'Ravi' } })).toBeNull();
    expect(render({ status: 'CANCELLED', currentLocationId: 'mb' })).toBeNull();
    expect(render({ status: 'IN_SCAN', currentLocationId: 'unknown' })).toBeNull();
    expect(render({ status: 'IN_SCAN', currentLocationId: 'mb' }, { drs: { ...drs, deliveryPerson: 'Ravi' } })?.[0]).toBe('Currently at Mumbai (MB)');
  });

  it('with an outside courier: the place it last scanned, its words and who has it', () => {
    const courierTracking = { withCourier: true, location: 'NASHIK HUB', status: 'In Transit', scans: [{ at: '2026-12-24T03:40:00Z', location: 'NASHIK HUB', status: 'Arrived at hub' }] };
    const run = { ...drs, deliveryPerson: 'Blue Dart', courierTracking };
    expect(render({ status: 'OUT_FOR_DELIVERY', currentLocationId: 'mb' }, { drs: run }))
      .toEqual(['Now at NASHIK HUB', 'Arrived at hub · With Blue Dart · Sent from: Mumbai (MB) · DRS000007']);
    // Not scanned yet: our own branch and the holder, as before.
    expect(render({ status: 'OUT_FOR_DELIVERY', currentLocationId: 'mb' }, { drs: { ...run, courierTracking: { withCourier: true, scans: [] } } })?.[0])
      .toBe('Out for delivery with Blue Dart');
  });

  it('names the delivery operator, co-loader and vendor in the top card, while they have it and once delivered', () => {
    const holders = (status: string, more: object, user: object | null = null, ship: object = {}) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
      const f = TestBed.createComponent(ShipmentView);
      f.detectChanges();
      const c = f.componentInstance as unknown as Record<string, any>;
      c['loading'].set(false);
      c['drs'].set({ ...drs, ...more });
      c['drsUser'].set(user);
      c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status, items: [], ...ship } as unknown as ShipmentResponse);
      f.detectChanges();
      return Array.from((f.nativeElement as HTMLElement).querySelectorAll('[data-tc-holder], [data-tc-forwarder]'))
        .map((e) => Array.from(e.querySelectorAll('span')).map((x) => x.textContent?.trim()).join(': '));
    };
    expect(holders('OUT_FOR_DELIVERY', { deliveryUserName: 'Ravi Kale' }, { name: 'Ravi Kale', mobile: '9800000001' })).toEqual(['Delivery operator: Ravi Kale · 9800000001']);
    expect(holders('DELIVERED', { coLoaderName: 'DTDC' })).toEqual(['Co-loader: DTDC']);
    expect(holders('OUT_FOR_DELIVERY', { deliveryUserName: 'Ravi', vendorName: 'Pune Express' })).toEqual(['Delivery operator: Ravi', 'Vendor: Pune Express']);
    expect(holders('IN_SCAN', { coLoaderName: 'DTDC' })).toEqual([]);
    // An older server sends one name only.
    expect(holders('OUT_FOR_DELIVERY', { deliveryPerson: 'Ravi' })).toEqual(['Delivery person: Ravi']);
    // A forwarding number shows the outside courier below the delivery person, at any status.
    const forwarded = { forwarderNumber: ' 5001 ', partnerStatus: { courier: 'Blue Dart', outcome: 'NONE' } };
    expect(holders('OUT_FOR_DELIVERY', { deliveryUserName: 'Ravi' }, null, forwarded)).toEqual(['Delivery operator: Ravi', 'Forwarder: Blue Dart · 5001']);
    expect(holders('IN_SCAN', {}, null, { forwarderNumber: '5001' })).toEqual(['Forwarder: 5001']);
  });
});
