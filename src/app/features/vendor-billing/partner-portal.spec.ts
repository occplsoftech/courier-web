import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { PartnerContextService } from '@core/auth/partner-context.service';
import { PermissionService } from '@core/auth/permission.service';
import { NavigationService } from '@core/navigation/navigation.service';
import { NavNode } from '@core/navigation/navigation.model';
import { BillingReports } from './billing-reports';
import { FixedUse, capText, lastMonth, periodProblem } from './billing-report.model';
import { PartnerBilling } from './partner-billing';
import { disputeBody, fileProblem, invoiceBody, portalActions, portalNextStep } from './partner-portal.model';
import { PartnerStatement } from './partner-statement';
import { StatementDetail } from './statement-detail';
import { StatementDetail as Detail, StatementRow } from './statement.model';

const API = environment.apiBaseUrl;
const ok = (data: unknown) => ({ success: true, data });
const page = <T>(content: T[]) => ({ content, page: 0, size: 25, totalElements: content.length, totalPages: 1, first: true, last: true, hasNext: false });

const row = (over: Partial<StatementRow> = {}): StatementRow => ({
  id: 's1', statementNo: 'ST2611-0001', partnerId: 'p1', partnerName: 'Pune Express', period: '2026-11', status: 'SENT', lineCount: 1,
  taxable: 3000, forwardGst: 540, rcmGst: 0, invoiceValue: 3540, tdsAmount: 30, broughtForward: 0, net: 3510, dueDate: null,
  approvedAt: null, ...over
});
const detail = (over: Partial<StatementRow> = {}, more: Partial<Detail> = {}): Detail => ({
  statement: row(over), partnerGstin: '27ABCPE1234F1Z5', partnerPan: 'ABCPE1234F', partnerHasBank: true,
  gst: [{ type: 'FORWARD', rate: 18, taxable: 3000, gst: 540 }], tdsSection: '194C', tdsRate: 1, tdsBase: 3000, tdsWorking: null,
  collections: 0, broughtFromNo: null,
  lines: [{ id: 'l1', leg: 'LAST_MILE', role: 'VENDOR', source: 'DELIVERY', unitRef: 'AWB1', eventDate: '2026-11-05', laneLabel: 'Pune',
    basis: 'PER_KG', billedKg: 10, boxes: 1, cardVersion: 3, gstType: 'FORWARD', gstRate: 18, taxable: 3000 }],
  notes: [], disputes: [], invoice: null, payment: null, approvalId: null, linesTaxable: 3000, notesTaxable: 0, sharesTaxable: 0,
  collected: 0, shares: [], ...more
});
const file = (name: string, type: string, size = 1000) => new File([new Uint8Array(size)], name, { type });

