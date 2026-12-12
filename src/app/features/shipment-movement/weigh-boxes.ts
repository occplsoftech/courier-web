import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { startBarcodeCamera } from '@shared/utils/barcode-camera.util';
import { BILLING_CSS } from '@features/vendor-billing/billing-styles';
import { BoxView, WeighSource, weighBody, weighProblem } from '@features/vendor-billing/forwarding.model';
import { ForwardingService } from '@features/vendor-billing/forwarding.service';

/**
 * Operations → Weigh Boxes (vendor billing phase 8): scan a box label, enter what the scale shows and, optionally, its
 * size. A weight typed in by hand needs a photo of the reading; partners are paid on these weights.
 */
@Component({
  selector: 'app-weigh-boxes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule],
  template: `
    <div class="pg">
      <header class="page__head">
        <div><h1 class="text-h1">Weigh Boxes</h1>
          <p class="text-caption">Scan a box, enter its weight and size. Partners are paid on these weights.</p></div>
      </header>
      <section class="card">
        <div class="scan">
          <input #lbl class="in scan__in" id="wb-scan" autocomplete="off" placeholder="Scan or type a box label (e.g. 115451-001)"
                 (keydown.enter)="find(lbl.value); lbl.value = ''; $event.preventDefault()" aria-label="Box label" />
          <button type="button" class="pill" (click)="openCamera()"><mat-icon>photo_camera</mat-icon>Camera</button>
        </div>
        @if (camera()) {
          <div class="cam"><video id="wb-video" playsinline muted></video><p class="sub">{{ cameraMsg() }}</p>
            <button type="button" class="pill" (click)="closeCamera()">Stop camera</button></div>
        }
      </section>

      @if (box(); as b) {
        <section class="card">
          <h2>Box {{ b.label }}</h2>
          @if (b.weighedAt) { <p class="muted">Last weighed {{ b.actualKg | number: '1.0-3' }} kg on {{ b.weighedAt | date: 'd MMM, h:mm a' }}
            ({{ b.weighSource === 'SCALE' ? 'scale' : 'typed in' }}).</p> }
          <div class="seg" role="radiogroup" aria-label="Where the weight comes from">
            <button type="button" role="radio" class="opt" id="wb-scale" [class.on]="source() === 'SCALE'" [attr.aria-checked]="source() === 'SCALE'" (click)="source.set('SCALE')">From the scale</button>
            <button type="button" role="radio" class="opt" id="wb-manual" [class.on]="source() === 'MANUAL'" [attr.aria-checked]="source() === 'MANUAL'" (click)="source.set('MANUAL')">Typed in by hand</button>
          </div>
          <div class="form">
            <label class="fld">Weight (kg)<input class="in" id="wb-kg" type="number" inputmode="decimal" min="0" step="0.001" [value]="kg() ?? ''" (input)="kg.set(num($event))" /></label>
            <label class="fld">Length (cm)<input class="in" type="number" inputmode="decimal" min="0" [value]="l() ?? ''" (input)="l.set(num($event))" /></label>
            <label class="fld">Width (cm)<input class="in" type="number" inputmode="decimal" min="0" [value]="w() ?? ''" (input)="w.set(num($event))" /></label>
            <label class="fld">Height (cm)<input class="in" type="number" inputmode="decimal" min="0" [value]="h() ?? ''" (input)="h.set(num($event))" /></label>
            <label class="fld wide">Photo of the reading {{ source() === 'MANUAL' ? '(needed)' : '(optional)' }}
              <input class="in file" id="wb-photo" type="file" accept="image/jpeg,image/png" capture="environment" (change)="pick($event)" /></label>
          </div>
          @if (error()) { <p class="bad" role="alert">{{ error() }}</p> }
          <div class="head-acts"><button type="button" class="pill pill--main" id="wb-save" [disabled]="busy()" (click)="save()">Save weight</button>
            <button type="button" class="pill" (click)="clear()">Cancel</button></div>
        </section>
      }

      @if (done().length) {
        <section class="card">
          <h2>Weighed now</h2>
          <div class="tw"><table class="t"><thead><tr><th>Box</th><th class="num">Kg</th><th>Size (cm)</th><th>From</th></tr></thead>
            <tbody>@for (d of done(); track d.id) {
              <tr><td><b>{{ d.label }}</b></td><td class="num">{{ d.actualKg | number: '1.0-3' }}</td>
                <td>{{ d.lengthCm != null ? d.lengthCm + ' × ' + d.widthCm + ' × ' + d.heightCm : '—' }}</td>
                <td>{{ d.weighSource === 'SCALE' ? 'Scale' : 'Typed, with photo' }}</td></tr>
            }</tbody></table></div>
        </section>
      }
    </div>
  `,
  styles: [BILLING_CSS + `
    .scan { display: flex; gap: 10px; } .scan__in { flex: 1; border: 2px solid var(--brand-600); font-size: 17px; }
    .cam { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; max-width: 360px; }
    .cam video { width: 100%; aspect-ratio: 4 / 3; background: #000; border-radius: 12px; object-fit: cover; }
    .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; max-width: 460px; margin-bottom: 12px; }
    .opt { border: 1.5px solid var(--surface-border); background: var(--surface); border-radius: 12px; padding: 10px; font: 600 15px var(--font-sans); cursor: pointer; color: var(--content-fg); }
    .opt.on { border-color: var(--brand-600); background: var(--brand-50); color: var(--brand-700); }
    .file { padding-top: 9px; }
    .card .head-acts { margin-top: 12px; }
  `]
})
export class WeighBoxes implements OnInit {
  private readonly api = inject(ForwardingService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly box = signal<BoxView | null>(null);
  protected readonly source = signal<WeighSource>('SCALE');
  protected readonly kg = signal<number | null>(null);
  protected readonly l = signal<number | null>(null);
  protected readonly w = signal<number | null>(null);
  protected readonly h = signal<number | null>(null);
  private photo: File | null = null;
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly done = signal<BoxView[]>([]);
  protected readonly camera = signal(false);
  protected readonly cameraMsg = signal('');
  private stopCamera: (() => void) | null = null;

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Operations' }, { label: 'Weigh Boxes' }]);
    this.destroyRef.onDestroy(() => this.closeCamera());
  }

