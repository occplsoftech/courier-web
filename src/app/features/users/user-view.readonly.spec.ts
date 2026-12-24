import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { UserService } from './user.service';
import { UserView } from './user-view';

it('a created role that may read users opens one without asking for the role list it may not read (ISO50)', () => {
  const roles = vi.fn(() => throwError(() => new Error('403')));
  TestBed.configureTestingModule({ imports: [UserView], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'u1' } } } },
    { provide: AuthService, useValue: { roles: signal(['CRM']), permissions: signal(['USER_READ']), user: signal(null), hasAnyRole: () => false } },
    { provide: UserService, useValue: { get: () => of({ id: 'u1', displayName: 'Sandhya K', email: 's@x.test', status: 'ACTIVE', roles: [] }),
      roles, branches: () => of([]), hubs: () => of([]), managers: () => of([]) } }] });
  const f = TestBed.createComponent(UserView);
  f.detectChanges();
  expect((f.nativeElement as HTMLElement).textContent).toContain('Sandhya K');
  expect(roles).not.toHaveBeenCalled();
  // The ticket pages are refused to it, so the button is not there.
  expect((f.nativeElement as HTMLElement).textContent).not.toContain('Raise Ticket');
});
