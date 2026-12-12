import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { ApprovalInbox } from './approval-inbox';
import { ApprovalPolicies } from './approval-policies';
import { roleLabel } from './approval.model';

const API = environment.apiBaseUrl;
const request = (over: Record<string, unknown> = {}) => ({
  id: 'r1', subjectType: 'PARTNER_BANK', subjectId: 'p1', summary: 'Bank account for Pune Express: XXXXXXXX9012, IFSC SBIN0001234',
  makerId: 'u1', makerName: 'Asha', status: 'PENDING', currentStep: 1, stepRoles: ['ACCOUNTS', 'COMPANY_ADMIN'],
  raisedAt: '2026-12-11T05:00:00Z', closedAt: null, decisions: [], canDecide: true, cannotDecideReason: null, canCancel: false, ...over
});

function setup<T>(cmp: Type<T>) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const f = TestBed.createComponent(cmp);
  f.detectChanges();
  return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController) };
}

describe('Approvals inbox', () => {
  it('lists what waits for me, needs a comment to reject, and approves', () => {
    const { c, http, f } = setup(ApprovalInbox);
    http.expectOne((r) => r.url === `${API}/approvals` && r.params.get('mine') === 'true').flush({ success: true, data: [request()] });
    f.detectChanges();
    const text = f.nativeElement.textContent;
    expect(text).toContain('Step 1: Accounts');
    expect(text).toContain('Step 2: Company Admin');

    c['reject'](c['rows']()[0]);
    http.expectNone(`${API}/approvals/r1/reject`);
    c['comment']('r1', 'Wrong IFSC');
    c['reject'](c['rows']()[0]);
    const rej = http.expectOne(`${API}/approvals/r1/reject`);
    expect(rej.request.body).toEqual({ comment: 'Wrong IFSC' });
    rej.flush({ success: true, data: request({ status: 'REJECTED' }) });
    http.expectOne((r) => r.url === `${API}/approvals`).flush({ success: true, data: [request()] });

    c['approve'](c['rows']()[0]);
    http.expectOne(`${API}/approvals/r1/approve`).flush({ success: true, data: request({ currentStep: 2 }) });
    http.expectOne((r) => r.url === `${API}/approvals`).flush({ success: true, data: [] });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Nothing is waiting for you.');
  });

  it('shows why I cannot decide, and lets the maker withdraw', () => {
    const { c, http, f } = setup(ApprovalInbox);
    http.expectOne((r) => r.url === `${API}/approvals`).flush({ success: true, data: [] });
    c['show']('PENDING');
    const page = http.expectOne((r) => r.url === `${API}/approvals` && r.params.get('status') === 'PENDING');
    page.flush({ success: true, data: { content: [request({ canDecide: false, cannotDecideReason: 'You asked for this change, so someone else approves it.', canCancel: true })],
      page: 0, size: 50, totalElements: 1, totalPages: 1, first: true, last: true, hasNext: false } });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('someone else approves it');
    c['cancel'](c['rows']()[0]);
    http.expectOne(`${API}/approvals/r1/cancel`).flush({ success: true, data: request({ status: 'CANCELLED' }) });
    http.expectOne((r) => r.url === `${API}/approvals`).flush({ success: true, data: { content: [], page: 0, size: 50, totalElements: 0, totalPages: 0, first: true, last: true, hasNext: false } });
  });
});

describe('Approval settings', () => {
  it('adds a step with an unused role, refuses repeats, and saves', () => {
    const { c, http } = setup(ApprovalPolicies);
    http.expectOne(`${API}/roles/assignable`).flush({ success: true, data: [
      { roleCode: 'ACCOUNTS', roleName: 'Accounts' }, { roleCode: 'FINANCE_USER', roleName: 'Finance User' }] });
    http.expectOne(`${API}/approval-policies`).flush({ success: true, data: [
      { subjectType: 'PARTNER_BANK', stepRoles: ['COMPANY_ADMIN'], adminMayDecideAnyStep: true, configured: false }] });
    expect(c['roles']().map((r: { code: string }) => r.code)).toEqual(['COMPANY_ADMIN', 'ACCOUNTS', 'FINANCE_USER']);
    c['setStep']('PARTNER_BANK', 0, 'ACCOUNTS');
    c['addStep']('PARTNER_BANK');
    expect(c['drafts']()['PARTNER_BANK'].steps).toEqual(['ACCOUNTS', 'COMPANY_ADMIN']);
    c['setStep']('PARTNER_BANK', 1, 'ACCOUNTS');
    c['save'](c['policies']()[0]);
    http.expectNone(`${API}/approval-policies/PARTNER_BANK`);
    c['setStep']('PARTNER_BANK', 1, 'COMPANY_ADMIN');
    c['setAdminAny']('PARTNER_BANK', false);
    c['save'](c['policies']()[0]);
    const put = http.expectOne(`${API}/approval-policies/PARTNER_BANK`);
    expect(put.request.body).toEqual({ stepRoles: ['ACCOUNTS', 'COMPANY_ADMIN'], adminMayDecideAnyStep: false });
    put.flush({ success: true, data: { subjectType: 'PARTNER_BANK', stepRoles: ['ACCOUNTS', 'COMPANY_ADMIN'], adminMayDecideAnyStep: false, configured: true } });
    expect(c['policies']()[0].configured).toBe(true);
  });

  it('labels role codes', () => { expect(roleLabel('COMPANY_ADMIN')).toBe('Company Admin'); });
});
