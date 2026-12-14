import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { ShipwayCarrier, ShipwayUserCourier } from '@core/models/shipment.model';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { CoLoaderService } from '@features/manifest/co-loader.service';
import { ShipmentMovementService } from '@features/shipment-movement/shipment-movement.service';
import { Lookup } from '@features/users/user.service';

/**
 * Courier Integrations → Shipway card: delivery users that stand for a courier. A company that forwards by giving the DRS
 * to a user such as "Dns Bluedart" picks that user's Shipway courier here, so those DRS rows are tracked through Shipway.
 */
@Component({
  selector: 'app-shipway-user-couriers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, UiButton],
  template: `
    <div class="suc">
      <strong>Delivery users that forward to a courier</strong>
      <span class="hint">DRS runs given to these users are tracked by their forwarding number, like co-loader runs.</span>
      @if (carriers() === null && connectFirst()) {
        <span class="hint" data-connect-first>Save and test your Shipway login first; then pick the couriers here.</span>
      }
      @if (rows().length) {
        <ul class="suc__list">
          @for (r of rows(); track r.userId) {
            <li data-user-courier><span>{{ userLabel(r.userId) }}</span><span class="suc__arrow">→</span><b>{{ r.carrierName || ('Courier ' + r.carrierId) }}</b>
              @if (canEdit) { <button type="button" class="suc__rm" (click)="remove(r)" [attr.aria-label]="'Remove ' + userLabel(r.userId)"><mat-icon>close</mat-icon></button> }</li>
          }
        </ul>
      }
      @if (canEdit && carriers(); as list) {
        <div class="suc__add">
          <select class="in" aria-label="Delivery user" [value]="userId()" (change)="userId.set($any($event.target).value)">
            <option value="">Delivery user…</option>
            @for (u of freeUsers(); track u.id) { <option [value]="u.id" [selected]="u.id === userId()">{{ u.label }}</option> }
          </select>
          <select class="in" aria-label="Shipway courier" [value]="carrierId()" (change)="carrierId.set($any($event.target).value)">
            <option value="">Shipway courier…</option>
            @for (k of list; track k.id) { <option [value]="'' + k.id" [selected]="'' + k.id === carrierId()">{{ k.name }}</option> }
          </select>
          <app-button variant="stroked" icon="add" [loading]="busy()" (pressed)="add()">Add</app-button>
        </div>
      }
    </div>
  `,
  styles: [`
    .suc { display:flex; flex-direction:column; gap:8px; margin-top:14px; padding-top:14px; border-top:1px solid var(--surface-border); }
    .hint { color:var(--content-muted); font:400 14px var(--font-sans); }
    .suc__list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
    .suc__list li { display:flex; align-items:center; gap:8px; font:400 15px var(--font-sans); }
    .suc__arrow { color:var(--content-muted); }
    .suc__rm { border:0; background:none; cursor:pointer; color:var(--content-muted); display:flex; }
    .suc__add { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
    .in { height:40px; padding:0 10px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 15px var(--font-sans); min-width:200px; }
  `]
})
export class ShipwayUserCouriers {
  private readonly service = inject(CoLoaderService);
  private readonly notify = inject(NotificationService);
  /** Only a company admin may change the list (the API refuses others). */
  protected readonly canEdit = inject(AuthService).hasAnyRole(['COMPANY_ADMIN']);

  protected readonly users = signal<Lookup[]>([]);
  /** Shipway's couriers; null until loaded or while Shipway is not connected. */
  protected readonly carriers = signal<ShipwayCarrier[] | null>(null);
  protected readonly connectFirst = signal(false);
  protected readonly rows = signal<ShipwayUserCourier[]>([]);
  protected readonly userId = signal('');
  protected readonly carrierId = signal('');
  protected readonly busy = signal(false);
  /** Users not mapped yet. */
  protected readonly freeUsers = computed(() => {
    const taken = new Set(this.rows().map((r) => r.userId));
    return this.users().filter((u) => !taken.has(u.id));
  });

  constructor() {
    inject(ShipmentMovementService).userOptions().subscribe({ next: (u) => this.users.set(u), error: () => undefined });
    this.service.shipwayCarriers().subscribe({
      next: (list) => this.carriers.set(list),
      error: (err: HttpErrorResponse) => this.connectFirst.set(err.status === 400 || err.status === 422)
    });
    this.service.shipwayUserCouriers().subscribe({ next: (r) => this.rows.set(r), error: () => undefined });
  }

  protected userLabel(id: string): string { return this.users().find((u) => u.id === id)?.label ?? 'Unknown user'; }

  protected add(): void {
    const courier = this.carriers()?.find((k) => String(k.id) === this.carrierId());
    if (!this.userId() || !courier) { this.notify.error('Choose the delivery user and the Shipway courier.'); return; }
    this.busy.set(true);
    this.service.setShipwayUserCourier(this.userId(), courier.id, courier.name).subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.rows.update((rows) => [...rows.filter((r) => r.userId !== saved.userId), saved]);
        this.userId.set(''); this.carrierId.set('');
        this.notify.success('Shipway courier saved.');
      },
      error: (err: HttpErrorResponse) => { this.busy.set(false); this.notify.error(err.error?.message ?? 'Could not save the Shipway courier.'); }
    });
  }

  protected remove(r: ShipwayUserCourier): void {
    this.service.removeShipwayUserCourier(r.userId).subscribe({
      next: () => this.rows.update((rows) => rows.filter((x) => x.userId !== r.userId)),
      error: (err: HttpErrorResponse) => this.notify.error(err.error?.message ?? 'Could not remove the Shipway courier.')
    });
  }
}
