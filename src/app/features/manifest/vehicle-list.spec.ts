import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { VehicleList } from './vehicle-list';

describe('Vehicles: unverified', () => {
  const vehicle = (id: string, vehicleNumber: string, verified: boolean) =>
    ({ id, vehicleNumber, verified, vehicleType: 'OTHER', status: 'AVAILABLE', active: true, version: 0 });

  function render(role: string) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { roles: signal([role]) } }]
    });
    const http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(VehicleList);
    f.detectChanges();
    http.match((r) => r.url.includes('/branches/directory')).forEach((r) => r.flush({ data: { content: [] } }));
    http.expectOne((r) => r.url.endsWith('/vehicles'))
      .flush({ data: [vehicle('v1', 'MH12AB1234', true), vehicle('v2', 'MH14CD5678', false)] });
    f.detectChanges();
    const rows = Array.from((f.nativeElement as HTMLElement).querySelectorAll('tbody tr')) as HTMLElement[];
    const verify = (row: HTMLElement) =>
      Array.from(row.querySelectorAll('button')).find((b) => b.textContent?.includes('Verify'));
    return { http, rows, verify };
  }

  it('marks only the typed vehicle, and a manager can verify it', () => {
    const { http, rows, verify } = render('BRANCH_MANAGER');
    expect(rows[0].textContent).not.toMatch(/unverified/i);
    expect(rows[1].textContent).toMatch(/unverified/i);
    expect(verify(rows[0])).toBeUndefined();
    verify(rows[1])!.click();
    http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/vehicles/v2/verify')).flush({ data: vehicle('v2', 'MH14CD5678', true) });
    http.expectOne((r) => r.url.endsWith('/vehicles')).flush({ data: [] });
  });

  it('an operator sees the mark but no Verify button', () => {
    const { rows, verify } = render('OPERATOR');
    expect(rows[1].textContent).toMatch(/unverified/i);
    expect(verify(rows[1])).toBeUndefined();
  });
});
