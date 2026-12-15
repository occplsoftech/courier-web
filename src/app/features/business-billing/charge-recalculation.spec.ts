import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ChargeRecalculationPage } from './charge-recalculation';

const API = environment.apiBaseUrl;
const row = (id: string, outcome: string, prev: number, next: number, invoice: string | null = null, approved: boolean | null = null) => ({
  shipmentId: id, shipmentNumber: id.toUpperCase(), bookingDate: '2026-12-02', status: 'BOOKED', previousAmount: prev, newAmount: next,
  difference: next - prev, outcome, message: outcome === 'SKIPPED' ? 'On approved invoice BI1' : null, notes: [], invoiceNumber: invoice, invoiceApproved: approved });

function setUp(confirm = true) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
    { provide: DialogService, useValue: { confirm: vi.fn(() => of(confirm)) } }] });
  const http = TestBed.inject(HttpTestingController);
  const f = TestBed.createComponent(ChargeRecalculationPage);
  f.detectChanges();
  http.expectOne((r) => r.url === `${API}/customers`).flush({ success: true, data: { content: [
    { id: 'aex', displayName: 'Aexonic', customerCode: 'OCCPL0013' }] } });
  const c = f.componentInstance as unknown as Record<string, any>;
  c['customer'].setValue('aex');
  http.expectOne((r) => r.url === `${API}/charge-recalculations` && r.method === 'GET').flush({ success: true, data: [] });
  return { http, f, c };
}

function previewed(http: HttpTestingController, c: Record<string, any>) {
  c['runPreview']();
  const req = http.expectOne((r) => r.url === `${API}/charge-recalculations/preview`);
  expect(req.request.params.get('customerId')).toBe('aex');
  req.flush({ success: true, data: { customerId: 'aex', from: '2026-12-01', to: '2026-12-15', shipments: 4, changes: 2, skipped: 1,
    previousTotal: 290, newTotal: 520, difference: 230, pendingInvoices: ['BI2'],
    rows: [row('s1', 'CHANGES', 100, 250), row('s2', 'CHANGES', 100, 180, 'BI2', false), row('s3', 'SKIPPED', 100, 300, 'BI1', true),
      row('s4', 'UNCHANGED', 90, 90)] } });
}

describe('Recalculate Charges', () => {
  it('previews and ticks every booking that will change; a pending invoice is listed to be raised again', () => {
    const { http, c } = setUp();
    previewed(http, c);
    expect([...c['ticked']()]).toEqual(['s1', 's2']);
    expect(c['tickedDifference']()).toBe(230);
    expect(c['pendingToReplace']()).toEqual(['BI2']);
    c['tick']('s2', false);
    expect(c['pendingToReplace']()).toEqual([]);
    expect(c['tickedDifference']()).toBe(150);
    c['show'].set('SKIPPED');
    expect(c['visible']().map((r: { shipmentId: string }) => r.shipmentId)).toEqual(['s3']);
  });

  it('applies the ticked bookings with the reason, then reloads the register', () => {
    const { http, c } = setUp();
    previewed(http, c);
    c['tick']('s1', false);
    c['reason'].setValue('Rate card set up late');
    c['apply']();
    const req = http.expectOne((r) => r.url === `${API}/charge-recalculations` && r.method === 'POST');
    expect(req.request.body).toEqual({ customerId: 'aex', from: '2026-12-01', to: '2026-12-15', shipmentIds: ['s2'], reason: 'Rate card set up late' });
    req.flush({ success: true, data: { id: 'run1', shipmentsChanged: 1, newInvoices: 'BI3' } });
    expect(c['preview']()).toBeNull();
    http.expectOne((r) => r.url === `${API}/charge-recalculations` && r.method === 'GET').flush({ success: true, data: [] });
  });

  it('nothing is sent when the confirmation is cancelled', () => {
    const { http, c } = setUp(false);
    previewed(http, c);
    c['reason'].setValue('Rate card set up late');
    c['apply']();
    http.expectNone((r) => r.method === 'POST');
  });
});
