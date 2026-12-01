import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { CustomerService } from './customer.service';
import { CustomerEdit } from './customer-edit';

function setUp(error: { status: number; errorCode: string; message: string }) {
  const notify = { error: vi.fn(), success: vi.fn() };
  const service = {
    get: vi.fn(() => of({ id: 'c1', displayName: 'Acme', customerType: 'INDIVIDUAL', hasLogo: false })),
    update: vi.fn(() => throwError(() => new HttpErrorResponse({ status: error.status, error: { errorCode: error.errorCode, message: error.message } })))
  };
  TestBed.configureTestingModule({ providers: [
    { provide: CustomerService, useValue: service }, { provide: NotificationService, useValue: notify },
    { provide: BreadcrumbService, useValue: { set: vi.fn() } }, { provide: BusinessCustomerService, useValue: {} },
    { provide: Router, useValue: { navigate: vi.fn() } },
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'c1' } } } }] });
  const c = TestBed.runInInjectionContext(() => new CustomerEdit());
  c.ngOnInit();
  return { c, notify, service };
}

describe('CustomerEdit: a 409 says what actually happened', () => {
  it('a mobile already on another customer shows that, and keeps the form as typed', () => {
    const { c, notify, service } = setUp({ status: 409, errorCode: 'DUPLICATE_RESOURCE', message: "Customer with mobile '9999999999' already exists" });
    c.save({} as never);
    expect(notify.error).toHaveBeenCalledWith("Customer with mobile '9999999999' already exists");
    expect(service.get).toHaveBeenCalledTimes(1);   // not reloaded: what was typed stays
  });

  it('someone else saved it first: says so and reloads', () => {
    const { c, notify, service } = setUp({ status: 409, errorCode: 'CONCURRENT_MODIFICATION', message: 'modified' });
    c.save({} as never);
    expect(notify.error).toHaveBeenCalledWith('This customer changed since you opened it. Reloading the latest version.');
    expect(service.get).toHaveBeenCalledTimes(2);
  });
});
