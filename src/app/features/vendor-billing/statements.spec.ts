import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { PermissionService } from '@core/auth/permission.service';
import { OPEN_LABELS, subjectLink } from '../approvals/approval.model';
import { NoteList, noteProblem, resolveProblem } from './note-list';
import { StatementDetail } from './statement-detail';
import { StatementList } from './statement-list';
import {
  StatementDetail as Detail, StatementRow, actionsFor, byLeg, financialYear, lastMonth, paymentProblem, periodLabel
} from './statement.model';
import { BillingPartner } from './vendor-billing.model';

const API = environment.apiBaseUrl;

const row = (over: Partial<StatementRow> = {}): StatementRow => ({
  id: 's1', statementNo: 'ST2611-0001', partnerId: 'p1', partnerName: 'Pune Express', period: '2026-11', status: 'DRAFT', lineCount: 2,
  taxable: 5100, forwardGst: 918, rcmGst: 0, invoiceValue: 6018, tdsAmount: 51, broughtForward: 0, net: 5967, dueDate: null,
  approvedAt: null, ...over
});

const detail = (over: Partial<StatementRow> = {}, more: Partial<Detail> = {}): Detail => ({
  statement: row(over), partnerGstin: '27ABCPE1234F1Z5', partnerPan: 'ABCPE1234F', partnerHasBank: true,
  gst: [{ type: 'FORWARD', rate: 18, taxable: 5100, gst: 918 }], tdsSection: '194C', tdsRate: 1, tdsBase: 5100,
  tdsWorking: '194C at 1% for an individual on ₹5,100.00 = ₹51.00', collections: 0, broughtFromNo: null,
  lines: [
    { id: 'l1', leg: 'LAST_MILE', role: 'VENDOR', source: 'DELIVERY', unitRef: 'AWB1', eventDate: '2026-11-05', laneLabel: 'Pune', basis: 'PER_KG',
      billedKg: 10, boxes: 1, cardVersion: 3, gstType: 'FORWARD', gstRate: 18, taxable: 3000 },
    { id: 'l2', leg: 'FIRST_MILE', role: 'VENDOR', source: 'PICKUP', unitRef: 'AWB2', eventDate: '2026-11-06', laneLabel: null, basis: 'PER_KG',
      billedKg: 5, boxes: 1, cardVersion: 3, gstType: 'FORWARD', gstRate: 18, taxable: 2100 }
  ],
  notes: [], disputes: [], invoice: null, payment: null, approvalId: null, linesTaxable: 5100, notesTaxable: 0,
  sharesTaxable: 0, collected: 0, shares: [], ...more
});

const partner = (over: Partial<BillingPartner> = {}) => ({ id: 'p1', name: 'Pune Express', roles: ['VENDOR'], ...over }) as BillingPartner;
const ok = (data: unknown) => ({ success: true, data });
const emptyPage = { content: [], page: 0, size: 25, totalElements: 0, totalPages: 0, first: true, last: true, hasNext: false };

