import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { environment } from '@env/environment';
import { DriverList } from './driver-list';

const ROW = { id: 'd1', displayName: 'Ramesh Patil', mobile: '9876500000', email: 'r@x.test', designation: 'Driver', branchId: 'b1', status: 'ACTIVE' };

function render(roles: string[], permissions: string[]) {
  TestBed.configureTestingModule({ imports: [DriverList], providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
    { provide: AuthService, useValue: { roles: signal(roles), permissions: signal(permissions), user: signal(null) } }] });
  const f = TestBed.createComponent(DriverList);
  f.detectChanges();
  TestBed.inject(HttpTestingController).expectOne((r) => r.url === `${environment.apiBaseUrl}/users/drivers`)
    .flush({ data: { content: [ROW], page: 0, size: 20, totalElements: 1, totalPages: 1 } });
  f.detectChanges();
  return { el: f.nativeElement as HTMLElement, open: vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true) };
}

describe('Drivers', () => {
  it('Customer Service reads the list only: no Add, and a row opens nothing', () => {
    const { el, open } = render(['CUSTOMER_SERVICE'], ['DRIVER_READ']);
    expect(el.textContent).toContain('Ramesh Patil');
    expect(el.textContent).toContain('9876500000');
    expect(el.textContent).not.toContain('Add Driver');
    el.querySelector<HTMLElement>('tbody tr')!.click();
    expect(open).not.toHaveBeenCalled();
  });

  it('a Branch Manager who staffs the branch adds a driver and opens one, on the Users screens', () => {
    const { el, open } = render(['BRANCH_MANAGER'], ['DRIVER_READ', 'USER_READ', 'USER_CREATE']);
    expect(el.textContent).toContain('Add Driver');
    el.querySelector<HTMLElement>('tbody tr')!.click();
    expect(open).toHaveBeenCalledWith(['/users', 'd1']);
  });
});
