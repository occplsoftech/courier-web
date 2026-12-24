import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { ShipmentService } from '@features/shipment/shipment.service';
import { matchesScan } from '@features/shipment/shipment-label-print.util';

/** One box, AWB (Tracking No.), Shipment No. or Forwarder No.; resolves to the shipment and navigates
 *  straight to its full details view (`ShipmentView`, `/shipments/:id`) — that page shows
 *  Timeline and Charges inline itself, so there's nothing to duplicate here. Shared by the
 *  Track page, the Dashboard and the shipment page itself (to track the next number). */
@Component({
  selector: 'app-track-box',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, UiButton, UiInput],
  template: `
    <div class="row">
      <app-input [control]="searchControl" label="Shipment No. / Forwarder No." placeholder="Shipment No. or Forwarder No." (keydown.enter)="track()" />
      <app-button icon="search" [loading]="searching()" (pressed)="track()">Track</app-button>
    </div>
    @if (notFound()) {
      <p class="empty">No shipment matches "{{ lastQuery() }}".</p>
    }
  `,
  styles: [`
    .row { display:flex; gap:12px; align-items:flex-end; }
    .row app-input { flex:1; }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:12px 0 0; }
  `]
})
export class TrackBox {
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly shipmentService = inject(ShipmentService);

  /** Prefilled from the AI assistant's `?q=` handoff (see `Track` page) — auto-runs the
   *  search once, so "track SHP-000123" lands here already resolved instead of just
   *  typed into the box. */
  readonly initialQuery = input<string | null>(null);

  readonly searching = signal(false);
  readonly notFound = signal(false);
  readonly lastQuery = signal('');

  readonly searchControl = new FormControl('');

  constructor() {
    effect(() => {
      const q = this.initialQuery();
      if (q) { this.searchControl.setValue(q); this.track(); }
    });
  }

  track(): void {
    const raw = this.searchControl.value?.trim();
    if (!raw) return;
    this.searching.set(true);
    this.notFound.set(false);
    this.lastQuery.set(raw);

    // The direct lookup is company-wide, so a branch user can track any shipment (Shipment No., AWB or a package
    // label), not only the ones their own branch touches. The list search is branch-scoped, so it is only the
    // fallback for partial numbers.
    this.shipmentService.getByTrackingNumber(encodeURIComponent(raw)).subscribe({
      next: (s) => { this.open(s.id); },
      error: (e: HttpErrorResponse) => {
        if (e.status === 404) { this.searchList(raw); return; }
        this.searching.set(false);
        this.notFound.set(true);
        this.notify.error(e.error?.message ?? 'Track failed.');
      }
    });
  }

  /** The box stays on screen on the shipment page, so it is emptied for the next number. */
  private open(id: string): void {
    this.searching.set(false);
    this.searchControl.setValue('');
    this.router.navigate(['/shipments', id]);
  }

  private searchList(raw: string): void {
    this.shipmentService.listQuiet({ page: 0, size: 5, search: raw }).subscribe({
      next: (p) => {
        const shipment = p.content.find((s) => matchesScan(s, raw));
        if (shipment) { this.open(shipment.id); return; }
        this.searching.set(false);
        this.notFound.set(true);
      },
      error: (e: HttpErrorResponse) => {
        this.searching.set(false);
        this.notFound.set(true);
        // Tracking is open to all staff but the list is not: refused there simply means nothing was found.
        if (e.status !== 404 && e.status !== 403) this.notify.error(e.error?.message ?? 'Track failed.');
      }
    });
  }
}