describe('Statement model', () => {
  it('names months and years', () => {
    expect(periodLabel('2026-11')).toBe('Nov 2026');
    expect(lastMonth('2026-12-11')).toBe('2026-11');
    expect(lastMonth('2027-01-03')).toBe('2026-12');
    expect(financialYear('2027-03-31')).toBe(2026);
    expect(financialYear('2026-04-01')).toBe(2026);
  });

  it('offers the next step for each state', () => {
    expect(actionsFor(row(), false)).toMatchObject({ send: true, dispute: true, withdraw: true, accept: false, submit: false });
    expect(actionsFor(row({ status: 'SENT' }), false)).toMatchObject({ accept: true, dispute: true, send: false });
    const accepted = actionsFor(row({ status: 'ACCEPTED' }), false);
    expect(accepted.invoice).toBe(true);
    expect(accepted.submit).toBe(false);
    expect(accepted.submitBlocked).toContain('GST invoice');
    expect(actionsFor(row({ status: 'ACCEPTED', forwardGst: 0 }), false)).toMatchObject({ invoice: false, submit: true, submitBlocked: null });
    expect(actionsFor(row({ status: 'MATCHED' }), true)).toMatchObject({ submit: true, invoice: true });
    expect(actionsFor(row({ status: 'APPROVED' }), true)).toMatchObject({ pay: true, receive: false });
    expect(actionsFor(row({ status: 'APPROVED', net: -20 }), true)).toMatchObject({ pay: false, receive: true });
    expect(actionsFor(row({ status: 'PAID' }), true)).toMatchObject({ pay: false, withdraw: false, dispute: false });
  });

  it('groups lines by leg in working order', () => {
    const g = byLeg(detail().lines);
    expect(g.map((x) => x.leg)).toEqual(['FIRST_MILE', 'LAST_MILE']);
    expect(g[1].taxable).toBe(3000);
  });

  it('checks a payment', () => {
    const p = { amount: 100, paidOn: '2026-12-10', mode: 'NEFT' as const, reference: 'UTR9', remarks: null };
    expect(paymentProblem(p, 100, '2026-12-11')).toBeNull();
    expect(paymentProblem({ ...p, amount: 99.99 }, 100, '2026-12-11')).toContain('₹100.00');
    expect(paymentProblem({ ...p, paidOn: '2026-12-12' }, 100, '2026-12-11')).toContain('future');
    expect(paymentProblem({ ...p, reference: ' ' }, 100, '2026-12-11')).toContain('UTR');
    expect(paymentProblem({ ...p, mode: 'CHEQUE', reference: null }, 100, '2026-12-11')).toContain('cheque');
    expect(paymentProblem({ ...p, mode: 'CASH', reference: null }, 100, '2026-12-11')).toBeNull();
  });

  it('checks notes and dispute settlements', () => {
    const n = { partnerId: 'p1', role: null, type: 'DEBIT' as const, amount: 50, reason: 'Late delivery', costLineId: null };
    expect(noteProblem(n, partner())).toBeNull();
    expect(noteProblem(n, partner({ roles: ['VENDOR', 'CO_LOADER'] }))).toContain('vendor or co-loader');
    expect(noteProblem({ ...n, amount: 1.005 }, partner())).toContain('paise');
    expect(noteProblem({ ...n, reason: ' ' }, partner())).toContain('reason');
    expect(noteProblem(n, undefined)).toContain('partner');
    expect(resolveProblem({ outcome: 'NOTE', resolution: 'Reweighed', noteType: 'DEBIT', noteAmount: null })).toContain('amount');
    expect(resolveProblem({ outcome: 'OURS_STANDS', resolution: 'Scale photo shown', noteType: null, noteAmount: null })).toBeNull();
  });

  it('links approvals to the statement or note', () => {
    expect(subjectLink({ subjectType: 'STATEMENT', subjectId: 's1' }, false)).toEqual(['/vendor-billing/statements', 's1']);
    expect(subjectLink({ subjectType: 'ADJUSTMENT_NOTE', subjectId: 'n1' }, false)).toEqual(['/vendor-billing/notes', 'n1']);
    expect(OPEN_LABELS.STATEMENT).toBe('Open the statement');
  });
});

