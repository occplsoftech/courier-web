import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentPodCard } from './shipment-pod-card';

function render(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(ShipmentPodCard);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}
const OVERRIDE = { reason: 'OTHER', note: 'receiver signed paper', byUserId: 'u', byName: 'Asha Office', at: '2026-12-01T06:30:00Z' };
const V = { capturedAt: '2026-12-01T06:00:00Z', latitude: 19.07, longitude: 72.87, accuracyM: 12, locationAvailable: true, clockMismatch: false };

describe('ShipmentPodCard', () => {
  it('shows override line', () => {
    const el = render({ override: OVERRIDE, deliveredAt: null, photoUrl: null, verification: null });
    expect(el.textContent).toContain('Delivered without POD — office override by Asha Office, ');
    expect(el.textContent).toContain('receiver signed paper');
  });

  it('shows capture time, map link and accuracy', () => {
    const el = render({ verification: V });
    const a = el.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('https://www.openstreetmap.org/?mlat=19.07&mlon=72.87');
    expect(el.textContent).toContain('12 m');
    expect(el.textContent).toContain('Captured');
    expect(el.textContent).not.toContain('Phone clock was off');
  });

  it('shows Location not available', () => {
    const el = render({ verification: { ...V, locationAvailable: false, latitude: null, longitude: null, accuracyM: null } });
    expect(el.textContent).toContain('Location not available');
    expect(el.querySelector('a')).toBeNull();
  });

  it('shows clock chip', () => {
    const el = render({ verification: { ...V, clockMismatch: true } });
    expect(el.textContent).toContain('Phone clock was off');
  });

  describe('proof photos', () => {
    const P = (o: object = {}) => ({ id: 'p1', url: 'https://x/p1.jpg', capturedAt: '2026-12-02T05:00:00Z', latitude: 18.52, longitude: 73.85,
      accuracyM: 12, locationAvailable: true, uploadedAt: '2026-12-02T05:00:07Z', currentAttempt: true, ...o });

    it('lists proof thumbnails', () => {
      const el = render({ proofPhotos: [P(), P({ id: 'p2', url: 'https://x/p2.jpg', currentAttempt: false })] });
      const imgs = el.querySelectorAll('.pc__proof img');
      expect(el.textContent).toContain('Proof photos');
      expect(imgs.length).toBe(2);
      expect(imgs[1].getAttribute('src')).toBe('https://x/p2.jpg');
      expect(el.textContent).toContain('Earlier attempt');
    });

    it('opens full size with time and map link', () => {
      const spy = vi.fn();
      TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { previewImage: spy } }] });
      const el = render({ proofPhotos: [P(), P({ id: 'p2', url: 'https://x/p2.jpg', locationAvailable: false, latitude: null, longitude: null, accuracyM: null })] });
      (el.querySelectorAll('.pc__proof button')[0] as HTMLElement).click();
      expect(spy).toHaveBeenCalledWith('https://x/p1.jpg', 'Proof photo',
        { capturedAt: '2026-12-02T05:00:00Z', mapUrl: 'https://www.openstreetmap.org/?mlat=18.52&mlon=73.85' });
      (el.querySelectorAll('.pc__proof button')[1] as HTMLElement).click();
      expect(spy).toHaveBeenLastCalledWith('https://x/p2.jpg', 'Proof photo', { capturedAt: '2026-12-02T05:00:00Z', mapUrl: null });
    });

    it('hidden when none', () => {
      const el = render({ photoUrl: 'https://x/pod.jpg', proofPhotos: [] });
      expect(el.querySelector('.pc__img')).not.toBeNull();
      expect(el.textContent).not.toContain('Proof photos');
      expect(el.querySelector('.pc__proof')).toBeNull();
    });
  });

  it('titles the card "Delivery photos" when not delivered', () => {
    const P = { id: 'p1', url: 'https://x/p1.jpg', capturedAt: '2026-12-02T05:00:00Z', latitude: null, longitude: null, accuracyM: null,
      locationAvailable: false, uploadedAt: '2026-12-02T05:00:07Z', currentAttempt: true };
    const el = render({ delivered: false, proofPhotos: [P] });
    expect(el.textContent).toContain('Delivery photos');
    expect(el.textContent).not.toContain('Proof of Delivery');
    expect(render({ proofPhotos: [P] }).textContent).toContain('Proof of Delivery');
  });
});
