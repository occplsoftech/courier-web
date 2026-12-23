import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { PickupRequest, pickupRef } from '@core/models/pdp.model';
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

describe('Pickup Requests: shipment number', () => {
  it('shows the shipment number in place of the pickup number, which stays until there is one', () => {
    component('b1', true);
    const f = TestBed.createComponent(PickupList);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    c['loading'].set(false);
    c['page'].set({ ...c['page'](), content: [pickup({ shipmentNo: '759252' }), pickup({ id: 'p2', pickupNo: 'PU-2' })] });
    f.detectChanges();
    const rows = [...f.nativeElement.querySelectorAll('tbody tr')].map((r: Element) => r.textContent ?? '');
    expect(rows[0]).toContain('759252');
    expect(rows[0].split('759252')).toHaveLength(2); // once, not again under the status
    expect(rows[0]).not.toContain('PU-1');
    expect(rows[1]).toContain('PU-2');
    expect(rows[1]).toContain('No shipment no. yet');
    expect(f.nativeElement.querySelector('app-search input').placeholder).toContain('shipment no.');
  });

  it('names a pickup by its shipment number elsewhere too', () => {
    expect(pickupRef(pickup({ shipmentNo: '759252' }))).toBe('759252');
    expect(pickupRef(pickup({}))).toBe('PU-1');
  });
});

describe('Pickup Requests: shipment already on its way', () => {
  it('shows where the shipment is and offers nothing to do; one still at the branch keeps its actions', () => {
    component('b1', true);
    const f = TestBed.createComponent(PickupList);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    c['loading'].set(false);
    c['page'].set({ ...c['page'](), content: [
      pickup({ shipmentNo: '1300076', status: 'REQUESTED', shipmentStatus: 'MANIFEST_CREATED' }),
      pickup({ id: 'p2', shipmentNo: '1300075', status: 'REQUESTED', shipmentStatus: 'BOOKED' }),
      pickup({ id: 'p3', shipmentNo: '1300074', status: 'ASSIGNED', shipmentStatus: 'DELIVERED' })] });
    f.detectChanges();
    const rows = [...f.nativeElement.querySelectorAll('tbody tr')].map((r: Element) => r.textContent ?? '');
    expect(rows[0]).toContain('Loading Sheet Created');
    expect(rows[0]).not.toMatch(/Requested|Assign|Self drop|Edit|Cancel/);
    expect(rows[1]).toContain('Requested');
    expect(rows[1]).toContain('Assign');
    expect(rows[1]).toContain('Self drop');
    expect(rows[2]).toContain('Delivered');
    expect(rows[2]).toContain('Pickup: Assigned');
    expect(rows[2]).toContain('Accept'); // the partner still records the collection it is paid for
    expect(rows[2]).not.toMatch(/Reassign|Self drop/);
  });
});

describe('Pickup Requests: self drop', () => {
  it('offers Self drop to the pickup\'s own branch until a partner sets out, and for a pickup with no branch yet', () => {
    const c = component('b1');
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'b1', status: 'REQUESTED' }))).toBe(true);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'b1', status: 'ASSIGNED' }))).toBe(true);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'b1', status: 'OUT_FOR_PICKUP' }))).toBe(false);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: 'other', status: 'REQUESTED' }))).toBe(false);
    expect(c['canSelfDrop'](pickup({ bookingBranchId: null, status: 'REQUESTED' }))).toBe(true);
  });

  it('asks an admin, not branch staff, which branch received it', () => {
    const c = component(null, true);
    c['branches'].set([{ id: 'b1', label: 'HO PUNE (BC0001)' }]);
    const opened: any[] = [];
    c['matDialog'] = { open: (_: unknown, o: any) => { opened.push(o.data.branches); return { afterClosed: () => of(undefined) }; } };
    c['selfDrop'](pickup({ bookingBranchId: null }));
    c['isAdmin'] = () => false;
    c['selfDrop'](pickup({ bookingBranchId: 'b1' }));
    expect(opened).toEqual([[{ value: 'b1', label: 'HO PUNE (BC0001)' }], undefined]);
  });

  it('receives another branch\'s pickup by its number', () => {
    const c = component('b2');
    const asked: string[] = [];
    const received: any[] = [];
    c['dialogs'] = { prompt: () => of('1300045') };
    c['svc'] = { findForSelfDrop: (n: string) => { asked.push(n); return of(pickup({ bookingBranchId: 'b1', shipmentNo: n })); } };
    c['selfDrop'] = (p: PickupRequest) => received.push(p.shipmentNo);
    c['receiveSelfDrop']();
    expect([asked, received]).toEqual([['1300045'], ['1300045']]);
  });
});
