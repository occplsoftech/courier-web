import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { UiButton } from '@shared/components/ui-button/ui-button';

/** The booking at a glance on the shipment page: where it goes (from → to), how it is paid,
 *  the forwarding number, and which branch and user booked it. */
@Component({
  selector: 'app-booking-summary-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, MatIconModule, UiButton],
  template: `
    <section class="bs" aria-label="Booking summary">
      <div class="bs__route">
        <div class="bs__end" data-bs-from>
          <span class="bs__dot"><mat-icon>trip_origin</mat-icon></span>
          <div class="bs__place">
            <span class="bs__label">From</span>
            <strong class="bs__city">{{ fromCity() || '—' }}</strong>
            @if (fromPincode()) { <span class="bs__pin mono">{{ fromPincode() }}</span> }
          </div>
        </div>

        <div class="bs__track" aria-hidden="true">
          <span class="bs__line"></span>
          <span class="bs__truck"><mat-icon>local_shipping</mat-icon></span>
          <span class="bs__line"></span>
        </div>

        <div class="bs__end bs__end--to" data-bs-to>
          <span class="bs__dot bs__dot--to"><mat-icon>location_on</mat-icon></span>
          <div class="bs__place">
            <span class="bs__label">To</span>
            <strong class="bs__city">{{ toCity() || '—' }}</strong>
            @if (toPincode()) { <span class="bs__pin mono">{{ toPincode() }}</span> }
          </div>
        </div>
      </div>

      <div class="bs__tiles">
        <div class="bs__tile" data-bs-payment>
          <span class="bs__icon"><mat-icon>payments</mat-icon></span>
          <div class="bs__body">
            <span class="bs__label">Payment Mode</span>
            <strong class="bs__value">{{ paymentMode() || '—' }}</strong>
            @if (ratePending()) {
              <span class="bs__pill bs__pill--due" data-rate-pending title="Booked without a rate. It is priced and invoiced once the rate is set up.">Rate pending</span>
            }
            @if (defaultRate()) {
              <span class="bs__pill bs__pill--due" data-default-rate title="No rate set up for this customer on this service — priced at the company's default rate.">Default rate</span>
            }
            @if (paymentStatus(); as st) {
              <span class="bs__pill" [class.bs__pill--due]="st === 'PENDING'">{{ st === 'PAID' ? 'Paid' : 'Payment pending' }}</span>
            }
          </div>
        </div>

        <div class="bs__tile" data-bs-forwarding>
          <span class="bs__icon"><mat-icon>tag</mat-icon></span>
          <div class="bs__body bs__body--grow">
            <span class="bs__label">Forwarding No.</span>
            @if (editing()) {
              <input class="bs__input mono" data-fwd-input maxlength="60" placeholder="Co-loader's number"
                     aria-label="Forwarding number" [value]="draft()" (input)="draft.set($any($event.target).value)"
                     (keydown.enter)="save()" (keydown.escape)="editing.set(false)" />
              <div class="bs__edit-actions">
                <app-button icon="check" [loading]="saving()" (pressed)="save()" data-fwd-save>Save</app-button>
                <app-button variant="stroked" [disabled]="saving()" (pressed)="editing.set(false)">Cancel</app-button>
              </div>
            } @else {
              @if (forwardingNumbers().length) {
                @for (n of forwardingNumbers(); track n) { <strong class="bs__value mono" data-forwarding-no>{{ n }}</strong> }
              } @else {
                <span class="bs__muted" data-forwarding-no>Not given yet</span>
              }
              @if (canEditForwarding()) {
                <button type="button" class="bs__link" data-fwd-edit (click)="startEdit()">
                  <mat-icon>{{ forwarderNumber() ? 'edit' : 'add' }}</mat-icon>{{ forwarderNumber() ? 'Change' : 'Add forwarding no.' }}
                </button>
              }
            }
          </div>
        </div>

        <div class="bs__tile" data-bs-branch>
          <span class="bs__icon"><mat-icon>store</mat-icon></span>
          <div class="bs__body">
            <span class="bs__label">Booking Branch</span>
            <strong class="bs__value">{{ bookingBranch() || '—' }}</strong>
          </div>
        </div>

        <div class="bs__tile" data-bs-booked-by>
          <span class="bs__icon"><mat-icon>person</mat-icon></span>
          <div class="bs__body">
            <span class="bs__label">Booked By</span>
            <strong class="bs__value">{{ bookedBy() || '—' }}</strong>
            @if (bookedAt()) { <span class="bs__muted">{{ bookedAt() | date: 'dd MMM yyyy, h:mm a' }}</span> }
          </div>
        </div>
      </div>
    </section>
  `,
  styles: [`
    .bs { display:flex; flex-direction:column; gap:20px; padding:22px 26px; border-radius:var(--r-card-lg);
      background:var(--surface); box-shadow:var(--shadow-clay); }
    .bs__route { display:grid; grid-template-columns:minmax(0,1fr) minmax(80px,1.2fr) minmax(0,1fr); align-items:center; gap:16px;
      padding:16px 18px; border-radius:14px; background:linear-gradient(110deg, var(--brand-50), var(--surface)); }
    .bs__end { display:flex; align-items:center; gap:12px; min-width:0; }
    .bs__end--to { justify-content:flex-end; text-align:right; flex-direction:row-reverse; }
    .bs__dot { flex:none; width:40px; height:40px; border-radius:50%; display:grid; place-items:center;
      background:var(--surface); color:var(--brand-600); box-shadow:0 0 0 2px var(--brand-100); }
    .bs__dot--to { color:var(--success); }
    .bs__place { display:flex; flex-direction:column; gap:2px; min-width:0; }
    .bs__end--to .bs__place { align-items:flex-end; }
    .bs__city { font:700 20px var(--font-sans); color:var(--content-fg); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; }
    .bs__pin { align-self:flex-start; padding:1px 8px; border-radius:6px; font-size:14px; background:var(--surface); color:var(--content-muted);
      border:1px solid var(--surface-border); }
    .bs__end--to .bs__pin { align-self:flex-end; }
    .bs__track { display:flex; align-items:center; gap:8px; color:var(--brand-600); }
    .bs__line { flex:1; border-top:2px dashed var(--brand-100); }
    .bs__truck { width:36px; height:36px; border-radius:50%; display:grid; place-items:center; background:var(--brand-600); color:#fff; }
    .bs__truck mat-icon { font-size:20px; width:20px; height:20px; }
    .bs__tiles { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }
    .bs__tile { display:flex; gap:12px; align-items:flex-start; padding:14px; border-radius:12px; border:1px solid var(--surface-border); min-width:0; }
    .bs__icon { flex:none; width:38px; height:38px; border-radius:10px; display:grid; place-items:center; background:var(--brand-50); color:var(--brand-600); }
    .bs__icon mat-icon { font-size:20px; width:20px; height:20px; }
    .bs__body { display:flex; flex-direction:column; gap:3px; min-width:0; }
    .bs__label { font:500 14px var(--font-sans); color:var(--content-muted); text-transform:uppercase; letter-spacing:.04em; }
    .bs__value { font:600 17px var(--font-sans); color:var(--content-fg); overflow-wrap:anywhere; }
    .bs__muted { font:400 15px var(--font-sans); color:var(--content-muted); }
    .bs__pill { align-self:flex-start; margin-top:2px; padding:2px 10px; border-radius:999px; font:700 13px var(--font-sans); background:#e6f6ec; color:#16794a; }
    .bs__pill--due { background:#fff6e0; color:#8a5a00; }
    .bs__body--grow { flex:1; }
    .bs__input { width:100%; box-sizing:border-box; margin-top:2px; padding:8px 10px; font-size:16px; border:1px solid var(--surface-border);
      border-radius:8px; background:var(--surface); color:var(--content-fg); }
    .bs__input:focus { outline:2px solid var(--brand-500); outline-offset:0; border-color:transparent; }
    .bs__edit-actions { display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; }
    .bs__link { align-self:flex-start; display:inline-flex; align-items:center; gap:4px; margin-top:4px; padding:2px 0; border:0; background:none;
      cursor:pointer; font:600 14px var(--font-sans); color:var(--brand-600); }
    .bs__link:hover { text-decoration:underline; }
    .bs__link mat-icon { font-size:16px; width:16px; height:16px; }
    .mono { font-family:var(--font-mono, ui-monospace); }
    @media (max-width:1100px) { .bs__tiles { grid-template-columns:repeat(2,minmax(0,1fr)); } }
    @media (max-width:600px) {
      .bs { padding:16px; }
      .bs__route { grid-template-columns:1fr; gap:10px; }
      .bs__track { display:none; }
      .bs__end--to { flex-direction:row; justify-content:flex-start; text-align:left; }
      .bs__end--to .bs__place, .bs__end--to .bs__pin { align-items:flex-start; align-self:flex-start; }
      .bs__tiles { grid-template-columns:1fr; }
    }
  `]
})
export class BookingSummaryCard {
  readonly fromCity = input<string | null>(null);
  readonly fromPincode = input<string | null>(null);
  readonly toCity = input<string | null>(null);
  readonly toPincode = input<string | null>(null);
  readonly paymentMode = input<string | null>(null);
  /** Priced at the company's default rates (the customer had no rate of their own for the service). */
  readonly defaultRate = input(false);
  /** A credit booking saved without a rate: not priced yet. */
  readonly ratePending = input(false);
  /** Counter payment state, when the booking took a payment at the counter. */
  readonly paymentStatus = input<string | null>(null);
  readonly forwardingNumbers = input<string[]>([]);
  readonly bookingBranch = input<string | null>(null);
  readonly bookedBy = input<string | null>(null);
  readonly bookedAt = input<string | null>(null);
  /** The co-loader's own number (the editable one); the partner AWB in `forwardingNumbers` is not edited here. */
  readonly forwarderNumber = input<string | null>(null);
  readonly canEditForwarding = input(false);
  /** True while the page saves; the page sets it back to false when done. */
  readonly saving = input(false);
  readonly saveForwarding = output<string>();

  readonly editing = signal(false);
  readonly draft = signal('');

  constructor() {
    // Close the editor once the saved number comes back from the page.
    effect(() => { this.forwarderNumber(); this.editing.set(false); });
  }

  startEdit(): void {
    this.draft.set(this.forwarderNumber() ?? '');
    this.editing.set(true);
  }

  save(): void {
    if (this.saving()) return;
    const v = this.draft().trim();
    if (v === (this.forwarderNumber() ?? '')) { this.editing.set(false); return; }
    this.saveForwarding.emit(v);
  }
}
