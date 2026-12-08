import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { NotificationService } from '@core/services/notification.service';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';

/** One portal booking's outcome — mirrors backend PortalShipmentBackfillService.Line. */
export interface BackfillLine {
  bookingId: string;
  pickupNo: string | null;
  issued: boolean;
  shipmentNumber: string | null;
  message: string | null;
}

/**
 * TEMPORARY (2026-12): issues the shipment numbers of this customer's shipping-portal bookings that were made as pickup requests
 * only (no branch could number them at booking — reported for OCCPL0013). Each is issued from its own quote with the number its
 * pickup reserved, at the pickup pincode's branch or the customer's home branch (set it above first). Safe to press again.
 * Remove with the backend endpoint once no such bookings are left.
 */
@Component({
  selector: 'app-portal-shipment-backfill-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiButton],
  template: `
    <app-card title="Portal shipment numbers (temporary)"
              subtitle="Portal bookings of this customer that are pickup requests without a shipment number.">
      <p class="hint">Issues their shipment numbers now, at the price the customer was quoted, at the pickup pincode's branch or the
        home branch above. Bookings that already have a number are left alone; pressing it again is safe.</p>
      <app-button icon="confirmation_number" [loading]="busy()" (pressed)="generate()">Generate shipment numbers</app-button>
      @if (lines(); as ls) {
        @if (!ls.length) {
          <p class="hint" role="status">No booking of this customer is waiting for a shipment number.</p>
        } @else {
          <p class="sum" role="status"><strong>{{ issuedCount() }}</strong> of {{ ls.length }} now have a shipment number.</p>
          <table class="bf" aria-label="Shipment numbers issued">
            <thead><tr><th>Pickup</th><th>Shipment number</th><th>Result</th></tr></thead>
            <tbody>
              @for (l of ls; track l.bookingId) {
                <tr [class.bad]="!l.issued">
                  <td class="mono">{{ l.pickupNo || '—' }}</td>
                  <td class="mono">{{ l.shipmentNumber || '—' }}</td>
                  <td>{{ l.issued ? 'Issued' : 'Not issued' }}@if (l.message) { <span class="msg">{{ l.message }}</span> }</td>
                </tr>
              }
            </tbody>
          </table>
        }
      }
    </app-card>
  `,
  styles: [`
    .hint { font:400 16px var(--font-sans); color:var(--content-muted); margin:0 0 12px; }
    .sum { font:400 16px var(--font-sans); margin:14px 0 8px; }
    .bf { width:100%; border-collapse:collapse; font:400 15px var(--font-sans); }
    .bf th, .bf td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--surface-border); vertical-align:top; }
    .bf th { font-weight:600; color:var(--content-muted); }
    .bf tr.bad td { background:var(--danger-bg, #fef2f2); }
    .msg { display:block; color:var(--content-muted); font-size:14px; }
    .mono { font-family:var(--font-mono, monospace); }
  `]
})
export class PortalShipmentBackfillCard {
  readonly customerId = input.required<string>();
  readonly customerName = input<string>('this customer');
  private readonly api = inject(ApiService);
  private readonly dialogs = inject(DialogService);
  private readonly notify = inject(NotificationService);

  protected readonly busy = signal(false);
  protected readonly lines = signal<BackfillLine[] | null>(null);
  protected readonly issuedCount = signal(0);

  generate(): void {
    this.dialogs.confirm({
      title: 'Generate shipment numbers',
      message: `Issue shipment numbers now for every portal booking of ${this.customerName()} that is a pickup request without one?`,
      confirmLabel: 'Generate'
    }).subscribe((ok) => {
      if (!ok) return;
      this.busy.set(true);
      this.api.post<BackfillLine[]>(`${API.customers}/${this.customerId()}/portal-bookings/issue-shipments`, {}).subscribe({
        next: (ls) => {
          this.busy.set(false);
          this.lines.set(ls);
          const issued = ls.filter((l) => l.issued).length;
          this.issuedCount.set(issued);
          if (ls.length) this.notify.success(`${issued} of ${ls.length} booking(s) now have a shipment number.`);
        },
        error: (e) => { this.busy.set(false); this.notify.error(e?.error?.message ?? 'Could not generate shipment numbers.'); }
      });
    });
  }
}