describe('StatementList', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function setup() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(StatementList);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/billing-partners`).flush(ok([partner()]));
    payable(http, 3250, 2100);
    return { f, c: f.componentInstance as unknown as Record<string, any>, http };
  }
  /** The two cost-line reads behind the payable tiles: every leg, then line-haul alone. */
  function payable(http: HttpTestingController, vendorSide: number, coLoader: number) {
    const reqs = http.match((r) => r.url === `${API}/cost-lines`);
    expect(reqs.map((r) => r.request.params.get('leg'))).toEqual([null, 'LINEHAUL']);
    const total = (taxable: number) => ok({ page: emptyPage, totals: [{ status: 'PRICED', lines: 1, taxable, gst: 0 }, { status: 'UNPRICED', lines: 4, taxable: 0, gst: 0 }] });
    reqs[0].flush(total(vendorSide + coLoader));
    reqs[1].flush(total(coLoader));
    return reqs[0].request.params;
  }

  it('shows what the month owes on each side, and reads it again for another month or partner only', () => {
    const { f, c, http } = setup();
    http.expectOne((r) => r.url === `${API}/statements`).flush(ok(emptyPage));
    f.detectChanges();
    const text = () => (f.nativeElement as HTMLElement).querySelector('.pay')?.textContent ?? '';
    expect(text()).toContain('₹3,250.00');
    expect(text()).toContain('₹2,100.00');
    expect(text()).toContain('4');
    c['set']({ status: 'SENT' });
    http.expectOne((r) => r.url === `${API}/statements`).flush(ok(emptyPage));
    http.expectNone((r) => r.url === `${API}/cost-lines`);
    c['set']({ period: '2026-11', partnerId: 'p1' });
    http.expectOne((r) => r.url === `${API}/statements`).flush(ok(emptyPage));
    const p = payable(http, 10, 5);
    expect([p.get('from'), p.get('to'), p.get('partnerId')]).toEqual(['2026-11-01', '2026-11-30', 'p1']);
    f.detectChanges();
    expect(text()).toContain('Nov 2026 by Pune Express');
  });

  it('lists last month\'s statements with the net either way', () => {
    const { f, http } = setup();
    const req = http.expectOne((r) => r.url === `${API}/statements`);
    expect(req.request.params.get('period')).toMatch(/^\d{4}-\d{2}$/);
    req.flush(ok({ ...emptyPage, content: [row(), row({ id: 's2', statementNo: 'ST2611-0002', net: -450, status: 'APPROVED' })], totalElements: 2, totalPages: 1 }));
    f.detectChanges();
    const text = f.nativeElement.textContent as string;
    expect(text).toContain('ST2611-0001');
    expect(text).toContain('₹5,967.00');
    expect(text).toContain('Payable');
    expect(text).toContain('₹450.00');
    expect(text).toContain('Receivable');
  });

  it('drafts a month and reports what was left out', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url === `${API}/statements`).flush(ok(emptyPage));
    c['genPeriod'].set('2026-11');
    c['generate']();
    http.expectOne({ method: 'POST', url: `${API}/statements/generate?period=2026-11` })
      .flush(ok({ period: '2026-11', created: 3, existing: 1, unpriced: 2, statementIds: [] }));
    const again = http.expectOne((r) => r.url === `${API}/statements`);
    expect(again.request.params.get('period')).toBe('2026-11');
    again.flush(ok(emptyPage));
    payable(http, 0, 0);
  });

  it('builds the bank file from the chosen statements', () => {
    const { f, c, http } = setup();
    http.expectOne((r) => r.url === `${API}/statements`).flush(ok(emptyPage));
    c['go']('to-pay');
    http.expectOne(`${API}/statements/to-pay`).flush(ok([
      { statementId: 's1', statementNo: 'ST2611-0001', partnerName: 'Pune Express', period: '2026-11', net: 5967, dueDate: '2026-12-15',
        hasBank: true, accountHolder: 'Pune Express', accountMasked: 'XXXX4321', ifsc: 'HDFC0001234' },
      { statementId: 's2', statementNo: 'ST2611-0002', partnerName: 'Nashik Lines', period: '2026-11', net: 1000, dueDate: null,
        hasBank: false, accountHolder: null, accountMasked: null, ifsc: null }
    ]));
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('No approved bank account');
    c['pickAll'](true);
    expect([...c['picked']()]).toEqual(['s1']);
    expect(c['pickedTotal']()).toBe(5967);
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    c['bankFile']();
    const req = http.expectOne({ method: 'POST', url: `${API}/statements/bank-file` });
    expect(req.request.body).toEqual({ ids: ['s1'] });
    req.flush(new Blob(['x']));
    expect(create).toHaveBeenCalled();
  });
});

describe('StatementDetail', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function setup(d: Detail, admin = true) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's1' }), queryParamMap: convertToParamMap({}) } } },
      { provide: PermissionService, useValue: { canAccess: () => admin } }] });
    const f = TestBed.createComponent(StatementDetail);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/statements/s1`).flush(ok(d));
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http, text: () => f.nativeElement.textContent as string };
  }

  it('refreshes rates on a draft statement and shows the new totals', () => {
    const { c, http, text } = setup(detail());
    expect(text()).toContain('Refresh rates');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    c['refreshRates']();
    http.expectOne({ method: 'POST', url: `${API}/statements/s1/refresh-rates` }).flush(ok({
      result: { handovers: 2, changed: 1, locked: 0, unpriced: 0, newlyPriced: 0, before: 5100, after: 5300, statements: ['ST2611-0001'] },
      statement: detail({ taxable: 5300 }, { linesTaxable: 5300 })
    }));
    expect(c['d']().statement.taxable).toBe(5300);
  });

  it('offers no refresh once the partner has accepted', () => {
    const { text } = setup(detail({ status: 'ACCEPTED' }));
    expect(text()).not.toContain('Refresh rates');
  });

  it('shows the money and TDS working', () => {
    const { text } = setup(detail());
    expect(text()).toContain('GST 18% on ₹5,100.00');
    expect(text()).toContain('₹6,018.00');
    expect(text()).toContain('194C at 1% for an individual');
    expect(text()).toContain('₹5,967.00');
    expect(text()).toContain('Less TDS (194C at 1%)');
    expect(text()).toContain('First mile');
    expect(text()).toContain('Mark as sent');
  });

  it('shows the share of collections as earned and what was collected as information only', () => {
    const { text } = setup(detail({}, { sharesTaxable: 100, collected: 1200, linesTaxable: 5000, shares: [
      { costLineId: 'l1', shipmentRef: 'AWB1', component: 'TOPAY_FREIGHT', amount: 1000, sharePct: 0, shareAmount: 0, gstType: 'FORWARD', gstRate: 18 },
      { costLineId: 'l1', shipmentRef: 'AWB1', component: 'TOPAY_CHARGE', amount: 100, sharePct: 50, shareAmount: 50, gstType: 'FORWARD', gstRate: 18 },
      { costLineId: 'l1', shipmentRef: 'AWB1', component: 'DOCKET', amount: 100, sharePct: 50, shareAmount: 50, gstType: 'FORWARD', gstRate: 18 }
    ] }));
    expect(text()).toContain('Share of collections+₹100.00');
    expect(text()).toContain('Collected by the partner on this work: ₹1,200.00');
    expect(text()).toContain('not taken off this statement');
    expect(text()).toContain('To-pay charge');
    expect(text()).toContain('Docket');
    expect(text()).toContain('50%');
  });

  it('takes a disputed line off the statement', () => {
    const { c, http } = setup(detail({ status: 'SENT' }));
    c['startDispute'](detail().lines[0]);
    c['disReason'].set(' Weighed 8 kg ');
    c['disAmount'].set(2400);
    c['dispute']();
    const req = http.expectOne({ method: 'POST', url: `${API}/statements/s1/dispute` });
    expect(req.request.body).toEqual({ costLineId: 'l1', reason: 'Weighed 8 kg', partnerAmount: 2400 });
    req.flush(ok(detail({ status: 'SENT', lineCount: 1 }, { lines: [detail().lines[1]] })));
    expect(c['disputing']()).toBeNull();
  });

  it('records the invoice and lists what does not match', () => {
    const { c, http, f, text } = setup(detail({ status: 'ACCEPTED' }));
    expect(text()).toContain('record their GST invoice');
    c['setInv']({ invoiceNo: 'INV-7', invoiceDate: '2026-11-30', taxable: 5102, gst: 918 });
    c['recordInvoice']();
    const req = http.expectOne({ method: 'POST', url: `${API}/statements/s1/invoice` });
    expect(req.request.body.gstin).toBe('27ABCPE1234F1Z5');
    req.flush(ok(detail({ status: 'INVOICE_RECEIVED' }, { invoice: { invoiceNo: 'INV-7', invoiceDate: '2026-11-30', gstin: '27ABCPE1234F1Z5',
      taxable: 5102, gst: 918, matched: false, mismatch: ['Taxable value ₹5,102.00 differs from the statement\'s ₹5,100.00 by ₹2.00.'] } })));
    f.detectChanges();
    expect(text()).toContain('Does not match');
    expect(text()).toContain('differs from the statement');
  });

  it('pays the exact net', () => {
    const { c, http } = setup(detail({ status: 'APPROVED', dueDate: '2026-12-26' }));
    c['setPay']({ amount: 100 });
    c['recordPayment']();
    http.expectNone(`${API}/statements/s1/pay`);
    c['setPay']({ amount: 5967, reference: 'UTR123' });
    c['recordPayment']();
    const req = http.expectOne({ method: 'POST', url: `${API}/statements/s1/pay` });
    expect(req.request.body).toMatchObject({ amount: 5967, mode: 'NEFT', reference: 'UTR123' });
    req.flush(ok(detail({ status: 'PAID' }, { payment: { direction: 'PAID', amount: 5967, paidOn: '2026-12-11', mode: 'NEFT', reference: 'UTR123',
      bankLabel: 'HDFC XXXX4321', remarks: null } })));
  });

  it('is read-only for an approver who is not an admin', () => {
    const { text } = setup(detail({ status: 'PENDING_APPROVAL' }), false);
    expect(text()).toContain('Waiting for approval');
    expect(text()).not.toContain('Withdraw');
    expect(text()).not.toContain('Disputed');
  });
});

