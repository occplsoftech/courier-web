import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { DrsReport } from './drs-report';

describe('DRS Report', () => {
  it('names the co-loader or vendor of a run without a delivery boy, and opens it', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const c = TestBed.createComponent(DrsReport).componentInstance as unknown as Record<string, any>;
    const go = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    c['branches'].set(new Map([['v1', 'Shree Vendor (SHV)']]));
    c['coLoaders'].set(new Map([['cl1', 'Fast Movers']]));
    c['users'].set(new Map([['u1', 'Ramesh Patil']]));
    const run = { deliveryUserId: null, coLoaderId: null, vendorBranchId: 'v1', deliveryBranchId: 'b', runDate: '2026-12-07', drsNumber: 'D7' };
    expect(c['deliveryBy'](run)).toBe('Shree Vendor (SHV) (vendor)');
    expect(c['deliveryBy']({ ...run, vendorBranchId: null, coLoaderId: 'cl1' })).toBe('Fast Movers (co-loader)');
    expect(c['deliveryBy']({ ...run, vendorBranchId: null, deliveryUserId: 'u1' })).toBe('Ramesh Patil');
    c['view'](run);
    expect(go).toHaveBeenCalledWith(['/reports/drs', '-', 'b', '2026-12-07'], { queryParams: { drs: 'D7', vendor: 'v1' } });
  });

  it('marks a run the delivery boy made himself as Self DRS and can show only those', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(DrsReport);
    const c = f.componentInstance as unknown as Record<string, any>;
    f.detectChanges(); // ngOnInit starts a load; the rows below stand in for its answer
    const base = { deliveryUserId: 'u1', deliveryBranchId: 'b', runDate: '2026-12-10', shipmentCount: 2, deliveredCount: 0, pendingCount: 2 };
    c['rows'].set([{ ...base, drsNumber: 'DRS000002', selfMade: true }, { ...base, drsNumber: 'DRS000001', selfMade: false }]);
    c['loading'].set(false);
    f.detectChanges();
    const chips = (f.nativeElement as HTMLElement).querySelectorAll('.self-drs');
    expect(chips.length).toBe(1);
    expect(chips[0].textContent?.trim()).toBe('Self DRS');
    expect(c['visibleRows']().length).toBe(2);
    c['selfOnly'].set(true);
    expect(c['visibleRows']().map((r: any) => r.drsNumber)).toEqual(['DRS000002']);
  });
});
