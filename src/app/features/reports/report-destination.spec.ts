import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { MasterDataService } from '@features/masters/master-data.service';
import { BookingReport } from './booking-report';
import { CancelledOrdersReport } from './cancelled-orders-report';
import { CommissionBranchDetail } from './commission-branch-detail';
import { DeliveryReport } from './delivery-report';
import { ShipmentExceptionReport } from './shipment-exception-report';

describe('Shipment reports', () => {
  const reports: [string, Type<unknown>][] = [['Booking', BookingReport], ['Delivery', DeliveryReport],
    ['Cancelled Orders', CancelledOrdersReport], ['Shipment Exception', ShipmentExceptionReport], ['Branch Commission', CommissionBranchDetail]];

  it.each(reports)('%s shows the booking date, destination and its state', (_name, report) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: MasterDataService, useValue: { options: () => of([]) } }] });
    const f = TestBed.createComponent(report);
    f.detectChanges();
    const row = { id: 's1', shipmentNumber: 'BC0001-000009', bookingDate: '2026-11-30', bookingBranchId: 'b1', senderName: 'Asha',
      receiverName: 'Ravi', toCity: 'Andheri East, MUMBAI', deliveryState: 'Maharashtra', status: 'BOOKED', chargeableWeight: 2, netAmount: 90 };
    TestBed.inject(HttpTestingController).match((r) => r.url.endsWith('/shipments'))
      .forEach((r) => r.flush({ data: { content: [row], page: 0, size: 20, totalElements: 1, totalPages: 1 } }));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const heads = Array.from(el.querySelectorAll('thead th')).map((h) => h.textContent?.trim() ?? '');
    const cells = Array.from(el.querySelectorAll('tbody tr:first-child td')).map((c) => c.textContent?.trim() ?? '');
    const under = (head: string) => cells[heads.findIndex((h) => h.startsWith(head))];
    expect(heads.length).toBe(cells.length);
    expect(under('Booking Date')).toBe('2026-11-30');
    expect(under('Destination')).toBe('MUMBAI');
    expect(under('Destination State')).toBe('Maharashtra');
  });
});