describe('NoteList', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  function setup(tab: string | null = null) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap(tab ? { tab } : {}) } } }] });
    const f = TestBed.createComponent(NoteList);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`${API}/billing-partners`).flush(ok([partner()]));
    http.expectOne((r) => r.url === `${API}/adjustment-notes`).flush(ok(emptyPage));
    return { f, c: f.componentInstance as unknown as Record<string, any>, http };
  }

  const dispute = { id: 'd1', costLineId: 'l1', lineRef: 'AWB1', leg: 'LAST_MILE', lineAmount: 3000, reason: 'Weighed 8 kg', partnerAmount: 2400,
    status: 'OPEN', outcome: null, resolution: null, noteNo: null, createdAt: '2026-12-02T10:00:00Z', statementId: 's1', statementNo: 'ST2611-0001',
    partnerName: 'Pune Express' };

  it('raises a note for the partner\'s only role', () => {
    const { c, http } = setup();
    http.expectOne((r) => r.url === `${API}/line-disputes`).flush(ok([]));
    c['setDraft']({ partnerId: 'p1', type: 'CREDIT', amount: 250, reason: ' Extra trip ' });
    c['raise']();
    const req = http.expectOne({ method: 'POST', url: `${API}/adjustment-notes` });
    expect(req.request.body).toEqual({ partnerId: 'p1', role: 'VENDOR', type: 'CREDIT', amount: 250, reason: 'Extra trip', costLineId: null });
    req.flush(ok({ noteNo: 'CN2612-0001' }));
    http.expectOne((r) => r.url === `${API}/adjustment-notes`).flush(ok(emptyPage));
  });

  it('settles a dispute with a note', () => {
    const { f, c, http } = setup('disputes');
    const list = http.expectOne((r) => r.url === `${API}/line-disputes`);
    expect(list.request.params.get('status')).toBe('OPEN');
    list.flush(ok([dispute]));
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Disputes (1)');
    c['startResolve'](dispute);
    c['setRes']({ outcome: 'NOTE', noteAmount: 600, resolution: 'Reweighed at the hub' });
    c['resolve']();
    const req = http.expectOne({ method: 'POST', url: `${API}/line-disputes/d1/resolve` });
    expect(req.request.body).toEqual({ outcome: 'NOTE', resolution: 'Reweighed at the hub', noteType: 'DEBIT', noteAmount: 600 });
    req.flush(ok([]));
    http.expectOne((r) => r.url === `${API}/line-disputes`).flush(ok([]));
    http.expectOne((r) => r.url === `${API}/adjustment-notes`).flush(ok(emptyPage));
  });
});
