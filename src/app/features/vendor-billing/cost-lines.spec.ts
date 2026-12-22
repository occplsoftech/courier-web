import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { Router } from '@angular/router';
import { CostLineList, shipmentsOf } from './cost-line-list';
import { CostLinePage, CostLineView, RefreshResult, addonsOf, costSplit, monthRange, daysBefore, fixedText, firstOfMonth, pdpDifference, refreshSummary, toQuery } from './cost-line.model';

const API = environment.apiBaseUrl;

const line = (over: Partial<CostLineView> = {}): CostLineView => ({
  id: 'l1', partnerId: 'p1', partnerName: 'Pune Express', doneBy: 'Pune PDP', role: 'VENDOR', leg: 'LAST_MILE', source: 'DELIVERY',
  unitType: 'SHIPMENT', unitRef: 'AWB1', eventDate: '2026-12-01', status: 'PRICED', reason: null, cardVersion: 3, cardId: 'c1',
  laneLabel: 'Pincodes 411001', basis: 'PER_KG', billedKg: 10, boxes: 2, freight: 90, addonsTotal: 10, taxable: 100, gstType: 'FORWARD',
  gstRate: 18, gstAmount: 18, payable: 118, pdpAmount: 95, pdpStatus: 'ACCRUED', open: true, ...over
});

const page = (rows: CostLineView[]): CostLinePage => ({
  page: { content: rows, page: 0, size: 25, totalElements: rows.length, totalPages: 1, first: true, last: true, hasNext: false },
  totals: [{ status: 'PRICED', lines: 1, taxable: 100, gst: 18 }, { status: 'UNPRICED', lines: 1, taxable: 0, gst: 0 }]
});

function setup() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const f = TestBed.createComponent(CostLineList);
  f.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(`${API}/billing-partners`).flush({ success: true, data: [] });
  return { f, c: f.componentInstance as unknown as Record<string, any>, http };
}

