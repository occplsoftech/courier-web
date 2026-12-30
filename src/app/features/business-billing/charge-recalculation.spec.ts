import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ChargeRecalculationPage, chargeCells, chargeColumns } from './charge-recalculation';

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
  c['setMode']('ALL');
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
    expect(req.request.body).toEqual({ customerId: 'aex', from: '2026-12-01', to: '2026-12-15', shipmentIds: ['s2'], reason: 'Rate card set up late', roundOffOnly: false, odaOnly: false });
    req.flush({ success: true, data: { id: 'run1', shipmentsChanged: 1, newInvoices: 'BI3' } });
    expect(c['preview']()).toBeNull();
    http.expectOne((r) => r.url === `${API}/charge-recalculations` && r.method === 'GET').flush({ success: true, data: [] });
  });

  function opened(query: Record<string, string>) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      { provide: DialogService, useValue: { confirm: vi.fn(() => of(true)) } }] });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ChargeRecalculationPage);
    f.detectChanges();
    http.expectOne((r) => r.url === `${API}/customers`).flush({ success: true, data: { content: [
      { id: 'aex', displayName: 'Aexonic', customerCode: 'OCCPL0013' }] } });
    return { http, f, c: f.componentInstance as unknown as Record<string, any> };
  }
  const answer = (rows: unknown[]) => ({ success: true, data: { roundOffOnly: true, customerId: 'aex', from: '2026-12-02', to: '2026-12-02', shipments: rows.length,
    changes: 2, skipped: 0, previousTotal: 200, newTotal: 430, difference: 230, pendingInvoices: [], rows } });

  it('opened from a shipment: previews its day at once and ticks that shipment only', () => {
    const { http, f, c } = opened({ customerId: 'aex', from: '2026-12-02', to: '2026-12-02', shipmentId: 's2' });
    const req = http.expectOne((r) => r.url === `${API}/charge-recalculations/preview`);
    expect([req.request.params.get('customerId'), req.request.params.get('from'), req.request.params.get('to')]).toEqual(['aex', '2026-12-02', '2026-12-02']);
    req.flush(answer([row('s1', 'CHANGES', 100, 250), row('s2', 'CHANGES', 100, 180)]));
    f.detectChanges();
    expect([...c['ticked']()]).toEqual(['s2']);
    expect(c['visible']().map((r: { shipmentId: string }) => r.shipmentId)).toEqual(['s2']);
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-only]')!.textContent).toContain('Showing only shipment S2');
    expect(el.querySelector('.sums')).toBeNull();
    (el.querySelector('[data-only] button') as HTMLButtonElement).click();
    expect([...c['ticked']()]).toEqual(['s1', 's2']);
    f.detectChanges();
    expect(el.querySelector('.sums')).not.toBeNull();
  });

  it('opened from a shipment that is not a credit booking: says so and ticks nothing', () => {
    const { http, f, c } = opened({ customerId: 'aex', from: '2026-12-02', to: '2026-12-02', shipmentId: 'paid' });
    http.expectOne((r) => r.url === `${API}/charge-recalculations/preview`).flush(answer([row('s1', 'CHANGES', 100, 250)]));
    f.detectChanges();
    expect(c['ticked']().size).toBe(0);
    expect((f.nativeElement as HTMLElement).querySelector('[data-only]')!.textContent).toContain('not a credit booking');
  });

  it('changes the weight round-off only by default: asked for in the preview and when applied', () => {
    const { http, c } = opened({ customerId: 'aex', from: '2026-12-02', to: '2026-12-02' });
    const req = http.expectOne((r) => r.url === `${API}/charge-recalculations/preview`);
    expect(String(req.request.params.get('roundOffOnly'))).toBe('true');
    req.flush(answer([row('s1', 'CHANGES', 100, 110)]));
    expect(c['reason'].value).toBe('Weight rounded up to the next full kg');
    c['apply']();
    expect(http.expectOne((r) => r.method === 'POST').request.body).toMatchObject({ shipmentIds: ['s1'], roundOffOnly: true });
    c['setMode']('ALL');
    expect([c['preview'](), c['reason'].value]).toEqual([null, '']);
  });

  it('ODA only: asked for in the preview and when applied, with its own reason; an older server applies nothing', () => {
    const { http, f, c } = opened({ from: '2026-12-02', to: '2026-12-02' });
    const el = f.nativeElement as HTMLElement;
    el.querySelector<HTMLInputElement>('[data-mode-oda]')!.dispatchEvent(new Event('change'));
    f.detectChanges();
    expect(el.querySelector('.rules')!.textContent).toContain('no ODA rates');
    c['customer'].setValue('aex');
    const ask = () => { c['runPreview'](); return http.expectOne((r) => r.url === `${API}/charge-recalculations/preview`); };
    const old = ask();
    old.flush(answer([row('s1', 'CHANGES', 100, 400)]));   // knows the round-off only
    expect(c['preview']()).toBeNull();
    const req = ask();
    expect([String(req.request.params.get('roundOffOnly')), String(req.request.params.get('odaOnly'))]).toEqual(['false', 'true']);
    const known = answer([row('s1', 'CHANGES', 100, 400)]);
    req.flush({ ...known, data: { ...known.data, roundOffOnly: false, odaOnly: true } });
    expect(c['reason'].value).toBe('ODA charge added from the ODA rates');
    c['apply']();
    expect(http.expectOne((r) => r.method === 'POST').request.body).toEqual({ customerId: 'aex', from: '2026-12-02', to: '2026-12-02',
      shipmentIds: ['s1'], reason: 'ODA charge added from the ODA rates', roundOffOnly: false, odaOnly: true });
  });

  it('a server that does not know round-off only: nothing is shown to apply', () => {
    const { http, c } = opened({ customerId: 'aex', from: '2026-12-02', to: '2026-12-02' });
    http.expectOne((r) => r.url === `${API}/charge-recalculations/preview`).flush(
      { success: true, data: { customerId: 'aex', from: '2026-12-02', to: '2026-12-02', pendingInvoices: [], rows: [row('s1', 'CHANGES', 100, 250)] } });
    expect(c['preview']()).toBeNull();
    expect(c['ticked']().size).toBe(0);
  });

  it('opened from MIS without a customer: only the dates are filled in', () => {
    const { http, c } = opened({ from: '2026-11-01', to: '2026-11-30' });
    expect([c['from'].value, c['to'].value, c['customerId']()]).toEqual(['2026-11-01', '2026-11-30', '']);
    http.expectNone((r) => r.url === `${API}/charge-recalculations/preview`);
  });

  it('nothing is sent when the confirmation is cancelled', () => {
    const { http, c } = setUp(false);
    previewed(http, c);
    c['reason'].setValue('Rate card set up late');
    c['apply']();
    http.expectNone((r) => r.method === 'POST');
  });

  it('shows each charge before and after when a row is opened', () => {
    const { http, f, c } = setUp();
    previewed(http, c);
    const p = c['preview']();
    p.rows[0].charges = [
      { code: 'FREIGHT', label: 'Freight', before: 60, after: 200 },
      { code: 'AWB', label: 'AWB Charges', before: 0, after: 25 },
      { code: 'GST', label: 'GST', before: 10.8, after: 40.5 },
      { code: 'NET', label: 'Net Amount', before: 100, after: 250 }];
    c['preview'].set({ ...p });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.bd')).toBeNull();
    c['toggle']('s1');
    f.detectChanges();
    const cells = Array.from(el.querySelectorAll('.bd tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) => td.textContent!.trim()));
    expect(cells[0]).toEqual(['Freight', '60.00', '200.00', '+140.00']);
    expect(cells[1]).toEqual(['AWB Charges', '0.00', '25.00', '+25.00']);
    expect(cells[3]).toEqual(['Net Amount', '100.00', '250.00', '+150.00']);
    c['toggleAll'](c['visible']());
    expect(c['open']().has('s1')).toBe(false);
  });

  it('the Excel download has a before and after column for every charge, Net last', () => {
    const rows = [
      { charges: [{ code: 'FREIGHT', label: 'Freight', before: 60, after: 200 }, { code: 'NET', label: 'Net Amount', before: 60, after: 225 }] },
      { charges: [{ code: 'FREIGHT', label: 'Freight', before: 10, after: 10 }, { code: 'NET', label: 'Net Amount', before: 10, after: 10 },
        { code: 'AWB', label: 'AWB Charges', before: 0, after: 25 }] },
      { charges: null }];
    const cols = chargeColumns(rows);
    expect(cols.map((x) => x.code)).toEqual(['FREIGHT', 'AWB', 'NET']);
    expect(chargeCells(rows[0].charges, cols)).toEqual([60, 200, null, null, 60, 225]);
    expect(chargeCells(null, cols)).toEqual([null, null, null, null, null, null]);
  });
});
