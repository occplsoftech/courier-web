import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Delivery } from './delivery';
import { ShipmentMovementService } from './shipment-movement.service';
import { ShipmentService } from '@features/shipment/shipment.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { PodService } from '@core/services/pod.service';
import { NotificationService } from '@core/services/notification.service';

function create() {
  const movement = { deliver: vi.fn(() => of({})) };
  const notify = { error: vi.fn(), success: vi.fn() };
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ShipmentMovementService, useValue: movement },
      { provide: ShipmentService, useValue: { list: vi.fn(() => of({ content: [] })) } },
      { provide: MasterDataService, useValue: { branchDirectory: () => of([]), get: () => of({}), options: () => of([]) } },
      { provide: PodService, useValue: { getLatest: () => of(null) } },
      { provide: NotificationService, useValue: notify }]
  });
  const fixture = TestBed.createComponent(Delivery);
  const c = fixture.componentInstance as any;
  c.shipment.set({ id: 's-1', shipmentNumber: 'SH-1', trackingNumber: 'T-1', receiverName: 'Rahul', status: 'OUT_FOR_DELIVERY' });
  c.form.patchValue({ receiverName: 'Rahul' });
  fixture.detectChanges();
  return { fixture, c, movement, notify, el: fixture.nativeElement as HTMLElement };
}

describe('Delivery: office "Deliver without POD" override', () => {
  it('offers the override only while there is no photo and no usable verification', () => {
    const { c, fixture, el } = create();
    expect(el.textContent).toContain('Deliver without POD');
    c.photo.set(new File(['x'], 'p.jpg'));
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Deliver without POD');
  });

  it('delivers without photo only with a reason', () => {
    const { c, movement, notify } = create();
    c.deliver();
    expect(movement.deliver).not.toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalled();
    c.withoutPod.set(true);
    c.deliver();
    expect(movement.deliver).not.toHaveBeenCalled();
    c.overrideReason.set('PHONE_BROKEN');
    c.deliver();
    expect(movement.deliver).toHaveBeenCalledTimes(1);
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect(body.overrideReason).toBe('PHONE_BROKEN');
    expect(body.overrideNote).toBeNull();
  });

  it('Other needs a note', () => {
    const { c, movement } = create();
    c.withoutPod.set(true);
    c.overrideReason.set('OTHER');
    c.overrideNote.set('   ');
    c.deliver();
    expect(movement.deliver).not.toHaveBeenCalled();
    c.overrideNote.set(' receiver signed paper ');
    c.deliver();
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect(body.overrideReason).toBe('OTHER');
    expect(body.overrideNote).toBe('receiver signed paper');
  });

  it('photo path unchanged: no override fields are sent', () => {
    const { c, movement } = create();
    c.withoutPod.set(true);
    c.overrideReason.set('PHONE_BROKEN');
    c.photo.set(new File(['x'], 'p.jpg'));
    c.deliver();
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect('overrideReason' in body).toBe(false);
    expect('overrideNote' in body).toBe(false);
  });
});

