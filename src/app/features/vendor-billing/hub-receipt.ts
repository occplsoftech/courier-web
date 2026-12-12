import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { AuthService } from '@core/auth/auth.service';
import { startBarcodeCamera } from '@shared/utils/barcode-camera.util';
import { BILLING_CSS } from './billing-styles';
import { HubDetail, HubReceipt as Receipt, parseLabels, receiptMessage, stageLabel } from './forwarding.model';
import { ForwardingService } from './forwarding.service';

/**
 * Checking a manifest in at the vendor hub (vendor billing phase 8): scan each box received (gun, camera or typed), see
 * which are still missing, then check in. Boxes not scanned are recorded as short, labels not on the manifest as extra.
 * The vendor of the manifest does this; a company admin may do it for a co-loader or a vendor without a login.
 */
@Component({
  selector: 'app-hub-receipt',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, MatIconModule],
  template: `
    <div class="pg">
      @if (detail(); as d) {
        <header class="page__head">
          <div><h1 class="text-h1">Manifest {{ d.manifest.manifestNumber }}</h1>
            <p class="text-caption">From {{ d.manifest.fromBranch || '—' }} · {{ d.manifest.coLoader || 'our vehicle' }}
              @if (d.manifest.forwardingNumber) { · LR {{ d.manifest.forwardingNumber }} } @if (d.manifest.sealNumber) { · seal {{ d.manifest.sealNumber }} }
              · left {{ d.manifest.dispatchedAt | date: 'd MMM, h:mm a' }} · {{ stage(d.manifest.stage) }}</p></div>
          <div class="head-acts"><a class="pill" [routerLink]="back()"><mat-icon>arrow_back</mat-icon>Back</a></div>
        </header>

        @if (!d.manifest.hubReceivedAt) {
          <section class="card">
            <h2>Scan the boxes you received</h2>
            <div class="scan">
              <input #box class="in scan__in" id="hr-scan" autocomplete="off" placeholder="Scan or type a box label (e.g. 115451-001)"
                     (keydown.enter)="add(box.value); box.value = ''; $event.preventDefault()" aria-label="Box label" />
              <button type="button" class="pill" (click)="openCamera()"><mat-icon>photo_camera</mat-icon>Camera</button>
            </div>
            @if (camera()) {
              <div class="cam"><video id="hr-video" playsinline muted></video><p class="sub">{{ cameraMsg() }}</p>
                <button type="button" class="pill" (click)="closeCamera()">Stop camera</button></div>
            }
            <p class="prog" id="hr-prog"><b>{{ matched() }}</b> of {{ d.boxes.length }} boxes scanned
              @if (unknown().length) { · <span class="bad">{{ unknown().length }} not on this manifest</span> }</p>
            @if (unknown().length) { <p class="sub bad">Not on this manifest: {{ unknown().join(', ') }}</p> }
            @if (error()) { <p class="bad" role="alert">{{ error() }}</p> }
            <div class="head-acts">
              <button type="button" class="pill pill--main" id="hr-done" [disabled]="busy() || !scanned().length" (click)="checkIn()">
                {{ matched() === d.boxes.length && !unknown().length ? 'Check in' : 'Check in with ' + (d.boxes.length - matched()) + ' missing' }}</button>
              @if (scanned().length) { <button type="button" class="pill" (click)="scanned.set([])">Clear scans</button> }
            </div>
          </section>
        } @else {
          <section class="card">
            <h2>Checked in</h2>
            <p class="muted">{{ d.manifest.hubReceivedAt | date: 'd MMM y, h:mm a' }}@if (result(); as r) { · {{ message(r) }} }</p>
            @if (d.exceptions.length) {
              <div class="tw"><table class="t"><thead><tr><th>Box</th><th>Found</th><th>Office</th></tr></thead>
                <tbody>@for (x of d.exceptions; track x.id) {
                  <tr><td class="nw"><b>{{ x.label }}</b></td><td>{{ x.kind === 'SHORT' ? 'Missing (short)' : 'Not on the manifest (extra)' }}</td>
                    <td>{{ x.resolvedAt ? x.resolution : 'Open' }}</td></tr>
                }</tbody></table></div>
            }
          </section>
        }

        <section class="card">
          <h2>Boxes on this manifest ({{ d.boxes.length }})</h2>
          <div class="tw"><table class="t"><thead><tr><th>Box</th><th>Shipment</th><th></th></tr></thead>
            <tbody>@for (b of d.boxes; track b.label) {
              <tr><td class="nw"><b>{{ b.label }}</b></td><td>{{ b.shipmentNumber }}</td>
                <td>@if (b.exception === 'SHORT') { <span class="st" data-s="REJECTED">Short</span> }
                    @else if (has(b.label)) { <span class="st" data-s="RESOLVED">Scanned</span> }</td></tr>
            }</tbody></table></div>
        </section>
      } @else if (error()) { <p class="bad">{{ error() }}</p> } @else { <p class="muted">Loading…</p> }
    </div>
  `,
  styles: [BILLING_CSS + `
    .scan { display: flex; gap: 10px; } .scan__in { flex: 1; border: 2px solid var(--brand-600); font-size: 17px; }
    .prog { margin: 10px 0 4px; font: 400 16px var(--font-sans); }
    .cam { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; max-width: 360px; }
    .cam video { width: 100%; aspect-ratio: 4 / 3; background: #000; border-radius: 12px; object-fit: cover; }
  `]
})
export class HubReceipt implements OnInit {
  private readonly api = inject(ForwardingService);
  private readonly route = inject(ActivatedRoute);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly detail = signal<HubDetail | null>(null);
  protected readonly scanned = signal<string[]>([]);
  protected readonly result = signal<Receipt | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly camera = signal(false);
  protected readonly cameraMsg = signal('');
  private stopCamera: (() => void) | null = null;
  protected readonly stage = stageLabel;
  protected readonly message = receiptMessage;

