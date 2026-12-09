import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { NavigationService } from './navigation.service';
import { NavNode } from './navigation.model';

/** Petty Cash (formerly User Performance, now under Finance) follows its API: every company staff user, whatever the role is called. */
describe('Petty Cash menu: any company staff user', () => {
  const reportsFor = (roles: string[], permissions: string[] = []) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { roles: signal(roles), permissions: signal(permissions), isAuthenticated: signal(true) } }]
    });
    const reports = TestBed.inject(NavigationService).menu().find((n: NavNode) => n.id === 'finance');
    return (reports?.children ?? []).map((c) => c.id);
  };

  it('shows to the standard Branch Manager role without any permission', () => {
    expect(reportsFor(['BRANCH_MANAGER'])).toContain('user-performance-report');
  });

  it("shows to a company's own custom role (e.g. a \"Branch Manager\" role with its own code) and a legacy OPERATOR", () => {
    expect(reportsFor(['BRANCH_MANAGER_PUNE'])).toContain('user-performance-report');
    expect(reportsFor(['OPERATOR'])).toContain('user-performance-report');
  });

  it('is not shown to platform admins or customers', () => {
    expect(reportsFor(['SUPER_ADMIN'])).not.toContain('user-performance-report');
    expect(reportsFor(['CUSTOMER'])).not.toContain('user-performance-report');
  });
});
