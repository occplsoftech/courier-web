import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, concatMap, forkJoin, from, map, of, switchMap, toArray, catchError } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentEditForm, ShipmentResponse } from '@core/models/shipment.model';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { CustomerService } from '@features/customer/customer.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { CustomerOption, SenderPicker } from './components/sender-picker';
import { ShipmentStatusBadge } from './components/shipment-status-badge';
import { ShipmentService } from './shipment.service';
import { GridFields, customerUpdateRequestFrom, gridFieldsOf, senderFrom, updateRequestFrom } from './shipment-update-request';

const KEY = 'cs.shipmentEditTable';

/** Remembers the shipments picked on the list for the edit table (survives a reload). */
export function rememberForEditTable(ids: string[]): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* private mode */ }
}

function pickedForEditTable(): string[] {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; }
}

interface Row {
  shipment: ShipmentResponse;
  original: GridFields;
  value: GridFields;
  editable: boolean;
  state: 'idle' | 'saving' | 'saved' | 'error';
  message: string | null;
  /** The customer picked as sender, when saving also changes who is billed. */
  client: { id: string; name: string; form: ShipmentEditForm } | null;
  /** The picked customer is still loading. */
  picking: boolean;
}

type Field = keyof GridFields;

const COLUMNS: { key: Field; label: string; type: 'text' | 'date' | 'number' | 'area' | 'sender'; width: number }[] = [
  { key: 'bookingDate', label: 'Booking date', type: 'date', width: 150 },
  { key: 'senderName', label: 'Sender', type: 'sender', width: 260 },
  { key: 'senderContact', label: 'Sender mobile', type: 'text', width: 140 },
  { key: 'senderAddress', label: 'Sender address', type: 'area', width: 240 },
  { key: 'pickupPincode', label: 'From pincode', type: 'text', width: 110 },
  { key: 'receiverName', label: 'Receiver', type: 'text', width: 180 },
  { key: 'receiverContact', label: 'Receiver mobile', type: 'text', width: 140 },
  { key: 'receiverAddress', label: 'Receiver address', type: 'area', width: 240 },
  { key: 'deliveryPincode', label: 'To pincode', type: 'text', width: 110 },
  { key: 'numberOfPackages', label: 'Pieces', type: 'number', width: 90 },
  { key: 'remarks', label: 'Remarks', type: 'text', width: 200 }
];

/**
 * Edit the shipments picked on the list in one table: one row per shipment, the common details as cells. Changed cells
 * are highlighted; Save all sends each changed row through the normal edit (same rules, re-pricing and wallet as the
 * Edit page; everything not in the table kept as it is) and shows each row's result. A customer picked as sender fills
 * the sender's cells and is billed for the shipment from then on, as on the booking screens; a typed name only renames. Every change is stored with who
 * made it (the shipment's change history).
 */
