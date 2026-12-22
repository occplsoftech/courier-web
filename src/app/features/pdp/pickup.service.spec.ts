import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PickupService } from './pickup.service';

describe('PickupService (13.4 branch filter)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] }));

  it('narrows the list and the counts to a booking branch', () => {
    const svc = TestBed.inject(PickupService);
    const http = TestBed.inject(HttpTestingController);
    svc.list({ page: 0, size: 20, bookingBranchId: 'b1' }).subscribe();
    svc.stats('b1').subscribe();
    svc.stats().subscribe();
    const reqs = http.match(() => true);
    const list = reqs.find((r) => !r.request.url.endsWith('/stats'))!;
    expect(list.request.params.get('bookingBranchId')).toBe('b1');
    const stats = reqs.filter((r) => r.request.url.endsWith('/stats'));
    expect(stats[0].request.params.get('bookingBranchId')).toBe('b1');
    expect(stats[1].request.params.has('bookingBranchId')).toBe(false);
  });

  it('self drop: received at the branch, with the parcels and weight', () => {
    const svc = TestBed.inject(PickupService);
    const http = TestBed.inject(HttpTestingController);
    svc.selfDrop('p1', 2, 4.5).subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/pickups/p1/self-drop'));
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ actualParcels: 2, actualWeightKg: 4.5 });
    svc.selfDrop('p2', 1, 1, 'b1').subscribe();
    expect(http.expectOne((r) => r.url.endsWith('/pickups/p2/self-drop')).request.body.branchId).toBe('b1');
  });
});
