import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { CashHandoverDialog } from './cash-handover-dialog';
import { MyPettyCash, cashShipments, weekStart } from './my-petty-cash';

const ME = 'me';
const row = { userId: ME, userName: 'Sandhya', openingOutstanding: 120, cashCollected: 1850, handedOver: 1500, expenses: 180,
  closingOutstanding: 290, awaitingApproval: 50 };

function render(branchId: string | null = 'b1') {
  const open = vi.fn(() => ({ afterClosed: () => of({ id: 'new' }) }));
  const dialogs = { confirm: vi.fn(() => of(true)), prompt: vi.fn(() => of('short by 100')), previewImage: vi.fn() };
  TestBed.configureTestingModule({
    imports: [MyPettyCash],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: MatDialog, useValue: { open } }, { provide: DialogService, useValue: dialogs },
      { provide: AuthService, useValue: { user: signal({ userId: ME, branchId }), displayName: signal('Sandhya'),
        hasAnyRole: () => false, roles: signal(['OPERATOR']) } }]
  });
  TestBed.overrideComponent(MyPettyCash, { set: { providers: [{ provide: MatDialog, useValue: { open } }] } });
  const f = TestBed.createComponent(MyPettyCash);
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement, http: TestBed.inject(HttpTestingController), open, dialogs };
}

function answer(http: HttpTestingController) {
  http.expectOne((r) => r.url.endsWith('/user-performance')).flush({ success: true, data: { rows: [{ userId: 'x' }, row] } });
  http.expectOne((r) => r.url.endsWith('/details') && r.params.get('metric') === 'COUNTER').flush({ success: true, data: [
    { day: '2026-12-09', at: '2026-12-09T06:50:00Z', reference: 'OCCPL0013-000412', type: 'CASH', detail: 'PAID', status: 'PAID', amount: 240 },
    { day: '2026-12-09', at: '2026-12-09T05:00:00Z', reference: 'OCCPL0013-000410', type: 'UPI', detail: 'PAID', status: 'PAID', amount: 500 }] });
  http.expectOne((r) => r.url.endsWith('/details') && r.params.get('metric') === 'DELIVERIES').flush({ success: true, data: [
    { day: '2026-12-08', at: '2026-12-08T09:00:00Z', reference: 'OCCPL0013-000300', type: 'COD', detail: 'COD', status: 'DELIVERED', amount: 380 }] });
  http.expectOne((r) => r.url.endsWith('/cash-handovers')).flush({ success: true, data: [
    { id: 'h1', userId: ME, toUserId: 's', toUserName: 'Sangita', kind: 'HANDOVER', mode: 'CASH', amount: 50, status: 'PENDING',
      submittedAt: '2026-12-09T10:40:00Z', handoverDate: '2026-12-09' },
    { id: 'h2', userId: ME, kind: 'HANDOVER', mode: 'BANK_DEPOSIT', amount: 1200, status: 'APPROVED', decidedByName: 'Priya',
      reference: 'UTR 552310', proofImageUrl: 'https://x/p.jpg', submittedAt: '2026-12-08T13:00:00Z', handoverDate: '2026-12-08' },
    { id: 'e1', userId: ME, kind: 'EXPENSE', category: 'REFRESHMENTS', categoryLabel: 'Tea & Refreshments', amount: 60, status: 'APPROVED',
      decisionRemarks: 'Auto-approved: Tea & Refreshments', submittedAt: '2026-12-09T09:15:00Z', handoverDate: '2026-12-09' },
    { id: 'e2', userId: ME, kind: 'EXPENSE', category: 'STATIONERY', categoryLabel: 'Stationery', amount: 45, status: 'REJECTED',
      decisionRemarks: 'attach the bill', submittedAt: '2026-12-08T10:10:00Z', handoverDate: '2026-12-08' }] });
}

