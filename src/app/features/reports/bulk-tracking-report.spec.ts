import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentService } from '../shipment/shipment.service';
import { BulkTrackingReport } from './bulk-tracking-report';

const shipment = (over: object) => ({ id: 's', shipmentNumber: '1', bookingDate: '2026-12-20', bookingBranchId: 'b1', deliveryBranchId: 'b2',
  currentLocationId: 'b1', nextLocationId: null, senderName: 'S', receiverName: 'R', chargeableWeight: 1, netAmount: 10, status: 'BOOKED', ...over });

const cells = (results: object[]) => {
  TestBed.configureTestingModule({ providers: [
    { provide: ShipmentService, useValue: { bulkTrack: () => of({ results }) } },
    { provide: MasterDataService, useValue: { options: () => of([{ value: 'b1', label: 'Pune' }, { value: 'b2', label: 'Nagar' }]) } },
    { provide: NotificationService, useValue: { info: vi.fn(), error: vi.fn() } }] });
  const f = TestBed.createComponent(BulkTrackingReport);
  (f.componentInstance as unknown as { rawInput: string }).rawInput = '1';
  f.componentInstance.track();
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const heads = Array.from(el.querySelectorAll('thead th')).map((h) => h.textContent!.trim());
  return Array.from(el.querySelectorAll('tbody tr')).map((tr) => {
    const td = Array.from(tr.querySelectorAll('td'));
    return (h: string) => td[heads.findIndex((x) => x.startsWith(h))]?.textContent?.trim();
  });
};

describe('BulkTrackingReport', () => {
  it('shows booking branch, who booked, current branch and who delivered', () => {
    const [stock, moving, done] = cells([
      { number: '1', found: true, shipment: shipment({}), bookedBy: 'Asha', deliveredBy: null },
      { number: '2', found: true, shipment: shipment({ status: 'DISPATCHED', nextLocationId: 'b2' }), bookedBy: null, deliveredBy: null },
      { number: '3', found: true, shipment: shipment({ status: 'DELIVERED' }), bookedBy: 'Asha', deliveredBy: 'Ravi' }
    ]);
    expect(stock('Booking Branch')).toBe('Pune');
    expect(stock('Booked By')).toBe('Asha');
    expect(stock('Current Branch')).toBe('Stock at Pune');
    expect(stock('Delivered By')).toBe('—');
    expect(moving('Current Branch')).toBe('In transit to Nagar');
    expect(moving('Booked By')).toBe('—');
    expect(done('Current Branch')).toBe('—');
    expect(done('Delivered By')).toBe('Ravi');
  });

  it('shows the destination and its state, and Not Found spans the rest of the row', () => {
    const [known, unknown] = cells([
      { number: '1', found: true, shipment: shipment({ toCity: 'MUMBAI', deliveryState: 'MAHARASHTRA' }), bookedBy: null, deliveredBy: null },
      { number: '2', found: true, shipment: shipment({}), bookedBy: null, deliveredBy: null }
    ]);
    expect(known('Destination')).toBe('MUMBAI');
    expect(known('Destination State')).toBe('MAHARASHTRA');
    expect(known('Status')).toBeTruthy();
    expect(unknown('Destination State')).toBe('—');
    TestBed.resetTestingModule();
    cells([]);
    const f = TestBed.createComponent(BulkTrackingReport);
    f.componentInstance['results'].set([{ number: 'x', found: false, shipment: null } as never]);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const width = Array.from(el.querySelectorAll<HTMLTableCellElement>('tbody tr:first-child td')).reduce((n, td) => n + td.colSpan, 0);
    expect(width).toBe(el.querySelectorAll('thead th').length);
  });
});
