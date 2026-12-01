import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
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
});
