import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { IntlCourier, IntlCourierRequest, InternationalService } from './international.service';

/**
 * Masters → International Couriers (V248): each courier's forwarder and fuel surcharge %. International Booking fills
 * the forwarder and the fuel % from here; a booking keeps the % it was booked with. Company admins.
 */
@Component({
  selector: 'app-intl-couriers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, UiButton],
  template: `
    <div class="ic">
      <header><h1 class="text-h1">International Couriers</h1>
        <p class="text-caption">The couriers you book international shipments with, their forwarder and fuel surcharge %.</p></header>

      <section class="card" aria-label="Add or edit a courier">
        <h2 class="sec">{{ editing() ? 'Edit courier' : 'Add a courier' }}</h2>
        <div class="g">
          <label class="f"><span class="f__l">Courier <b class="req">*</b></span>
            <input class="in" id="ic-name" maxlength="100" [value]="name()" (input)="name.set($any($event.target).value)" placeholder="e.g. DHL, FedEx, Aramex" /></label>
          <label class="f"><span class="f__l">Forwarder</span>
            <input class="in" id="ic-fwd" maxlength="100" [value]="forwarder()" (input)="forwarder.set($any($event.target).value)" /></label>
          <label class="f"><span class="f__l">Fuel surcharge %</span>
            <input class="in" id="ic-fuel" type="number" min="0" max="100" step="0.01" inputmode="decimal" [value]="fuel()" (input)="fuel.set($any($event.target).value)" /></label>
        </div>
        <div class="acts">
          @if (editing()) { <button type="button" class="pill" (click)="reset()">Cancel</button> }
          <app-button [icon]="editing() ? 'save' : 'add'" [loading]="busy()" (pressed)="save()" data-save>{{ editing() ? 'Save' : 'Add courier' }}</app-button>
        </div>
      </section>

      <section class="card">
        @if (!rows().length) { <p class="muted">No couriers yet. Add the couriers you send international shipments with.</p> }
        @else {
          <div class="scroll"><table class="t"><thead><tr><th>Courier</th><th>Forwarder</th><th class="n">Fuel %</th><th>Status</th><th></th></tr></thead>
            <tbody>@for (c of rows(); track c.id) {
              <tr [class.off]="!c.active"><td><b>{{ c.name }}</b></td><td>{{ c.forwarder || '—' }}</td><td class="n">{{ c.fuelSurchargePercent }}</td>
                <td><span class="st" [class.st--off]="!c.active">{{ c.active ? 'Active' : 'Off' }}</span></td>
                <td class="r"><button type="button" class="ico" (click)="edit(c)" [attr.aria-label]="'Edit ' + c.name"><mat-icon>edit</mat-icon></button>
                  <button type="button" class="pill" (click)="toggle(c)">{{ c.active ? 'Switch off' : 'Switch on' }}</button>
                  <button type="button" class="ico" (click)="remove(c)" [attr.aria-label]="'Remove ' + c.name"><mat-icon>delete</mat-icon></button></td></tr>
            }</tbody></table></div>
        }
      </section>
    </div>
  `,
  styles: [`
    .ic { display:flex; flex-direction:column; gap:16px; } .ic header h1 { margin:0; }
    .card { background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-card); padding:20px; box-shadow:var(--shadow-clay-sm); }
    .sec { font:600 18px var(--font-sans); margin:0 0 12px; }
    .g { display:grid; grid-template-columns:2fr 2fr 1fr; gap:12px; }
    .f { display:flex; flex-direction:column; gap:6px; } .f__l { font:500 14px var(--font-sans); color:var(--content-muted); } .req { color:var(--danger); }
    .in { height:44px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 16px var(--font-sans); }
    .acts { display:flex; justify-content:flex-end; gap:10px; margin-top:14px; }
    .pill { border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); border-radius:999px; padding:7px 14px; font:600 14px var(--font-sans); cursor:pointer; }
    .ico { border:0; background:none; cursor:pointer; color:var(--content-muted); vertical-align:middle; }
    .scroll { overflow-x:auto; }
    .t { width:100%; border-collapse:collapse; } .t th, .t td { text-align:left; padding:10px 8px; border-bottom:1px solid var(--surface-border); font:400 15px var(--font-sans); }
    .t th { color:var(--content-muted); font-weight:600; font-size:13px; text-transform:uppercase; letter-spacing:.04em; }
    .r { text-align:right; white-space:nowrap; } .n { text-align:right; }
    .off td { color:var(--content-muted); } .st { padding:2px 10px; border-radius:999px; background:var(--success-bg); color:var(--success); font:600 13px var(--font-sans); }
    .st--off { background:var(--surface-muted); color:var(--content-muted); } .muted { color:var(--content-muted); margin:0; }
    @media (max-width:760px) { .g { grid-template-columns:1fr; } }
  `]
})
export class IntlCouriers {
  private readonly service = inject(InternationalService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(DialogService);

  protected readonly rows = signal<IntlCourier[]>([]);
  protected readonly editing = signal<IntlCourier | null>(null);
  protected readonly busy = signal(false);
  protected readonly name = signal('');
  protected readonly forwarder = signal('');
  protected readonly fuel = signal<string | number>('');

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Masters' }, { label: 'International Couriers' }]);
    this.load();
  }