describe('Delivery: Cash / Online collection', () => {
  const due = { amount: 500, kind: 'TO_PAY', onlineAvailable: true, method: null, status: null,
    qrImageUrl: null, qrCloseBy: null, paidAmount: null, paidAt: null, paymentId: null };
  const sh = { id: 's-1', shipmentNumber: 'SH-1', trackingNumber: 'T-1', receiverName: 'Rahul', status: 'OUT_FOR_DELIVERY' };

  function make(collection: any, extra: any = {}) {
    const movement = { deliver: vi.fn(() => of({})), collection: vi.fn(() => collection), openQr: vi.fn(), collectionStatus: vi.fn(), ...extra };
    const notify = { error: vi.fn(), success: vi.fn() };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ShipmentMovementService, useValue: movement },
        { provide: ShipmentService, useValue: { list: vi.fn(() => of({ content: [] })) } },
        { provide: MasterDataService, useValue: { branchDirectory: () => of([]), get: () => of({}), options: () => of([]) } },
        { provide: PodService, useValue: { getLatest: () => of(null) } },
        { provide: NotificationService, useValue: notify }]
    });
    const fixture = TestBed.createComponent(Delivery);
    const c = fixture.componentInstance as any;
    fixture.detectChanges();
    c.selectShipment(sh);
    c.form.patchValue({ receiverName: 'Rahul' });
    c.photo.set(new File(['x'], 'p.jpg'));
    fixture.detectChanges();
    return { fixture, c, movement, notify, el: fixture.nativeElement as HTMLElement };
  }
  const btn = (el: HTMLElement) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Mark as Delivered')) as HTMLButtonElement;
  const bodyOf = (m: any) => (m.deliver.mock.calls[0] as any[])[0];

  it('nothing due: no payment block, delivery enabled, no collectionMode', () => {
    const { c, fixture, el, movement } = make(of({ ...due, amount: 0, kind: 'NONE' }));
    expect(el.textContent).not.toContain('How is the customer paying?');
    expect(btn(el).disabled).toBe(false);
    c.deliver();
    expect('collectionMode' in bodyOf(movement)).toBe(false);
  });

  it('failed load keeps delivery disabled with a Retry', () => {
    const { c, fixture, el, movement } = make(throwError(() => ({ error: { message: 'boom' } })));
    expect(el.textContent).toContain('boom');
    expect(el.textContent).toContain('Retry');
    expect(btn(el).disabled).toBe(true);
    c.deliver();
    expect(movement.deliver).not.toHaveBeenCalled();
    movement.collection.mockReturnValue(of({ ...due, amount: 0, kind: 'NONE' }));
    c.loadCollection();
    fixture.detectChanges();
    expect(btn(el).disabled).toBe(false);
  });

  it('cash: disabled until the tick, then sends CASH', () => {
    const { c, fixture, el, movement } = make(of(due));
    expect(el.textContent).toContain('How is the customer paying?');
    expect(el.textContent).toContain('Choose payment to deliver');
    expect(btn(el).disabled).toBe(true);
    c.chooseCash();
    fixture.detectChanges();
    expect(el.textContent).toContain('I collected ₹500.00 cash from the customer');
    expect(btn(el).disabled).toBe(true);
    c.cashCollected.set(true);
    fixture.detectChanges();
    expect(btn(el).disabled).toBe(false);
    c.deliver();
    expect(bodyOf(movement).collectionMode).toBe('CASH');
  });

  it('a refused delivery while money is due reads the collection again (paid online meanwhile)', () => {
    const msg = 'Customer already paid ₹500.00 online. Deliver as Online and return any cash taken.';
    const { c, fixture, el, movement, notify } = make(of(due), {
      deliver: vi.fn(() => throwError(() => ({ error: { message: msg } })))
    });
    c.chooseCash();
    c.cashCollected.set(true);
    fixture.detectChanges();
    movement.collection.mockReturnValue(of({ ...due, method: 'ONLINE', status: 'PAID', paidAmount: 500 }));
    c.deliver();
    fixture.detectChanges();
    expect(notify.error).toHaveBeenCalledWith(msg);
    expect(movement.collection).toHaveBeenCalledTimes(2);
    expect(el.textContent).toContain('₹500.00 received online');
    expect(c.mode()).toBe(null);
    expect(btn(el).disabled).toBe(false);
  });

  it('a refused delivery with nothing due does not read the collection again', () => {
    const { c, movement } = make(of({ ...due, amount: 0, kind: 'NONE' }), {
      deliver: vi.fn(() => throwError(() => ({ error: { message: 'no' } })))
    });
    c.deliver();
    expect(movement.collection).toHaveBeenCalledTimes(1);
  });

  it('online hidden when not available', () => {
    const { el } = make(of({ ...due, onlineAvailable: false }));
    expect(el.textContent).toContain('Cash (or UPI to you)');
    expect(el.textContent).not.toContain('Online (UPI QR)');
  });

  describe('online', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const close = () => new Date(Date.now() + 30 * 60000).toISOString();

    it('shows QR, polls every 3s, enables on PAID, sends ONLINE, stops polling', () => {
      const open = { ...due, method: 'ONLINE', status: 'PENDING', qrImageUrl: 'https://q/x.png', qrCloseBy: close() };
      const status = vi.fn().mockReturnValueOnce(of(open)).mockReturnValue(of({ ...open, status: 'PAID', paidAmount: 500 }));
      const { c, fixture, el, movement } = make(of(due), { openQr: vi.fn(() => of(open)), collectionStatus: status });
      c.chooseOnline();
      fixture.detectChanges();
      expect(el.querySelector('img.pay-qr')?.getAttribute('src')).toBe('https://q/x.png');
      expect(el.textContent).toContain('Waiting for payment…');
      expect(btn(el).disabled).toBe(true);
      vi.advanceTimersByTime(3000);
      expect(status).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(3000);
      fixture.detectChanges();
      expect(status).toHaveBeenCalledTimes(2);
      expect(el.textContent).toContain('₹500.00 received online');
      expect(btn(el).disabled).toBe(false);
      vi.advanceTimersByTime(9000);
      expect(status).toHaveBeenCalledTimes(2);
      c.deliver();
      expect(bodyOf(movement).collectionMode).toBe('ONLINE');
    });

    it('Take cash instead stops polling and switches to cash', () => {
      const open = { ...due, method: 'ONLINE', status: 'PENDING', qrImageUrl: 'u', qrCloseBy: close() };
      const status = vi.fn(() => of(open));
      const { c, fixture } = make(of(due), { openQr: vi.fn(() => of(open)), collectionStatus: status });
      c.chooseOnline();
      vi.advanceTimersByTime(3000);
      expect(status).toHaveBeenCalledTimes(1);
      c.takeCashInstead();
      vi.advanceTimersByTime(9000);
      expect(status).toHaveBeenCalledTimes(1);
      expect(c.mode()).toBe('CASH');
    });

    it('expired QR shows QR expired and New QR calls openQr again', () => {
      const open = { ...due, method: 'ONLINE', status: 'PENDING', qrImageUrl: 'u', qrCloseBy: new Date(Date.now() + 1000).toISOString() };
      const openQr = vi.fn(() => of(open));
      const { c, fixture, el } = make(of(due), { openQr, collectionStatus: vi.fn(() => of(open)) });
      c.chooseOnline();
      vi.advanceTimersByTime(3000);
      fixture.detectChanges();
      expect(el.textContent).toContain('QR expired');
      expect(el.textContent).toContain('New QR');
      c.newQr();
      expect(openQr).toHaveBeenCalledTimes(2);
    });

    it('already paid online on load: received, enabled, sends ONLINE', () => {
      const { c, el, movement } = make(of({ ...due, method: 'ONLINE', status: 'PAID', paidAmount: 500 }));
      expect(el.textContent).toContain('₹500.00 received online');
      expect(btn(el).disabled).toBe(false);
      c.deliver();
      expect(bodyOf(movement).collectionMode).toBe('ONLINE');
    });

    it('destroy and back-to-list stop polling', () => {
      const open = { ...due, method: 'ONLINE', status: 'PENDING', qrImageUrl: 'u', qrCloseBy: close() };
      const status = vi.fn(() => of(open));
      const { c, fixture } = make(of(due), { openQr: vi.fn(() => of(open)), collectionStatus: status });
      c.chooseOnline();
      c.reset();
      vi.advanceTimersByTime(6000);
      expect(status).not.toHaveBeenCalled();
      c.selectShipment(sh);
      c.chooseOnline();
      fixture.destroy();
      vi.advanceTimersByTime(6000);
      expect(status).not.toHaveBeenCalled();
    });

    it('offline QR open shows the internet message', () => {
      const { c, fixture, el } = make(of(due), { openQr: vi.fn(() => throwError(() => ({ status: 0 }))) });
      c.chooseOnline();
      fixture.detectChanges();
      expect(el.textContent).toContain('Online payment needs internet. Take cash or try again when online.');
    });
  });
});
