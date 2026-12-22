import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { TrackBox } from '@features/shipment-movement/components/track-box';
import { ShipmentView } from './shipment-view';

/** `/shipments/:id`: the shipment's details with a track box on top, so the next number can be tracked without going
 *  back to Track. The router keeps this page when only the id changes, and `ShipmentView` reads its id once, so the
 *  view is rebuilt per id: nothing of the previous shipment stays on screen. */
@Component({
  selector: 'app-shipment-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TrackBox, ShipmentView],
  template: `
    <app-track-box class="another" data-track-another />
    @for (shipmentId of [id()]; track shipmentId) { <app-shipment-view /> }
  `,
  styles: [`.another { display:block; max-width:560px; margin-bottom:16px; }`]
})
export class ShipmentPage {
  protected readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id') ?? '')), { initialValue: '' });
}