describe('Partner portal model', () => {
  it('checks a file before it is sent', () => {
    expect(fileProblem(null)).toBeNull();
    expect(fileProblem(null, true)).toContain('Attach the invoice');
    expect(fileProblem(file('bill.pdf', 'application/pdf'))).toBeNull();
    expect(fileProblem(file('IMG_1.JPG', ''))).toBeNull();
    expect(fileProblem(file('bill.docx', 'application/msword'))).toContain('PDF, JPEG or PNG');
    expect(fileProblem(file('big.png', 'image/png', 5 * 1024 * 1024 + 1))).toContain('5 MB');
    expect(fileProblem(file('empty.png', 'image/png', 0))).toContain('empty');
  });

  it('builds the multipart bodies', () => {
    const d = disputeBody(' Weighed 8 kg ', 2400, file('scale.jpg', 'image/jpeg'));
    expect(d.get('reason')).toBe('Weighed 8 kg');
    expect(d.get('partnerAmount')).toBe('2400');
    expect((d.get('file') as File).name).toBe('scale.jpg');
    const bare = disputeBody('Not mine', null, null);
    expect(bare.has('partnerAmount')).toBe(false);
    expect(bare.has('file')).toBe(false);
    const i = invoiceBody({ invoiceNo: ' INV-7 ', invoiceDate: '2026-11-30', gstin: ' ', taxable: 3000, gst: 540 }, file('inv.pdf', 'application/pdf'));
    expect(i.get('invoiceNo')).toBe('INV-7');
    expect(i.has('gstin')).toBe(false);
    expect(i.get('taxable')).toBe('3000');
    expect(i.get('gst')).toBe('540');
  });

  it('offers the partner the next step', () => {
    expect(portalActions(row())).toEqual({ review: true, invoice: false, noInvoiceNeeded: false });
    expect(portalActions(row({ status: 'ACCEPTED' }))).toEqual({ review: false, invoice: true, noInvoiceNeeded: false });
    expect(portalActions(row({ status: 'INVOICE_RECEIVED' })).invoice).toBe(true);
    expect(portalActions(row({ status: 'ACCEPTED', forwardGst: 0 }))).toEqual({ review: false, invoice: false, noInvoiceNeeded: true });
    expect(portalActions(row({ status: 'APPROVED' }))).toEqual({ review: false, invoice: false, noInvoiceNeeded: false });
    expect(portalNextStep(row({ status: 'INVOICE_RECEIVED' }))).toContain('corrected invoice');
    expect(portalNextStep(row({ status: 'ACCEPTED', forwardGst: 0 }))).toContain('No GST invoice is needed');
  });
});

describe('PartnerBilling', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(PartnerBilling);
    f.detectChanges();
    return { f, http: TestBed.inject(HttpTestingController), text: () => f.nativeElement.textContent as string };
  }

  it('shows what waits for the partner, its statements and its own work', () => {
    const { f, http, text } = setup();
    http.expectOne(`${API}/partner-portal/me`).flush(ok({ partnerId: 'p1', name: 'Pune Express', roles: ['VENDOR'], toReview: 1, toInvoice: 0 }));
    http.expectOne((r) => r.url === `${API}/partner-portal/statements`).flush(ok(page([row()])));
    const lines = http.expectOne((r) => r.url === `${API}/partner-portal/cost-lines`);
    expect(lines.request.params.has('partnerId')).toBe(false);
    lines.flush(ok({ page: page([]), totals: [{ status: 'PRICED', lines: 4, taxable: 1200, gst: 216 }] }));
    f.detectChanges();
    expect(text()).toContain('Pune Express');
    expect(text()).toContain('To review1');
    expect(text()).toContain('ST2611-0001');
    expect(text()).toContain('Accept the statement, or dispute');
    expect(text()).toContain('we owe you');
    expect(text()).toContain('Priced: 4 line(s), ₹1,200.00');
  });

  it('tells a user whose branch is not a partner', () => {
    const { f, http, text } = setup();
    http.expectOne(`${API}/partner-portal/me`).flush({ message: 'Only a partner branch can open its billing.' }, { status: 403, statusText: 'Forbidden' });
    f.detectChanges();
    expect(text()).toContain('Only a partner branch can open its billing.');
  });
});

