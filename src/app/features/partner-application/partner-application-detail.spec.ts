import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { PermissionService } from '@core/auth/permission.service';
import { PartnerApplicationDetail } from './partner-application-detail';

const base = `${environment.apiBaseUrl}/partner-applications/a1`;
const common = { id: 'a1', referenceNo: 'RD-000009', ownerName: 'Sunil More', mobile: '9876543210', ownership: 'OTHER', createdAt: '2026-12-24T10:00:00Z' };

function open(app: object) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
    { provide: PermissionService, useValue: { hasRole: () => true, hasAnyRole: () => true, hasPermission: () => true } }] });
  const f = TestBed.createComponent(PartnerApplicationDetail);
  f.componentRef.setInput('id', 'a1');
  f.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(base).flush({ success: true, data: { ...common, ...app } });
  http.expectOne(`${base}/history`).flush({ success: true, data: [] });
  f.detectChanges();
  return { f, http, el: f.nativeElement as HTMLElement };
}

describe('PartnerApplicationDetail by kind', () => {
  it('a delivery partner has no departments, onboarding or franchise details, and can be approved by hand', () => {
    const { http, el, f } = open({ kind: 'RIDER', status: 'NEW', vehicleType: 'MOTORCYCLE', hasDrivingLicence: true,
      pincodes: [{ pincode: '411005', area: 'Shivajinagar', services: [] }] });
    http.expectNone(`${base}/approvals`);
    http.expectNone(`${base}/onboarding`);
    expect(el.querySelector('[data-rider]')?.textContent).toContain('Motorcycle / scooter');
    expect(el.textContent).toContain('411005');
    expect(el.textContent).not.toContain('Cut-offs');
    expect(el.textContent).not.toContain('Franchise details');
    expect(f.componentInstance.options()).toContain('APPROVED');
    expect(el.querySelector('[data-create-user]')).toBeNull();
  });

  it('an approved one links to the create screen with only its id in the address', () => {
    const { el } = open({ kind: 'BUSINESS_CLIENT', status: 'APPROVED', firmName: 'More Textiles', clientServices: ['COD', 'DOCUMENT'] });
    expect(el.querySelector('h1')?.textContent).toContain('More Textiles');
    expect(el.querySelector('[data-client]')?.textContent).toContain('Cash on delivery, Documents');
    expect(el.querySelector('[data-create-customer]')?.getAttribute('href')).toBe('/customers/new?type=BUSINESS&application=a1');
  });

  it('a franchise still reads its approvals and onboarding', () => {
    const { http, f } = open({ kind: 'FRANCHISE', status: 'NEW', franchiseType: 'BOOKING' });
    http.expectOne(`${base}/approvals`);
    http.expectOne(`${base}/onboarding`);
    expect(f.componentInstance.options()).not.toContain('APPROVED');
  });
});