  private readonly expected = computed(() => {
    const d = this.detail();
    const labels = new Set<string>();
    const single = new Map<string, string>();
    const count = new Map<string, number>();
    d?.boxes.forEach((b) => { labels.add(b.label.toUpperCase()); count.set(b.shipmentNumber, (count.get(b.shipmentNumber) ?? 0) + 1); });
    d?.boxes.forEach((b) => { if (count.get(b.shipmentNumber) === 1) single.set(b.shipmentNumber.toUpperCase(), b.label.toUpperCase()); });
    return { labels, single };
  });
  /** A scan as the box it stands for: a bare shipment number is its only box. */
  private boxOf(l: string): string { const e = this.expected(); return e.labels.has(l) ? l : e.single.get(l) ?? l; }
  protected readonly matched = computed(() => new Set(this.scanned().map((l) => this.boxOf(l)).filter((l) => this.expected().labels.has(l))).size);
  protected readonly unknown = computed(() => this.scanned().filter((l) => !this.expected().labels.has(this.boxOf(l))));
  protected has(label: string): boolean { const u = label.toUpperCase(); return this.scanned().some((l) => this.boxOf(l) === u); }
  protected back(): string { return this.auth.hasAnyRole(['COMPANY_ADMIN']) ? '/vendor-billing/box-exceptions' : '/partner-billing/manifests'; }

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Pickup Delivery Partner Management' }, { label: 'Receive Manifests' }]);
    this.destroyRef.onDestroy(() => this.closeCamera());
    this.load();
  }

  private load(): void {
    this.api.hubDetail(this.route.snapshot.paramMap.get('id')!).subscribe({
      next: (d) => this.detail.set(d),
      error: (e: HttpErrorResponse) => this.error.set(e.error?.message ?? 'Could not open this manifest.')
    });
  }

  protected add(text: string): void {
    const more = parseLabels(text);
    if (more.length) this.scanned.update((cur) => [...cur, ...more.filter((l) => !cur.includes(l))]);
  }

  protected checkIn(): void {
    const d = this.detail();
    if (!d || !this.scanned().length) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.receive(d.manifest.id, this.scanned()).subscribe({
      next: (r) => { this.busy.set(false); this.result.set(r); this.scanned.set([]); this.closeCamera(); this.load(); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.error.set(e.error?.message ?? 'Could not check it in.'); }
    });
  }

  protected openCamera(): void {
    this.camera.set(true);
    setTimeout(() => {
      const video = document.getElementById('hr-video') as HTMLVideoElement | null;
      if (!video) return;
      this.stopCamera = startBarcodeCamera(video, (v) => { this.add(v); this.cameraMsg.set(`Read ${v}`); }, (t) => this.cameraMsg.set(t));
    });
  }
  protected closeCamera(): void { this.stopCamera?.(); this.stopCamera = null; this.camera.set(false); }
}
