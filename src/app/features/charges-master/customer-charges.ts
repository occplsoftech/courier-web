import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, concatMap, from, map, of } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { MasterDataService } from '@features/masters/master-data.service';
import { BookingChargeService, CustomerChargeRow, NO_SETTINGS } from './booking-charge.service';
import { COLUMNS, CellKey, Cells, ChargeColumn, cellsOf, rowInput } from './customer-charge-cells';

interface Row {
  id: string;
  customerId: string; code: string; name: string; serviceTypeId: string | null; packageTypeId: string | null;
  original: Cells; value: Cells;
  state: 'idle' | 'saving' | 'saved' | 'error';
  message: string | null;
}
type Show = 'all' | 'set' | 'none' | 'changed';

/** What applies to an All Modes row's empty cell, where it is one fixed rule. */
const SYSTEM: Partial<Cells> = { fovPercent: '0.2', fovMin: '100' };
const FOV_KEYS: CellKey[] = ['fovPercent', 'fovValueLimit', 'fovPercentAbove', 'fovMin'];

const rowId = (customerId: string, serviceTypeId: string | null, packageTypeId: string | null) =>
  `${customerId}|${serviceTypeId ?? ''}|${packageTypeId ?? ''}`;
const changedKeys = (r: Row) => COLUMNS.filter((c) => r.original[c.key].trim() !== r.value[c.key].trim());
const isDirty = (r: Row) => changedKeys(r).length > 0;

/**
 * Every business customer's own charges in one editable table (fuel, FOV, CFT, COD slabs and the booking charges), one row
 * for All Modes and one per service type / package type with something of its own. The same values as Charges Master, Customer tab; an
 * empty cell means not set here. Each row saves all or nothing.
 */
