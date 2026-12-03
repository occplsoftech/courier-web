import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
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
    expect(head.textContent).not.toContain('Amazing Logistics');
    expect(head.querySelector('img')!.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });

  it('keeps the platform name before a shipment is found', () => {
    const fixture = create();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('header')!.textContent).toContain('Amazing Logistics');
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

describe('TrackShipment proof of delivery', () => {
  function create() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    return TestBed.createComponent(TrackShipment);
  }
  const delivered = {
    trackingNumber: 'AWB1', shipmentNumber: 'SHP-1', status: 'DELIVERED', bookingDate: '2026-11-20',
    expectedDeliveryDate: null, fromCity: 'Pune', toCity: 'Mumbai', timeline: []
  };

  it('shows the POD, signature and every proof photo with no phone check', () => {
    const fixture = create();
    fixture.componentInstance.result.set({ ...delivered, pod: {
      photoUrl: 'https://s3/p.jpg?sig', signatureUrl: 'https://s3/s.png?sig', deliveredBy: 'Sunil',
      deliveredAt: '2026-11-26T06:30:00Z', receivedBy: 'Ramesh (Security)',
      proofPhotos: [
        { url: 'https://s3/a.jpg', capturedAt: '2026-11-26T06:29:00Z', currentAttempt: true },
        { url: 'https://s3/b.jpg', capturedAt: '2026-11-25T06:29:00Z', currentAttempt: false }
      ] } });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const srcs = Array.from(el.querySelectorAll('.pod img')).map((i) => i.getAttribute('src'));
    expect(srcs).toEqual(['https://s3/p.jpg?sig', 'https://s3/s.png?sig', 'https://s3/a.jpg', 'https://s3/b.jpg']);
    expect(el.textContent).toContain('Ramesh (Security)');
    expect(el.textContent).toContain('Earlier attempt');
    expect(el.textContent).not.toContain('last 4 digits');
    expect(el.querySelector('input[type="tel"]')).toBeNull();
  });

  it('shows proof photos from a failed attempt before delivery', () => {
    const fixture = create();
    fixture.componentInstance.result.set({ ...delivered, status: 'OUT_FOR_DELIVERY', pod: {
      photoUrl: null, signatureUrl: null, deliveredBy: null, deliveredAt: null,
      proofPhotos: [{ url: 'https://s3/a.jpg' }] } });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Delivery photos');
    expect(el.querySelector('.pod img')?.getAttribute('src')).toBe('https://s3/a.jpg');
  });

  it('says POD is not available for a delivered shipment without one', () => {
    const fixture = create();
    fixture.componentInstance.result.set(delivered);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Proof of delivery is not available');
  });
});
