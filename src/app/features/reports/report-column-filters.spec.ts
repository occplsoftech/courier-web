import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/auth/permission.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { WalletRechargeReport } from '@features/branch-wallet/wallet-recharge-report';
import { BillingReports } from '@features/business-billing/billing-reports';
import { ShipmentBookingReport } from '@features/shipment/shipment-booking-report';
import { AttendanceReport } from '@features/attendance/attendance-report';
import { BookingReport } from './booking-report';
import { BranchReport } from './branch-report';
import { BulkTrackingReport } from './bulk-tracking-report';
import { CancelledOrdersReport } from './cancelled-orders-report';
import { CommissionBranchDetail } from './commission-branch-detail';
import { CommissionReport } from './commission-report';
import { CustomerReport } from './customer-report';
import { DeliveryReport } from './delivery-report';
import { DrsReport } from './drs-report';
import { DrsDetailPage } from './drs-detail';
import { FinanceReport } from './finance-report';
import { PincodeDemand } from './pincode-demand';
import { ShipmentExceptionReport } from './shipment-exception-report';
import { ShipwayReportPage } from './shipway-report';
import { ThcReport } from './thc-report';
import { UnserviceableReportPage } from './unserviceable-report';
import { UserPerformanceReport } from './user-performance-report';
import { VendorAuditReport } from './vendor-audit-report';

const REPORTS: [string, Type<unknown>, object, ((c: Record<string, any>) => void)?][] = [
  ['Booking', BookingReport, {}], ['Delivery', DeliveryReport, {}], ['Cancelled Orders', CancelledOrdersReport, {}],
  ['Shipment Exceptions', ShipmentExceptionReport, {}], ['Branch commission', CommissionBranchDetail, {}], ['Shipment Booking', ShipmentBookingReport, {}],
  ['Branch Performance', BranchReport, { bookingBranchId: 'b1' }], ['Vendor Audit', VendorAuditReport, { branchId: 'b1' }],
  ['Commission', CommissionReport, { bookingBranchId: 'b1' }], ['Finance', FinanceReport, {}], ['DRS', DrsReport, { deliveryBranchId: 'b1', runDate: '2026-12-20', pendingCount: 1 }],
  ['Trip Hire Challan', ThcReport, { bookingBranchId: 'b1' }], ['Customer', CustomerReport, { status: 'ACTIVE' }],
  ['Recharge', WalletRechargeReport, { status: 'PENDING', mode: 'ONLINE', amount: 5 }], ['Shipway', ShipwayReportPage, { state: 'ERROR', outcome: 'NONE' }],
  ['Unserviceable', UnserviceableReportPage, { reason: 'AREA_OFF', canTurnOn: true }, (c) => c['view'].set('all')],
  ['Invoices', BillingReports, { status: 'CANCELLED', invoiceNumber: '1', totalAmount: 5, prepaidAmount: 0, amountPaid: 0 }],
  ['Bulk tracking', BulkTrackingReport, {}, (c) => c['results'].set([])],
  ['Attendance', AttendanceReport, { userId: 'u1', date: '2026-12-20', status: 'PRESENT' }], ['PIN codes by month', PincodeDemand, { pincode: '411045', now: 'OFF', missing: [] }],
  ['DRS Detail', DrsDetailPage, {}, (c) => { c['loading'].set(false); c['detail'].set({ shipments: [{ shipmentId: 's1', status: 'BOOKED' }] }); }],
  ['Petty Cash', UserPerformanceReport, {}, (c) => { c['branchId'].set('b1'); c['loading'].set(false); c['report'].set({ rows: [{ userId: 'u1', userName: 'Ravi' }] }); }],
  ['Cash handovers', UserPerformanceReport, {}, (c) => { c['branchId'].set('b1'); c['tab'].set('handovers'); c['report'].set({ rows: [] }); c['handovers'].set([{ id: 'h1', amount: 5, status: 'APPROVED' }]); }]
];

describe('Every report', () => {
  it.each(REPORTS)('%s has a filter on every heading, one cell per heading, totals, rows per page and an export', (_name, report, row, prepare) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionService, useValue: { hasRole: () => true, canAccess: () => true } },
      { provide: MasterDataService, useValue: { options: () => of([{ value: 'b1', label: 'Pune' }]), branchDirectory: () => of([]) } }] });
    const f = TestBed.createComponent(report);
    const c = f.componentInstance as Record<string, any>;
    f.detectChanges();
    prepare?.(c);
    if (c['results']) { c['results'].set([{ number: '1', found: true, shipment: { status: 'BOOKED' } }]); }
    else if (c['data']) { c['data'].load(of([{ id: 'r1', status: 'BOOKED', ...row }])); }
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const heads = Array.from(el.querySelectorAll('app-report-table thead th'));
    expect(heads.length).toBeGreaterThan(4);
    expect(el.querySelectorAll('app-report-table tbody tr')).toHaveLength(1);
    expect(el.querySelectorAll('app-report-table tbody tr:first-child td')).toHaveLength(heads.length);
    const grid = c['tab']?.() === 'handovers' ? c['handoverGrid'] : c['grid'];
    const plain = grid.columns().filter((x: { actions?: boolean }) => x.actions).length;
    const unfiltered = heads.filter((h) => !h.querySelector('app-mis-column-filter')).length;
    expect(unfiltered).toBe(plain + 1 + (el.querySelector('thead .sel') ? 1 : 0));
    expect(el.querySelector('app-report-stats .stat, .totals b')).not.toBeNull();
    expect(el.querySelector('[aria-label="Rows per page"]')).not.toBeNull();
    expect(el.textContent).toContain('Export to Excel');
    // Every column can be read by its filter without failing, whatever is missing from the row.
    for (const column of grid.columns()) if (!column.actions) expect(grid.values(column, '').values).toHaveLength(1);
  });

  it('filters through the heading as Excel does, and the totals follow', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: MasterDataService, useValue: { options: () => of([]) } }] });
    const f = TestBed.createComponent(BookingReport);
    f.detectChanges();
    const ask = TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/shipments'));
    expect(ask.request.params.get('bookingDateFrom')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const s = (id: string, toCity: string, netAmount: number) => ({ id, shipmentNumber: id, toCity, netAmount, status: 'BOOKED', chargeableWeight: 1 });
    ask.flush({ data: { content: [s('1', 'Latur', 100), s('2', 'Pune', 40), s('3', 'LATUR', 1)], page: 0, size: 100, totalElements: 3, totalPages: 1 } });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[aria-label="Filter Destination"]')!.click();
    f.detectChanges();
    await new Promise((r) => setTimeout(r, 5));
    f.detectChanges();
    const options = Array.from(document.querySelectorAll<HTMLElement>('.panel .opt:not(.opt--all)'));
    expect(options).toHaveLength(2);
    options.find((o) => o.textContent!.includes('Pune'))!.querySelector('input')!.click();
    f.detectChanges();
    document.querySelector<HTMLButtonElement>('.panel .act--main')!.click();
    f.detectChanges();
    expect(el.querySelectorAll('app-report-table tbody tr')).toHaveLength(2);
    expect(el.querySelector('app-report-stats')!.textContent).toContain('₹101.00');
    el.querySelector<HTMLButtonElement>('[data-clear-columns]')!.click();
    f.detectChanges();
    expect(el.querySelectorAll('app-report-table tbody tr')).toHaveLength(3);
  });
});
