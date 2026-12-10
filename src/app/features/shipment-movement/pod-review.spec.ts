import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { NotificationService } from '@core/services/notification.service';
import { PodService } from '@core/services/pod.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { PodReview } from './pod-review';

const ROW = {
  shipmentId: 's1', shipmentNumber: 'TEST002', trackingNumber: '26120001688',
  bookingBranchId: null, deliveryBranchId: null, receiverName: 'Gautam',
  deliveredAt: '2026-12-10T12:17:22Z', photoUrl: 'https://files.test/pod.jpg',
};

function render() {
  TestBed.configureTestingModule({
    providers: [
      { provide: PodService, useValue: {
        deliveredWithPod: () => of({ content: [ROW], totalElements: 1, totalPages: 1, number: 0, size: 20 }),
        getLatest: () => of(null), getProofPhotos: () => of([]),
      } },
      { provide: MasterDataService, useValue: { options: () => of([]) } },
      { provide: AuthService, useValue: { hasAnyRole: () => true, user: () => null } },
      { provide: BreadcrumbService, useValue: { set: vi.fn() } },
      { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: DialogService, useValue: { previewImage: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(PodReview);
  fixture.detectChanges();
  return fixture;
}

describe('PodReview', () => {
  it('shows the whole captured POD photo, so the location stamp along its bottom is not cropped', () => {
    const fixture = render();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('tr.tbl__row--actionable')!.click();
    fixture.detectChanges();
    const img = (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('img[alt="Delivery photo"]')!;
    expect(img.getAttribute('src')).toBe('https://files.test/pod.jpg');
    expect(getComputedStyle(img).objectFit).toBe('contain');
  });
});
