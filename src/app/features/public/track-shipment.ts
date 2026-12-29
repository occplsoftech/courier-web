import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse, HttpContext } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { StatusBadge } from '@shared/components/status-badge/status-badge';
import { BUSINESS, PUBLIC_PAGE_LINKS } from './public-page.content';

interface PublicTrackEvent {
  status: string; changedAt: string | null;
  /** A failed attempt, a new try or part of a return, in words, with the fixed reason; null for an ordinary step. */
  step?: string | null; title?: string | null; reason?: string | null;
}
interface PublicTrackResult {
  trackingNumber: string;
  shipmentNumber: string;
  status: string;
  bookingDate: string | null;
  expectedDeliveryDate: string | null;
  fromCity: string | null;
  toCity: string | null;
  timeline: PublicTrackEvent[];
  /** The outside courier delivering it (booked through the customer portal); null for an OCCPL shipment. */
  carrier?: string | null;
  latestStatus?: string | null;
  latestLocation?: string | null;
  /** The company the shipment belongs to, shown as the page's brand. */
  companyName?: string | null;
  /** That company's logo (an image data URL or link), or null. */
  companyLogo?: string | null;
  /** The branch the shipment is at now (name, city). */
  currentLocation?: string | null;
  /** "Undelivered (attempt 2)" or "Returning to sender (RTO)" while that is what is happening; else null. */
  currentStep?: string | null;
  currentTitle?: string | null;
  currentReason?: string | null;
}

/** Status codes in the words a customer reads. */
const STATUS_LABELS: Record<string, string> = {
  BOOKED: 'Booked',
  READY_FOR_MANIFEST: 'Ready for dispatch',
  MANIFEST_CREATED: 'Manifested',
  DISPATCHED: 'Dispatched',
  IN_SCAN: 'Arrived at branch',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  RETURNED: 'Returned to sender',
  CANCELLED: 'Cancelled',
  FORWARDED: 'Handed to partner courier'
};

/** "OUT_FOR_DELIVERY" → "Out for delivery"; an unknown code is tidied the same way. */
export function statusLabel(code: string | null | undefined): string {
  if (!code) return '';
  return STATUS_LABELS[code] ?? code.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
}
/** One delivery proof photo (all attempts, newest first). */
export interface PublicTrackProofPhoto {
  url: string;
  capturedAt?: string | null;
  /** False for a photo from an earlier, failed delivery attempt. */
  currentAttempt?: boolean | null;
}
/** Proof of delivery on `POST /track/{number}/verify`; links are short-lived. */
export interface PublicTrackPod {
  photoUrl: string | null;
  signatureUrl: string | null;
  deliveredBy: string | null;
  deliveredAt: string | null;
  receivedBy?: string | null;
  proofPhotos?: PublicTrackProofPhoto[] | null;
}
/** What `POST /track/{number}/verify` unlocks. */
export interface PublicTrackDetail {
  senderName: string | null;
  senderAddress: string | null;
  senderContact: string | null;
  receiverName: string | null;
  receiverAddress: string | null;
  receiverContact: string | null;
  pod: PublicTrackPod | null;
}

/** Public (no-login) Track Shipment — reached from the login screen so anyone with an
 *  AWB/tracking or shipment number can see its status without an account. Calls the
 *  redacted `GET /track/{number}` endpoint (see `PublicTrackController` on the backend) —
 *  no bearer token attached, none required. Accepts an optional `?q=` so a shared tracking
 *  link (`/track-shipment?q=AWB123`) runs the search immediately.
 *
 *  Sender, receiver, proof of delivery and all proof photos are personal: they come only from
 *  `POST /track/{number}/verify`, after the last 4 digits of the receiver's phone (rate-limited). */