  private load(): void {
    this.service.couriers(false).subscribe({ next: (r) => this.rows.set(r), error: () => this.notify.error('Could not load the couriers.') });
  }

  protected edit(c: IntlCourier): void {
    this.editing.set(c);
    this.name.set(c.name); this.forwarder.set(c.forwarder ?? ''); this.fuel.set(c.fuelSurchargePercent);
    setTimeout(() => document.getElementById('ic-name')?.focus());
  }

  protected reset(): void {
    this.editing.set(null);
    this.name.set(''); this.forwarder.set(''); this.fuel.set('');
  }

  protected save(): void {
    const name = this.name().trim();
    if (!name) { this.notify.error('Enter the courier name.'); return; }
    const fuel = this.fuel() === '' ? 0 : Number(this.fuel());
    if (!Number.isFinite(fuel) || fuel < 0 || fuel > 100) { this.notify.error('The fuel surcharge must be between 0 and 100 %.'); return; }
    const e = this.editing();
    const body: IntlCourierRequest = { name, forwarder: this.forwarder().trim() || null, fuelSurchargePercent: fuel, active: e ? e.active : true };
    this.busy.set(true);
    (e ? this.service.updateCourier(e.id, body) : this.service.createCourier(body)).subscribe({
      next: () => { this.busy.set(false); this.notify.success(e ? 'Courier saved.' : 'Courier added.'); this.reset(); this.load(); },
      error: (err: HttpErrorResponse) => { this.busy.set(false); this.notify.error(err.error?.message ?? 'Could not save the courier.'); }
    });
  }

  protected toggle(c: IntlCourier): void {
    this.service.updateCourier(c.id, { name: c.name, forwarder: c.forwarder, fuelSurchargePercent: c.fuelSurchargePercent, active: !c.active })
      .subscribe({ next: () => this.load(), error: (err: HttpErrorResponse) => this.notify.error(err.error?.message ?? 'Could not change the courier.') });
  }

  protected remove(c: IntlCourier): void {
    this.dialog.confirm({ title: 'Remove ' + c.name + '?', message: 'Old bookings keep its name and fuel %.', confirmLabel: 'Remove', danger: true })
      .subscribe((ok) => {
        if (!ok) return;
        this.service.deleteCourier(c.id).subscribe({
          next: () => { this.notify.success('Courier removed.'); this.load(); },
          error: (err: HttpErrorResponse) => this.notify.error(err.error?.message ?? 'Could not remove the courier.')
        });
      });
  }
}
