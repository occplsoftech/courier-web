import { describe, expect, it } from 'vitest';
import { BranchAssignment, listedAt, ticksOf } from './branch-assignment.service';

const rows: BranchAssignment[] = [
  { memberType: 'CO_LOADER', memberId: 'cl-1', branchId: 'pune' },
  { memberType: 'CO_LOADER', memberId: 'cl-1', branchId: 'mumbai' },
  { memberType: 'DELIVERY_BOY', memberId: 'boy-1', branchId: 'nashik' },
  { memberType: 'VENDOR', memberId: 'v-1', branchId: 'pune' }
];

describe('branch assignments', () => {
  it('groups one kind by member', () => {
    const t = ticksOf(rows, 'CO_LOADER');
    expect([...t.keys()]).toEqual(['cl-1']);
    expect([...t.get('cl-1')!]).toEqual(['pune', 'mumbai']);
  });

  it('lists a member at its ticked branches only, and everywhere when none is ticked', () => {
    const t = ticksOf(rows, 'CO_LOADER');
    expect(listedAt(t, 'cl-1', 'pune')).toBe(true);
    expect(listedAt(t, 'cl-1', 'nashik')).toBe(false);
    expect(listedAt(t, 'cl-2', 'nashik')).toBe(true);
    expect(listedAt(t, 'cl-1', null)).toBe(true);
  });

  it('lists a delivery boy at his home branch as well as his ticked ones', () => {
    const t = ticksOf(rows, 'DELIVERY_BOY');
    expect(listedAt(t, 'boy-1', 'nashik', 'pune')).toBe(true);
    expect(listedAt(t, 'boy-1', 'pune', 'pune')).toBe(true);
    expect(listedAt(t, 'boy-1', 'mumbai', 'pune')).toBe(false);
  });
});

describe('BranchAssignmentService.deliveryBoysAt', () => {
  it('asks for the delivery boys ticked for a branch, and nothing without a branch', async () => {
    const { TestBed } = await import('@angular/core/testing');
    const { provideHttpClient } = await import('@angular/common/http');
    const { HttpTestingController, provideHttpClientTesting } = await import('@angular/common/http/testing');
    const { firstValueFrom } = await import('rxjs');
    const { BranchAssignmentService } = await import('./branch-assignment.service');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(BranchAssignmentService);
    const http = TestBed.inject(HttpTestingController);

    expect(await firstValueFrom(service.deliveryBoysAt(null))).toEqual([]);

    const got = firstValueFrom(service.deliveryBoysAt('pune'));
    const req = http.expectOne((r) => r.url.endsWith('/branch-assignments/delivery-boys') && r.params.get('branchId') === 'pune');
    req.flush({ success: true, data: [{ id: 'boy-2', name: 'Sunil', homeBranchId: 'mumbai' }] });
    expect((await got).map((b) => b.name)).toEqual(['Sunil']);
    http.verify();
  });
});
