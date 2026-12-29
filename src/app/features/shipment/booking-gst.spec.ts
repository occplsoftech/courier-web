import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { bookingGst, gstLines } from './booking-gst';

describe('booking GST', () => {
  it('splits in one state, is IGST in another, and plain GST for a walk-in', () => {
    expect(gstLines(27.36, 18, true)).toEqual([{ label: 'CGST 9%', amount: 13.68 }, { label: 'SGST 9%', amount: 13.68 }]);
    expect(gstLines(0.05, 18, true).reduce((t, l) => t + l.amount, 0)).toBeCloseTo(0.05);
    expect(gstLines(27.36, 18, false)).toEqual([{ label: 'IGST 18%', amount: 27.36 }]);
    expect(gstLines(5, 5, null)).toEqual([{ label: 'GST 5%', amount: 5 }]);
  });

  it('uses the customer\'s rate once loaded, the company\'s for a walk-in or when it cannot load', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const id = signal<string | null>(null);
    const gst = TestBed.runInInjectionContext(() => bookingGst(id, () => 0));
    TestBed.tick();
    expect([gst.ready(), gst.percent()]).toEqual([true, 0]);

    id.set('c1');
    TestBed.tick();
    expect(gst.ready()).toBe(false);
    http.expectOne((r) => r.url.endsWith('/customer-gst/c1')).flush({ success: true, data: { gstPercent: 18, intraState: false } });
    expect([gst.ready(), gst.percent()]).toEqual([true, 18]);
    expect(gst.lines(18)[0].label).toBe('IGST 18%');

    id.set('c2');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/customer-gst/c2')).flush(null, { status: 500, statusText: 'x' });
    expect([gst.ready(), gst.percent()]).toEqual([true, 0]);
  });
});
