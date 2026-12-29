import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { TrackShipment, statusLabel } from './track-shipment';

describe('TrackShipment', () => {
  function create() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    return TestBed.createComponent(TrackShipment);
  }

  const base = {
    trackingNumber: 'SR123', shipmentNumber: 'ORD-9', status: 'OUT_FOR_DELIVERY', bookingDate: '2026-11-05',
    expectedDeliveryDate: null, fromCity: 'Pune', toCity: 'Mumbai',
    timeline: [{ status: 'BOOKED', changedAt: '2026-11-05T05:00:00Z' }, { status: 'OUT_FOR_DELIVERY', changedAt: null }]
  };

  it('names the outside courier and shows its latest update for a portal booking', () => {
    const fixture = create();
    fixture.componentInstance.result.set({ ...base, carrier: 'Shiprocket', latestStatus: 'Out for delivery', latestLocation: 'Mumbai' });
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Delivered by');
    expect(text).toContain('Shiprocket');
    expect(text).toContain('Latest update');
    expect(text).toContain('Reference');
  });

  it('shows each failed attempt with its reason, and Undelivered as the status', () => {
    const fixture = create();
    fixture.componentInstance.result.set({ ...base, status: 'IN_SCAN', currentStep: 'UNDELIVERED', currentTitle: 'Undelivered (attempt 1)',
      currentReason: 'Premises closed', timeline: [...base.timeline,
        { status: 'IN_SCAN', changedAt: '2026-11-06T05:00:00Z', step: 'UNDELIVERED', title: 'Undelivered (attempt 1)', reason: 'Premises closed' }] });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.track__result-head app-status-badge')!.textContent).toContain('Undelivered (attempt 1)');
    expect(el.querySelector('.track__timeline-bad')!.textContent).toContain('Undelivered (attempt 1): Premises closed');
    expect(el.textContent).not.toContain('Arrived at branch');
  });

  it('tells people they can track by Forwarder No. too', () => {
    const fixture = create();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Shipment No. or Forwarder No.');
  });

  it('keeps the OCCPL layout when there is no outside courier', () => {
    const fixture = create();
    fixture.componentInstance.result.set({ ...base, shipmentNumber: 'TEST_BR-000006' });
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Shipment No.');
    expect(text).not.toContain('Delivered by');
    expect(text).not.toContain('Latest update');
  });

  it("shows the shipment's company and logo in the header instead of the platform name", () => {
    const fixture = create();
    fixture.componentInstance.result.set({ ...base, companyName: 'OCCPL COURIER', companyLogo: 'data:image/png;base64,AAAA' });
    fixture.detectChanges();
    const head = (fixture.nativeElement as HTMLElement).querySelector('header')!;
    expect(head.textContent).toContain('OCCPL COURIER');
    expect(head.textContent).not.toContain('OCCPL Logistics');
    expect(head.querySelector('img')!.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });

  it('keeps the platform name before a shipment is found', () => {
    const fixture = create();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('header')!.textContent).toContain('OCCPL Logistics');
  });

  it('timeline and status in words, not codes', () => {
    const fixture = create();
    fixture.componentInstance.result.set({ ...base, companyName: 'OCCPL COURIER' });
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Out for delivery');
    expect(text).toContain('Booked');
    expect(text).not.toContain('OUT_FOR_DELIVERY');
    expect(statusLabel('IN_SCAN')).toBe('Arrived at branch');
    expect(statusLabel('SOME_NEW_STATE')).toBe('Some new state');
  });
});

describe('TrackShipment personal details', () => {
  function create() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const fixture = TestBed.createComponent(TrackShipment);
    return { fixture, c: fixture.componentInstance, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
  }
  const delivered = {
    trackingNumber: 'AWB1', shipmentNumber: 'SHP-1', status: 'DELIVERED', bookingDate: '2026-11-20',
    expectedDeliveryDate: null, fromCity: 'Pune', toCity: 'Mumbai', timeline: []
  };
  const detail = {
    senderName: 'Pioneer Surgicals', senderAddress: 'Shaniwar Peth, Pune', senderContact: '9000000001',
    receiverName: 'Udhir Kadam', receiverAddress: 'Deccan Gymkhana, Pune', receiverContact: '9876543210',
    pod: {
      photoUrl: 'https://s3/p.jpg?sig', signatureUrl: 'https://s3/s.png?sig', deliveredBy: 'Sunil',
      deliveredAt: '2026-11-26T06:30:00Z', receivedBy: 'Ramesh (Security)',
      proofPhotos: [{ url: 'https://s3/a.jpg', capturedAt: '2026-11-26T06:29:00Z' }, { url: 'https://s3/b.jpg' }]
    }
  };
  const isVerify = (r: { url: string }) => r.url.endsWith('/track/AWB1/verify');

  it('asks for the phone digits and shows nothing personal before them', () => {
    const { fixture, c, el } = create();
    // Even an older server that still sends them with the open answer.
    c.result.set({ ...delivered, pod: detail.pod, parties: detail } as never);
    fixture.detectChanges();
    expect(el.textContent).toContain('last 4 digits');
    expect(el.textContent).not.toContain('Udhir Kadam');
    expect(el.querySelector('.pod img')).toBeNull();
  });

  it('shows sender, receiver, POD and every proof photo after the right digits', () => {
    const { fixture, c, http, el } = create();
    c.result.set(delivered);
    c.phoneControl.setValue('3210');
    c.showDetail();
    const req = http.expectOne(isVerify);
    expect(req.request.body).toEqual({ phoneLast4: '3210' });
    req.flush({ success: true, data: detail });
    fixture.detectChanges();
    expect(el.textContent).toContain('Udhir Kadam');
    expect(el.textContent).toContain('Ramesh (Security)');
    expect(Array.from(el.querySelectorAll('.pod img')).map((i) => i.getAttribute('src')))
      .toEqual(['https://s3/p.jpg?sig', 'https://s3/s.png?sig', 'https://s3/a.jpg', 'https://s3/b.jpg']);
    expect(el.textContent).not.toContain('last 4 digits');
  });

  it("shows the server's message for wrong digits and keeps the details hidden", () => {
    const { fixture, c, http, el } = create();
    c.result.set(delivered);
    c.phoneControl.setValue('0000');
    c.showDetail();
    http.expectOne(isVerify).flush({ message: 'Verification failed.' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Verification failed.');
    expect(c.detail()).toBeNull();
  });

  it('sends nothing for fewer than 4 digits', () => {
    const { c, http } = create();
    c.result.set(delivered);
    c.phoneControl.setValue('32');
    c.showDetail();
    http.expectNone(isVerify);
    expect(c.detailError()).toContain('4 digits');
  });

  it("drops one shipment's details when another is searched", () => {
    const { c, http } = create();
    c.result.set(delivered);
    c.phoneControl.setValue('3210');
    c.showDetail();
    const late = http.expectOne(isVerify);
    c.searchControl.setValue('AWB2');
    c.track();
    late.flush({ success: true, data: detail });
    expect(c.detail()).toBeNull();
    expect(c.phoneControl.value).toBe('');
  });

  it('does not ask for an outside courier booking, which has no details to unlock', () => {
    const { fixture, c, el } = create();
    c.result.set({ ...delivered, carrier: 'Shiprocket' });
    fixture.detectChanges();
    expect(el.textContent).not.toContain('last 4 digits');
  });

  it('says POD is not available for a delivered shipment without one', () => {
    const { fixture, c, el } = create();
    c.result.set(delivered);
    c.detail.set({ ...detail, pod: null });
    fixture.detectChanges();
    expect(el.textContent).toContain('Proof of delivery is not available');
  });
});
