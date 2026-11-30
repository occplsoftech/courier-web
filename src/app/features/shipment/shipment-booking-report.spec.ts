import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ShipmentBookingReport, forwarderNumbers } from './shipment-booking-report';
import { ShipmentPrintService } from './shipment-print.service';
import { MasterDataService } from '@features/masters/master-data.service';

describe('Shipment Booking report', () => {
  it('lists the courier partner AWB and the co-loader number as forwarder numbers', () => {
    expect(forwarderNumbers({ forwardAwb: '1490811', forwardProvider: 'DELHIVERY', forwarderNumber: 'CL-7' }))
      .toEqual(['1490811 (DELHIVERY)', 'CL-7']);
    expect(forwarderNumbers({ forwardAwb: null, forwardProvider: null, forwarderNumber: null })).toEqual([]);
  });

  it('shows AWB, forwarder, booking and delivery details, and prints the shipment copy and label per row', () => {
    const printer = { printCopy: vi.fn(() => of(undefined)), printLabels: vi.fn(() => of(undefined)), printChallan: vi.fn(() => of(undefined)), printDlc2: vi.fn(() => of(undefined)) };
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ShipmentPrintService, useValue: printer },
      { provide: MasterDataService, useValue: { options: () => of([{ value: 'b1', label: 'HO PUNE' }]) } }] });
    const f = TestBed.createComponent(ShipmentBookingReport);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const row = { id: 's1', shipmentNumber: 'BC0001-000009', trackingNumber: 'BC0001-000009', bookingDate: '2026-11-30',
      bookingBranchId: 'b1', senderName: 'Asha', senderContact: '9800000001', fromCity: 'PUNE', pickupPincode: '411030',
      receiverName: 'Ravi', receiverContact: '9800000002', toCity: 'MUMBAI', deliveryPincode: '400001',
      forwardAwb: '1490811', forwardProvider: 'DELHIVERY', forwarderNumber: null, status: 'BOOKED', paymentModeId: 'pm',
      deliveryType: 'DOOR', chargeableWeight: 1, netAmount: 90, totalCommission: null, commissionOnBasicFreight: null,
      branchCommissionOnOtherAmount: null, companyCommissionOnBasicFreight: null, version: 0 };
    http.expectOne((r) => r.url.includes('/shipments'))
      .flush({ data: { content: [row], page: 0, size: 20, totalElements: 1, totalPages: 1 } });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-awb]')?.textContent).toContain('BC0001-000009');
    expect(el.querySelector('[data-forwarder]')?.textContent).toContain('1490811 (DELHIVERY)');
    expect(el.querySelectorAll('thead th').length).toBeGreaterThanOrEqual(16);
    expect(el.textContent).toContain('411030');
    expect(el.textContent).toContain('HO PUNE');
    expect(el.textContent).toContain('MUMBAI');
    expect(el.textContent).toContain('400001');
    (el.querySelector('[data-delivery-challan] button') as HTMLButtonElement).click();
    expect(printer.printChallan).toHaveBeenCalledWith('s1');
    (el.querySelector('[data-dlc2] button') as HTMLButtonElement).click();
    expect(printer.printDlc2).toHaveBeenCalledWith('s1');
    (el.querySelector('[data-shipment-copy] button') as HTMLButtonElement).click();
    (el.querySelector('[data-print-label] button') as HTMLButtonElement).click();
    expect(printer.printCopy).toHaveBeenCalledWith('s1');
    expect(printer.printLabels).toHaveBeenCalledWith('s1');
  });
});
