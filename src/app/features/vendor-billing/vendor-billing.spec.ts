import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { environment } from '@env/environment';
import { PartnerList } from './partner-list';
import { PartnerForm, blankPartner, kindOf, previewTdsRate } from './partner-form';
import { PartnerImport } from './partner-import';
import { gstLabel, rolesLabel } from './vendor-billing.model';

const API = environment.apiBaseUrl;
const partner = (over: Record<string, unknown> = {}) => ({
  id: 'p1', name: 'Pune Express', status: 'ACTIVE', roles: ['VENDOR'], vendorBranchId: 'b1', vendorBranchCode: 'PDP1',
  vendorBranchName: 'Pune Express', coLoaderId: null, coLoaderName: null, contactPerson: null, mobile: '9876543210', email: null,
  city: 'Pune', pickupFromOffice: false, creditDays: 30, notes: null, gstin: null, vendorGstType: 'NONE', vendorGstRate: null,
  coLoaderGstType: 'NONE', coLoaderGstRate: null, pan: null, constitution: null, tdsSection: '194C', tdsRate: null,
  effectiveTdsRate: 20, tdsSingleThreshold: 30000, tdsAnnualThreshold: 100000, tdsExempt: false, tdsExemptReason: null,
  carryNegativeBalance: true, bankReviewRequired: false, activeBank: null, pendingBank: null, ...over
});
const options = {
  vendorBranches: [
    { id: 'b1', code: 'PDP1', name: 'Pune Express', active: true, partnerId: 'p1', partnerName: 'Pune Express' },
    { id: 'b2', code: 'PDP2', name: 'Nashik Movers', active: true, partnerId: null, partnerName: null }],
  coLoaders: [{ id: 'c1', code: null, name: 'Blue Dart', active: true, partnerId: null, partnerName: null }]
};

function setup<T>(cmp: Type<T>, id: string | null = null) {
  const params = new BehaviorSubject(convertToParamMap(id ? { id } : {}));
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: params.value }, paramMap: params } }]
  });
  const f = TestBed.createComponent(cmp);
  f.detectChanges();
  return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController),
    /** The address changes while the page stays open, as Angular does between /new and /:id. */
    goTo: (to: string) => { params.next(convertToParamMap({ id: to })); f.detectChanges(); } };
}

describe('Vendor billing labels and TDS preview', () => {
  it('names roles and GST', () => {
    expect(rolesLabel(['VENDOR', 'CO_LOADER'])).toBe('Vendor + Co-loader');
    expect(rolesLabel(['CO_LOADER'])).toBe('Co-loader');
    expect(gstLabel('NONE', 18)).toBe('No GST');
    expect(gstLabel('RCM', 5)).toBe('RCM 5%');
    expect(gstLabel('FORWARD', 18)).toBe('GST 18%');
  });

  it('previews the TDS rate as the backend works it out', () => {
    const r = blankPartner();
    expect(previewTdsRate(r)).toBe(20);
    r.pan = 'ABCDE1234F';
    expect(previewTdsRate(r)).toBe(2);
    r.constitution = 'HUF';
    expect(previewTdsRate(r)).toBe(1);
    r.tdsRate = 0.75;
    expect(previewTdsRate(r)).toBe(0.75);
    r.tdsExempt = true;
    expect(previewTdsRate(r)).toBe(0);
  });
});

describe('Billing Partners list', () => {
  it('filters by text, role and status, and deactivates', () => {
    const { c, http, f } = setup(PartnerList);
    http.expectOne(`${API}/billing-partners`).flush({ success: true, data: [
      partner(), partner({ id: 'p2', name: 'Blue Dart', roles: ['CO_LOADER'], vendorBranchId: null, vendorBranchCode: null, coLoaderName: 'Blue Dart', mobile: null }),
      partner({ id: 'p3', name: 'Old Vendor', status: 'INACTIVE' }),
      partner({ id: 'p4', name: 'Trackon', pendingBank: { id: 'k', accountHolder: 'T', accountNumber: 'XXXX1234', ifsc: 'SBIN0001234', bankName: null, status: 'PENDING' } })] });
    f.detectChanges();
    expect(c['shown']().map((p: { id: string }) => p.id)).toEqual(['p1', 'p2', 'p4']);
    expect(c['reviewCount']()).toBe(1);
    c['role'].set('CO_LOADER');
    expect(c['shown']().map((p: { id: string }) => p.id)).toEqual(['p2']);
    c['role'].set('ALL'); c['showInactive'].set(true); c['q'].set('pdp1');
    expect(c['shown']().map((p: { id: string }) => p.id)).toEqual(['p1', 'p3', 'p4']);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Awaiting approval');

    c['toggle'](c['rows']()[0]);
    http.expectOne(`${API}/billing-partners/p1/deactivate`).flush({ success: true, data: partner({ status: 'INACTIVE' }) });
    expect(c['rows']()[0].status).toBe('INACTIVE');
  });
});

