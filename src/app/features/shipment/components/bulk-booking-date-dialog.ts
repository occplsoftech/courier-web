import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { NotificationService } from '@core/services/notification.service';
import { BookingDateChange, ShipmentService } from '../shipment.service';

export interface BulkBookingDateData { shipmentIds: string[]; today: string; }

/**
 * Change the booking date of the selected shipments in one go. Only the booking and expected delivery dates move;
 * charges, GST and the wallet stay as booked. Shows each shipment that could not change, and why. Closes with true
 * when at least one changed.
 */
@Component({
  selector: 'app-bulk-booking-date-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, UiButton],
  template: `
    <div class="bd">
      <h2 class="text-h2">Change booking date</h2>
      @if (!results()) {
        <p class="text-caption">{{ data.shipmentIds.length }} shipment(s) selected. Only the booking date and expected delivery
          date change; charges and wallet stay as booked.</p>
        <label class="fld">
          <span class="fld__l">New booking date<i>*</i></span>
          <input type="date" aria-label="New booking date" [max]="data.today" [value]="date()"
                 (change)="date.set($any($event.target).value)" />
        </label>
        <div class="bd__actions">
          <app-button variant="stroked" (pressed)="ref.close(false)">Cancel</app-button>
          <app-button icon="event" [loading]="busy()" [disabled]="!date()" (pressed)="apply()">Change date</app-button>
        </div>
      } @else {
        <p class="bd__sum"><b>{{ changed() }}</b> changed@if (unchanged()) {, {{ unchanged() }} already on that date}@if (refused().length) {, <b class="bad">{{ refused().length }}</b> not changed}.</p>
        @if (refused().length) {
          <ul class="bd__list" aria-label="Not changed">
            @for (r of refused(); track r.shipmentId) { <li><span class="mono">{{ r.shipmentNumber ?? r.shipmentId }}</span> — {{ r.message }}</li> }
          </ul>
        }
        <div class="bd__actions"><app-button (pressed)="ref.close(changed() > 0)">Done</app-button></div>
      }
    </div>
  `,
  styles: [`
    .bd { padding:24px; width:480px; max-width:92vw; max-height:90vh; overflow-y:auto; display:flex; flex-direction:column; gap:12px; }
    .fld { display:flex; flex-direction:column; gap:6px; }
    .fld__l { font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld__l i { color:var(--danger); margin-left:2px; font-style:normal; }
    .fld input { height:46px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
    .bd__actions { display:flex; justify-content:flex-end; gap:10px; margin-top:4px; }
    .bd__sum { font:400 17px var(--font-sans); margin:0; }
    .bad { color:var(--danger); }
    .bd__list { margin:0; padding-left:18px; max-height:240px; overflow:auto; font:400 15px var(--font-sans); color:var(--content-fg); }
    .mono { font:600 15px var(--font-mono, ui-monospace); }
  `]
})
export class BulkBookingDateDialog {
  readonly ref = inject(MatDialogRef<BulkBookingDateDialog>);
  readonly data = inject<BulkBookingDateData>(MAT_DIALOG_DATA);
  private readonly service = inject(ShipmentService);
  private readonly notify = inject(NotificationService);

  readonly date = signal(this.data.today);
  readonly busy = signal(false);
  readonly results = signal<BookingDateChange[] | null>(null);
  readonly changed = computed(() => (this.results() ?? []).filter((r) => r.outcome === 'CHANGED').length);
  readonly unchanged = computed(() => (this.results() ?? []).filter((r) => r.outcome === 'UNCHANGED').length);
  readonly refused = computed(() => (this.results() ?? []).filter((r) => r.outcome === 'REFUSED'));

  apply(): void {
    if (!this.date() || this.busy()) return;
    this.busy.set(true);
    this.service.changeBookingDate(this.data.shipmentIds, this.date()).subscribe({
      next: (r) => { this.busy.set(false); this.results.set(r); },
      error: (e) => { this.busy.set(false); this.notify.error(e?.error?.message ?? 'Could not change the booking date.'); }
    });
  }
}
