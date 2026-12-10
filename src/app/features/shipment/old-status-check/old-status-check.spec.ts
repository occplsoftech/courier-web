import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { OldStatusCheck } from './old-status-check';
import { CheckedRow, StatusReport } from './old-status-check.service';

const line = (row: number, over: Partial<CheckedRow>): CheckedRow => ({
  row, orderId: `70800${row}`, shipmentId: `s-${row}`, shipmentNumber: `70800${row}`, customer: 'CITY EXPRESS', consignee: 'HDFC',
  oldStatus: 'delivered', sheetStatus: 'DELIVERED', ourStatus: 'IN_SCAN', outcome: 'CHANGED', message: null, ...over
});

const report = (over: Partial<StatusReport> = {}): StatusReport => ({
  applied: false, rows: 4, found: 3, changed: 1, same: 1, review: 1, notFound: 1, errors: 0,
  lines: [
    line(2, {}),
    line(3, { outcome: 'SAME', ourStatus: 'DELIVERED' }),
    line(4, { outcome: 'REVIEW', ourStatus: 'DISPATCHED', message: 'On a load sheet or in transit here.' }),
    line(5, { outcome: 'NOT_FOUND', shipmentId: null, shipmentNumber: null, ourStatus: null })
  ],
  ...over
});

function checked(r = report()) {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const fixture = TestBed.createComponent(OldStatusCheck);
  fixture.detectChanges();
  const c = fixture.componentInstance as any;
  const http = TestBed.inject(HttpTestingController);
  c.choose([new File(['x'], 'invoices.xlsx')] as unknown as FileList);
  const req = http.expectOne((q) => q.url.endsWith('/legacy-shipments/status-check/preview'));
  expect((req.request.body as FormData).get('file')).toBeTruthy();
  req.flush({ success: true, data: r });
  fixture.detectChanges();
  return { fixture, c, http, text: () => (fixture.nativeElement as HTMLElement).textContent! };
}

describe('Old Software Status Check', () => {
  it('checks the file on choosing it and shows every group', () => {
    const { text, http } = checked();
    for (const t of ['3 found here', '1 status to change', '1 same status', '1 needs review', '1 not found', 'On a load sheet', 'Apply 1 status change(s)']) {
      expect(text()).toContain(t);
    }
    http.verify(); // nothing applied yet
  });

  it('filters by group; found covers every shipment that is here', () => {
    const { c } = checked();
    c.filter.set('FOUND');
    expect(c.shown().map((l: CheckedRow) => l.row)).toEqual([2, 3, 4]);
    c.filter.set('NOT_FOUND');
    expect(c.shown().map((l: CheckedRow) => l.row)).toEqual([5]);
  });

  it('applies the same file and shows what changed', () => {
    const { fixture, c, http, text } = checked();
    c.apply();
    http.expectOne((q) => q.url.endsWith('/legacy-shipments/status-check')).flush({ success: true, data: report({ applied: true }) });
    fixture.detectChanges();
    expect(text()).toContain('1 status(es) changed.');
    expect(text()).not.toContain('Apply 1');
    expect(c.shown().map((l: CheckedRow) => l.row)).toEqual([2]);
  });

  it('refuses a file that is not .xlsx', () => {
    const { c, http } = checked();
    c.choose([new File(['x'], 'data.csv')] as unknown as FileList);
    http.expectNone((q) => q.url.endsWith('/preview'));
  });

  it('shows the file format before any file is chosen and downloads the sample', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const fixture = TestBed.createComponent(OldStatusCheck);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    for (const t of ['File format', 'Order ID', 'Status', 'Pending for outscan', 'Out for delivery (DRS)', 'Download sample file']) {
      expect(text).toContain(t);
    }
    const http = TestBed.inject(HttpTestingController);
    (fixture.componentInstance as any).sample();
    const req = http.expectOne((q) => q.url.endsWith('/legacy-shipments/status-check/template'));
    expect(req.request.method).toBe('GET');
    req.flush(new Blob(['x']));
    http.verify();
  });
});
