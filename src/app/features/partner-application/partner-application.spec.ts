import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { PartnerApplicationService } from './partner-application.service';
import { FRANCHISE_LABELS, FRANCHISE_TYPES, cutoff, needsReason, nextStatuses, statusTone } from './partner-application.models';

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

  it('reads the summary, one application and its timeline', () => {
    service.summary().subscribe();
    http.expectOne(`${base}/summary`).flush({ success: true, data: { NEW: 1 } });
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
