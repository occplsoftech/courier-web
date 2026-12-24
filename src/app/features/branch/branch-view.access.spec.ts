import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { BranchService } from './branch.service';
import { BranchView } from './branch-view';

function render(role: string, permissions: string[], managersFail: boolean): string {
  TestBed.configureTestingModule({ imports: [BranchView], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'b1' } } } },
    { provide: AuthService, useValue: { roles: signal([role]), permissions: signal(permissions), user: signal(null), hasAnyRole: (r: string[]) => r.includes(role) } },
    { provide: BranchService, useValue: {
      get: () => of({ id: 'b1', branchName: 'Pune Camp', branchCode: 'PUN', status: 'ACTIVE', managerId: 'm1', commissionOnBasicFreight: 12 }),
      managers: () => managersFail ? throwError(() => new Error('403')) : of([{ id: 'm1', label: 'Asha' }]) } }] });
  const f = TestBed.createComponent(BranchView);
  f.detectChanges();
  return (f.nativeElement as HTMLElement).textContent!;
}

describe('Branch page for those who only read it', () => {
  it('opens without the Users right, and hides commission terms and Edit', () => {
    const t = render('CUSTOMER_SERVICE', ['BRANCH_READ'], true);
    expect(t).toContain('Pune Camp');
    expect(t).not.toContain('Commission');
    expect(t).not.toContain('Edit');
  });
  it('a Branch Manager is offered no Edit: that page is the company admin\'s', () => {
    const t = render('BRANCH_MANAGER', ['BRANCH_READ', 'BRANCH_UPDATE'], false);
    expect(t).not.toContain('Edit');
    expect(t).not.toContain('Commission on Basic Freight');
  });
  it('the company admin sees everything', () => {
    const t = render('COMPANY_ADMIN', ['BRANCH_READ', 'BRANCH_UPDATE'], false);
    expect(t).toContain('Commission on Basic Freight');
    expect(t).toContain('Edit');
  });
});