describe('Partner Master columns', () => {
  it('shows ID, city, contact and the services of the rate card in use', () => {
    const { http, f } = setup(PartnerList);
    http.expectOne(`${API}/billing-partners`).flush({ success: true, data: [partner({ contactPerson: 'Asha' }), partner({ id: 'p2', name: 'Nashik', vendorBranchCode: null })] });
    http.expectOne(`${API}/rate-cards`).flush({ success: true, data: [
      { id: 'c1', partnerId: 'p1', partnerRole: 'VENDOR', status: 'APPROVED', validFrom: '2026-01-01', validTo: null, legs: ['LAST_MILE', 'RTO'] },
      { id: 'c2', partnerId: 'p2', partnerRole: 'VENDOR', status: 'DRAFT', validFrom: '2026-01-01', validTo: null, legs: ['LAST_MILE'] }] });
    f.detectChanges();
    const rows = Array.from((f.nativeElement as HTMLElement).querySelectorAll('tbody tr')).map((r) => r.textContent ?? '');
    for (const t of ['PDP1', 'Pune', 'Asha', '9876543210', 'Last mile', 'RTO', '30 days']) expect(rows[0]).toContain(t);
    expect(rows[1]).toContain('No rate card in use');
  });
});

describe('Partner Master users', () => {
  it('names the users changed to a vendor or co-loader, finds them by name, and keeps their switched-off firm visible', () => {
    const { c, http, f } = setup(PartnerList);
    http.expectOne(`${API}/billing-partners`).flush({ success: true, data: [
      partner(), partner({ id: 'p2', name: 'On Time Express', status: 'INACTIVE', roles: ['CO_LOADER'], vendorBranchId: null, vendorBranchCode: null, coLoaderId: 'c9', coLoaderName: 'On Time Express' })] });
    f.detectChanges();
    expect(c['shown']().length).toBe(1);
    http.expectOne(`${API}/partner-users`).flush({ success: true, data: [
      { userId: 'u1', userName: 'Mohan - On Time Express', role: 'CO_LOADER', coLoaderId: 'c9', vendorBranchId: null, partnerName: 'On Time Express', from: '2026-12-01' },
      { userId: 'u2', userName: 'Ravi', role: 'VENDOR', coLoaderId: null, vendorBranchId: 'b1', partnerName: 'Pune Express', from: '2026-12-01' }] });
    f.detectChanges();
    const links = Array.from((f.nativeElement as HTMLElement).querySelectorAll('a.user'));
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Ravi', '/users/u2'], ['Mohan - On Time Express', '/users/u1']]);
    c['q'].set('mohan');
    expect(c['shown']().map((p: { id: string }) => p.id)).toEqual(['p2']);
  });
});

