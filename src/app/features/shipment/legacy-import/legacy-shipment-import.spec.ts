import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { LegacyShipmentImport } from './legacy-shipment-import';
import { LegacyImportReport } from './legacy-import.service';

function report(over: Partial<LegacyImportReport> = {}): LegacyImportReport {
  return {
    applied: false, rows: 3, create: 1, update: 0, unchanged: 0, errors: 2,
    byStatus: { Delivered: 1 },
    branches: [
      { oldName: 'Shaniwar Peth Branch', rows: 1, branchId: 'b-pun', branchName: 'Shaniwar Peth' },
      { oldName: 'Model Colony Branch', rows: 2, branchId: null, branchName: null }
    ],
    ourBranches: [{ id: 'b-pun', code: 'PUN', name: 'Shaniwar Peth' }, { id: 'b-mc', code: 'MC', name: 'Model Colony' }],
    unmatchedCustomers: [{ name: 'CITY EXPRESS', rows: 1 }],
    lines: [
      { row: 2, orderId: '708001', customer: 'CITY EXPRESS', consignee: 'HDFC', destination: 'Pune', oldStatus: 'delivered',
        status: 'DELIVERED', branch: 'Shaniwar Peth', action: 'CREATE', message: null },
      { row: 3, orderId: '708002', customer: 'X', consignee: 'Y', destination: 'Pune', oldStatus: 'delivery', status: 'OUT_FOR_DELIVERY',
        branch: 'Model Colony Branch', action: 'ERROR', message: 'Choose our branch for the old branch "Model Colony Branch".' },
      { row: 4, orderId: '708003', customer: 'X', consignee: 'Y', destination: 'Pune', oldStatus: 'delivery', status: 'OUT_FOR_DELIVERY',
        branch: 'Model Colony Branch', action: 'ERROR', message: 'Choose our branch for the old branch "Model Colony Branch".' }
    ],
    ...over
  };
}

function create() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const fixture = TestBed.createComponent(LegacyShipmentImport);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance as any, http: TestBed.inject(HttpTestingController) };
}

const xlsx = () => new File(['x'], 'invoices_filtered.xlsx');

describe('Import Old Shipments', () => {
  it('checks the file on choosing it and shows the rows, branches and counts', () => {
    const { fixture, c, http } = create();
    c.choose([xlsx()] as unknown as FileList);
    const req = http.expectOne((r) => r.url.endsWith('/legacy-shipments/import/preview'));
    expect((req.request.body as FormData).get('file')).toBeTruthy();
    expect((req.request.body as FormData).get('branches')).toBeNull();
    req.flush({ success: true, data: report() });
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('Model Colony Branch');
    expect(text).toContain('708001');
    expect(text).toContain('Import 1 shipment(s)');
    expect(text).toContain('CITY EXPRESS (1)');
  });

  it('choosing our branch for an old name re-checks with that choice', () => {
    const { c, http } = create();
    c.choose([xlsx()] as unknown as FileList);
    http.expectOne((r) => r.url.endsWith('/preview')).flush({ success: true, data: report() });
    c.pickBranch('Model Colony Branch', 'b-mc');
    const req = http.expectOne((r) => r.url.endsWith('/preview'));
    expect(JSON.parse((req.request.body as FormData).get('branches') as string)).toEqual({ 'Model Colony Branch': 'b-mc' });
    req.flush({ success: true, data: report({ create: 3, errors: 0 }) });
    expect(c.branchFor('Model Colony Branch')).toBe('b-mc');
    expect(c.branchFor('Shaniwar Peth Branch')).toBe('b-pun');
  });

  it('imports with the chosen branches and shows the result', () => {
    const { fixture, c, http } = create();
    c.choose([xlsx()] as unknown as FileList);
    http.expectOne((r) => r.url.endsWith('/preview')).flush({ success: true, data: report() });
    c.pickBranch('Model Colony Branch', 'b-mc');
    http.expectOne((r) => r.url.endsWith('/preview')).flush({ success: true, data: report({ create: 3, errors: 0 }) });
    c.apply();
    const req = http.expectOne((r) => r.url.endsWith('/legacy-shipments/import'));
    expect(JSON.parse((req.request.body as FormData).get('branches') as string)).toEqual({ 'Model Colony Branch': 'b-mc' });
    req.flush({ success: true, data: report({ applied: true, create: 3, errors: 0 }) });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('3 shipment(s) added');
  });

  it('filters the rows by result', () => {
    const { c, http } = create();
    c.choose([xlsx()] as unknown as FileList);
    http.expectOne((r) => r.url.endsWith('/preview')).flush({ success: true, data: report() });
    c.setFilter('ERROR');
    expect(c.shown().map((l: { orderId: string }) => l.orderId)).toEqual(['708002', '708003']);
    c.setFilter('ERROR');
    expect(c.shown()).toHaveLength(3);
  });

  it('refuses a file that is not .xlsx', () => {
    const { c, http } = create();
    c.choose([new File(['x'], 'data.csv')] as unknown as FileList);
    http.expectNone((r) => r.url.endsWith('/preview'));
  });

  it('downloads the template from the server', () => {
    const { fixture, c, http } = create();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const button = [...fixture.nativeElement.querySelectorAll('app-button')].find((b: HTMLElement) => b.textContent?.includes('Download template'));
    expect(button).toBeTruthy();
    c.downloadTemplate();
    const req = http.expectOne((r) => r.url.endsWith('/legacy-shipments/import/template'));
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['x']));
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });
});
