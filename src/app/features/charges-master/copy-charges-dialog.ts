import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { NotificationService } from '@core/services/notification.service';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { BookingChargeService, CustomerChargeRow, NO_SETTINGS } from './booking-charge.service';
import { COLUMNS, cellsOf } from './customer-charge-cells';

export interface CopyChargesData { fromCustomerId?: string | null; }
interface Party { id: string; name: string; code: string; label: string; values: number; }

/** Each customer once, by name, with how many values of their own they have over every service and package type. */
export function chargeParties(rows: CustomerChargeRow[]): Party[] {
  const out = new Map<string, Party>();
  for (const r of rows) {
    const cells = cellsOf({ settings: { ...NO_SETTINGS, ...r.settings }, charges: r.charges ?? [] });
    // "Fuel on" only says how the fuel % is worked out.
    const values = COLUMNS.filter((c) => c.kind !== 'fuelOn' && cells[c.key].trim()).length;
    const p = out.get(r.customerId) ?? { id: r.customerId, name: r.customerName, code: r.customerCode,
      label: `${r.customerName} (${r.customerCode})`, values: 0 };
    out.set(r.customerId, { ...p, values: p.values + values });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Copies one customer's saved charges to others, all or nothing. Closes with the customers copied to, or null. */
@Component({
  selector: 'app-copy-charges-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, ReactiveFormsModule, UiAutocomplete, UiButton, UiLoader],
  template: `
    <div class="cc">
      <h2 class="text-h2">Copy charges</h2>
      @if (loading()) {
        <app-loader [minHeight]="160" caption="Loading customers…" />
      } @else if (loadError()) {
        <p class="warn" role="alert">{{ loadError() }}</p>
      } @else {
        <app-autocomplete [control]="from" label="Copy from" [options]="options()" placeholder="Type a name or code" />
        @if (source(); as s) {
          @if (s.values) { <p class="line">Copies all {{ s.values }} value{{ s.values === 1 ? '' : 's' }} of {{ s.name }}: fuel, FOV, CFT, COD and
            the other charges, for every service type and package type.</p> }
          @else { <p class="warn" role="alert">{{ s.name }} has no charges of their own to copy.</p> }
        }
        <div class="to">
          <label class="fld" for="cc-search">Copy to{{ picked().size ? ' (' + picked().size + ' chosen)' : '' }}</label>
          <input id="cc-search" class="in" type="search" autocomplete="off" placeholder="Search name or code" [value]="search()" (input)="search.set($any($event.target).value)" />
          <div class="list" role="group" aria-label="Customers to copy to">
            @for (p of shown(); track p.id) {
              <label class="chk"><input type="checkbox" [checked]="picked().has(p.id)" (change)="toggle(p.id)" />
                <span>{{ p.label }}</span>
                @if (p.values) { <small>has {{ p.values }} value{{ p.values === 1 ? '' : 's' }}</small> }</label>
            } @empty { <p class="none">No customer matches.</p> }
          </div>
        </div>
        @if (taken().length) {
          <div class="warn">
            <p>Already have their own charges: {{ takenText() }}. These will be removed and replaced.</p>
            <label class="chk"><input type="checkbox" data-replace [checked]="replace()" (change)="replace.set($any($event.target).checked)" />
              <span>Yes, replace them</span></label>
          </div>
        }
      }
      <div class="acts">
        <app-button variant="stroked" (pressed)="ref.close(null)">Cancel</app-button>
        <app-button icon="content_copy" [loading]="busy()" [disabled]="!ready()" (pressed)="copy()">Copy charges</app-button>
      </div>
    </div>
  `,
  styles: [`
    .cc { padding:24px; width:560px; max-width:92vw; box-sizing:border-box; display:flex; flex-direction:column; gap:16px; }
    .acts { display:flex; justify-content:flex-end; gap:10px; }
    .to { display:grid; gap:6px; }
    .fld { font:500 16px var(--font-sans); color:var(--content-fg); }
    .in { height:44px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 16px var(--font-sans); }
    .list { max-height:240px; overflow:auto; border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .list .chk { padding:9px 12px; font-weight:400; }
    .list .chk + .chk { border-top:1px solid var(--surface-border); }
    .chk { display:flex; align-items:flex-start; gap:10px; font:500 16px var(--font-sans); cursor:pointer; }
    .chk input { width:20px; height:20px; margin:2px 0 0; flex:none; }
    .chk span { flex:1; min-width:0; }
    .chk small { color:var(--content-muted); font-size:14px; white-space:nowrap; padding-top:2px; }
    .none { margin:0; padding:12px; color:var(--content-muted); font:400 16px var(--font-sans); }
    .line { margin:0; font:400 16px var(--font-sans); color:var(--content-fg); }
    .warn { margin:0; padding:12px 14px; border-radius:10px; background:#fff4e0; color:#8a5300; font:500 16px var(--font-sans); }
    .warn p { margin:0 0 10px; }
  `]
})
export class CopyChargesDialog {
  readonly ref = inject(MatDialogRef<CopyChargesDialog>);
  private readonly data = inject<CopyChargesData | null>(MAT_DIALOG_DATA);
  private readonly service = inject(BookingChargeService);
  private readonly notify = inject(NotificationService);

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal(false);
  private readonly parties = signal<Party[]>([]);
  readonly from = new FormControl('', { nonNullable: true });
  private readonly fromId = signal('');
  protected readonly search = signal('');
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly replace = signal(false);

  protected readonly options = computed(() => this.parties().map((p) => ({ value: p.id, label: p.label })));
  protected readonly source = computed(() => this.parties().find((p) => p.id === this.fromId()) ?? null);
  protected readonly shown = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.parties().filter((p) => p.id !== this.fromId() && (!q || p.label.toLowerCase().includes(q)));
  });
  protected readonly taken = computed(() => this.parties().filter((p) => p.values && this.picked().has(p.id)));
  protected readonly takenText = computed(() => {
    const names = this.taken().map((p) => p.name);
    return names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', ');
  });
  readonly ready = computed(() => !!this.source()?.values && this.picked().size > 0 && (!this.taken().length || this.replace()));

  constructor() {
    this.from.valueChanges.subscribe((v) => {
      this.fromId.set(v);
      if (this.picked().has(v)) this.toggle(v);
    });
    this.service.customerRows().subscribe({
      next: (rows) => {
        this.parties.set(chargeParties(rows ?? []));
        this.from.setValue(this.data?.fromCustomerId ?? '');
        this.loading.set(false);
      },
      error: (e: HttpErrorResponse) => { this.loadError.set(e.error?.message ?? 'Could not load the customers.'); this.loading.set(false); }
    });
  }

  toggle(id: string): void {
    const next = new Set(this.picked());
    if (!next.delete(id)) next.add(id);
    this.picked.set(next);
    // A yes is for the customers named when it was given.
    this.replace.set(false);
  }

  copy(): void {
    const s = this.source();
    if (this.busy() || !this.ready() || !s) return;
    const to = [...this.picked()];
    this.busy.set(true);
    this.service.copyCustomer(s.id, to, this.replace()).subscribe({
      next: () => {
        this.busy.set(false);
        this.notify.success(`Charges of ${s.name} copied to ${to.length} customer${to.length === 1 ? '' : 's'}.`);
        this.ref.close(to);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not copy the charges.'); }
    });
  }
}
