import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { PickupRequest } from '@core/models/pdp.model';
import { PickupList } from './pickup-list';

const pickup = (over: Partial<PickupRequest>): PickupRequest => ({
  id: 'p1', pickupNo: 'PU-1', status: 'REQUESTED', contactName: 'Ravi', contactMobile: '9000000001', addressLine: 'MG Road',
  pincode: '411001', expectedParcels: 1, version: 0, ...over
} as PickupRequest);

function component(branchId: string | null, admin = false) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
    { provide: AuthService, useValue: { user: signal({ branchId, roles: admin ? ['COMPANY_ADMIN'] : ['BRANCH_MANAGER'] }),
      roles: signal(admin ? ['COMPANY_ADMIN'] : ['BRANCH_MANAGER']), permissions: signal([]), hasAnyRole: () => admin,
      isAuthenticated: signal(true), displayName: signal('x') } }] });
  return TestBed.createComponent(PickupList).componentInstance as unknown as Record<string, any>;
}

describe('Pickup Requests: self drop', () => {
  it('offers Self drop to the pickup\'s own branch until a partner sets out, and for a pickup with no branch yet', () => {
    const c = component('b1');
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'b1', status: 'REQUESTED' }))).toBe(true);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'b1', status: 'ASSIGNED' }))).toBe(true);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'b1', status: 'OUT_FOR_PICKUP' }))).toBe(false);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'other', status: 'REQUESTED' }))).toBe(false);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: null, status: 'REQUESTED' }))).toBe(true);
  });
});
