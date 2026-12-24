import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { expect, it } from 'vitest';
import { CompanyDetails } from './company-details';
import { CompanyProfileService } from './company-profile.service';

it('shows the company as printed on its papers, read-only', () => {
  TestBed.configureTestingModule({ imports: [CompanyDetails], providers: [{ provide: CompanyProfileService, useValue: { get: () => of({
    companyName: 'OCCPL', logo: null, addressLine1: 'Plot 4', addressLine2: null, city: 'Pune', state: 'Maharashtra', postalCode: '411001',
    gstNumber: '27ABCDE1234F1Z5', mobile: '9000000000', website: null, email: 'help@x.test' }) } }] });
  const f = TestBed.createComponent(CompanyDetails);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  for (const t of ['OCCPL', 'Plot 4, Pune, Maharashtra, 411001', '27ABCDE1234F1Z5', '9000000000', 'help@x.test']) expect(el.textContent).toContain(t);
  expect(el.querySelector('input, button')).toBeNull();
});
