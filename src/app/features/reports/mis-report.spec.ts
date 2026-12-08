import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { MisReport, monthStartIst } from './mis-report';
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
    ...over
  };
}

function setup(companyWide: boolean) {
  TestBed.configureTestingModule({
    imports: [MisReport],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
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
    expect(cells).toEqual(['BC0001-000001', '04-12-2026', '1,850.50', '—']);
    expect(el.querySelector('select[aria-label="Branch"]')).not.toBeNull();
  });

  it('switches sheet and filters by branch and customer', () => {
    const { c, http } = setup(true);
    http.expectOne((r) => r.url.endsWith('/mis-reports/mis')).flush({ success: true, data: table() });
    c.pick('ACCOUNT');
    http.expectOne((r) => r.url.endsWith('/mis-reports/account')).flush({ success: true, data: table({ report: 'ACCOUNT' }) });
    c.onBranch({ target: { value: 'b1' } } as unknown as Event);
    const req = http.expectOne((r) => r.url.endsWith('/mis-reports/account'));
    expect(req.request.params.get('branchId')).toBe('b1');
    expect(req.request.params.get('page')).toBe('0');
  });

  it('a branch user has no branch picker', () => {
    const { el, http, fixture } = setup(false);
    http.expectOne((r) => r.url.endsWith('/mis-reports/mis')).flush({ success: true, data: table() });
    fixture.detectChanges();
    expect(el.querySelector('select[aria-label="Branch"]')).toBeNull();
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
