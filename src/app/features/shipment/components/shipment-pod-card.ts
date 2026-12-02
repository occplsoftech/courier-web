import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { PodOverride } from '@core/models/shipment.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { PodVerification, ProofPhoto } from '@core/models/pod.model';

/** Proof of Delivery on the shipment page: the photo, who overrode it when it was delivered
 *  without one, and the app's capture details (time, map link or "Location not available",
 *  and a chip when the phone's clock disagreed with the server's). */
@Component({
  selector: 'app-shipment-pod-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, UiCard],
  template: `
    @if (photoUrl() || override() || verification()?.capturedAt || proofPhotos().length) {
      <app-card [title]="delivered() ? 'Proof of Delivery' : 'Delivery photos'" [subtitle]="deliveredAt() ? ('Delivered ' + (deliveredAt() | date: 'medium')) : ''">
        @if (photoUrl(); as url) { <img class="pc__img" [src]="url" alt="Proof of delivery photo" /> }
        @if (override(); as o) {
          <p class="pc__override">Delivered without POD — office override by {{ o.byName }}, {{ o.at | date: 'dd MMM yyyy, h:mm a' }}</p>
          @if (o.note) { <p class="pc__note">{{ o.note }}</p> }
        }
        @if (verification(); as v) {
          @if (v.capturedAt) {
            <div class="pc__capture">
              <span>Captured {{ v.capturedAt | date: 'dd MMM yyyy, h:mm a' }}</span>
              @if (mapUrl(); as href) {
                <a [href]="href" target="_blank" rel="noopener">View on map</a>
                @if (v.accuracyM != null) { <span>Accuracy {{ v.accuracyM }} m</span> }
              } @else {
                <span>Location not available</span>
              }
              @if (v.clockMismatch) { <span class="pc__chip">Phone clock was off</span> }
            </div>
          }
        }
        @if (proofPhotos().length) {
          <div class="pc__proof">
            <div class="pc__proof-title">Proof photos</div>
            <div class="pc__proof-row">
              @for (p of proofPhotos(); track p.id) {
                <div class="pc__proof-item">
                  <button type="button" class="pc__thumb" (click)="open(p)" aria-label="Open proof photo full size">
                    <img [src]="p.url" alt="Proof photo" />
                  </button>
                  @if (!p.currentAttempt) { <span class="pc__proof-old">Earlier attempt</span> }
                </div>
              }
            </div>
          </div>
        }
      </app-card>
    }
  `,
  styles: [`
    .pc__img { display:block; max-width:100%; max-height:360px; border-radius:var(--r-field); border:1px solid var(--surface-border); }
    .pc__override { margin:12px 0 0; font:600 16px var(--font-sans); }
    .pc__note { margin:4px 0 0; font:400 15px var(--font-sans); color:var(--content-muted); }
    .pc__capture { display:flex; flex-wrap:wrap; align-items:center; gap:6px 16px; margin-top:12px; font:400 15px var(--font-sans); color:var(--content-muted); }
    .pc__chip { padding:2px 10px; border-radius:999px; background:#fff8e1; border:1px solid #b58900; color:#7a5c00; font:600 14px var(--font-sans); }
    .pc__proof { margin-top:16px; }
    .pc__proof-title { font:600 15px var(--font-sans); color:var(--content-muted); margin-bottom:8px; }
    .pc__proof-row { display:flex; flex-wrap:wrap; gap:12px; }
    .pc__proof-item { display:flex; flex-direction:column; align-items:flex-start; gap:4px; }
    .pc__thumb { padding:0; border:1px solid var(--surface-border); border-radius:var(--r-field); background:none; cursor:pointer; overflow:hidden; display:block; }
    .pc__thumb img { display:block; width:88px; height:88px; object-fit:cover; }
    .pc__proof-old { font:400 13px var(--font-sans); color:var(--content-muted); }
  `]
})
export class ShipmentPodCard {
  readonly photoUrl = input<string | null>(null);
  readonly deliveredAt = input<string | null>(null);
  readonly override = input<PodOverride | null>(null);
  readonly verification = input<PodVerification | null>(null);

  /** False when the shipment is not delivered (e.g. failed attempt): the card is titled "Delivery photos". */
  readonly delivered = input(true);
  readonly proofPhotos = input<ProofPhoto[]>([]);
  private readonly dialogs = inject(DialogService);

  protected open(p: ProofPhoto): void {
    this.dialogs.previewImage(p.url, 'Proof photo', { capturedAt: p.capturedAt, mapUrl: this.osm(p) });
  }

  private osm(p: { locationAvailable?: boolean | null; latitude?: number | null; longitude?: number | null }): string | null {
    if (p.locationAvailable === false || p.latitude == null || p.longitude == null) return null;
    return `https://www.openstreetmap.org/?mlat=${p.latitude}&mlon=${p.longitude}`;
  }

  protected readonly mapUrl = computed(() => {
    const v = this.verification();
    return v ? this.osm(v) : null;
  });
}
