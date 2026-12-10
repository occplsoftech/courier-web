import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { DrsDetailPage } from './drs-detail';

describe('DRS Detail', () => {
  function render(selfMade: boolean): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(DrsDetailPage);
    const c = f.componentInstance as unknown as Record<string, any>;
    f.detectChanges(); // ngOnInit starts a load; the detail below stands in for its answer
    c['detail'].set({ deliveryUserId: 'u1', deliveryBranchId: 'b', runDate: '2026-12-10', drsNumber: 'DRS000002', shipments: [], selfMade });
    c['loading'].set(false);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('shows Self DRS on a run the delivery boy made himself', () => {
    expect(render(true).querySelector('.self-drs')?.textContent?.trim()).toBe('Self DRS');
  });

  it('shows no Self DRS mark on an office run', () => {
    expect(render(false).querySelector('.self-drs')).toBeNull();
  });
});
