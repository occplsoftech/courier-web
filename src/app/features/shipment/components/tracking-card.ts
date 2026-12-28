import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ShipmentStatusBadge } from './shipment-status-badge';
import { ShipmentStatus } from '@core/models/shipment.model';

/** The identity banner every shipment screen leads with: shipment number, AWB, status and
 *  the two dates that matter at a glance. Used on the detail page and the booking
 *  confirmation step. */
@Component({
  selector: 'app-tracking-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, ShipmentStatusBadge],
  template: `
    <div class="tc">
      <div class="tc__ids">
        <div class="tc__id">
          <span class="tc__label">Shipment No.</span>
          <span class="tc__value mono">{{ shipmentNumber() }}</span>
        </div>
        @if (holders().length || forwarder()) {
          <div class="tc__who">
            @for (h of holders(); track h.label) {
              <div class="tc__id" data-tc-holder>
                <span class="tc__label">{{ h.label }}</span>
                <span class="tc__value tc__value--name">{{ h.name }}</span>
              </div>
            }
            @if (forwarder(); as f) {
              <div class="tc__id" data-tc-forwarder>
                <span class="tc__label">Forwarder</span>
                <span class="tc__value tc__value--name">{{ f }}</span>
              </div>
            }
          </div>
        }
        @if (weight()) {
          <div class="tc__id" data-tc-weight>
            <span class="tc__label">Weight</span>
            <span class="tc__value">{{ weight() | number: '1.0-3' }} kg</span>
            @if (chargeableWeight() && chargeableWeight() !== weight()) {
              <span class="tc__label">Charged on {{ chargeableWeight() | number: '1.0-3' }} kg</span>
            }
          </div>
        }
      </div>
      <div class="tc__meta">
        <app-shipment-status-badge [status]="status()" [undelivered]="undelivered()" [returning]="returning()" />
        <span class="tc__date">Booked {{ bookingDate() | date: 'mediumDate' }}</span>
        @if (deliveredAt()) {
          <span class="tc__date tc__date--delivered">Delivered {{ deliveredAt() | date: 'mediumDate' }}</span>
        } @else if (expectedDeliveryDate()) {
          <span class="tc__date">Expected {{ expectedDeliveryDate() | date: 'mediumDate' }}</span>
        }
      </div>
    </div>
  `,
  styles: [`
    .tc { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap;
      padding:22px 26px; border:0; border-radius:var(--r-card-lg); background:var(--surface); box-shadow:var(--shadow-clay); }
    .tc__ids { display:flex; gap:32px; flex-wrap:wrap; }
    .tc__who { display:flex; flex-direction:column; gap:10px; min-width:0; }
    .tc__id { display:flex; flex-direction:column; gap:4px; }
    .tc__label { font:500 15px var(--font-sans); color:var(--content-muted); }
    .tc__value { font:700 20px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .tc__value--name { font-family:var(--font-sans); overflow-wrap:anywhere; }
    .tc__value.awb { color:var(--brand-600); }
    .tc__meta { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .tc__meta app-shipment-status-badge ::ng-deep .badge { height:28px; padding:0 14px; font-size:16px; }
    .tc__date { font:400 16px var(--font-sans); color:var(--content-muted); }
    .tc__date--delivered { color:var(--success); font-weight:600; }
    .mono { font-family:var(--font-mono, ui-monospace); }
  `]
})
export class TrackingCard {
  readonly shipmentNumber = input.required<string>();
  readonly trackingNumber = input.required<string>();
  readonly status = input.required<ShipmentStatus>();
  readonly undelivered = input<{ open: boolean; attempts: number } | null | undefined>(null);
  readonly returning = input(false);
  readonly bookingDate = input.required<string>();
  readonly expectedDeliveryDate = input<string | null>(null);
  readonly deliveredAt = input<string | null>(null);
  /** Who has it for delivery (or delivered it): the delivery operator, co-loader and vendor on its DRS. */
  readonly holders = input<{ label: string; name: string }[]>([]);
  /** The outside courier and its number, under who has it; null when no forwarding number was entered. */
  readonly forwarder = input<string | null>(null);
  /** Actual weight in kg; the chargeable weight shows under it only when it differs. */
  readonly weight = input<number | null>(null);
  readonly chargeableWeight = input<number | null>(null);
}
