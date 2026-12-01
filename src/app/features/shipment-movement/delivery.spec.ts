import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { Delivery } from './delivery';
import { ShipmentMovementService } from './shipment-movement.service';
import { ShipmentService } from '@features/shipment/shipment.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { PodService } from '@core/services/pod.service';
import { NotificationService } from '@core/services/notification.service';

function create() {
  const movement = { deliver: vi.fn(() => of({})) };
  const notify = { error: vi.fn(), success: vi.fn() };
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: ShipmentMovementService, useValue: movement },
      { provide: ShipmentService, useValue: { list: vi.fn(() => of({ content: [] })) } },
      { provide: MasterDataService, useValue: { branchDirectory: () => of([]), get: () => of({}), options: () => of([]) } },
      { provide: PodService, useValue: { getLatest: () => of(null) } },
      { provide: NotificationService, useValue: notify }]
  });
  const fixture = TestBed.createComponent(Delivery);
  const c = fixture.componentInstance as any;
  c.shipment.set({ id: 's-1', shipmentNumber: 'SH-1', trackingNumber: 'T-1', receiverName: 'Rahul', status: 'OUT_FOR_DELIVERY' });
  c.form.patchValue({ receiverName: 'Rahul' });
  fixture.detectChanges();
  return { fixture, c, movement, notify, el: fixture.nativeElement as HTMLElement };
}

describe('Delivery: office "Deliver without POD" override', () => {
  it('offers the override only while there is no photo and no usable verification', () => {
    const { c, fixture, el } = create();
    expect(el.textContent).toContain('Deliver without POD');
    c.photo.set(new File(['x'], 'p.jpg'));
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Deliver without POD');
  });

  it('delivers without photo only with a reason', () => {
    const { c, movement, notify } = create();
    c.deliver();
    expect(movement.deliver).not.toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalled();
    c.withoutPod.set(true);
    c.deliver();
    expect(movement.deliver).not.toHaveBeenCalled();
    c.overrideReason.set('PHONE_BROKEN');
    c.deliver();
    expect(movement.deliver).toHaveBeenCalledTimes(1);
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect(body.overrideReason).toBe('PHONE_BROKEN');
    expect(body.overrideNote).toBeNull();
  });

  it('Other needs a note', () => {
    const { c, movement } = create();
    c.withoutPod.set(true);
    c.overrideReason.set('OTHER');
    c.overrideNote.set('   ');
    c.deliver();
    expect(movement.deliver).not.toHaveBeenCalled();
    c.overrideNote.set(' receiver signed paper ');
    c.deliver();
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect(body.overrideReason).toBe('OTHER');
    expect(body.overrideNote).toBe('receiver signed paper');
  });

  it('photo path unchanged: no override fields are sent', () => {
    const { c, movement } = create();
    c.withoutPod.set(true);
    c.overrideReason.set('PHONE_BROKEN');
    c.photo.set(new File(['x'], 'p.jpg'));
    c.deliver();
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect('overrideReason' in body).toBe(false);
    expect('overrideNote' in body).toBe(false);
  });
});