describe('PartnerStatement', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function setup(d: Detail) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's1' }) } } }] });
    const f = TestBed.createComponent(PartnerStatement);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/statements/s1`).flush(ok(d));
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http, text: () => f.nativeElement.textContent as string };
  }

  it('lets the partner accept a sent statement', () => {
    const { c, http, text } = setup(detail());
    expect(text()).toContain('We pay you');
    expect(text()).toContain('This is wrong');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    c['accept']();
    http.expectOne({ method: 'POST', url: `${API}/partner-portal/statements/s1/accept` }).flush(ok(detail({ status: 'ACCEPTED' })));
    expect(c['acts']().invoice).toBe(true);
  });

  it('disputes a line with a photo', () => {
    const { c, http } = setup(detail());
    c['startDispute'](detail().lines[0]);
    c['dispute']();
    http.expectNone(`${API}/partner-portal/statements/s1/lines/l1/dispute`);
    c['disReason'].set('Weighed 8 kg at delivery');
    c['disAmount'].set(2400);
    c['disFile'].set(file('scale.jpg', 'image/jpeg'));
    c['dispute']();
    const req = http.expectOne({ method: 'POST', url: `${API}/partner-portal/statements/s1/lines/l1/dispute` });
    expect(req.request.body instanceof FormData).toBe(true);
    expect((req.request.body as FormData).get('partnerAmount')).toBe('2400');
    req.flush(ok(detail({ lineCount: 0 }, { lines: [] })));
    expect(c['disputing']()).toBeNull();
  });

  it('needs the invoice copy before sending the invoice', () => {
    const { c, http, f, text } = setup(detail({ status: 'ACCEPTED' }));
    expect(text()).toContain('Attach the invoice as a PDF or a photo');
    expect(c['inv']()).toMatchObject({ gstin: '27ABCPE1234F1Z5', taxable: 3000, gst: 540 });
    c['setInv']({ invoiceNo: 'INV-7', invoiceDate: '2026-11-30' });
    c['sendInvoice']();
    http.expectNone(`${API}/partner-portal/statements/s1/invoice`);
    c['invFile'].set(file('inv.pdf', 'application/pdf'));
    c['sendInvoice']();
    const req = http.expectOne({ method: 'POST', url: `${API}/partner-portal/statements/s1/invoice` });
    expect((req.request.body as FormData).get('invoiceNo')).toBe('INV-7');
    req.flush(ok(detail({ status: 'MATCHED' }, { invoice: { invoiceNo: 'INV-7', invoiceDate: '2026-11-30', gstin: '27ABCPE1234F1Z5',
      taxable: 3000, gst: 540, matched: true, mismatch: [], file: true, byPartner: true } })));
    f.detectChanges();
    expect(text()).toContain('Matches');
    expect(text()).toContain('Open the copy');
  });

  it('says when no invoice is needed', () => {
    const { text } = setup(detail({ status: 'ACCEPTED', forwardGst: 0 }));
    expect(text()).toContain('No GST invoice is needed');
  });

  it('opens a dispute attachment through a short-lived link', () => {
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const { c, http, text } = setup(detail({}, { disputes: [{ id: 'd1', costLineId: 'l9', lineRef: 'AWB9', leg: 'LAST_MILE', lineAmount: 500,
      reason: 'Short weight', partnerAmount: 400, status: 'OPEN', outcome: null, resolution: null, noteNo: null, createdAt: '2026-12-01',
      statementId: 's1', statementNo: 'ST2611-0001', partnerName: null, evidence: true, byPartner: true }] }));
    expect(text()).toContain('We are looking at it');
    c['evidence'](c['d']().disputes[0]);
    http.expectOne(`${API}/line-disputes/d1/evidence`).flush(ok({ url: 'https://files.example/x.jpg?sig=1' }));
    expect(tab.location.href).toBe('https://files.example/x.jpg?sig=1');
    expect(tab.opener).toBeNull();
  });
});

describe('StatementDetail (admin) file links', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('marks what the partner sent and opens the invoice copy', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's1' }), queryParamMap: convertToParamMap({}) } } },
      { provide: PermissionService, useValue: { canAccess: () => true } }] });
    const f = TestBed.createComponent(StatementDetail);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/statements/s1`).flush(ok(detail({ status: 'MATCHED' }, { invoice: { invoiceNo: 'INV-7', invoiceDate: '2026-11-30',
      gstin: null, taxable: 3000, gst: 540, matched: true, mismatch: [], file: true, byPartner: true } })));
    f.detectChanges();
    const text = f.nativeElement.textContent as string;
    expect(text).toContain('sent by the partner');
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    (f.componentInstance as unknown as Record<string, () => void>)['invoiceCopy']();
    http.expectOne(`${API}/statements/s1/invoice-file`).flush({ message: 'No file' }, { status: 404, statusText: 'Not Found' });
    expect(tab.close).toHaveBeenCalled();
  });
});

