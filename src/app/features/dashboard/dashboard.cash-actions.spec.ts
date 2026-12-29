import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { Dashboard } from './dashboard';
import { DashboardService } from './dashboard.service';
import { AuthService } from '@core/auth/auth.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { CashHandoverDialog } from '@features/reports/cash-handover-dialog';
import { emptyStatistics } from './models/dashboard.model';

function render(roles: string[], branchId: string | null) {
  const summary = { statistics: { ...emptyStatistics(), myOutstanding: 240, myAwaitingApproval: 50 } };
  const load = vi.fn(() => of(summary));
  const open = vi.fn(() => ({ afterClosed: () => of({ id: 'h1' }) }));
  TestBed.configureTestingModule({
    imports: [Dashboard],
    providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: DashboardService, useValue: { load } },
      { provide: MasterDataService, useValue: { branchDirectory: () => of([]) } },
      { provide: MatDialog, useValue: { open } },
      { provide: AuthService, useValue: {
        roles: signal(roles), permissions: signal([]), user: signal({ userId: 'me', branchId, hubId: null }), displayName: signal('Sandhya'), companyName: signal('OCCPL Logistics Pvt Ltd'),
        hasAnyRole: () => false, hasRole: () => false } }
    ]
  });
  TestBed.overrideComponent(Dashboard, { set: { providers: [{ provide: MatDialog, useValue: { open } }] } });
  const f = TestBed.createComponent(Dashboard);
  f.detectChanges();
  return { el: f.nativeElement as HTMLElement, open, load };
}

describe('Dashboard: cash handover and expense buttons', () => {
  it('a branch user gets both buttons; they open the Petty Cash dialog with the cash still held', () => {
    const { el, open, load } = render(['BRANCH_OPERATOR'], 'b1');
    const handover = el.querySelector('[data-handover] button') as HTMLElement;
    expect(handover).toBeTruthy();
    expect(el.querySelector('[data-expense]')).toBeTruthy();

    handover.click();
    expect(open).toHaveBeenCalledWith(CashHandoverDialog, expect.objectContaining({
      data: expect.objectContaining({ branchId: 'b1', outstanding: 190, kind: 'HANDOVER' }) }));
    expect(load).toHaveBeenCalledTimes(2); // reloaded after the handover was sent

    (el.querySelector('[data-expense] button') as HTMLElement).click();
    expect(open).toHaveBeenLastCalledWith(CashHandoverDialog, expect.objectContaining({
      data: expect.objectContaining({ kind: 'EXPENSE' }) }));
  });

  it('a company admin dashboard has no cash buttons', () => {
    const { el } = render(['COMPANY_ADMIN'], null);
    expect(el.querySelector('[data-cash-actions]')).toBeNull();
  });
});
