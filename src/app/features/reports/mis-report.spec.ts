import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { MisReport, monthStartIst, presetRange } from './mis-report';
import { MisTable } from './mis-report.service';

function table(over: Partial<MisTable> = {}): MisTable {
  return {
    report: 'MIS', page: 0, size: 50, totalElements: 1, totalPages: 1,
    columns: [
      { key: 'awbNo', header: 'AWB.No', type: 'text' },
      { key: 'bookingDate', header: 'Booking date', type: 'date' },
      { key: 'amount', header: 'Amount', type: 'money' },
      { key: 'ewayNo', header: 'Eway No', type: 'text' }
    ],
    rows: [{ awbNo: 'BC0001-000001', bookingDate: '2026-12-04', amount: 1850.5 }],
    summary: { shipments: 1, weight: 1.5, amount: 1850.5, gst: 282.28 },
    ...over
  };
}

function setup(companyWide: boolean, misReport?: string) {
  TestBed.configureTestingModule({
    imports: [MisReport],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
      ...(misReport ? [{ provide: ActivatedRoute, useValue: { snapshot: { data: { misReport } } } }] : []),
      { provide: AuthService, useValue: { hasAnyRole: vi.fn(() => companyWide), hasRole: vi.fn(() => companyWide) } },
      { provide: MasterDataService, useValue: { options: vi.fn(() => of([{ value: 'b1', label: 'HO PUNE' }])) } },
      { provide: BusinessCustomerService, useValue: { businessCustomers: vi.fn(() => of({ content: [{ id: 'c1', displayName: 'TACO', customerCode: 'BC1' }] })) } }
    ]
  });
  const fixture = TestBed.createComponent(MisReport);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  return { fixture, http, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
}

describe('MisReport', () => {
  it('loads the MIS sheet for this month and shows the workbook headings', () => {
    const { fixture, http, el } = setup(true);
    const req = http.expectOne((r) => r.url.endsWith('/mis-reports/mis'));
    expect(req.request.params.get('from')).toBe(monthStartIst());
    expect(req.request.params.has('includeCancelled')).toBe(false);
    req.flush({ success: true, data: table() });
    fixture.detectChanges();
    const heads = Array.from(el.querySelectorAll('th')).map((t) => t.textContent!.trim());
    expect(heads).toEqual(['AWB.No', 'Booking date', 'Amount', 'Eway No']);
    const cells = Array.from(el.querySelectorAll('tbody td')).map((t) => t.textContent!.trim());
    expect(cells).toEqual(['BC0001-000001', '04-12-2026', '₹1,850.50', '—']);
    expect(el.querySelector('[data-mis-branch]')).not.toBeNull();
    expect(el.querySelector('[aria-label="Totals"]')!.textContent).toContain('₹1,850.50');
  });

  it('each menu entry opens its own sheet, filtered by branch', () => {
    const { c, http, el, fixture } = setup(true, 'ACCOUNT');
    fixture.detectChanges();
    expect(el.querySelector('h1')!.textContent).toContain('Account MIS');
    http.expectOne((r) => r.url.endsWith('/mis-reports/account')).flush({ success: true, data: table({ report: 'ACCOUNT' }) });
    c.branchCtrl.setValue('b1');
    const req = http.expectOne((r) => r.url.endsWith('/mis-reports/account'));
    expect(req.request.params.get('branchId')).toBe('b1');
    expect(req.request.params.get('page')).toBe('0');
  });

  it('a branch user has no branch picker', () => {
    const { el, http, fixture } = setup(false);
    http.expectOne((r) => r.url.endsWith('/mis-reports/mis')).flush({ success: true, data: table() });
    fixture.detectChanges();
    expect(el.querySelector('[data-mis-branch]')).toBeNull();
  });

  it('date presets cover the right days', () => {
    expect(presetRange('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(presetRange('last7', '2026-12-08')).toEqual({ from: '2026-12-02', to: '2026-12-08' });
    expect(presetRange('lastMonth', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('a preset reloads from the first page', () => {
    const { c, http } = setup(true);
    http.expectOne((r) => r.url.endsWith('/mis-reports/mis')).flush({ success: true, data: table() });
    c.go(2);
    http.expectOne((r) => r.params.get('page') === '2').flush({ success: true, data: table() });
    c.applyPreset('today');
    const req = http.expectOne((r) => r.url.endsWith('/mis-reports/mis'));
    expect(req.request.params.get('page')).toBe('0');
    expect(req.request.params.get('from')).toBe(req.request.params.get('to'));
  });

  it('shows the server\'s reason when a range is refused', async () => {
    const { c, http, fixture, el } = setup(true);
    http.expectOne((r) => r.url.endsWith('/mis-reports/mis')).flush({ success: true, data: table() });
    c.onDate('from', { target: { value: '2024-01-01' } } as unknown as Event);
    http.expectOne((r) => r.url.endsWith('/mis-reports/mis'))
      .flush({ success: false, message: 'Choose at most 366 days at a time.' }, { status: 422, statusText: 'Unprocessable' });
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Choose at most 366 days');
  });

  it('downloads the sheet as Excel', () => {
    const { c, http } = setup(true);
    http.expectOne((r) => r.url.endsWith('/mis-reports/mis')).flush({ success: true, data: table() });
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    c.download();
    const req = http.expectOne((r) => r.url.endsWith('/mis-reports/mis/export'));
    req.flush(new Blob(['x']));
    expect(create).toHaveBeenCalled();
    expect(c.exporting()).toBe(false);
  });
});
