import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, concatMap, from, map, of, switchMap, toArray, catchError } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentResponse } from '@core/models/shipment.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { ShipmentStatusBadge } from './components/shipment-status-badge';
import { ShipmentService } from './shipment.service';
import { GridFields, gridFieldsOf, updateRequestFrom } from './shipment-update-request';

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
}

type Field = keyof GridFields;

const COLUMNS: { key: Field; label: string; type: 'text' | 'date' | 'number' | 'area'; width: number }[] = [
  { key: 'bookingDate', label: 'Booking date', type: 'date', width: 150 },
  { key: 'senderName', label: 'Sender', type: 'text', width: 180 },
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
 * Edit page; everything not in the table kept as it is) and shows each row's result. Every change is stored with who
 * made it (the shipment's change history).
 */
@Component({
  selector: 'app-shipment-edit-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiLoader, ShipmentStatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Edit shipments</h1>
          <p class="text-caption">{{ rows().length }} selected. Change any cell, then Save all.
            {{ isAdmin ? 'Saving re-prices a shipment like the Edit page; a booking paid from the wallet is debited or credited the difference.' : 'Only BOOKED shipments can be changed.' }}</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="arrow_back" (pressed)="back()">Back to list</app-button>
          <app-button variant="stroked" icon="undo" [disabled]="!dirtyCount() || saving()" (pressed)="undoAll()">Undo changes</app-button>
          <app-button icon="save" [loading]="saving()" [disabled]="!dirtyCount()" (pressed)="saveAll()">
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
                                    [value]="r.value[c.key]" (input)="set(i, c.key, $event)"></textarea>
                        }
                        @default {
                          <input [type]="c.type" [attr.aria-label]="c.label + ' ' + r.shipment.shipmentNumber"
                                 [attr.max]="c.type === 'date' ? today : null" [attr.min]="c.type === 'number' ? 1 : null"
                                 [disabled]="!r.editable || r.state === 'saving'" [value]="r.value[c.key]" (input)="set(i, c.key, $event)" />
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

  protected readonly columns = COLUMNS;
  protected readonly isAdmin = this.auth.hasAnyRole(['COMPANY_ADMIN']);
  protected readonly today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly rows = signal<Row[]>([]);
  readonly dirtyCount = computed(() => this.rows().filter((r) => r.editable && this.isDirty(r)).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Shipments', route: '/shipments' }, { label: 'Edit in table' }]);
    const ids = pickedForEditTable();
    if (!ids.length) { this.loading.set(false); return; }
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
    return { shipment: s, original: { ...f }, value: { ...f }, editable, state: 'idle', message: null };
  }

  changed(r: Row, k: Field): boolean { return String(r.value[k] ?? '').trim() !== String(r.original[k] ?? '').trim(); }
  isDirty(r: Row): boolean { return this.columns.some((c) => this.changed(r, c.key)); }
  changedCount(r: Row): number { return this.columns.filter((c) => this.changed(r, c.key)).length; }

  set(i: number, k: Field, e: Event): void {
    const raw = (e.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.rows.update((rows) => rows.map((r, j) => j !== i ? r : {
      ...r, state: r.state === 'saving' ? r.state : 'idle', message: null,
      value: { ...r.value, [k]: k === 'numberOfPackages' ? Number(raw) || 0 : raw }
    }));
  }

  undoAll(): void {
    this.rows.update((rows) => rows.map((r) => ({ ...r, value: { ...r.original }, state: 'idle', message: null })));
  }

  /** Each changed row in turn through the normal edit; one failing row does not stop the others. */
  saveAll(): void {
    const todo = this.rows().map((r, i) => ({ r, i })).filter(({ r }) => r.editable && this.isDirty(r));
    if (!todo.length || this.saving()) return;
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
    return this.service.charges(r.shipment.id).pipe(
      catchError(() => of(null)),
      switchMap((c) => this.service.update(r.shipment.id, updateRequestFrom(r.shipment, c, r.value))),
      switchMap(() => this.service.get(r.shipment.id)),
      map((fresh) => {
        const f = gridFieldsOf(fresh);
        this.patch(index(), { shipment: fresh, original: { ...f }, value: { ...f }, state: 'saved', message: `${changes} change(s) saved` });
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