describe('Cost line model', () => {
  it('builds the query without empty filters', () => {
    expect(toQuery({ partnerId: '', leg: '', status: 'UNPRICED', from: '2026-12-01', to: '2026-12-11', q: '  AWB1 ', page: 2 }))
      .toEqual({ page: 2, size: 25, status: 'UNPRICED', from: '2026-12-01', to: '2026-12-11', q: 'AWB1' });
  });

  it('compares with the PDP earning and reads add-ons', () => {
    expect(pdpDifference(line())).toBe(5);
    expect(pdpDifference(line({ pdpAmount: null }))).toBeNull();
    expect(addonsOf('[{"code":"FUEL","amount":10,"working":"10%"}]')[0].code).toBe('FUEL');
    expect(addonsOf('nonsense')).toEqual([]);
  });

  it('names a month\'s fixed charge by its LRs and days', () => {
    expect(fixedText({ fixedLrs: 14, fixedDays: 30 })).toBe('14 LRs · 30 days');
    expect(fixedText({ fixedLrs: 1, fixedDays: 1 })).toBe('1 LR · 1 day');
    expect(fixedText({ fixedLrs: 0, fixedDays: null })).toBe('0 LRs');
    expect(fixedText({})).toBeNull();
  });

  it('sums up a refresh', () => {
    const r: RefreshResult = { handovers: 5, changed: 2, locked: 1, unpriced: 1, newlyPriced: 3, before: 1000, after: 1250.5, statements: ['ST2611-0001'] };
    const s = refreshSummary(r);
    expect(s).toContain('5 handover(s) priced again, 2 changed');
    expect(s).toContain('→');
    expect(s).toContain('3 new line(s)');
    expect(s).toContain('ST2611-0001');
    expect(s).toContain('1 still unpriced');
    expect(s).toContain('1 left as they are');
    expect(refreshSummary({ ...r, handovers: 0, newlyPriced: 0, locked: 0 })).toBe('Nothing to refresh in this period.');
    expect(refreshSummary({ ...r, handovers: 0, newlyPriced: 0, locked: 4 })).toContain('4 handover(s) are on accepted statements');
  });

  it('splits a period into vendor-side and line-haul cost', () => {
    const all = [{ status: 'PRICED' as const, lines: 5, taxable: 5350.1, gst: 0 }, { status: 'UNPRICED' as const, lines: 2, taxable: 0, gst: 0 },
      { status: 'PROVISIONAL' as const, lines: 1, taxable: 40, gst: 0 }];
    expect(costSplit(all, [{ status: 'PRICED', lines: 2, taxable: 2100, gst: 0 }]))
      .toEqual({ vendorSide: 3250.1, coLoader: 2100, vendorLines: 3, coLoaderLines: 2, waiting: 3 });
    expect(costSplit([], [])).toEqual({ vendorSide: 0, coLoader: 0, vendorLines: 0, coLoaderLines: 0, waiting: 0 });
  });

  it('knows the days of a month', () => {
    expect(monthRange('2028-02', '2028-03-05')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12', '2026-12-22')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('', '2026-12-22')).toEqual({ from: '2000-01-01', to: '2026-12-22' });
  });

  it('works out days', () => {
    expect(firstOfMonth('2026-12-11')).toBe('2026-12-01');
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28');
  });
});

describe('CostLineList', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('lists lines with totals, the unpriced reason and the PDP amount', () => {
    const { f, http } = setup();
    const req = http.expectOne((r) => r.url === `${API}/cost-lines`);
    expect(req.request.params.get('from')).toMatch(/-01$/);
    req.flush({ success: true, data: page([line(), line({ id: 'l2', unitRef: 'M-9 / LR 77', status: 'UNPRICED', taxable: null, pdpAmount: null,
      reason: 'No billing partner is linked to this co-loader. Add it under Billing Partners.' })]) });
    f.detectChanges();
    const text = f.nativeElement.textContent as string;
    expect(text).toContain('AWB1');
    expect(text).toContain('₹100.00');
    expect(text).toContain('₹95.00');
    expect(text).toContain('+5.00');
    expect(text).toContain('No billing partner is linked to this co-loader');
    expect(text).toContain('₹100.00 + GST ₹18.00');
  });

  it('shows returns on their way back apart from priced work', () => {
    const { f, http } = setup();
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: { ...page([line({ id: 'l3', leg: 'RTO', source: 'RTO',
      status: 'PROVISIONAL', taxable: 50, pdpAmount: null })]), totals: [{ status: 'PROVISIONAL', lines: 1, taxable: 50, gst: 0 }] } });
    f.detectChanges();
    const text = f.nativeElement.textContent as string;
    expect(text).toContain('On its way back');
    expect(text).toContain('Returned to sender');
    expect(text).toContain('₹50.00 + GST ₹0.00');
  });

  it('opens a line with its working and boxes', () => {
    const { f, c, http } = setup();
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([line()]) });
    f.detectChanges();
    c['open'](line());
    http.expectOne(`${API}/cost-lines/l1`).flush({ success: true, data: {
      line: line(), working: ['10 kg × ₹9 = ₹90', 'Fuel 10% = ₹10'], addonsJson: '[{"code":"FUEL","amount":10,"working":"10%"}]',
      boxes: [{ label: 'AWB1-1', shipmentNumber: 'AWB1', billedKg: 4, amount: 40, live: true },
        { label: 'AWB1-2', shipmentNumber: 'AWB1', billedKg: 6, amount: 60, live: true }] } });
    f.detectChanges();
    const text = f.nativeElement.textContent as string;
    expect(text).toContain('Rate card v3');
    expect(text).toContain('10 kg × ₹9 = ₹90');
    expect(text).toContain('AWB1-2');
    expect(text).toContain('Payable to partner');
    expect(text).toContain('₹118.00');
  });

  it('has a tab for each kind of work', () => {
    const { f, http } = setup();
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([]) });
    f.detectChanges();
    const tabs = Array.from((f.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.tab'));
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['All', 'Delivery / DRS', 'RTO', 'Reverse Pickup', 'Co-loader Manifest', 'Pickup']);
    tabs[4].click();
    const req = http.expectOne((r) => r.url === `${API}/cost-lines`);
    expect(req.request.params.get('leg')).toBe('LINEHAUL');
    req.flush({ success: true, data: page([]) });
  });

  it('opens the shipment for the evidence of a one-shipment line, and lists them for several', () => {
    const { f, c, http } = setup();
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([line()]) });
    const box = (shipmentNumber: string, n: number) => ({ label: `${shipmentNumber}-${n}`, shipmentNumber, billedKg: 1, amount: 1, live: true });
    const one = { line: line(), working: [], addonsJson: null, boxes: [box('AWB1', 1), box('AWB1', 2)] };
    expect(shipmentsOf(one)).toEqual(['AWB1']);
    c['evidence'](line());
    http.expectOne(`${API}/cost-lines/l1`).flush({ success: true, data: one });
    http.expectOne(`${API}/shipments/track/AWB1`).flush({ success: true, data: { id: 'sh1' } });
    expect(nav).toHaveBeenCalledWith(['/shipments', 'sh1']);
    c['evidence'](line());
    http.expectOne(`${API}/cost-lines/l1`).flush({ success: true, data: { ...one, boxes: [box('AWB1', 1), box('AWB2', 1)] } });
    f.detectChanges();
    expect(Array.from((f.nativeElement as HTMLElement).querySelectorAll('.ev button')).map((b) => b.textContent?.trim())).toEqual(['AWB1', 'AWB2']);
  });

  it('a status tile filters and goes back to the first page', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([]) });
    c['set']({ status: 'UNPRICED' });
    const req = http.expectOne((r) => r.url === `${API}/cost-lines`);
    expect(req.request.params.get('status')).toBe('UNPRICED');
    expect(req.request.params.get('page')).toBe('0');
    req.flush({ success: true, data: page([]) });
  });

  it('prices unpriced lines and reloads', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([]) });
    c['priceUnpriced']();
    http.expectOne({ method: 'POST', url: `${API}/cost-lines/price-unpriced` }).flush({ success: true, data: { priced: 2, unpriced: 1 } });
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([]) });
  });

  it('prices past work from the chosen day after confirming', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([]) });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    c['backfillFrom'].set('2026-11-01');
    c['backfill']();
    http.expectOne({ method: 'POST', url: `${API}/cost-lines/backfill?from=2026-11-01` })
      .flush({ success: true, data: { priced: 4, unpriced: 1, handovers: 6 } });
    const req = http.expectOne((r) => r.url === `${API}/cost-lines`);
    expect(req.request.params.get('from')).toBe('2026-11-01');
    req.flush({ success: true, data: page([]) });
  });

  it('refreshes rates for the filtered partner and dates after confirming, then shows them', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([]) });
    c['set']({ partnerId: 'p1', from: '2026-12-01', to: '2026-12-17' });
    http.expectOne((r) => r.url === `${API}/cost-lines`).flush({ success: true, data: page([]) });
    c['toggleRefresh']();
    expect(c['refreshPartner']()).toBe('p1');
    expect(c['refreshFrom']()).toBe('2026-12-01');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    c['refresh']();
    http.expectNone((r) => r.url.includes('/cost-lines/refresh'));
    confirm.mockReturnValue(true);
    c['refresh']();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.startsWith(`${API}/cost-lines/refresh`));
    expect(req.request.url).toBe(`${API}/cost-lines/refresh?from=2026-12-01&to=2026-12-17&partnerId=p1`);
    req.flush({ success: true, data: { handovers: 2, changed: 1, locked: 0, unpriced: 0, newlyPriced: 0, before: 100, after: 180, statements: [] } });
    expect(c['lastRefresh']().changed).toBe(1);
    const reload = http.expectOne((r) => r.url === `${API}/cost-lines`);
    expect(reload.request.params.get('partnerId')).toBe('p1');
    reload.flush({ success: true, data: page([]) });
  });
});