@Component({
  selector: 'app-track-shipment',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, DatePipe, UiInput, UiButton, StatusBadge],
  template: `
    <div class="pub">
      <header class="pub__bar">
        @if (result()?.companyName; as company) {
          <span class="pub__brand pub__brand--company">
            @if (result()?.companyLogo; as logo) { <img class="pub__logo" [src]="logo" [alt]="company" /> }
            <span>{{ company }}</span>
          </span>
        } @else {
          <a class="pub__brand" routerLink="/home">{{ business.brandName }}</a>
        }
        <a class="pub__signin" routerLink="/login">Sign in</a>
      </header>

      <main class="pub__main app-card">
        <h1 class="text-display">Track Shipment</h1>
        <p class="pub__intro text-body">Enter your Shipment No. or Forwarder No. to see its current status.</p>

        <div class="track__row">
          <app-input [control]="searchControl" label="Shipment No. / Forwarder No." placeholder="Shipment No. or Forwarder No."
                     (keydown.enter)="track()" />
          <app-button icon="search" [loading]="searching()" (pressed)="track()">Track</app-button>
        </div>

        @if (notFound()) {
          <p class="track__empty">No shipment matches "{{ lastQuery() }}". Check the number and try again.</p>
        }

        @if (result(); as r) {
          <section class="track__result">
            <div class="track__result-head">
              <div>
                <!-- Our shipments show the shipment number; one a partner courier tracks shows its number. -->
                <p class="text-caption">{{ r.carrier ? 'Tracking No.' : 'Shipment No.' }}</p>
                <p class="track__number">{{ r.carrier ? r.trackingNumber : (r.shipmentNumber || r.trackingNumber) }}</p>
              </div>
              <app-status-badge [value]="r.status" [label]="r.currentTitle || label(r.status)" [tone]="r.currentTitle ? 'danger' : null" />
            </div>
            @if (r.currentReason) { <p class="track__latest"><span class="text-caption">Why it was not delivered</span> {{ r.currentReason }}</p> }
            <div class="track__grid">
              @if (r.carrier) {
                <div><p class="text-caption">Reference</p><p>{{ r.shipmentNumber || '—' }}</p></div>
                <div><p class="text-caption">Delivered by</p><p>{{ r.carrier }}</p></div>
              }
              <div><p class="text-caption">From</p><p>{{ r.fromCity || '—' }}</p></div>
              <div><p class="text-caption">To</p><p>{{ r.toCity || '—' }}</p></div>
              <div><p class="text-caption">Booking Date</p><p>{{ r.bookingDate || '—' }}</p></div>
              @if (r.expectedDeliveryDate) {
                <div><p class="text-caption">Expected Delivery</p><p>{{ r.expectedDeliveryDate }}</p></div>
              }
              @if (r.currentLocation && r.status !== 'DELIVERED') {
                <div><p class="text-caption">Now at</p><p>{{ r.currentLocation }}</p></div>
              }
            </div>

            @if (r.latestStatus || r.latestLocation) {
              <p class="track__latest"><span class="text-caption">Latest update</span>
                {{ r.latestStatus || '' }}@if (r.latestStatus && r.latestLocation) { · }{{ r.latestLocation || '' }}</p>
            }
            @if (r.timeline.length) {
              <div class="track__timeline">
                <p class="text-caption">Timeline</p>
                <ul>
                  @for (event of r.timeline; track $index) {
                    <li [class.track__timeline-bad]="event.step === 'UNDELIVERED'"><span class="track__timeline-status">{{ event.title || label(event.status) }}{{ event.reason ? ': ' + event.reason : '' }}</span>
                        <span class="track__timeline-date">{{ event.changedAt ? (event.changedAt | date: 'medium') : '' }}</span></li>
                  }
                </ul>
              </div>
            }

            @if (!r.carrier && !detail()) {
              <form class="pod" (submit)="$event.preventDefault(); showDetail()">
                <p class="text-caption">Sender, receiver and delivery photos</p>
                <p class="pod__note">Enter the last 4 digits of the receiver's phone number to see them.</p>
                <div class="track__row">
                  <app-input [control]="phoneControl" label="Receiver's phone, last 4 digits" placeholder="1234"
                             type="tel" [maxLength]="4" (keydown.enter)="showDetail()" />
                  <app-button icon="lock_open" [loading]="verifying()" (pressed)="showDetail()">Show details</app-button>
                </div>
                @if (detailError(); as e) { <p class="pod__error" role="alert">{{ e }}</p> }
              </form>
            }
            @if (detail(); as d) {
              <div class="pod track__grid">
                <div><p class="text-caption">Sender</p>
                  <p>{{ d.senderName || '—' }}<br />{{ d.senderAddress }}<br />{{ d.senderContact }}</p></div>
                <div><p class="text-caption">Receiver</p>
                  <p>{{ d.receiverName || '—' }}<br />{{ d.receiverAddress }}<br />{{ d.receiverContact }}</p></div>
              </div>
            }
            @if (detail()?.pod; as p) {
              <div class="pod">
                <p class="text-caption">{{ r.status === 'DELIVERED' ? 'Proof of delivery' : 'Delivery photos' }}</p>
                @if (p.deliveredAt || p.receivedBy || p.deliveredBy) {
                  <div class="pod__facts">
                    @if (p.deliveredAt) { <p><span class="text-caption">Delivered on</span> {{ p.deliveredAt | date: 'medium' }}</p> }
                    @if (p.receivedBy) { <p><span class="text-caption">Received by</span> {{ p.receivedBy }}</p> }
                    @if (p.deliveredBy) { <p><span class="text-caption">Delivered by</span> {{ p.deliveredBy }}</p> }
                  </div>
                }
                @if (p.photoUrl) { <img class="pod__img" [src]="p.photoUrl" alt="Proof of delivery photo" /> }
                @if (p.signatureUrl) { <img class="pod__img pod__img--sig" [src]="p.signatureUrl" alt="Receiver's signature" /> }
                @if (p.proofPhotos?.length) {
                  <p class="text-caption">Proof photos</p>
                  <div class="pod__grid">
                    @for (ph of p.proofPhotos; track ph.url) {
                      <a class="pod__thumb" [href]="ph.url" target="_blank" rel="noopener">
                        <img [src]="ph.url" alt="Proof photo" />
                        @if (ph.capturedAt) { <span>{{ ph.capturedAt | date: 'dd MMM, h:mm a' }}</span> }
                        @if (ph.currentAttempt === false) { <span>Earlier attempt</span> }
                      </a>
                    }
                  </div>
                }
                @if (!p.photoUrl && !p.signatureUrl && !p.proofPhotos?.length) {
                  <p class="pod__note">No delivery photo was uploaded for this shipment.</p>
                }
              </div>
            } @else if (detail() && r.status === 'DELIVERED') {
              <div class="pod">
                <p class="text-caption">Proof of delivery</p>
                <p class="pod__note">Proof of delivery is not available for this shipment yet.</p>
              </div>
            }
          </section>
        }
      </main>

      <footer class="pub__footer">
        <nav class="pub__links">
          @for (link of links; track link.key) {
            <a [routerLink]="'/' + link.key">{{ link.label }}</a>
          }
        </nav>
        <p class="text-caption">© {{ year }} {{ business.legalName }}. All rights reserved.</p>
      </footer>
    </div>
  `,
  styles: [`
    .pub { min-height:100vh; display:flex; flex-direction:column; background:var(--surface-muted); }
    .pub__bar { display:flex; align-items:center; justify-content:space-between; padding:20px 24px; }
    .pub__brand { font:700 21px var(--font-display); color:var(--content-fg); text-decoration:none; letter-spacing:-.01em; }
    .pub__brand--company { display:inline-flex; align-items:center; gap:10px; min-width:0; }
    .pub__logo { height:40px; max-width:140px; object-fit:contain; }
    .pub__signin { font:600 16px var(--font-sans); color:var(--brand-600); text-decoration:none; }
    .pub__main { flex:1; width:100%; max-width:640px; margin:0 auto; padding:40px 44px 56px; }
    .pub__intro { color:var(--content-muted); margin-top:8px; margin-bottom:24px; }
    .pub__footer { padding:28px 24px 40px; display:flex; flex-direction:column; align-items:center; gap:14px; text-align:center; }
    .pub__links { display:flex; flex-wrap:wrap; justify-content:center; gap:8px 18px; max-width:720px; }
    .pub__links a { font:500 16px var(--font-sans); color:var(--content-muted); text-decoration:none; }
    .pub__links a:hover { color:var(--brand-600); text-decoration:underline; }
    .track__row { display:flex; gap:12px; align-items:flex-end; }
    .track__row app-input { flex:1; }
    .track__empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:16px 0 0; }
    .track__result { margin-top:28px; padding-top:24px; border-top:1px solid var(--surface-border); }
    .track__result-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; }
    .track__number { font:700 21px var(--font-display); color:var(--content-fg); margin:2px 0 0; }
    .track__grid { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
    .track__grid p:last-child { font:600 17px var(--font-sans); color:var(--content-fg); margin:2px 0 0; }
    .track__latest { margin:16px 0 0; font:600 17px var(--font-sans); color:var(--content-fg); display:flex; flex-direction:column; gap:2px; }
    .track__timeline { margin-top:24px; }
    .track__timeline ul { list-style:none; margin:8px 0 0; padding:0; display:flex; flex-direction:column; gap:10px; }
    .track__timeline li { display:flex; align-items:center; justify-content:space-between; padding:10px 14px;
      background:var(--surface-muted); border-radius:10px; }
    .track__timeline-status { font:700 16px var(--font-sans); color:var(--content-fg); }
    .track__timeline-bad .track__timeline-status { color:var(--danger); }
    .track__timeline-date { font:500 15px var(--font-sans); color:var(--content-muted); }
    .pod.track__grid { display:grid; }
    .pod { margin-top:24px; padding-top:20px; border-top:1px solid var(--surface-border); display:flex; flex-direction:column; gap:12px; }
    .pod__note { font:400 16px var(--font-sans); color:var(--content-muted); margin:0; }
    .pod__error { font:500 15px var(--font-sans); color:var(--danger-600, #c62828); margin:0; }
    .pod__facts { display:flex; flex-direction:column; gap:6px; }
    .pod__facts p { margin:0; font:600 16px var(--font-sans); color:var(--content-fg); display:flex; flex-direction:column; }
    .pod__img { max-width:100%; border-radius:10px; border:1px solid var(--surface-border); }
    .pod__img--sig { max-height:160px; object-fit:contain; background:#fff; }
    .pod__grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(140px, 1fr)); gap:12px; }
    .pod__thumb { display:flex; flex-direction:column; gap:4px; text-decoration:none; font:400 13px var(--font-sans); color:var(--content-muted); }
    .pod__thumb img { width:100%; aspect-ratio:1; object-fit:cover; border-radius:10px; border:1px solid var(--surface-border); }
    @media (max-width:600px) { .track__row { flex-direction:column; align-items:stretch; } }
    @media (max-width:600px) { .pub__main { padding:28px 20px 40px; } .track__grid { grid-template-columns:1fr; } }
  `]
})
export class TrackShipment {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly business = BUSINESS;
  protected readonly links = PUBLIC_PAGE_LINKS;
  protected readonly year = new Date().getFullYear();
  protected readonly label = statusLabel;

