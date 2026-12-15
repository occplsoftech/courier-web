import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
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

function render(roles: string[] = ['COMPANY_ADMIN'], permissions: string[] = []) {
  TestBed.configureTestingModule({
    providers: [
      { provide: PodService, useValue: {
        deliveredWithPod: () => of({ content: [ROW], totalElements: 1, totalPages: 1, number: 0, size: 20 }),
        getLatest: () => of(null), getProofPhotos: () => of([]),
      } },
      { provide: MasterDataService, useValue: { options: () => of([]) } },
      { provide: AuthService, useValue: { hasAnyRole: (r: string[]) => r.some((x) => roles.includes(x)), user: () => null,
        roles: signal(roles), permissions: signal(permissions) } },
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

  describe('deciding on a pending POD', () => {
    const decide = (roles: string[], permissions: string[] = []) => {
      TestBed.resetTestingModule();
      const fixture = render(roles, permissions);
      return (fixture.componentInstance as unknown as { canDecide: () => boolean }).canDecide();
    };
    it('admits a created role only with the Approve tick', () => {
      expect(decide(['JYOTI_ROLE'], ['OPS_POD_REVIEW_READ'])).toBe(false);
      expect(decide(['JYOTI_ROLE'], ['OPS_POD_REVIEW_READ', 'OPS_POD_REVIEW_APPROVE'])).toBe(true);
    });
    it('keeps the company admin deciding and a branch manager not, ticks or no', () => {
      expect(decide(['BRANCH_MANAGER'], ['OPS_POD_REVIEW_APPROVE'])).toBe(false);
      expect(decide(['COMPANY_ADMIN'])).toBe(true);
      expect(decide(['BRANCH_MANAGER'])).toBe(false);
    });
  });
});
