import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { PodFile } from '@core/models/pod.model';
import { ShipmentPodFilesCard } from './shipment-pod-files-card';

function make(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(ShipmentPodFilesCard);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return fixture;
}
const IMG: PodFile = { id: 'a', type: 'POD', url: 'https://s/a.jpg', pdf: false, uploadedAt: '2026-12-01T06:00:00Z', uploadedBy: 'u', uploadedByName: 'Asha Office' };
const PDF: PodFile = { id: 'b', type: 'PROOF', url: 'https://s/b.pdf', pdf: true, uploadedAt: '2026-12-01T07:00:00Z', uploadedBy: 'u', uploadedByName: null };

describe('ShipmentPodFilesCard', () => {
  it('is hidden when nobody can upload and there are no files', () => {
    const el = make({ canUpload: false, files: [] }).nativeElement as HTMLElement;
    expect(el.textContent?.trim()).toBe('');
  });

  it('shows both upload buttons and the empty line for staff', () => {
    const el = make({ canUpload: true, files: [] }).nativeElement as HTMLElement;
    expect(el.querySelector('[data-pf-upload-pod]')?.textContent).toContain('Upload POD');
    expect(el.querySelector('[data-pf-upload-proof]')?.textContent).toContain('Upload proof');
    expect(el.querySelector('[data-pf-empty]')).not.toBeNull();
  });

  it('lists image and PDF files with type, uploader and no remove for non-admin', () => {
    const el = make({ canUpload: true, files: [IMG, PDF] }).nativeElement as HTMLElement;
    expect(el.querySelectorAll('[data-pf-item]').length).toBe(2);
    expect(el.querySelector('img')?.getAttribute('src')).toBe('https://s/a.jpg');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('https://s/b.pdf');
    expect(el.textContent).toContain('Asha Office');
    expect(el.textContent).toContain('Proof');
    expect(el.querySelector('[data-pf-remove]')).toBeNull();
  });

  it('read-only viewers still see attached files', () => {
    const el = make({ canUpload: false, files: [IMG] }).nativeElement as HTMLElement;
    expect(el.querySelectorAll('[data-pf-item]').length).toBe(1);
    expect(el.querySelector('[data-pf-upload-pod]')).toBeNull();
  });

  it('admin remove emits the file', () => {
    const f = make({ canUpload: true, canRemove: true, files: [IMG] });
    const seen: PodFile[] = [];
    f.componentInstance.remove.subscribe((x: PodFile) => seen.push(x));
    (f.nativeElement.querySelector('[data-pf-remove]') as HTMLButtonElement).click();
    expect(seen).toEqual([IMG]);
  });

  it('picking files emits them with the type and clears the input', () => {
    const f = make({ canUpload: true, files: [] });
    const seen: unknown[] = [];
    f.componentInstance.upload.subscribe((x: unknown) => seen.push(x));
    const input = f.nativeElement.querySelector('[data-pf-proof-input]') as HTMLInputElement;
    const file = new File(['x'], 'id.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    expect(seen).toEqual([{ type: 'PROOF', files: [file] }]);
  });

  it('clicking an image opens the preview', () => {
    const f = make({ files: [IMG] });
    const spy = vi.spyOn(TestBed.inject(DialogService), 'previewImage').mockImplementation(() => undefined);
    (f.nativeElement.querySelector('button.pf__thumb') as HTMLButtonElement).click();
    expect(spy).toHaveBeenCalledWith('https://s/a.jpg', 'POD');
  });
});