  readonly searchControl = new FormControl('', Validators.required);
  readonly searching = signal(false);
  readonly notFound = signal(false);
  readonly lastQuery = signal('');
  readonly result = signal<PublicTrackResult | null>(null);

  readonly phoneControl = new FormControl('', [Validators.required, Validators.pattern(/^\d{4}$/)]);
  readonly verifying = signal(false);
  readonly detailError = signal<string | null>(null);
  /** Set only after the phone check, for the shipment in `result`. */
  readonly detail = signal<PublicTrackDetail | null>(null);

  private readonly initialQuery = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('q'))),
    { initialValue: null }
  );

  constructor() {
    const q = this.initialQuery();
    if (q) { this.searchControl.setValue(q); this.track(); }
  }

  track(): void {
    const raw = this.searchControl.value?.trim();
    if (!raw) return;
    this.searching.set(true);
    this.notFound.set(false);
    this.result.set(null);
    this.detail.set(null);
    this.detailError.set(null);
    this.phoneControl.reset('');
    this.lastQuery.set(raw);

    this.api.get<PublicTrackResult>(API.publicTrack(encodeURIComponent(raw)), undefined,
        new HttpContext().set(SILENT_ERRORS, true)).subscribe({
      next: (r) => { this.searching.set(false); this.result.set(r); },
      error: (e: HttpErrorResponse) => {
        this.searching.set(false);
        this.notFound.set(true);
        if (e.status !== 404) console.error('Track shipment failed', e);
      }
    });
  }

  showDetail(): void {
    const r = this.result();
    if (!r || this.verifying()) return;
    const code = this.phoneControl.value?.trim() ?? '';
    if (!/^\d{4}$/.test(code)) { this.detailError.set('Enter exactly 4 digits.'); return; }
    this.verifying.set(true);
    this.detailError.set(null);
    this.api.post<PublicTrackDetail>(`${API.publicTrack(encodeURIComponent(r.trackingNumber))}/verify`,
        { phoneLast4: code }, new HttpContext().set(SILENT_ERRORS, true)).subscribe({
      next: (d) => {
        this.verifying.set(false);
        // Another shipment was searched meanwhile: these details are not for it.
        if (this.result() === r) this.detail.set(d);
      },
      error: (e: HttpErrorResponse) => {
        this.verifying.set(false);
        if (this.result() !== r) return;
        this.detailError.set(e.status === 429 ? 'Too many attempts. Please try again later.'
          : (e.error?.message as string | undefined) ?? 'Verification failed. Check the phone number and try again.');
      }
    });
  }
}