describe('MyPettyCash', () => {
  it('shows the user\'s own figures and the three lists for this week', () => {
    const { f, el, http } = render();
    const report = http.expectOne((r) => r.url.endsWith('/user-performance'));
    expect(report.request.params.get('from')).toBe(weekStart(report.request.params.get('to')!));
    report.flush({ success: true, data: { rows: [row] } });
    http.match(() => true).forEach((r) => r.flush({ success: true, data: [] }));
    f.componentInstance.load();
    answer(http);
    f.detectChanges();

    const card = (k: string) => el.querySelector(`[data-card="${k}"]`)!.textContent!;
    expect(card('in-hand')).toContain('₹290');
    expect(card('in-hand')).toContain('₹240 free');
    expect(card('collected')).toContain('₹1,850');
    expect(card('handed')).toContain('₹50 waiting');
    expect(card('expenses')).toContain('₹45 rejected');

    const ships = el.querySelector('[data-section="shipments"]')!.textContent!;
    expect(ships).toContain('OCCPL0013-000412');
    expect(ships).toContain('OCCPL0013-000300');
    expect(ships).toContain('On delivery');
    expect(ships).not.toContain('OCCPL0013-000410'); // paid by UPI: not cash

    const hand = el.querySelector('[data-section="handovers"]')!.textContent!;
    expect(hand).toContain('Awaiting Sangita');
    expect(hand).toContain('Approved by Priya');
    expect(hand).not.toContain('Tea');
    // Own pending handover: decided by Sangita, so no buttons here.
    expect(el.querySelector('[data-approve]')).toBeNull();

    const exp = el.querySelector('[data-section="expenses"]')!.textContent!;
    expect(exp).toContain('Auto-approved');
    expect(exp).toContain('Rejected · attach the bill');
  });

  it('switching to Today reloads for today; the buttons open the dialog with the cash still free', () => {
    const { f, el, http, open } = render();
    http.match(() => true).forEach((r) => r.flush({ success: true, data: r.request.url.endsWith('/user-performance') ? { rows: [row] } : [] }));
    f.detectChanges();
    (el.querySelector('[data-period="today"]') as HTMLButtonElement).click();
    const req = http.expectOne((r) => r.url.endsWith('/user-performance'));
    expect(req.request.params.get('from')).toBe(req.request.params.get('to'));
    req.flush({ success: true, data: { rows: [row] } });
    http.match(() => true).forEach((r) => r.flush({ success: true, data: [] }));
    f.detectChanges();

    (el.querySelector('[data-expense] button') as HTMLElement).click();
    expect(open).toHaveBeenCalledWith(CashHandoverDialog, expect.objectContaining({
      data: expect.objectContaining({ outstanding: 240, kind: 'EXPENSE' }) }));
  });

  it('cash handed to me and still pending shows Approve / Reject, which decide it and reload', () => {
    const { f, el, http, dialogs } = render();
    const incoming = { id: 'in1', userId: 'ravi', userName: 'Ravi', toUserId: ME, kind: 'HANDOVER', mode: 'CASH', amount: 700,
      status: 'PENDING', submittedAt: '2026-12-09T11:00:00Z', handoverDate: '2026-12-09' };
    const flushAll = (handovers: unknown[]) => http.match(() => true).forEach((r) => r.flush({ success: true,
      data: r.request.url.endsWith('/user-performance') ? { rows: [row] } : r.request.url.endsWith('/cash-handovers') ? handovers : [] }));
    flushAll([incoming, { ...incoming, id: 'in2', status: 'APPROVED' }]);
    f.detectChanges();

    const hand = el.querySelector('[data-section="handovers"]')!;
    expect(hand.textContent).toContain('Waiting for you');
    expect(hand.querySelectorAll('[data-approve]').length).toBe(1);
    expect(hand.querySelectorAll('[data-reject]').length).toBe(1);

    (hand.querySelector('[data-approve]') as HTMLButtonElement).click();
    expect(dialogs.confirm).toHaveBeenCalled();
    const approve = http.expectOne((r) => r.url.endsWith('/cash-handovers/in1/approve'));
    expect(approve.request.method).toBe('POST');
    approve.flush({ success: true, data: { ...incoming, status: 'APPROVED' } });
    flushAll([{ ...incoming, status: 'APPROVED' }]);
    f.detectChanges();
    expect(el.querySelector('[data-approve]')).toBeNull();

    f.componentInstance.load();
    flushAll([incoming]);
    f.detectChanges();
    (el.querySelector('[data-reject]') as HTMLButtonElement).click();
    expect(dialogs.prompt).toHaveBeenCalled();
    const reject = http.expectOne((r) => r.url.endsWith('/cash-handovers/in1/reject'));
    expect(reject.request.body).toEqual({ reason: 'short by 100' });
    reject.flush({ success: true, data: { ...incoming, status: 'REJECTED' } });
    flushAll([]);
  });

  it('a debit by an admin shows as a minus with the reason, never as cash received or handed over', () => {
    const { f, el, http } = render();
    const debit = { id: 'd1', userId: 'admin', userName: 'Meera', toUserId: ME, kind: 'CASH_TAKEN', mode: 'CASH', amount: 300,
      status: 'APPROVED', remarks: 'handed to you by mistake', submittedAt: '2026-12-09T12:00:00Z', handoverDate: '2026-12-09' };
    http.match(() => true).forEach((r) => r.flush({ success: true,
      data: r.request.url.endsWith('/user-performance') ? { rows: [{ ...row, cashTaken: 300 }] }
        : r.request.url.endsWith('/cash-handovers') ? [debit] : [] }));
    f.detectChanges();

    const tr = el.querySelector('[data-debit]')!;
    expect(tr.textContent).toContain('Debited by');
    expect(tr.textContent).toContain('Meera');
    expect(tr.textContent).toContain('handed to you by mistake');
    expect(tr.textContent).toContain('−₹300');
    expect(tr.textContent).not.toContain('+');
    expect(el.querySelector('[data-section="handovers"]')!.textContent).toContain('Approved ₹0');
    expect(el.querySelector('[data-sum]')!.textContent).toContain('debited by admin ₹300');
  });

  it('a user with no branch is told so and nothing is asked', () => {
    const { el, http } = render(null);
    expect(el.textContent).toContain('placed at a branch');
    http.expectNone(() => true);
  });

  it('cashShipments keeps cash at booking and cash on delivery, newest first', () => {
    const list = cashShipments(
      [{ day: '2026-12-08', at: '2026-12-08T05:00:00Z', reference: 'A', type: 'CASH', detail: 'PAID', status: 'CANCELLED', amount: 10 }],
      [{ day: '2026-12-09', at: '2026-12-09T05:00:00Z', reference: 'B', type: 'COD', detail: '', status: 'PENDING', amount: 99 },
       { day: '2026-12-09', at: '2026-12-09T06:00:00Z', reference: 'C', type: 'COD', detail: '', status: 'DELIVERED', amount: 20 }]);
    expect(list.map((s) => [s.shipmentNumber, s.status])).toEqual([['C', 'COLLECTED'], ['A', 'CANCELLED']]);
    expect(weekStart('2026-12-09')).toBe('2026-12-07');
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
  });
});