@Component({
  selector: 'app-shipment-edit-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiLoader, SenderPicker, ShipmentStatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Edit shipments</h1>
          <p class="text-caption">{{ rows().length }} selected. Change any cell, then Save all.
            {{ isAdmin ? 'Saving re-prices a shipment like the Edit page; a booking paid from the wallet is debited or credited the difference.' : 'Only BOOKED shipments can be changed.' }}</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="arrow_back" (pressed)="back()">Back to list</app-button>
          <app-button variant="stroked" icon="undo" [disabled]="!dirtyCount() || saving()" (pressed)="undoAll()">Undo changes</app-button>
          <app-button icon="save" [loading]="saving()" [disabled]="!dirtyCount() || picking()" (pressed)="saveAll()">
            Save all{{ dirtyCount() ? ' (' + dirtyCount() + ')' : '' }}</app-button>
        </div>
      </header>

      @if (loading()) {
        <app-loader [minHeight]="240" caption="Loading the selected shipments…" />
      } @else if (!rows().length) {
        <p class="empty">No shipments selected. Go back to the list, tick shipments and choose Edit in table.</p>
      } @else {
        <div class="grid app-card app-scroll">
          <table aria-label="Edit shipments">
            <thead><tr>
              <th class="sno">#</th><th class="sticky">Shipment No.</th><th>Status</th>
              @for (c of columns; track c.key) { <th [style.min-width.px]="c.width">{{ c.label }}</th> }
              <th class="res">Result</th>
            </tr></thead>
            <tbody>
              @for (r of rows(); track r.shipment.id; let i = $index) {
                <tr [class.row--dirty]="isDirty(r)" [class.row--locked]="!r.editable">
                  <td class="sno">{{ i + 1 }}</td>
                  <td class="sticky mono">{{ r.shipment.shipmentNumber }}</td>
                  <td><app-shipment-status-badge [status]="r.shipment.status" /></td>
                  @for (c of columns; track c.key) {
                    <td [class.cell--changed]="changed(r, c.key)">
                      @switch (c.type) {
                        @case ('area') {
                          <textarea rows="2" [attr.aria-label]="c.label + ' ' + r.shipment.shipmentNumber" [disabled]="!r.editable || r.state === 'saving'"
                                    [value]="r.value[c.key]" (input)="set(i, c.key, $any($event.target).value)"></textarea>
                        }
                        @case ('sender') {
                          <app-sender-picker [label]="c.label + ' ' + r.shipment.shipmentNumber" [options]="customers()" [value]="r.value.senderName"
                                             [changed]="changed(r, c.key)" [disabled]="!r.editable || r.picking || r.state === 'saving'"
                                             (typed)="set(i, c.key, $event)" (picked)="pickSender(i, $event)" />
                          @if (r.picking) { <p class="note">Loading the customer…</p> }
                          @if (r.client; as b) {
                            <p class="note"><b>Bill to: {{ b.name }}</b>{{ b.form.businessCustomerName ? ' (was ' + b.form.businessCustomerName + ')' : '' }}.
                              {{ b.form.priceKept ? 'The price is kept.' : 'Saving works out the charges again.' }}
                              @if (!b.form.priceKept && b.form.chargeLines.length) { Extra charges kept: {{ chargesText(b.form) }}. }</p>
                          } @else if (!r.picking && changed(r, c.key)) {
                            <p class="note">Only the sender's details change; the same customer is billed. To bill another, pick from the list.</p>
                          }
                        }
                        @default {
                          <input [type]="c.type" [attr.aria-label]="c.label + ' ' + r.shipment.shipmentNumber"
                                 [attr.max]="c.type === 'date' ? today : null" [attr.min]="c.type === 'number' ? 1 : null"
                                 [disabled]="!r.editable || r.state === 'saving'" [value]="r.value[c.key]" (input)="set(i, c.key, $any($event.target).value)" />
                        }
                      }
                    </td>
                  }
                  <td class="res">
                    @switch (r.state) {
                      @case ('saving') { <span class="muted">Saving…</span> }
                      @case ('saved') { <span class="ok">✓ {{ r.message }}</span> }
                      @case ('error') { <span class="bad">{{ r.message }}</span> }
                      @default {
                        @if (!r.editable) { <span class="muted">Locked: {{ r.shipment.status }}</span> }
                        @else if (isDirty(r)) { <span class="muted">{{ changedCount(r) }} change(s) not saved</span> }
                      }
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
  styles: [`
    .empty { color:var(--content-muted); padding:24px 0; }
    .grid { overflow:auto; max-height:calc(100vh - 260px); }
    table { border-collapse:separate; border-spacing:0; font:400 16px var(--font-sans); min-width:100%; }
    th { position:sticky; top:0; z-index:2; background:var(--surface-muted); color:var(--content-muted); text-align:left;
      font:600 14px var(--font-sans); text-transform:uppercase; letter-spacing:.04em; padding:12px 10px;
      border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    td { padding:6px 8px; border-bottom:1px solid var(--surface-border); vertical-align:top; background:var(--surface); }
    .sticky { position:sticky; left:0; z-index:1; }
    th.sticky { z-index:3; }
    .sno { color:var(--content-muted); text-align:right; width:40px; }
    .mono { font:600 15px var(--font-mono, ui-monospace); white-space:nowrap; padding-top:14px; }
    td input, td textarea { width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid var(--surface-border);
      border-radius:8px; background:var(--surface); font:400 16px var(--font-sans); color:var(--content-fg); }
    td textarea { resize:vertical; min-height:40px; }
    td input:focus, td textarea:focus { outline:0; border-color:var(--brand-500); box-shadow:0 0 0 3px var(--brand-100); }
    td input:disabled, td textarea:disabled { background:var(--surface-muted); color:var(--content-muted); }
    .cell--changed input, .cell--changed textarea { background:var(--warning-bg); border-color:var(--warning); }
    .note { margin:4px 2px 0; font:400 14px var(--font-sans); color:var(--content-muted); }
    .row--locked td { opacity:.75; }
    .res { min-width:200px; font:500 15px var(--font-sans); padding-top:14px; }
    .ok { color:var(--success, #15803d); }
    .bad { color:var(--danger); }
    .muted { color:var(--content-muted); }
  `]
})
export class ShipmentEditTable implements OnInit {
  private readonly service = inject(ShipmentService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly businessCustomers = inject(BusinessCustomerService);
  private readonly customerService = inject(CustomerService);
  private readonly dialogs = inject(DialogService);

  protected readonly columns = COLUMNS;
  protected readonly isAdmin = this.auth.hasAnyRole(['COMPANY_ADMIN']);
  protected readonly today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly rows = signal<Row[]>([]);
  protected readonly customers = signal<CustomerOption[]>([]);
  protected readonly picking = computed(() => this.rows().some((r) => r.picking));
  readonly dirtyCount = computed(() => this.rows().filter((r) => r.editable && this.isDirty(r)).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Shipments', route: '/shipments' }, { label: 'Edit in table' }]);
    const ids = pickedForEditTable();
    if (!ids.length) { this.loading.set(false); return; }
    this.businessCustomers.businessCustomers().subscribe({
      next: (p) => this.customers.set(p.content.map((c) => ({ id: c.id, name: c.displayName, code: c.customerCode }))),
      error: () => this.notify.error('Could not load the customers for the Sender list.')
    });
    from(ids).pipe(
      concatMap((id) => this.service.get(id).pipe(catchError(() => of(null)))),
      toArray()
    ).subscribe((list) => {
      this.rows.set(list.filter((s): s is ShipmentResponse => !!s).map((s) => this.rowOf(s)));
      this.loading.set(false);
    });
  }

  private rowOf(s: ShipmentResponse): Row {
    const f = gridFieldsOf(s);
    // Same rule as the backend: BOOKED for everyone, any status but cancelled for the company admin.
    const editable = this.isAdmin ? s.status !== 'CANCELLED' : s.status === 'BOOKED';
    return { shipment: s, original: { ...f }, value: { ...f }, editable, state: 'idle', message: null, client: null, picking: false };
  }

  changed(r: Row, k: Field): boolean { return String(r.value[k] ?? '').trim() !== String(r.original[k] ?? '').trim(); }
  isDirty(r: Row): boolean { return !!r.client || this.columns.some((c) => this.changed(r, c.key)); }
  changedCount(r: Row): number { return this.columns.filter((c) => this.changed(r, c.key)).length + (r.client ? 1 : 0); }

  protected chargesText(f: ShipmentEditForm): string {
    return f.chargeLines.map((l) => `${l.code.charAt(0)}${l.code.slice(1).toLowerCase().replace(/_/g, ' ')} ₹${l.amount.toLocaleString('en-IN')}`).join(', ');
  }

  set(i: number, k: Field, raw: string): void {
    this.rows.update((rows) => rows.map((r, j) => j !== i ? r : {
      ...r, state: r.state === 'saving' ? r.state : 'idle', message: null,
      value: { ...r.value, [k]: k === 'numberOfPackages' ? Number(raw) || 0 : raw }
    }));
  }

  /** Fills the sender's cells from the customer, who is then billed. On a reverse shipment the customer is the receiver, so only the cells change. */
  pickSender(i: number, customerId: string): void {
    const s = this.rows()[i].shipment;
    this.patch(i, { picking: true, state: 'idle', message: null });
    forkJoin({ customer: this.customerService.get(customerId), form: this.service.editForm(s.id) }).subscribe({
      next: ({ customer, form }) => {
        const r = this.rows()[i];
        if (!r?.picking) return; // undone meanwhile
        const bill = !s.returnPickup && form.businessCustomerId !== customerId;
        const lock = form.locks.businessCustomerId;
        if (bill && lock) { this.refuseSender(i, `The customer of this shipment cannot be changed. ${lock}`); return; }
        this.patch(i, { picking: false, value: { ...r.value, ...senderFrom(customer) }, client: bill ? { id: customerId, name: customer.displayName, form } : null });
      },
      error: (e: HttpErrorResponse) => { if (this.rows()[i]?.picking) this.refuseSender(i, e?.error?.message ?? 'Could not load that customer.'); }
    });
  }

  private refuseSender(i: number, message: string): void {
    const r = this.rows()[i];
    this.patch(i, { picking: false, client: null, state: 'error', message, value: { ...r.value, senderName: r.original.senderName } });
  }

  undoAll(): void {
    this.rows.update((rows) => rows.map((r) => ({ ...r, value: { ...r.original }, state: 'idle', message: null, client: null, picking: false })));
  }

  /** Each changed row in turn through the normal edit; one failing row does not stop the others. */
  saveAll(): void {
    const todo = this.rows().map((r, i) => ({ r, i })).filter(({ r }) => r.editable && this.isDirty(r));
    if (!todo.length || this.saving() || this.picking()) return;
    const warned = todo.filter(({ r }) => r.client?.form.warnings.length);
    if (!warned.length) { this.send(todo); return; }
    this.dialogs.confirm({ title: 'Save these changes?', confirmLabel: 'Save', danger: true,
      message: warned.map(({ r }) => `${r.shipment.shipmentNumber}: ${r.client!.form.warnings.join(' ')}`).join(' ') })
      .subscribe((ok) => { if (ok) this.send(todo); });
  }

  private send(todo: { r: Row; i: number }[]): void {
    this.saving.set(true);
    from(todo).pipe(
      concatMap(({ r, i }) => {
        this.patch(i, { state: 'saving', message: null });
        return this.saveOne(r).pipe(map((res) => ({ i, ...res })));
      }),
      toArray()
    ).subscribe((results) => {
      this.saving.set(false);
      const ok = results.filter((x) => x.ok).length;
      if (ok === results.length) this.notify.success(`${ok} shipment(s) updated.`);
      else this.notify.error(`${ok} of ${results.length} updated; see the rows marked in red.`);
    });
  }

  private saveOne(r: Row): Observable<{ ok: boolean }> {
    const index = () => this.rows().findIndex((x) => x.shipment.id === r.shipment.id);
    const changes = this.changedCount(r);
    const body = r.client ? of(customerUpdateRequestFrom(r.shipment, r.client.form, r.value, r.client.id))
      : this.service.charges(r.shipment.id).pipe(catchError(() => of(null)), map((c) => updateRequestFrom(r.shipment, c, r.value)));
    return body.pipe(
      switchMap((b) => this.service.update(r.shipment.id, b)),
      switchMap(() => this.service.get(r.shipment.id)),
      map((fresh) => {
        const f = gridFieldsOf(fresh);
        this.patch(index(), { shipment: fresh, original: { ...f }, value: { ...f }, client: null, state: 'saved', message: `${changes} change(s) saved` });
        return { ok: true };
      }),
      catchError((e: HttpErrorResponse) => {
        const msg = e.status === 409 && e.error?.errorCode === 'CONCURRENT_MODIFICATION'
          ? 'Changed by someone else since loading; reload the page.' : (e.error?.message ?? 'Could not save.');
        this.patch(index(), { state: 'error', message: msg });
        return of({ ok: false });
      })
    );
  }

  private patch(i: number, p: Partial<Row>): void {
    this.rows.update((rows) => rows.map((r, j) => j === i ? { ...r, ...p } : r));
  }

  back(): void { this.router.navigate(['/shipments']); }
}
