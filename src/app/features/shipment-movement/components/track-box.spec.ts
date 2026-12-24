import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { NotificationService } from '@core/services/notification.service';
import { ShipmentService } from '@features/shipment/shipment.service';
import { TrackBox } from './track-box';

describe('TrackBox', () => {
  const shipments = { getByTrackingNumber: vi.fn(), listQuiet: vi.fn() };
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
    expect(shipments.listQuiet).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/shipments', 's1']);
    expect(box.notFound()).toBe(false);
  });

  it('falls back to the search when the exact lookup finds nothing', () => {
    shipments.getByTrackingNumber.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    shipments.listQuiet.mockReturnValue(of({ content: [] }));
    const box = create();
    box.searchControl.setValue('NOPE');
    box.track();
    expect(shipments.listQuiet).toHaveBeenCalled();
    expect(box.notFound()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('says nothing was found, with no error, when the user may not read the list', () => {
    shipments.getByTrackingNumber.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    shipments.listQuiet.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
    const box = create();
    box.searchControl.setValue('NOPE');
    box.track();
    expect(box.notFound()).toBe(true);
    expect(TestBed.inject(NotificationService).error).not.toHaveBeenCalled();
  });
});
