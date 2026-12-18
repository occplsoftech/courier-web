import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { PodOverride } from '@core/models/shipment.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { PodVerification, ProofPhoto } from '@core/models/pod.model';

/** What the company admin enters to add a POD on the shipment page. */
export interface AddPodInput {
  photo: File;
  signature: File | null;
  receiverName: string;
  deliveryDate: string;
  remark: string | null;
}

/** Proof of Delivery on the shipment page: the photo, who overrode it when it was delivered
 *  without one, and the app's capture details (time, map link or "Location not available",
 *  and a chip when the phone's clock disagreed with the server's). The company admin can add
 *  a POD here (which marks a shipment not yet delivered as delivered) or remove the current one. */
@Component({
  selector: 'app-shipment-pod-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, UiCard, UiButton],
  template: `
    @if (photoUrl() || override() || verification()?.capturedAt || proofPhotos().length || canManage()) {
      <app-card [title]="delivered() || canManage() ? 'Proof of Delivery' : 'Delivery photos'" [subtitle]="deliveredAt() ? ('Delivered ' + (deliveredAt() | date: 'medium')) : ''">
        @if (photoUrl(); as url) { <img class="pc__img" [src]="url" alt="Proof of delivery photo" /> }
        @if (signatureUrl(); as sig) { <img class="pc__sig" [src]="sig" alt="Receiver's signature" /> }
        @if (canManage() && !photoUrl() && !adding()) {
          <p class="pc__empty" data-pod-empty>No POD photo on this shipment.</p>
        }
        @if (canManage()) {
          @if (adding()) {
            <form class="pc__form" data-pod-form (submit)="$event.preventDefault(); submit()">
              @if (!delivered()) {
                <p class="pc__hint">Adding the POD marks this shipment <strong>Delivered</strong> on the date below.</p>
              }
              <label class="pc__fld"><span>POD photo *</span>
                <input type="file" accept="image/*,application/pdf" data-pod-photo (change)="photo.set(file($event))" /></label>
              <label class="pc__fld"><span>Signature (optional)</span>
                <input type="file" accept="image/*" data-pod-signature (change)="signature.set(file($event))" /></label>
              <label class="pc__fld"><span>Receiver name *</span>
                <input class="pc__in" maxlength="150" data-pod-receiver [value]="receiver()" (input)="receiver.set(val($event))" /></label>
              <label class="pc__fld"><span>Delivered on *</span>
                <input class="pc__in" type="date" data-pod-date [max]="today" [value]="date()" (input)="date.set(val($event))" /></label>
              <label class="pc__fld pc__fld--wide"><span>Remark</span>
                <input class="pc__in" maxlength="500" data-pod-remark [value]="remark()" (input)="remark.set(val($event))" /></label>
              <div class="pc__bar">
                <app-button icon="cloud_upload" type="submit" data-pod-save [loading]="busy()" [disabled]="!valid()">Save POD</app-button>
                <app-button variant="stroked" [disabled]="busy()" (pressed)="adding.set(false)">Cancel</app-button>
              </div>
            </form>
          } @else {
            <div class="pc__bar">
              <app-button [variant]="photoUrl() ? 'stroked' : 'primary'" icon="add_a_photo" data-pod-add (pressed)="startAdd()">
                {{ photoUrl() ? 'Replace POD' : 'Add POD' }}</app-button>
              @if (photoUrl()) {
                <app-button variant="stroked" icon="delete" data-pod-remove [loading]="busy()" (pressed)="removePod.emit()">Remove POD</app-button>
              }
            </div>
          }
        }
        @if (override(); as o) {
          @if (o.reason === 'COURIER_PARTNER') {
            <p class="pc__override">Delivered without POD — by the courier partner, {{ o.at | date: 'dd MMM yyyy, h:mm a' }}</p>
          } @else {
            <p class="pc__override">Delivered without POD — office override by {{ o.byName }}, {{ o.at | date: 'dd MMM yyyy, h:mm a' }}</p>
          }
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
    .pc__sig { display:block; margin-top:10px; max-width:240px; max-height:120px; border-radius:var(--r-field); border:1px solid var(--surface-border); background:#fff; }
    .pc__empty { margin:0; font:400 15px var(--font-sans); color:var(--content-muted); }
    .pc__hint { grid-column:1 / -1; margin:0; padding:8px 12px; border-radius:8px; background:#fff6e0; color:#8a5a00; font:400 15px var(--font-sans); }
    .pc__form { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:12px 16px; margin-top:12px; }
    .pc__fld { display:flex; flex-direction:column; gap:4px; font:500 14px var(--font-sans); color:var(--content-muted); min-width:0; }
    .pc__fld--wide { grid-column:1 / -1; }
    .pc__in { padding:8px 10px; font-size:16px; border:1px solid var(--surface-border); border-radius:8px; background:var(--surface); color:var(--content-fg); }
    .pc__bar { grid-column:1 / -1; display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
    @media (max-width:600px) { .pc__form { grid-template-columns:1fr; } }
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
  readonly signatureUrl = input<string | null>(null);
  /** The company admin may add or remove the POD (any status short of cancelled / returned). */
  readonly canManage = input(false);
  /** The consignee's name, prefilled as the receiver. */
  readonly defaultReceiver = input<string | null>(null);
  /** True while the page saves; the page sets it back to false when done. */
  readonly busy = input(false);
  readonly addPod = output<AddPodInput>();
  readonly removePod = output<void>();

  protected readonly today = isoToday();
  readonly adding = signal(false);
  readonly photo = signal<File | null>(null);
  readonly signature = signal<File | null>(null);
  readonly receiver = signal('');
  readonly date = signal(this.today);
  readonly remark = signal('');
  readonly valid = computed(() => !!this.photo() && !!this.receiver().trim() && !!this.date() && this.date() <= this.today);

  constructor() {
    // Close the form once the saved POD comes back from the page.
    effect(() => { this.photoUrl(); this.adding.set(false); });
  }

  startAdd(): void {
    this.photo.set(null);
    this.signature.set(null);
    this.receiver.set(this.defaultReceiver() ?? '');
    this.date.set(this.today);
    this.remark.set('');
    this.adding.set(true);
  }

  submit(): void {
    const photo = this.photo();
    if (!photo || !this.valid() || this.busy()) return;
    this.addPod.emit({ photo, signature: this.signature(), receiverName: this.receiver().trim(), deliveryDate: this.date(),
      remark: this.remark().trim() || null });
  }

  protected file(e: Event): File | null {
    return (e.target as HTMLInputElement).files?.[0] ?? null;
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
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

/** Today's date in India as yyyy-MM-dd (the delivered date cannot be later). */
function isoToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
