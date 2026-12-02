import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { DatePipe } from '@angular/common';

export interface ImagePreviewData {
  url: string;
  title?: string;
  /** Optional capture details shown under the image: time, and a map link or "Location not available". */
  capture?: { capturedAt: string; mapUrl: string | null };
}

/** A click-to-enlarge preview for one uploaded image (POD photo/signature, etc.) — the
 *  image at natural size, capped to the viewport, with a close button. */
@Component({
  selector: 'app-image-preview-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatIconModule, DatePipe],
  template: `
    <div class="ipd">
      <div class="ipd__head">
        <span class="text-h2">{{ data.title ?? 'Preview' }}</span>
        <div class="ipd__actions">
          <a class="ipd__download" [href]="data.url" [download]="(data.title ?? 'download')" target="_blank"
             rel="noopener" aria-label="Download">
            <mat-icon>download</mat-icon>
          </a>
          <button class="ipd__close" type="button" (click)="ref.close()" aria-label="Close">
            <mat-icon>close</mat-icon>
          </button>
        </div>
      </div>
      <div class="ipd__body">
        <img [src]="data.url" [alt]="data.title ?? 'Preview'" />
      </div>
      @if (data.capture; as c) {
        <div class="ipd__capture">
          <span>Captured {{ c.capturedAt | date: 'dd MMM yyyy, h:mm a' }}</span>
          @if (c.mapUrl) { <a [href]="c.mapUrl" target="_blank" rel="noopener">View on map</a> }
          @else { <span>Location not available</span> }
        </div>
      }
    </div>
  `,
  styles: [`
    .ipd { display:flex; flex-direction:column; max-width:90vw; max-height:90vh; }
    .ipd__head { display:flex; justify-content:space-between; align-items:center; padding:14px 16px; }
    .ipd__actions { display:flex; align-items:center; gap:8px; }
    .ipd__download, .ipd__close { border:none; background:none; cursor:pointer; display:flex; color:var(--content-muted); text-decoration:none; }
    .ipd__download:hover, .ipd__close:hover { color:var(--content-fg); }
    .ipd__capture { display:flex; flex-wrap:wrap; gap:6px 16px; padding:0 16px 16px; font:400 15px var(--font-sans); color:var(--content-muted); }
    .ipd__body { padding:0 16px 16px; overflow:auto; display:flex; justify-content:center; }
    .ipd__body img { max-width:100%; max-height:80vh; object-fit:contain; border-radius:var(--r-field); }
  `]
})
export class ImagePreviewDialog {
  readonly ref = inject(MatDialogRef<ImagePreviewDialog>);
  readonly data = inject<ImagePreviewData>(MAT_DIALOG_DATA);
}