describe('Billing Partner form', () => {
  it('adds a partner: name from the picked branch, linked options locked, then opens it for the bank account', () => {
    const { c, http } = setup(PartnerForm);
    http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: options });
    expect(c['takenByOther'](options.vendorBranches[0])).toBe(true);
    expect(c['optionLabel'](options.vendorBranches[0])).toBe('Pune Express (PDP1) · linked to Pune Express');
    c['save']();
    http.expectNone(`${API}/billing-partners`);
    expect(c['problem']()).toBe('Choose the partner type: vendor, co-loader, or both.');
    c['setKind']('VENDOR');
    expect(c['problem']()).toBe('Choose the vendor (PDP branch).');
    c['set']('vendorBranchId', 'b2');
    expect(c['f']().name).toBe('Nashik Movers');
    c['set']('vendorGstType', 'FORWARD'); c['set']('gstin', '27abcde1234f1z5');
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c['save']();
    const req = http.expectOne((r) => r.method === 'POST' && r.url === `${API}/billing-partners`);
    expect(req.request.body).toMatchObject({ name: 'Nashik Movers', vendorBranchId: 'b2', vendorGstType: 'FORWARD', gstin: '27ABCDE1234F1Z5', coLoaderGstType: 'NONE', creditDays: 30 });
    req.flush({ success: true, data: partner({ id: 'p9' }) });
    expect(nav).toHaveBeenCalledWith(['/vendor-billing/partners', 'p9']);
  });

  it('after adding, the same page becomes the saved partner with its bank section; going back to New starts blank', () => {
    const { c, http, f, goTo } = setup(PartnerForm, 'new');
    const el = f.nativeElement as HTMLElement;
    const links = () => http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: options });
    links();
    expect(el.textContent).not.toContain('Bank account');
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation((to) => { goTo(to[1]); return Promise.resolve(true); });
    c['setKind']('VENDOR'); c['set']('vendorBranchId', 'b2');
    c['save']();
    http.expectOne((r) => r.method === 'POST' && r.url === `${API}/billing-partners`).flush({ success: true, data: partner({ id: 'p9', name: 'Nashik Movers' }) });
    links();
    http.expectOne(`${API}/billing-partners/p9`).flush({ success: true, data: partner({ id: 'p9', name: 'Nashik Movers' }) });
    f.detectChanges();
    expect(el.querySelector('h1')?.textContent).toBe('Edit partner');
    expect(el.textContent).toContain('Bank account');
    c['save']();
    http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/billing-partners/p9`).flush({ success: true, data: partner({ id: 'p9' }) });

    goTo('new');
    expect(el.querySelector('h1')?.textContent).toBe('Add partner');
    expect(c['f']()).toEqual(blankPartner());
    expect(c['kind']()).toBeNull();
    expect(el.textContent).not.toContain('Bank account');
  });

  it('edits a partner and sends a bank account for approval', () => {
    const { c, http, f } = setup(PartnerForm, 'p1');
    http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: options });
    http.expectOne(`${API}/billing-partners/p1`).flush({ success: true, data: partner({
      activeBank: { id: 'a', accountHolder: 'Pune Express', accountNumber: 'XXXXXXXX9012', ifsc: 'SBIN0001234', bankName: 'SBI', status: 'ACTIVE' } }) });
    f.detectChanges();
    expect(c['takenByOther'](options.vendorBranches[0])).toBe(false);
    expect(f.nativeElement.textContent).toContain('XXXXXXXX9012');

    c['bankNumber'].set('12AB'); c['bankIfsc'].set('SBIN0001234');
    c['proposeBank']();
    http.expectNone(`${API}/billing-partners/p1/bank`);
    c['bankNumber'].set('1234 5678 9013'); c['bankIfsc'].set('hdfc0000123');
    c['proposeBank']();
    const bank = http.expectOne(`${API}/billing-partners/p1/bank`);
    expect(bank.request.body).toEqual({ accountHolder: 'Pune Express', accountNumber: '123456789013', ifsc: 'HDFC0000123', bankName: null });
    bank.flush({ success: true, data: { approvalRequestId: 'r1' } });
    http.expectOne(`${API}/billing-partners/p1`).flush({ success: true, data: partner({
      pendingBank: { id: 'n', accountHolder: 'Pune Express', accountNumber: 'XXXXXXXX9013', ifsc: 'HDFC0000123', bankName: null, status: 'PENDING' } }) });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Waiting for approval');

    c['set']('creditDays', 15);
    c['save']();
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/billing-partners/p1`);
    expect(put.request.body.creditDays).toBe(15);
    put.flush({ success: true, data: partner({ creditDays: 15 }) });
    expect(c['saved']().creditDays).toBe(15);
  });

  it('keeps showing a saved link that is no longer in the choices', () => {
    const { c, http } = setup(PartnerForm, 'p2');
    http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: options });
    http.expectOne(`${API}/billing-partners/p2`).flush({ success: true, data: partner({ id: 'p2', coLoaderId: 'gone', coLoaderName: 'Old CL', roles: ['VENDOR', 'CO_LOADER'] }) });
    expect(c['missing']('coLoader')).toEqual({ id: 'gone', name: 'Old CL · no longer available' });
    expect(c['missing']('vendor')).toBeNull();
  });

  it('shows only the links the partner type needs, explains open delivery, and drops a link the type does not use', () => {
    const { c, http, f } = setup(PartnerForm);
    http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: options });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[aria-label="Vendor branch"]')).toBeNull();
    expect(el.querySelector('[aria-label="Co-loader"]')).toBeNull();

    c['setKind']('CO_LOADER'); f.detectChanges();
    expect(el.querySelector('[aria-label="Vendor branch"]')).toBeNull();
    expect(el.querySelector('[aria-label="Co-loader"]')).not.toBeNull();
    expect(el.textContent).toContain('Open delivery');

    c['setKind']('BOTH'); c['set']('vendorBranchId', 'b2'); c['set']('coLoaderId', 'c1'); f.detectChanges();
    expect(el.querySelector('[aria-label="Vendor branch"]')).not.toBeNull();
    expect(el.textContent).not.toContain('Open delivery');
    expect(c['problem']()).toBeNull();

    c['setKind']('CO_LOADER');
    expect(c['f']().vendorBranchId).toBeNull();
    expect(c['f']().coLoaderId).toBe('c1');
  });

  it('says why no PDP branch can be picked when every one is linked to another partner', () => {
    const { c, http, f } = setup(PartnerForm);
    const allTaken = { ...options, vendorBranches: options.vendorBranches.map((b) => ({ ...b, partnerId: 'other', partnerName: 'Self Drop' })) };
    http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: allTaken });
    c['setKind']('BOTH'); c['set']('coLoaderId', 'c1'); f.detectChanges();
    expect(c['noFreeVendor']()).toBe(true);
    expect(c['problem']()).toContain('choose Co-loader instead');
    expect(f.nativeElement.textContent).toContain('Every PDP branch is already linked');
    c['setKind']('CO_LOADER');
    expect(c['problem']()).toBeNull();
  });

  it('reads the type of a saved partner from its links', () => {
    expect(kindOf('b1', 'c1')).toBe('BOTH');
    expect(kindOf('b1', null)).toBe('VENDOR');
    expect(kindOf(null, 'c1')).toBe('CO_LOADER');
    expect(kindOf(null, undefined)).toBeNull();
  });

  it('asks for a reason when TDS is exempt', () => {
    const { c, http } = setup(PartnerForm);
    http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: options });
    c['setKind']('CO_LOADER'); c['set']('name', 'X'); c['set']('coLoaderId', 'c1'); c['set']('tdsExempt', true);
    expect(c['problem']()).toBe('Say why no TDS is deducted.');
    c['set']('tdsExemptReason', 'Transporter declaration');
    expect(c['problem']()).toBeNull();
  });
});

describe('Import Partners', () => {
  it('checks the file, then imports', () => {
    const { c, http, f } = setup(PartnerImport);
    const files = { 0: new File(['x'], 'partners.xlsx'), length: 1, item: () => null } as unknown as FileList;
    c['choose'](files);
    const report = { applied: false, rows: 2, create: 1, update: 0, errors: 1, lines: [
      { row: 2, name: 'Pune Express', role: 'Vendor', action: 'CREATE', createsCoLoader: false, problems: [] },
      { row: 3, name: 'Ghost', role: 'Vendor', action: 'ERROR', createsCoLoader: false, problems: ['No Pickup-Delivery Partner branch has code NOPE.'] }] };
    http.expectOne(`${API}/billing-partners/import/preview`).flush({ success: true, data: report });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('No Pickup-Delivery Partner branch has code NOPE.');
    c['apply']();
    http.expectOne(`${API}/billing-partners/import`).flush({ success: true, data: { ...report, applied: true } });
    f.detectChanges();
    expect(c['done']().applied).toBe(true);
    expect(f.nativeElement.textContent).toContain('1 added');
  });
});
