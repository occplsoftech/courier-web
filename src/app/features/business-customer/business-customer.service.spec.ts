import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { BusinessCustomerService } from './business-customer.service';

const API = environment.apiBaseUrl;
const customers = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `c${from + i}`, displayName: `Customer ${from + i}`, customerCode: `OCCPL${from + i}` }));
const page = (n: number, content: unknown[], totalPages: number) =>
  ({ success: true, data: { content, page: n, size: 100, totalElements: 175, totalPages, first: n === 0, last: n === totalPages - 1, hasNext: n < totalPages - 1 } });

describe('BusinessCustomerService.businessCustomers', () => {
  function setUp() {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    return { service: TestBed.inject(BusinessCustomerService), http: TestBed.inject(HttpTestingController) };
  }

  it('loads every page, not just the first 100 customers', () => {
    const { service, http } = setUp();
    let got: { content: { id: string }[] } | undefined;
    service.businessCustomers().subscribe((p) => (got = p));
    http.expectOne((r) => r.url === `${API}/customers` && r.params.get('page') === '0').flush(page(0, customers(1, 100), 2));
    http.expectOne((r) => r.url === `${API}/customers` && r.params.get('page') === '1').flush(page(1, customers(101, 75), 2));
    expect(got!.content).toHaveLength(175);
    expect(got!.content[174].id).toBe('c175');
  });

  it('one page: a single request', () => {
    const { service, http } = setUp();
    let got: { content: unknown[] } | undefined;
    service.businessCustomers().subscribe((p) => (got = p));
    const req = http.expectOne((r) => r.url === `${API}/customers`);
    expect(req.request.params.get('sort')).toBe('displayName,asc');   // A to Z by customer name
    req.flush(page(0, customers(1, 3), 1));
    http.verify();
    expect(got!.content).toHaveLength(3);
  });
});
