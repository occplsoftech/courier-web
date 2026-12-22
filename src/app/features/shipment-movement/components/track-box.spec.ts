import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { NotificationService } from '@core/services/notification.service';
import { ShipmentService } from '@features/shipment/shipment.service';
import { TrackBox } from './track-box';

describe('TrackBox', () => {
  const shipments = { getByTrackingNumber: vi.fn(), list: vi.fn() };
  const router = { navigate: vi.fn() };

  function create(): TrackBox {
    TestBed.configureTestingModule({
      imports: [TrackBox],
      providers: [
        { provide: ShipmentService, useValue: shipments },
        { provide: Router, useValue: router },
        { provide: NotificationService, useValue: { error: vi.fn(), success: vi.fn() } }
      ]
    });
    return TestBed.createComponent(TrackBox).componentInstance;
  }

  beforeEach(() => vi.resetAllMocks());

  it('tracks through the company-wide lookup, so any branch can open any shipment', () => {
    shipments.getByTrackingNumber.mockReturnValue(of({ id: 's1' }));
    const box = create();
    box.searchControl.setValue(' 4002025142511 ');
    box.track();
    expect(shipments.getByTrackingNumber).toHaveBeenCalledWith('4002025142511');
    expect(shipments.list).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/shipments', 's1']);
    expect(box.notFound()).toBe(false);
  });

  it('falls back to the search when the exact lookup finds nothing', () => {
    shipments.getByTrackingNumber.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    shipments.list.mockReturnValue(of({ content: [] }));
    const box = create();
    box.searchControl.setValue('NOPE');
    box.track();
    expect(shipments.list).toHaveBeenCalled();
    expect(box.notFound()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('clears the number and stays in the box once found, ready for the next one; keeps a number not found', () => {
    shipments.getByTrackingNumber.mockReturnValue(of({ id: 's1' }));
    create();
    const f = TestBed.createComponent(TrackBox);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    f.componentInstance.searchControl.setValue('759252');
    f.componentInstance.track();
    expect(f.componentInstance.searchControl.value).toBe('');
    expect(document.activeElement).toBe(f.nativeElement.querySelector('input'));

    shipments.getByTrackingNumber.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    shipments.list.mockReturnValue(of({ content: [] }));
    f.componentInstance.searchControl.setValue('NOPE');
    f.componentInstance.track();
    expect(f.componentInstance.searchControl.value).toBe('NOPE');
    f.nativeElement.remove();
  });
});