@Component({
  selector: 'app-customer-charges',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiLoader, UiPagination],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Customer Charges</h1>
          <p class="text-caption">Each business customer's own charges. Change any cell, then Save all. New bookings use the saved values.</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="download" [disabled]="!filtered().length" (pressed)="exportCsv()">Export</app-button>
          <app-button variant="stroked" icon="undo" [disabled]="!dirtyCount() || saving()" (pressed)="undoAll()">Undo changes</app-button>
          <app-button icon="save" [loading]="saving()" [disabled]="!dirtyCount()" (pressed)="saveAll()">
            Save all{{ dirtyCount() ? ' (' + dirtyCount() + ')' : '' }}</app-button>
        </div>
      </header>

      @if (loading()) {
        <app-loader [minHeight]="240" caption="Loading customer charges…" />
      } @else if (loadError()) {
        <p class="empty">{{ loadError() }} <button class="lnk" (click)="load()">Try again</button></p>
      } @else {
        <div class="bar">
          <input class="i" type="search" aria-label="Search customer" placeholder="Search customer name or code" [value]="search()" (input)="filter(search, $event)" />
          <select class="i" aria-label="Mode" (change)="filter(mode, $event)">
            <option value="">Every mode</option><option value="ALL">All Modes rows</option>
            @for (o of serviceOpts(); track o.value) { <option [value]="o.value">{{ o.label }}</option> }
          </select>
          <select class="i" aria-label="Package type" (change)="filter(pack, $event)">
            <option value="">Every package type</option><option value="ALL">All package types rows</option>
            @for (o of packageOpts(); track o.value) { <option [value]="o.value">{{ o.label }}</option> }
          </select>
          <select class="i" aria-label="Show" (change)="filter(show, $event)">
            <option value="all">All customers</option><option value="set">With charges set</option>
            <option value="none">Nothing set</option><option value="changed">Changed, not saved</option>
          </select>
        </div>
        <p class="hint">Charge cells: <b>150</b> per shipment, <b>30/kg</b>, <b>10/pc</b> or <b>5%</b> of freight; add <b>min 300</b> for a minimum, or
          <b>off</b> to stop offering it. COD slabs: <b>1-10000 2%; 10000-50000 1.5%</b>. Grey text is what applies while the cell is empty.
          A booking uses the most exact row: mode with package type, then mode, then package type, then All Modes.</p>
        <div class="grid app-card app-scroll">
          <table aria-label="Customer charges">
            <thead><tr>
              <th class="sticky">Customer</th><th>Mode</th><th>Package type</th>
              @for (c of columns; track c.key) { <th [style.min-width.px]="c.width">{{ c.label }}</th> }
              <th class="res">Result</th>
            </tr></thead>
            <tbody>
              @for (r of pager.rows(); track r.id) {
                <tr>
                  <td class="sticky name"><strong>{{ r.name }}</strong><small>{{ r.code }}</small></td>
                  <td class="mode">{{ modeName(r.serviceTypeId) }}
                    @if (!r.serviceTypeId && !r.packageTypeId && freeModes(r).length) {
                      <select class="add" [attr.aria-label]="'Add mode ' + r.name" (change)="addMode(r, $event)">
                        <option value="">+ Add mode</option>
                        @for (o of freeModes(r); track o.value) { <option [value]="o.value">{{ o.label }}</option> }
                      </select>
                    }
                  </td>
                  <td class="mode">{{ packageName(r.packageTypeId) }}
                    @if (!r.packageTypeId && freePackages(r).length) {
                      <select class="add" [attr.aria-label]="'Add package type ' + r.name + ' ' + modeName(r.serviceTypeId)" (change)="addPackage(r, $event)">
                        <option value="">+ Add package type</option>
                        @for (o of freePackages(r); track o.value) { <option [value]="o.value">{{ o.label }}</option> }
                      </select>
                    }
                  </td>
                  @for (c of columns; track c.key) {
                    <td [class.cell--changed]="changed(r, c.key)">
                      @if (c.kind === 'fuelOn') {
                        <select [attr.aria-label]="label(c, r)" [disabled]="r.state === 'saving' || !r.value.fuelPercent.trim()" (change)="set(r.id, c.key, $event)">
                          <option value="TOTAL" [selected]="r.value.fuelOn !== 'FREIGHT'">Freight + all charges</option>
                          <option value="FREIGHT" [selected]="r.value.fuelOn === 'FREIGHT'">Freight only</option>
                        </select>
                      } @else {
                        <input type="text" [attr.inputmode]="c.kind === 'number' ? 'decimal' : null" [attr.aria-label]="label(c, r)"
                               [placeholder]="inherited(r, c.key)" [disabled]="r.state === 'saving'" [value]="r.value[c.key]" (input)="set(r.id, c.key, $event)" />
                      }
                    </td>
                  }
                  <td class="res">
                    @switch (r.state) {
                      @case ('saving') { <span class="muted">Saving…</span> }
                      @case ('saved') { <span class="ok">✓ Saved</span> }
                      @case ('error') { <span class="bad">{{ r.message }}</span> }
                      @default { @if (dirty(r)) { <span class="muted">{{ changeCount(r) }} change(s) not saved</span> } }
                    }
                  </td>
                </tr>
              } @empty { <tr><td class="empty" [attr.colspan]="columns.length + 4">No customer matches.</td></tr> }
            </tbody>
          </table>
        </div>
        @if (pager.paged()) { <app-pagination [page]="pager.page()" (pageChange)="pager.go($event)" /> }
      }
    </div>
  `,
  styles: [`
    .bar { display:grid; grid-template-columns:minmax(0,360px) repeat(3,minmax(0,220px)); gap:12px; margin:0 0 10px; }
    .i { width:100%; box-sizing:border-box; border:1px solid var(--surface-border); border-radius:8px; padding:9px 10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content-fg); }
    .hint { margin:0 0 12px; color:var(--content-muted); font:400 14px var(--font-sans); }
    .hint b { color:var(--content-fg); font-weight:600; }
    .empty { color:var(--content-muted); padding:24px; }
    .grid { overflow:auto; max-height:calc(100vh - 340px); min-height:260px; }
    table { border-collapse:separate; border-spacing:0; font:400 16px var(--font-sans); min-width:100%; }
    th { position:sticky; top:0; z-index:2; background:var(--surface-muted); color:var(--content-muted); text-align:left;
      font:600 13px var(--font-sans); text-transform:uppercase; letter-spacing:.03em; padding:10px 8px; border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    td { padding:6px; border-bottom:1px solid var(--surface-border); vertical-align:top; background:var(--surface); }
    .sticky { position:sticky; left:0; z-index:1; }
    th.sticky { z-index:3; }
    .name { min-width:220px; max-width:260px; padding:8px 12px; font:400 15px var(--font-sans); }
    .name small { display:block; color:var(--content-muted); font-size:13px; }
    .mode { min-width:140px; padding-top:10px; font:500 15px var(--font-sans); }
    td input, td select { width:100%; box-sizing:border-box; padding:8px; border:1px solid var(--surface-border); border-radius:8px;
      background:var(--surface); font:400 15px var(--font-sans); color:var(--content-fg); }
    td input::placeholder { color:var(--content-muted); opacity:.7; }
    td input:focus, td select:focus { outline:0; border-color:var(--brand-500); box-shadow:0 0 0 3px var(--brand-100); }
    td input:disabled, td select:disabled { background:var(--surface-muted); color:var(--content-muted); }
    td select.add { margin-top:4px; padding:4px 6px; font-size:13px; color:var(--brand-600); }
    .cell--changed input, .cell--changed select { background:var(--warning-bg); border-color:var(--warning); }
    .res { min-width:200px; font:500 15px var(--font-sans); padding-top:12px; }
    .ok { color:var(--success, #15803d); } .bad { color:var(--danger); } .muted { color:var(--content-muted); }
    .lnk { border:0; background:none; color:var(--brand-600); font:600 15px var(--font-sans); cursor:pointer; }
    @media (max-width: 760px) { .bar { grid-template-columns:1fr; } .name { min-width:150px; } }
  `]
})
export class CustomerCharges implements OnInit {
  private readonly service = inject(BookingChargeService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  protected readonly columns = COLUMNS;
  protected readonly dirty = isDirty;
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly rows = signal<Row[]>([]);
  protected readonly serviceOpts = signal<{ value: string; label: string }[]>([]);
  protected readonly packageOpts = signal<{ value: string; label: string }[]>([]);
  protected readonly search = signal('');
  protected readonly mode = signal('');
  protected readonly pack = signal('');
  protected readonly show = signal<string>('all');
  protected readonly dirtyCount = computed(() => this.rows().filter(isDirty).length);
  private readonly byId = computed(() => new Map(this.rows().map((r) => [r.id, r])));
  protected readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const mode = this.mode();
    const pack = this.pack();
    const show = this.show() as Show;
    return this.rows().filter((r) => (!q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q))
      && (!mode || (mode === 'ALL' ? !r.serviceTypeId : r.serviceTypeId === mode))
      && (!pack || (pack === 'ALL' ? !r.packageTypeId : r.packageTypeId === pack))
      && (show === 'all' || (show === 'changed' ? isDirty(r) || r.state === 'saved' : (show === 'set') === COLUMNS.some((c) => r.original[c.key] !== ''))));
  });
  protected readonly pager = clientPager(() => this.filtered());

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Customer Charges' }]);
    this.masters.options('service-types').subscribe((o) => this.serviceOpts.set(o.map((x) => ({ value: String(x.value), label: x.label }))));
    this.masters.options('package-types').subscribe((o) => this.packageOpts.set(o.map((x) => ({ value: String(x.value), label: x.label }))));
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.service.customerRows().subscribe({
      next: (rows) => { this.rows.set((rows ?? []).map((r) => this.toRow(r))); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loadError.set(e.error?.message ?? 'Could not load the customer charges.'); this.loading.set(false); }
    });
  }

  private toRow(r: CustomerChargeRow): Row {
    const cells = cellsOf({ settings: { ...NO_SETTINGS, ...r.settings }, charges: r.charges ?? [] });
    const serviceTypeId = r.serviceTypeId ?? null;
    const packageTypeId = r.packageTypeId ?? null;
    return { id: rowId(r.customerId, serviceTypeId, packageTypeId), customerId: r.customerId, code: r.customerCode, name: r.customerName,
      serviceTypeId, packageTypeId,
      original: cells, value: { ...cells }, state: 'idle', message: null };
  }

  protected filter(target: { set(v: string): void }, e: Event): void {
    target.set((e.target as HTMLInputElement | HTMLSelectElement).value);
    this.pager.go(0);
  }
  protected modeName(id: string | null): string {
    return id ? this.serviceOpts().find((o) => o.value === id)?.label ?? 'Other mode' : 'All Modes';
  }
  protected packageName(id: string | null): string {
    return id ? this.packageOpts().find((o) => o.value === id)?.label ?? 'Other package type' : 'All package types';
  }
  protected label(c: ChargeColumn, r: Row): string {
    return `${c.label} ${r.name} ${this.modeName(r.serviceTypeId)}${r.packageTypeId ? ` ${this.packageName(r.packageTypeId)}` : ''}`;
  }
  protected changed(r: Row, key: CellKey): boolean { return r.original[key].trim() !== r.value[key].trim(); }
  protected changeCount(r: Row): number { return changedKeys(r).length; }

  /** What applies while the cell is empty. The four FOV cells are one rule: none is taken over once this row has its own FOV %. */
  protected inherited(r: Row, key: CellKey): string {
    if (FOV_KEYS.includes(key) && r.value.fovPercent.trim()) return '';
    const wider = this.wider(r);
    if (FOV_KEYS.includes(key)) {
      const rule = wider.find((v) => v.fovPercent.trim());
      return (rule ? rule[key] : SYSTEM[key]) ?? '';
    }
    return wider.find((v) => v[key].trim())?.[key] ?? '';
  }
  /** The customer's less exact rows, in the order a booking looks at them: the mode, the package type, then All Modes. */
  private wider(r: Row): Cells[] {
    const scopes: [string | null, string | null][] = [[r.serviceTypeId, null], [null, r.packageTypeId], [null, null]];
    return [...new Set(scopes.map(([s, p]) => rowId(r.customerId, s, p)))].filter((id) => id !== r.id)
      .flatMap((id) => this.byId().get(id)?.value ?? []);
  }

  protected freeModes(r: Row): { value: string; label: string }[] {
    const used = new Set(this.rows().filter((x) => x.customerId === r.customerId && !x.packageTypeId).map((x) => x.serviceTypeId));
    return this.serviceOpts().filter((o) => !used.has(o.value));
  }
  protected freePackages(r: Row): { value: string; label: string }[] {
    return this.packageOpts().filter((o) => !this.byId().has(rowId(r.customerId, r.serviceTypeId, o.value)));
  }
  /** An empty row for one more service type, under the customer's others; it exists on the server once something is saved in it. */
  protected addMode(r: Row, e: Event): void {
    const serviceTypeId = this.picked(e);
    if (serviceTypeId) this.addRow(r, serviceTypeId, null, (x) => x.customerId === r.customerId);
  }
  /** An empty row for one package type of this row's mode, under it. */
  protected addPackage(r: Row, e: Event): void {
    const packageTypeId = this.picked(e);
    if (packageTypeId) this.addRow(r, r.serviceTypeId, packageTypeId, (x) => x.customerId === r.customerId && x.serviceTypeId === r.serviceTypeId);
  }
  private picked(e: Event): string {
    const select = e.target as HTMLSelectElement;
    const value = select.value;
    select.value = '';
    return value;
  }
  private addRow(r: Row, serviceTypeId: string | null, packageTypeId: string | null, sibling: (x: Row) => boolean): void {
    const row = this.toRow({ customerId: r.customerId, customerCode: r.code, customerName: r.name, serviceTypeId, packageTypeId,
      settings: NO_SETTINGS, charges: [] });
    const rows = [...this.rows()];
    rows.splice(rows.map(sibling).lastIndexOf(true) + 1, 0, row);
    this.rows.set(rows);
  }

  protected set(id: string, key: CellKey, e: Event): void {
    const text = (e.target as HTMLInputElement | HTMLSelectElement).value;
    this.patch(id, (r) => {
      const value = { ...r.value, [key]: text };
      // "Fuel on" means nothing without a fuel %, so it follows it.
      if (key === 'fuelPercent') value.fuelOn = text.trim() ? value.fuelOn || r.original.fuelOn || 'TOTAL' : '';
      return { ...r, value, state: 'idle', message: null };
    });
  }
  private patch(id: string, f: (r: Row) => Row): void { this.rows.update((rows) => rows.map((r) => r.id === id ? f(r) : r)); }

  protected undoAll(): void {
    this.rows.update((rows) => rows.map((r) => isDirty(r) ? { ...r, value: { ...r.original }, state: 'idle', message: null } : r));
  }

  protected saveAll(): void {
    const changed = this.rows().filter(isDirty);
    if (!changed.length || this.saving()) return;
    this.saving.set(true);
    let saved = 0;
    from(changed).pipe(concatMap((r) => this.saveRow(r))).subscribe({
      next: (ok) => { if (ok) saved++; },
      complete: () => {
        this.saving.set(false);
        const failed = changed.length - saved;
        if (failed) this.notify.error(`${saved} saved, ${failed} not saved. See the Result column.`);
        else this.notify.success(`${saved} row${saved === 1 ? '' : 's'} saved.`);
      }
    });
  }

  private saveRow(r: Row): Observable<boolean> {
    const body = rowInput(r.original, r.value);
    if (typeof body === 'string') {
      this.patch(r.id, (x) => ({ ...x, state: 'error', message: body }));
      return of(false);
    }
    this.patch(r.id, (x) => ({ ...x, state: 'saving', message: null }));
    return this.service.saveCustomerRow(r.customerId, r.serviceTypeId, r.packageTypeId, body).pipe(
      map((saved) => { this.patch(r.id, () => ({ ...this.toRow(saved), state: 'saved' })); return true; }),
      catchError((e: HttpErrorResponse) => {
        this.patch(r.id, (x) => ({ ...x, state: 'error', message: e.error?.message ?? 'Could not save.' }));
        return of(false);
      })
    );
  }

  /** The rows shown, as saved. */
  protected exportCsv(): void {
    const fuelOn = (v: string) => v === 'FREIGHT' ? 'Freight only' : v ? 'Freight + all charges' : '';
    downloadCsv('customer-charges.csv', ['Customer', 'Code', 'Mode', 'Package type', ...COLUMNS.map((c) => c.label)],
      this.filtered().map((r) => [r.name, r.code, this.modeName(r.serviceTypeId), this.packageName(r.packageTypeId),
        ...COLUMNS.map((c) => c.key === 'fuelOn' ? fuelOn(r.original.fuelOn) : r.original[c.key])]), null);
  }
}
