import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it } from 'vitest';
import { ImagePreviewData, ImagePreviewDialog } from './image-preview-dialog';

function render(data: ImagePreviewData) {
  TestBed.configureTestingModule({ providers: [
    { provide: MAT_DIALOG_DATA, useValue: data }, { provide: MatDialogRef, useValue: { close: () => undefined } }] });
  const f = TestBed.createComponent(ImagePreviewDialog);
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}
const OSM = 'https://www.openstreetmap.org/?mlat=18.52&mlon=73.85';

describe('ImagePreviewDialog capture details', () => {
  it('shows time and map link', () => {
    const el = render({ url: 'u', capture: { capturedAt: '2026-12-02T05:00:00Z', mapUrl: OSM } });
    expect(el.textContent).toContain('Captured');
    expect(el.querySelector('.ipd__capture a')!.getAttribute('href')).toBe(OSM);
    expect(el.textContent).toContain('View on map');
  });
  it('shows Location not available without a map url', () => {
    const el = render({ url: 'u', capture: { capturedAt: '2026-12-02T05:00:00Z', mapUrl: null } });
    expect(el.textContent).toContain('Location not available');
    expect(el.querySelector('.ipd__capture a')).toBeNull();
  });
  it('shows neither without capture', () => {
    const el = render({ url: 'u' });
    expect(el.textContent).not.toContain('Location not available');
    expect(el.textContent).not.toContain('View on map');
    expect(el.querySelector('.ipd__capture')).toBeNull();
  });
});