  protected num(e: Event): number | null {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? null : Number(v);
  }
  protected pick(e: Event): void { this.photo = (e.target as HTMLInputElement).files?.[0] ?? null; }

  protected find(label: string): void {
    const q = label.trim();
    if (!q) return;
    this.error.set(null);
    this.api.boxByLabel(q).subscribe({
      next: (b) => {
        this.closeCamera();
        this.box.set(b);
        this.kg.set(null); this.l.set(b.lengthCm); this.w.set(b.widthCm); this.h.set(b.heightCm);
        this.photo = null;
        setTimeout(() => (document.getElementById('wb-kg') as HTMLInputElement | null)?.focus());
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? `No box ${q}.`)
    });
  }

  protected save(): void {
    const b = this.box();
    if (!b) return;
    const input = { kg: this.kg(), lengthCm: this.l(), widthCm: this.w(), heightCm: this.h(), source: this.source(), photo: this.photo };
    const problem = weighProblem(input);
    if (problem) { this.error.set(problem); return; }
    this.busy.set(true);
    this.error.set(null);
    this.api.weigh(b.id, weighBody(input)).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.done.update((list) => [r, ...list.filter((x) => x.id !== r.id)].slice(0, 50));
        this.notify.success(`${r.label}: ${r.actualKg} kg saved.`);
        this.clear();
        setTimeout(() => (document.getElementById('wb-scan') as HTMLInputElement | null)?.focus());
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.error.set(e.error?.message ?? 'Could not save the weight.'); }
    });
  }
  protected clear(): void { this.box.set(null); this.photo = null; this.error.set(null); }

  protected openCamera(): void {
    this.camera.set(true);
    setTimeout(() => {
      const video = document.getElementById('wb-video') as HTMLVideoElement | null;
      if (!video) return;
      this.stopCamera = startBarcodeCamera(video, (v) => this.find(v), (t) => this.cameraMsg.set(t));
    });
  }
  protected closeCamera(): void { this.stopCamera?.(); this.stopCamera = null; this.camera.set(false); }
}
