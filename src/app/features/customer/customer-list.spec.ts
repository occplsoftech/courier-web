import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { CustomerList } from './customer-list';

const API = environment.apiBaseUrl;

function create(businessOnly: boolean) {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data: { businessOnly }, queryParamMap: { get: () => null } } } }]
  });
  const f = TestBed.createComponent(CustomerList);
  f.detectChanges();
  return { f, http: TestBed.inject(HttpTestingController) };
}

describe('Customers / Business Customers list', () => {
  it('opens A to Z by customer name', () => {
    const { http } = create(true);
    const req = http.expectOne((r) => r.url === `${API}/customers` && r.params.has('sort'));
    expect(req.request.params.get('sort')).toBe('displayName,asc');
  });
});
