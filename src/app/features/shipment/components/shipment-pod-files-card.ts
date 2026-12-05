import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { PodFile } from '@core/models/pod.model';

/** What the page uploads when staff pick files. */
export interface PodFilesUpload {
  type: 'POD' | 'PROOF';
  files: File[];
}

/** POD and proof files (images or PDF) office staff attach on the tracking page, at any status.
 *  They do not change the status or the POD photo. The company admin can remove one. */
@Component({
  selector: 'app-shipment-pod-files-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, MatIconModule, UiCard, UiButton],
  template: `
    @if (canUpload() || files().length) {
      <app-card title="POD & proof files" [subtitle]="files().length ? files().length + ' file' + (files().length === 1 ? '' : 's') : ''">
        @if (canUpload()) {
          <div class="pf__bar">
            <input #podIn type="file" accept="image/*,application/pdf" multiple hidden data-pf-pod-input
                   (change)="pick($event, 'POD')" />
            <input #proofIn type="file" accept="image/*,application/pdf" multiple hidden data-pf-proof-input
                   (change)="pick($event, 'PROOF')" />
            <app-button icon="upload_file" data-pf-upload-pod [loading]="busy()" [disabled]="busy()" (pressed)="podIn.click()">Upload POD</app-button>
            <app-button variant="stroked" icon="add_photo_alternate" data-pf-upload-proof [disabled]="busy()" (pressed)="proofIn.click()">Upload proof</app-button>
            <span class="pf__hint">Images or PDF, several at once · any status</span>
          </div>
        }
        @if (files().length) {
          <div class="pf__grid">
            @for (f of files(); track f.id) {
              <div class="pf__item" data-pf-item>
                @if (f.pdf) {
                  <a class="pf__thumb pf__thumb--pdf" [href]="f.url" target="_blank" rel="noopener" aria-label="Open PDF">
                    <mat-icon aria-hidden="true">picture_as_pdf</mat-icon><span>PDF</span>
                  </a>
                } @else {
                  <button type="button" class="pf__thumb" (click)="open(f)" [attr.aria-label]="'Open ' + label(f) + ' full size'">
                    <img [src]="f.url" [alt]="label(f)" />
                  </button>
                }
                <div class="pf__meta">
                  <span class="pf__chip" [class.pf__chip--proof]="f.type === 'PROOF'">{{ label(f) }}</span>
                  @if (canRemove()) {
                    <button type="button" class="pf__del" data-pf-remove [disabled]="busy()" (click)="remove.emit(f)"
                            [attr.aria-label]="'Remove ' + label(f)" title="Remove">
                      <mat-icon aria-hidden="true">delete</mat-icon>
                    </button>
                  }
                </div>
                <div class="pf__by">{{ f.uploadedAt | date: 'dd MMM yyyy, h:mm a' }}@if (f.uploadedByName) {<br />{{ f.uploadedByName }}}</div>
              </div>
            }
          </div>
        } @else {
          <p class="pf__empty" data-pf-empty>No POD or proof files attached yet.</p>
        }
      </app-card>
    }
  `,
  styles: [`
    .pf__bar { display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; margin-bottom:12px; }
    .pf__hint { font:400 14px var(--font-sans); color:var(--content-muted); }
    .pf__empty { margin:0; font:400 15px var(--font-sans); color:var(--content-muted); }
    .pf__grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(120px, 1fr)); gap:14px; }
    .pf__item { display:flex; flex-direction:column; gap:6px; min-width:0; }
    .pf__thumb { display:flex; align-items:center; justify-content:center; width:100%; aspect-ratio:1; padding:0; overflow:hidden;
      border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); cursor:pointer; }
    .pf__thumb img { width:100%; height:100%; object-fit:cover; display:block; }
    .pf__thumb--pdf { flex-direction:column; gap:4px; text-decoration:none; color:#c62828; font:600 14px var(--font-sans); }
    .pf__thumb--pdf mat-icon { font-size:40px; width:40px; height:40px; }
    .pf__meta { display:flex; align-items:center; justify-content:space-between; gap:6px; }
    .pf__chip { padding:2px 10px; border-radius:999px; background:#e3f2fd; color:#0d47a1; font:600 13px var(--font-sans); }
    .pf__chip--proof { background:#f3e5f5; color:#6a1b9a; }
    .pf__del { display:inline-flex; padding:4px; border:0; border-radius:6px; background:none; color:var(--content-muted); cursor:pointer; }
    .pf__del:hover:not(:disabled) { color:#c62828; background:#fdecea; }
    .pf__del mat-icon { font-size:20px; width:20px; height:20px; }
    .pf__by { font:400 13px var(--font-sans); color:var(--content-muted); overflow-wrap:anywhere; }
  `]
})
export class ShipmentPodFilesCard {
  readonly files = input<PodFile[]>([]);
  /** Office staff (admin, branch / hub manager, operator) may upload. */
  readonly canUpload = input(false);
  /** Only the company admin removes a file. */
  readonly canRemove = input(false);
  readonly busy = input(false);
  readonly upload = output<PodFilesUpload>();
  readonly remove = output<PodFile>();

  private readonly dialogs = inject(DialogService);

  protected label(f: PodFile): string {
    return f.type === 'PROOF' ? 'Proof' : 'POD';
  }

  protected pick(e: Event, type: 'POD' | 'PROOF'): void {
    const el = e.target as HTMLInputElement;
    const files = Array.from(el.files ?? []);
    el.value = '';
    if (files.length) this.upload.emit({ type, files });
  }

  protected open(f: PodFile): void {
    this.dialogs.previewImage(f.url, this.label(f));
  }
}
