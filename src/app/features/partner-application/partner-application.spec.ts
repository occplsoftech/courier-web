import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { PartnerApplicationService } from './partner-application.service';
import {
  FRANCHISE_LABELS, FRANCHISE_TYPES, OFFERED_TYPES, PartnerApplication, Place, customerPrefill, cutoff, splitName, userPrefill, needsReason, nextStatuses, pincodeOutcome, rowProblem, setupRow,
  statusTone
} from './partner-application.models';

const base = `${environment.apiBaseUrl}/partner-applications`;
const page = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0, first: true, last: true, hasNext: false };

describe('PartnerApplicationService', () => {
  let http: HttpTestingController;
  let service: PartnerApplicationService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(PartnerApplicationService);
  });
  afterEach(() => http.verify());

  it('lists newest first, sending only the filters that are set', () => {
    service.list({ status: 'NEW', franchiseType: null, q: '  4110 ', page: 2 }).subscribe();
    const r = http.expectOne((x) => x.url === base);
    expect(r.request.params.get('status')).toBe('NEW');
    expect(r.request.params.get('q')).toBe('4110');
    expect(r.request.params.get('page')).toBe('2');
    expect(r.request.params.get('sort')).toBe('createdAt,desc');
    expect(r.request.params.has('franchiseType')).toBe(false);
    r.flush({ success: true, data: page });
  });

  it('exports with the same filters as the list, as a blob', () => {
    service.export({ status: 'NEW', franchiseType: null, q: '  4110 ' }).subscribe();
    const r = http.expectOne((x) => x.url === `${base}/export`);
    expect(r.request.responseType).toBe('blob');
    expect(r.request.params.get('status')).toBe('NEW');
    expect(r.request.params.get('q')).toBe('4110');
    expect(r.request.params.has('franchiseType')).toBe(false);
    expect(r.request.params.has('page')).toBe(false);
    r.flush(new Blob(['x']));
  });

  it('changes the status with the note and adds notes', () => {
    service.changeStatus('a1', 'REJECTED', 'Area already covered').subscribe();
    const s = http.expectOne(`${base}/a1/status`);
    expect(s.request.method).toBe('PATCH');
    expect(s.request.body).toEqual({ status: 'REJECTED', note: 'Area already covered' });
    s.flush({ success: true, data: {} });
    service.addNote('a1', 'Called').subscribe();
    const n = http.expectOne(`${base}/a1/notes`);
    expect(n.request.method).toBe('POST');
    expect(n.request.body).toEqual({ note: 'Called' });
    n.flush({ success: true, data: {} });
  });

  it('reads the three approvals and sends a step decision', () => {
    service.approvals('a1').subscribe();
    http.expectOne(`${base}/a1/approvals`).flush({ success: true, data: [] });
    service.decide('a1', 'TECH', 'REJECTED', 'No GST').subscribe();
    const r = http.expectOne(`${base}/a1/approvals`);
    expect(r.request.method).toBe('POST');
    expect(r.request.body).toEqual({ step: 'TECH', decision: 'REJECTED', remarks: 'No GST' });
    r.flush({ success: true, data: [] });
  });

  it('filters by ownership and tier, saves details, and creates the branch', () => {
    service.list({ ownership: 'SELF', locationTier: 'TIER_1' }).subscribe();
    const l = http.expectOne((x) => x.url === base);
    expect(l.request.params.get('ownership')).toBe('SELF');
    expect(l.request.params.get('locationTier')).toBe('TIER_1');
    l.flush({ success: true, data: page });
    service.changeDetails('a1', 'SELF', 'TIER_2', 'DELIVERY').subscribe();
    const d = http.expectOne(`${base}/a1/details`);
    expect(d.request.method).toBe('PATCH');
    expect(d.request.body).toEqual({ ownership: 'SELF', locationTier: 'TIER_2', franchiseType: 'DELIVERY' });
    d.flush({ success: true, data: {} });
    service.places('a1', 'Baner').subscribe();
    const p = http.expectOne((x) => x.url === `${base}/a1/branch-setup/places`);
    expect(p.request.params.get('q')).toBe('Baner');
    p.flush({ success: true, data: { places: [], more: false } });
  });

  it('reads the summary, one application and its timeline', () => {
    service.summary('RIDER').subscribe();
    http.expectOne(`${base}/summary?kind=RIDER`).flush({ success: true, data: { NEW: 1 } });
    service.get('a1').subscribe();
    http.expectOne(`${base}/a1`).flush({ success: true, data: {} });
    service.history('a1').subscribe();
    http.expectOne(`${base}/a1/history`).flush({ success: true, data: [] });
  });
});

