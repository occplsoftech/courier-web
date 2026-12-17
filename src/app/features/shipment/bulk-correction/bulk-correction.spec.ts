import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { NotificationService } from '@core/services/notification.service';
import { BulkCorrection, changeOf } from './bulk-correction';
import { CorrectionRow, fromLocalInput, parseNumbers, toLocalInput } from './bulk-correction.service';

const ROW: CorrectionRow = {
  id: 's1', shipmentNumber: '748727', trackingNumber: null, status: 'IN_SCAN', bookingDate: '2026-12-15',
  dates: { DISPATCHED: '2026-12-15T12:00:00Z', IN_SCAN: '2026-12-16T06:00:00Z', OUT_FOR_DELIVERY: null, DELIVERED: null },
  receiverName: 'KALPESH AGENCIES', toCity: 'Nashik'
};

describe('BulkCorrection', () => {
  const notify = { success: vi.fn(), error: vi.fn() };

  const setup = () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: NotificationService, useValue: notify }]
    });
    const f = TestBed.createComponent(BulkCorrection);
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController), el: f.nativeElement as HTMLElement };
  };

  it('reads pasted numbers split by lines, commas or spaces, without repeats', () => {
    expect(parseNumbers('748727\n748728, 748729  748727;\t9')).toEqual(['748727', '748728', '748729', '9']);
  });

  it('turns an instant into a local input value and back', () => {
    const iso = '2026-12-16T06:00:00.000Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
  });

  it('tracks the pasted numbers and shows each in the table, with the ones not found', () => {
    const { c, http, el, f } = setup();
    c['text'].set('748727\n999');
    c['load']();
    const req = http.expectOne((r) => r.url.endsWith('/shipment-corrections/lookup'));
    expect(req.request.body).toEqual({ numbers: ['748727', '999'] });
    req.flush({ success: true, data: { rows: [ROW], notFound: ['999'] } });
    f.detectChanges();
    expect(el.textContent).toContain('748727');
    expect(el.textContent).toContain('Not found: 999');
    expect(el.querySelectorAll('tbody tr').length).toBe(1);
  });

  it('sends only what changed, with the reason, and shows each row result', () => {
    const { c, http, f, el } = setup();
    c['text'].set('748727');
    c['load']();
    http.expectOne((r) => r.url.endsWith('/lookup')).flush({ success: true, data: { rows: [ROW], notFound: [] } });
    const newInscan = toLocalInput('2026-12-16T03:30:00Z');
    c['lines'].update((ls: any[]) => ls.map((l) => ({ ...l, status: 'DELIVERED', dates: { ...l.dates, IN_SCAN: newInscan } })));
    expect(c['pending']()).toBe(1);
    c['reason'].set('Register entry');
    c['save']();
    const req = http.expectOne((r) => r.url.endsWith('/shipment-corrections') && r.method === 'POST');
    expect(req.request.body).toEqual({ reason: 'Register entry',
      rows: [{ shipmentId: 's1', status: 'DELIVERED', dates: { IN_SCAN: fromLocalInput(newInscan) } }] });
    req.flush({ success: true, data: [{ shipmentId: 's1', shipmentNumber: '748727', ok: false, message: 'Manual status override is not enabled', row: null }] });
    f.detectChanges();
    expect(el.textContent).toContain('Manual status override is not enabled');
    expect(notify.error).toHaveBeenCalled();
  });

  it('an untouched row is not a change', () => {
    const { c, http } = setup();
    c['text'].set('748727');
    c['load']();
    http.expectOne((r) => r.url.endsWith('/lookup')).flush({ success: true, data: { rows: [ROW], notFound: [] } });
    expect(changeOf(c['lines']()[0])).toBeNull();
  });
});
