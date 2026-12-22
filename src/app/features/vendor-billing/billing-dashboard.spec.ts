import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { CardSummary } from './rate-card.model';
import { BillingPartner } from './vendor-billing.model';
import { BillingDashboard, capabilityRows } from './billing-dashboard';

const partner = (id: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') => ({ id, name: id, status, roles: ['VENDOR'] }) as unknown as BillingPartner;
const card = (over: Partial<CardSummary>): CardSummary => ({
  id: 'c', partnerId: 'p1', partnerName: 'p1', partnerRole: 'VENDOR', cardVersion: 1, validFrom: '2026-01-01', validTo: null,
  status: 'APPROVED', source: 'MANUAL', billingUnit: 'SHIPMENT_LR', gstType: 'NONE', gstRate: 0, approvalId: null, updatedAt: null, ...over
});

describe('capabilityRows', () => {
  const on = '2026-12-21';
  it('marks the legs of a card in use and flags a partner with none', () => {
    const rows = capabilityRows([partner('p1'), partner('p2')], [card({ legs: ['LAST_MILE', 'RTO'] })], on);
    expect([...rows[0].legs]).toEqual(['LAST_MILE', 'RTO']);
    expect(rows[0].hasCard).toBe(true);
    expect(rows[1].hasCard).toBe(false);
  });
  it('ignores drafts, ended cards, cards not started yet and inactive partners', () => {
    const rows = capabilityRows([partner('p1'), partner('p3', 'INACTIVE')], [
      card({ id: 'd', status: 'DRAFT', legs: ['RTO'] }), card({ id: 'e', validTo: '2026-06-30', legs: ['LINEHAUL'] }),
      card({ id: 'f', validFrom: '2027-01-01', legs: ['FIRST_MILE'] })], on);
    expect(rows.length).toBe(1);
    expect(rows[0].hasCard).toBe(false);
    expect(rows[0].legs.size).toBe(0);
  });
  it('joins the legs of two cards of the same partner', () => {
    const rows = capabilityRows([partner('p1')], [card({ id: 'a', legs: ['LAST_MILE'] }), card({ id: 'b', partnerRole: 'CO_LOADER', legs: ['LINEHAUL'] })], on);
    expect(rows[0].legs.has('LAST_MILE') && rows[0].legs.has('LINEHAUL')).toBe(true);
  });
});

describe('Vendor dashboard', () => {
  const API = environment.apiBaseUrl;
  const page = (content: unknown[], totalElements = content.length) => ({ success: true, data: { content, page: 0, size: 25, totalElements, totalPages: 1, first: true, last: true, hasNext: false } });

  function setup(shipmentsFail = false) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(BillingDashboard);
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/billing-partners`).flush({ success: true, data: [{ ...partner('p1'), name: 'SwiftMove', vendorBranchId: 'vb1' }] });
    http.expectOne(`${API}/rate-cards`).flush({ success: true, data: [] });
    http.match((r) => r.url === `${API}/cost-lines`).forEach((r) => r.flush({ success: true, data: { page: page([]).data,
      totals: [{ status: 'PRICED', lines: 3, taxable: r.request.params.get('leg') === 'LINEHAUL' ? 2100 : 5350, gst: 0 }] } }));
    http.expectOne(`${API}/statements/to-pay`).flush({ success: true, data: [] });
    http.match((r) => r.url === `${API}/statements`).forEach((r) => r.flush(page([])));
    const booked = http.expectOne((r) => r.url === `${API}/shipments`);
    expect(booked.request.params.get('bookingDateFrom')).toMatch(/-01$/);
    if (shipmentsFail) booked.flush({}, { status: 500, statusText: 'x' }); else booked.flush(page([], 1234));
    http.expectOne((r) => r.url.startsWith(`${API}/co-loaders`)).flush({ success: true, data: [{ id: 'c1', name: 'WestLine' }] });
    http.expectOne((r) => r.url === `${API}/manifests`).flush(page([{ id: 'm1', manifestNumber: 'MF-1', coLoaderId: 'c1', vendorBranchId: 'vb1' }]));
    http.expectOne(`${API}/manifests/m1/shipments`).flush({ success: true, data: Array.from({ length: 7 }, (_, i) => (
      { shipmentNumber: 'LR-' + i, senderName: 'HDFC', toCity: 'Mumbai', chargeableWeight: 1, status: 'IN_TRANSIT' })) });
    f.detectChanges();
    http.verify();
    return f.nativeElement as HTMLElement;
  }

  it('shows bookings, vendor-side and co-loader cost, and the newest five shipments with their partners', () => {
    const el = setup();
    const tiles = Array.from(el.querySelectorAll('.kpi')).map((k) => k.textContent ?? '');
    expect(tiles[1]).toContain('1,234');
    expect(tiles[2]).toContain('₹3,250.00');
    expect(tiles[3]).toContain('₹2,100.00');
    const rows = Array.from(el.querySelectorAll('.ship tbody tr')).map((r) => r.textContent ?? '');
    expect(rows.length).toBe(5);
    for (const t of ['LR-0', 'HDFC', 'Mumbai', 'SwiftMove', 'MF-1', 'WestLine']) expect(rows[0]).toContain(t);
  });

  it('still opens when the bookings cannot be counted', () => {
    expect(setup(true).querySelectorAll('.kpi')[1].textContent).toContain('—');
  });
});
