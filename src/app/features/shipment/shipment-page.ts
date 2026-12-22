import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { TrackBox } from '@features/shipment-movement/components/track-box';
import { ShipmentView } from './shipment-view';

/**
 * `/shipments/:id`: the shipment, under a box to track the next one without going back to Track. The details are created
 * anew for each shipment (they read the id once, and nothing of the previous shipment may stay); the box stays as it is,
 * so numbers can be typed or scanned one after another.
 */
@Component({
  selector: 'app-shipment-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, TrackBox, ShipmentView],
  template: `
    <app-card class="next"><app-track-box label="Track next shipment" placeholder="Enter or scan the next Shipment No." /></app-card>
    @for (id of [id()]; track id) { <app-shipment-view /> }
  `,
  styles: [`.next { display:block; margin-bottom:16px; }`]
})
export class ShipmentPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
}
