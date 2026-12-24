import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { Dashboard } from './dashboard';
import { DashboardService } from './dashboard.service';
import { AuthService } from '@core/auth/auth.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { emptyStatistics } from './models/dashboard.model';

function render(roles: string[], permissions: string[]): HTMLElement {
  TestBed.configureTestingModule({
    imports: [Dashboard],
    providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: DashboardService, useValue: { load: () => of({ statistics: emptyStatistics() }) } },
      { provide: MasterDataService, useValue: { branchDirectory: () => of([]) } },
      { provide: AuthService, useValue: {
        roles: signal(roles), permissions: signal(permissions), user: signal({ userId: 'me', branchId: 'b1', hubId: null }),
        displayName: signal('Sandhya'), hasRole: (r: string) => roles.includes(r), hasAnyRole: (l: string[]) => l.some((r) => roles.includes(r)) } }
    ]
  });
  const f = TestBed.createComponent(Dashboard);
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

function labels(roles: string[], permissions: string[]): string[] {
  return Array.from(render(roles, permissions).querySelectorAll('.qa__label')).map((e) => e.textContent!.trim());
}

describe('Dashboard quick actions follow page access (ISO65)', () => {
  it('Customer Service gets the pages its rights open, and none it cannot open', () => {
    const shown = labels(['CUSTOMER_SERVICE'], ['SHIPMENT_READ', 'SHIPMENT_SEARCH', 'SHIPMENT_UPDATE']);
    expect(shown).toEqual(['Search Shipment', 'Track Shipment', 'Print Label']);
    TestBed.resetTestingModule();
    expect(labels(['CUSTOMER_SERVICE'], [])).toEqual([]);
  });

  it('a Booking Operator keeps every action', () => {
    expect(labels(['BOOKING_OPERATOR'], ['SHIPMENT_READ', 'SHIPMENT_CREATE', 'TRACKING_CREATE']))
      .toEqual(['Book Shipment', 'Search Shipment', 'Track Shipment', 'Loading Sheet', 'Print Label']);
  });

  it('a company-made role gets the action its menu tick opens', () => {
    const shown = labels(['CRM'], ['OPS_SHIPMENT_SEARCH_READ']);
    expect(shown).toContain('Search Shipment');
    expect(shown).not.toContain('Book Shipment');
  });

  it('the Track box is offered only to those who may open Track', () => {
    expect(render(['CUSTOMER_SERVICE'], []).querySelector('app-track-box')).toBeNull();
    TestBed.resetTestingModule();
    expect(render(['BOOKING_OPERATOR'], ['SHIPMENT_READ']).querySelector('app-track-box')).toBeTruthy();
  });
});