describe('Billing report model', () => {
  it('works out periods and fixed-deal use', () => {
    expect(lastMonth('2026-12-12')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(lastMonth('2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(lastMonth('2028-03-01')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodProblem('2026-11-01', '2026-11-30')).toBeNull();
    expect(periodProblem('2026-12-01', '2026-11-30')).toContain('after');
    expect(periodProblem('2026-01-01', '2026-04-02')).toBeNull();
    expect(periodProblem('2026-01-01', '2026-04-03')).toContain('92');
    const fx = { lrs: 34, cap: 50, capUsedPct: 68 } as FixedUse;
    expect(capText(fx)).toBe('34 of 50 LRs (68%)');
    expect(capText({ ...fx, lrs: 1, cap: null })).toBe('1 LR (no cap)');
  });

});

describe('BillingReports', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('shows last month\'s margin and switches to the scorecard', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T10:00:00+05:30'));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(BillingReports);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const m = http.expectOne((r) => r.url === `${API}/vendor-billing/reports/margins`);
    expect(m.request.params.get('from')).toBe('2026-11-01');
    expect(m.request.params.get('to')).toBe('2026-11-30');
    m.flush(ok({ from: '2026-11-01', to: '2026-11-30', count: 1, withoutCost: 0, revenue: 1000, cost: 1200, margin: -200, marginPct: -20,
      shipments: [{ shipmentId: 'x1', shipmentNo: 'AWB1', bookingDate: '2026-11-03', customer: 'Acme', lane: 'Pune → Delhi', revenue: 1000,
        partnerCost: 900, shareCost: 0, fixedCost: 300, cost: 1200, margin: -200, marginPct: -20 }],
      byLane: [{ key: 'Pune → Delhi', shipments: 1, revenue: 1000, cost: 1200, margin: -200, marginPct: -20 }],
      byCustomer: [{ key: 'Acme', shipments: 1, revenue: 1000, cost: 1200, margin: -200, marginPct: -20 }] }));
    f.detectChanges();
    const text = () => f.nativeElement.textContent as string;
    expect(text()).toContain('Pune → Delhi');
    expect(text()).toContain('-20%');
    (f.componentInstance as unknown as Record<string, (k: string) => void>)['show']('scorecard');
    http.expectOne((r) => r.url === `${API}/vendor-billing/reports/scorecard`).flush(ok([{ partnerId: 'p1', partner: 'Pune Express', lines: 10,
      cost: 5000, delivered: 8, avgTatDays: 2.5, returned: 2, rtoPct: 20, linehaulLrs: 0, damaged: 1, disputes: 2, disputesUpheld: 1 }]));
    f.detectChanges();
    expect(text()).toContain('Pune Express');
    expect(text()).toContain('1 upheld');
    vi.useRealTimers();
  });
});

describe('My Billing menu', () => {
  const pdpMenu = (roles: string[], partner: boolean) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { roles: signal(roles), permissions: signal([]), isAuthenticated: signal(true) } },
        { provide: PartnerContextService, useValue: { isPartner: signal(partner) } }]
    });
    const nav = TestBed.inject(NavigationService).menu();
    return {
      pdp: (nav.find((n: NavNode) => n.id === 'pdp-management')?.children ?? []).map((c) => c.id),
      billing: (nav.find((n: NavNode) => n.id === 'vendor-billing')?.children ?? []).map((c) => c.id)
    };
  };

  it('shows My Billing only to a partner branch manager', () => {
    expect(pdpMenu(['BRANCH_MANAGER'], true).pdp).toContain('partner-billing');
    expect(pdpMenu(['BRANCH_MANAGER'], false).pdp).not.toContain('partner-billing');
    expect(pdpMenu(['COMPANY_ADMIN'], false).pdp).not.toContain('partner-billing');
  });

  it('shows Billing Reports to company admins', () => {
    // The menu item is hidden for now (commented out in navigation.config.ts); restore this line with it.
    // expect(pdpMenu(['COMPANY_ADMIN'], false).billing).toContain('billing-reports');
    expect(pdpMenu(['BRANCH_MANAGER'], false).billing).not.toContain('billing-reports');
  });
});
