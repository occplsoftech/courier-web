import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ShipmentBookingReport, boxSizes, forwarderNumbers } from './shipment-booking-report';
import { ShipmentPrintService } from './shipment-print.service';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';

describe('Shipment Booking report', () => {
  it('lists the courier partner AWB and the co-loader number as forwarder numbers', () => {
    expect(forwarderNumbers({ forwardAwb: '1490811', forwardProvider: 'DELHIVERY', forwarderNumber: 'CL-7' }))
      .toEqual(['1490811 (DELHIVERY)', 'CL-7']);
    expect(forwarderNumbers({ forwardAwb: null, forwardProvider: null, forwarderNumber: null })).toEqual([]);
  });

  it('writes each box size, with the count when there are several', () => {
    expect(boxSizes({ boxes: [{ quantity: 2, lengthCm: 30, widthCm: 20, heightCm: 10 }, { quantity: 1, lengthCm: 12.5, heightCm: 5 }] }))
      .toBe('30 × 20 × 10 (2), 12.5 × – × 5');
    expect(boxSizes({})).toBe('');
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
      receiverName: 'Ravi', receiverContact: '9800000002', toCity: 'MUMBAI', deliveryState: 'MAHARASHTRA', deliveryPincode: '400001',
      forwardAwb: '1490811', forwardProvider: 'DELHIVERY', forwarderNumber: null, status: 'BOOKED', paymentModeId: 'pm',
      deliveryType: 'DOOR', chargeableWeight: 2, numberOfPackages: 2, actualWeight: 1.5, boxes: [{ quantity: 2, lengthCm: 30, widthCm: 20, heightCm: 10 }], netAmount: 90, totalCommission: null, commissionOnBasicFreight: null,
      branchCommissionOnOtherAmount: null, companyCommissionOnBasicFreight: null, version: 0 };
    http.expectOne((r) => r.url.includes('/shipments'))
      .flush({ data: { content: [row], page: 0, size: 20, totalElements: 1, totalPages: 1 } });
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-awb]')?.textContent).toContain('BC0001-000009');
    expect(el.querySelector('[data-forwarder]')?.textContent).toContain('1490811 (DELHIVERY)');
    expect(el.querySelectorAll('thead th').length).toBe(el.querySelectorAll('tbody tr:first-child td').length);
    expect(el.querySelector('[data-qty]')?.textContent).toBe('2');
    expect(el.querySelector('[data-boxes]')?.textContent).toBe('30 × 20 × 10 (2)');
    expect(el.querySelector('[data-weight]')?.textContent).toBe('1.500');
    expect(el.querySelector('[data-chargeable]')?.textContent).toBe('2.000');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    (el.querySelector('[data-qty]') as HTMLElement).click();
    expect(navigate).not.toHaveBeenCalled();
    // AWB and tracking no. open the shipment in a new tab: the browser follows the link, the report stays put.
    expect(el.querySelector('[data-awb]')?.getAttribute('href')).toBe('/shipments/s1');
    expect(el.querySelector('[data-awb]')?.getAttribute('target')).toBe('_blank');
    expect(el.querySelector('[data-forwarder] a')?.getAttribute('href')).toBe('/shipments/s1');
    expect(el.querySelector('[data-forwarder] a')?.getAttribute('target')).toBe('_blank');
    expect(el.textContent).toContain('411030');
    expect(el.textContent).toContain('HO PUNE');
    expect(el.textContent).toContain('MUMBAI');
    const heads = Array.from(el.querySelectorAll('thead th')).map((h) => h.textContent!.trim());
    const at = heads.findIndex((h) => h.startsWith('Destination State'));
    expect(el.querySelectorAll('tbody tr:first-child td')[at]?.textContent?.trim()).toBe('MAHARASHTRA');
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

  it('shows the current branch, and once delivered the delivery operator and the last branch', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: MasterDataService, useValue: { options: () => of([{ value: 'b1', label: 'HO PUNE' }, { value: 'b2', label: 'LATUR' }]) } }] });
    const f = TestBed.createComponent(ShipmentBookingReport);
    f.detectChanges();
    const row = (status: string, more = {}) => ({ id: status, shipmentNumber: status, bookingDate: '2026-12-20', bookingBranchId: 'b1', currentLocationId: 'b1', status, ...more });
    TestBed.inject(HttpTestingController).expectOne((r) => r.url.includes('/shipments')).flush({ data: { content: [
      row('BOOKED', { currentLocationId: null }), row('IN_SCAN', { currentLocationId: 'b2' }), row('DISPATCHED', { nextLocationId: 'b2' }),
      row('OUT_FOR_DELIVERY', { currentLocationId: 'b2' }), row('DELIVERED', { currentLocationId: 'b2', deliveredBy: 'Ravi Patil' }), row('CANCELLED'), row('FORWARDED')
    ], page: 0, size: 20, totalElements: 7, totalPages: 1 } });
    f.detectChanges();
    const cells = (attr: string) => Array.from((f.nativeElement as HTMLElement).querySelectorAll(`tbody [${attr}]`)).map((e) => e.textContent!.trim());
    expect(cells('data-current-branch')).toEqual(['HO PUNE', 'LATUR', 'In transit to LATUR', 'Out for delivery from LATUR', 'Last branch: LATUR', '—', 'With courier, sent from HO PUNE']);
    expect(cells('data-operator')).toEqual(['—', '—', '—', '—', 'Ravi Patil', '—', '—']);
    const heads = Array.from((f.nativeElement as HTMLElement).querySelectorAll('thead th')).map((h) => h.textContent!.trim());
    expect(heads.findIndex((h) => h.startsWith('Current Branch'))).toBe(heads.findIndex((h) => h.startsWith('Delivery Operator')) + 1);
  });

  it('ticks cash bookings only, keeps them while filtering, and opens one bill for them; the payment mode filter is sent', () => {
    const printer = { openCashBill: vi.fn() };
    const notify = { error: vi.fn(), info: vi.fn() };
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ShipmentPrintService, useValue: printer },
      { provide: NotificationService, useValue: notify },
      { provide: AuthService, useValue: { user: () => ({ branchId: null }), hasAnyRole: () => true } },
      { provide: MasterDataService, useValue: { options: (k: string) => of(k === 'payment-modes'
        ? [{ value: 'cash', label: 'Paid' }, { value: 'credit', label: 'Credit' }] : []) } }] });
    const f = TestBed.createComponent(ShipmentBookingReport);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const row = (id: string, paymentModeId: string, status = 'BOOKED') => ({ id, shipmentNumber: id.toUpperCase(), bookingDate: '2026-12-20', paymentModeId, status, netAmount: 84 });
    const answer = (rows: object[]) => { http.expectOne((r) => r.url.includes('/shipments')).flush({ data: { content: rows, page: 0, size: 20, totalElements: rows.length, totalPages: 1 } }); f.detectChanges(); };
    answer([row('s1', 'cash'), row('s2', 'credit'), row('s3', 'cash', 'CANCELLED'), row('s4', 'cash')]);
    const el = f.nativeElement as HTMLElement;
    const ticks = () => Array.from(el.querySelectorAll<HTMLInputElement>('tbody input[type=checkbox]'));
    expect(ticks()).toHaveLength(2);
    ticks()[1].click();
    f.detectChanges();
    f.componentInstance.onFilter({ paymentModeId: 'cash' });
    answer([row('s5', 'cash')]);
    el.querySelector<HTMLInputElement>('thead input[type=checkbox]')!.click();
    f.detectChanges();
    expect(el.querySelector('[data-picked]')?.textContent).toContain('168.00');
    f.componentInstance.combinedBill();
    expect(printer.openCashBill).toHaveBeenCalledWith(expect.objectContaining({ shipmentIds: ['s4', 's5'] }));
    f.componentInstance.onChoose({ rows: Array.from({ length: 49 }, (_, i) => row('x' + i, 'cash')) as never, selected: true });
    expect(notify.error).toHaveBeenCalled();
    printer.openCashBill.mock.calls[0][0].created();
    f.detectChanges();
    expect(el.querySelector('[data-picked]')).toBeNull();

    f.componentInstance.onFilter({ paymentModeId: 'cash' });
    http.expectOne((r) => r.params.get('paymentModeId') === 'cash');
  });
});