describe('partner application statuses', () => {
  it('never offers NEW or the current status, and nothing once approved', () => {
    expect(nextStatuses('NEW')).toEqual(['CONTACTED', 'SHORTLISTED', 'KYC_SUBMITTED', 'ON_HOLD', 'REJECTED']);
    expect(nextStatuses('KYC_SUBMITTED')).not.toContain('APPROVED');
    expect(nextStatuses('REJECTED')).not.toContain('NEW');
    expect(nextStatuses('REJECTED')).toContain('CONTACTED');
    expect(nextStatuses('APPROVED')).toEqual([]);
  });

  it('offers Approved for a delivery partner or business client, not for a franchise', () => {
    expect(nextStatuses('NEW', 'RIDER')).toContain('APPROVED');
    expect(nextStatuses('CONTACTED', 'BUSINESS_CLIENT')).toContain('APPROVED');
    expect(nextStatuses('APPROVED', 'RIDER')).toEqual([]);
  });

  it('asks for a reason only when holding or rejecting', () => {
    expect(needsReason('ON_HOLD')).toBe(true);
    expect(needsReason('REJECTED')).toBe(true);
    expect(needsReason('SHORTLISTED')).toBe(false);
    expect(statusTone('APPROVED')).toBe('ok');
  });
});

describe('partner application display helpers', () => {
  it('shows Premium cut-offs as 12-hour times', () => {
    expect(cutoff('09:05:00')).toBe('9:05 AM');
    expect(cutoff('15:30:00')).toBe('3:30 PM');
    expect(cutoff('00:15')).toBe('12:15 AM');
    expect(cutoff(null)).toBe('—');
  });

  it('labels all five franchise types', () => {
    expect(FRANCHISE_TYPES.length).toBe(5);
    expect(FRANCHISE_TYPES.every((t) => !!FRANCHISE_LABELS[t])).toBe(true);
  });
});

describe('approved application to user or customer', () => {
  it('splits a name of one, two or more words', () => {
    expect(splitName('Sunil')).toEqual({ firstName: 'Sunil', middleName: '', lastName: '' });
    expect(splitName(' Sunil  More ')).toEqual({ firstName: 'Sunil', middleName: '', lastName: 'More' });
    expect(splitName('Sunil Ramesh Rao More')).toEqual({ firstName: 'Sunil', middleName: 'Ramesh Rao', lastName: 'More' });
  });

  it('fills the create forms, splitting a long address over two lines', () => {
    const a = { ownerName: 'Sunil More', mobile: '9876543210', firmName: 'More Textiles', gstNumber: '27ABCDE1234F1Z5', referenceNo: 'BC-000002',
      officeAddress: 'x'.repeat(300), officePincode: '411005' } as PartnerApplication;
    expect(userPrefill(a)).toMatchObject({ firstName: 'Sunil', mobile: '9876543210', email: '', remarks: 'From application BC-000002' });
    const c = customerPrefill(a);
    expect(c).toMatchObject({ companyName: 'More Textiles', contactPerson: 'Sunil More', billingPincode: '411005' });
    expect([(c['billingAddressLine1'] as string).length, (c['billingAddressLine2'] as string).length]).toEqual([255, 45]);
  });
});

describe('approved application to branch', () => {
  const place = (holderBranchId: string | null): Place => ({
    pincode: '411001', area: 'Camp', taluka: 'Pune', district: 'Pune', state: 'Maharashtra', serviceable: true,
    holderBranchId, holderBranchName: holderBranchId ? 'Baner Branch' : null
  });

  it('offers three types', () => expect(OFFERED_TYPES).toEqual(['SUPER', 'BOOKING', 'DELIVERY']));

  it('a held PIN code stops only a delivery franchise, unless its own hub holds it', () => {
    expect(pincodeOutcome('DELIVERY', place(null), null).tone).toBe('ok');
    expect(pincodeOutcome('DELIVERY', place('b1'), null)).toEqual({ text: 'Already with Baner Branch', tone: 'bad' });
    expect(pincodeOutcome('DELIVERY', place('b1'), 'b1').tone).toBe('info');
    expect(pincodeOutcome('SUPER', place('b1'), null).tone).toBe('info');
    expect(pincodeOutcome('BOOKING', place('b1'), null).tone).toBe('info');
    expect(pincodeOutcome('BOOKING', null, null).tone).toBe('bad');
  });

  it('every chosen service needs two cut-offs in order', () => {
    expect(rowProblem(setupRow('411001', place(null)))).toContain('at least one service');
    const row = (firstCutoff: string, secondCutoff: string | null) => setupRow('411001', place(null), [{ service: 'PARCEL', firstCutoff, secondCutoff }]);
    expect(rowProblem(row('11:00:00', null))).toContain('both cut-off times');
    expect(rowProblem(row('17:00:00', '11:00:00'))).toContain('later than the 1st');
    expect(rowProblem(row('11:00:00', '17:00:00'))).toBeNull();
  });
});
