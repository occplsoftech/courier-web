import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { SendSummaryDialog, todayIst } from './send-summary-dialog';

function create(email: string | null) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: MAT_DIALOG_DATA, useValue: { customerId: 'cust-1', customerName: 'Chandukaka Saraf Jewels', email } },
      { provide: MatDialogRef, useValue: { close } }]
  });
  const fixture = TestBed.createComponent(SendSummaryDialog);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, http: TestBed.inject(HttpTestingController), close };
}

describe('SendSummaryDialog', () => {
  it('prefills the customer e-mail and today, and sends to the typed address and day', () => {
    const { c, http, close } = create('orders@chandukaka.test');
    expect(c.to.value).toBe('orders@chandukaka.test');
    expect(c.day.value).toBe(todayIst());
    c.to.setValue('info@occpllogistics.com');
    c.day.setValue('2026-11-27');
    c.send();
    const req = http.expectOne((r) => r.url.endsWith('/booking-summary-email/cust-1/send-now'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ to: 'info@occpllogistics.com', day: '2026-11-27' });
    req.flush({ success: true, data: { to: 'info@occpllogistics.com', subject: 's', bookings: 3, day: '2026-11-27' } });
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ to: 'info@occpllogistics.com', bookings: 3 }));
  });

  it('clicking the Send button sends (not just calling send())', () => {
    const { fixture, http } = create('orders@chandukaka.test');
    const send = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Send'))!;
    send.click();
    const req = http.expectOne((r) => r.url.endsWith('/booking-summary-email/cust-1/send-now'));
    expect(req.request.body).toEqual({ to: 'orders@chandukaka.test', day: todayIst() });
  });

  it("shows the server's reason in the dialog and stays open", () => {
    const { fixture, c, http, close } = create('orders@chandukaka.test');
    c.send();
    http.expectOne((r) => r.url.endsWith('/send-now')).flush(
      { success: false, message: 'Chandukaka booked nothing between 27 Nov 2026, 11:30 PM and now. Pick a day with bookings.' },
      { status: 422, statusText: 'Unprocessable' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('booked nothing');
    expect(close).not.toHaveBeenCalled();
  });

  it('does not send without a valid address', () => {
    const { c, http } = create(null);
    c.send();
    c.to.setValue('not-an-email');
    c.send();
    http.expectNone((r) => r.url.endsWith('/send-now'));
  });

  it('today is the India date', () => {
    expect(todayIst(new Date('2026-11-28T19:00:00Z'))).toBe('2026-11-29'); // 00:30 IST next day
  });
});
