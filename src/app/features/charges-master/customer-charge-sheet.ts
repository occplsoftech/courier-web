import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { Observable, Subscription, catchError, concatMap, from, map, of } from 'rxjs';
import { NotificationService } from '@core/services/notification.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { blobErrorMessage, saveBlob } from '@shared/utils/blob-download.util';
import { BookingChargeRate, BookingChargeService, CustomerChargeRow, NO_SETTINGS } from './booking-charge.service';
import { CopyChargesDialog } from './copy-charges-dialog';
import { COLUMNS, CellKey, Cells, ChargeColumn, cellsOf, fuelOnText, inheritedCell, putCharges, rowInput, withCell } from './customer-charge-cells';

/** One column of the sheet: a service type (null = All Modes) and a package type (null = all). */
interface Column { id: string; serviceTypeId: string | null; packageTypeId: string | null; service: string; pack: string; }
/** A column's cells: as saved, and as typed. */
interface Scope { original: Cells; value: Cells; message: string | null; }
interface Pick { id: string; label: string; on: boolean; }

const ALL_MODES = 'All Modes';
const ALL_PACKAGES = 'All package types';
const HEAD = { customer: 'Customer', service: 'Service type', pack: 'Package type' };
const NOTES = [
  'Charge cells: 150 per shipment, 30/kg, 10/pc or 5% of freight. Add "min 300" for a minimum, or "off" to stop offering it.',
  'COD: 2% or 2% min 100. COD slabs: 1-10000 2%; 10000-50000 1.5%',
  'Fuel on: "Freight only" or "Freight + all charges".',
  'FOV and Insurance: % of the shipment value up to the limit, % above on the rest, at least the min. Insurance is charged as well as FOV. '
    + 'Fill in either Insurance % or Insurance flat.',
  'An empty cell means nothing is set there. Emptying a filled cell removes that charge when you save.',
  'A booking uses the most exact column: service type with package type, then service type, then package type, then All Modes.',
  'Do not change the first three rows or the first column. After uploading, check the yellow cells and press Save.'
];

const EMPTY: Cells = cellsOf({ settings: NO_SETTINGS, charges: [] });
const columnId = (serviceTypeId: string | null, packageTypeId: string | null) => `${serviceTypeId ?? ''}|${packageTypeId ?? ''}`;
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const differs = (s: Scope, k: CellKey) => s.original[k].trim() !== s.value[k].trim();
const changes = (s: Scope) => COLUMNS.filter((c) => differs(s, c.key)).length;
/** "Alpha (C1)" -> "C1". */
const codeOf = (name: string) => /\(([^()]*)\)\s*$/.exec(name)?.[1] ?? name;

/** "Air (AIR)" -> "Air", so the columns stay narrow; the code stays where two types share a name. */
function shortNames(opts: SelectOption[]): { id: string; label: string }[] {
  const name = (o: SelectOption) => o.label.replace(/\s*\([^()]*\)\s*$/, '') || o.label;
  return opts.map((o) => ({ id: String(o.value), label: opts.filter((x) => key(name(x)) === key(name(o))).length > 1 ? o.label : name(o) }));
}

/** Text copied from Excel or read from a file, as this cell takes it. */
function pasted(c: ChargeColumn, text: string): string {
  const t = text.trim();
  if (c.kind === 'number') return t.replace(/[₹,%\s]/g, '');
  if (c.kind === 'fuelOn') return !t ? '' : /^freight( only)?$/i.test(t) ? 'FREIGHT' : 'TOTAL';
  return t;
}

/**
 * One business customer's own charges as an Excel-like sheet: a row per charge, the service types across the top and the
 * package types under each. An empty cell means not set there; its grey text is what applies. Nothing is saved until Save.
 */
@Component({
  selector: 'app-customer-charge-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiLoader],
  template: `
    @if (loading()) {
      <app-loader [minHeight]="240" caption="Loading charges…" />
    } @else if (loadError()) {
      <p class="empty">{{ loadError() }} <button class="lnk" (click)="load()">Try again</button></p>
    } @else {
      <div class="tools">
        <div class="picks">
          <div class="row" role="group" aria-label="Service types shown"><span>Service types</span>
            @for (p of servicePicks(); track p.id) {
              <button class="chip" [class.on]="p.on" [attr.aria-pressed]="p.on" (click)="toggle(hiddenServices, p.id)">{{ p.label }}</button>
            }</div>
          <div class="row" role="group" aria-label="Package types shown"><span>Package types</span>
            @for (p of packPicks(); track p.id) {
              <button class="chip" [class.on]="p.on" [attr.aria-pressed]="p.on" (click)="toggle(hiddenPacks, p.id)">{{ p.label }}</button>
            }</div>
        </div>
        <div class="acts">
          <app-button variant="stroked" icon="download" [loading]="downloading()" (pressed)="download()">Download Excel</app-button>
          <app-button variant="stroked" icon="upload" [loading]="uploading()" [disabled]="saving()" (pressed)="picker.click()">Upload Excel</app-button>
          <input #picker type="file" accept=".xlsx" hidden aria-label="Charge sheet file" (change)="upload(picker)" />
          <app-button variant="stroked" icon="content_copy" [disabled]="saving()" (pressed)="copyCharges()">Copy charges</app-button>
          <app-button variant="stroked" icon="undo" [disabled]="!changeCount() || saving()" (pressed)="undo()">Undo changes</app-button>
          <app-button icon="save" [loading]="saving()" [disabled]="!changeCount()" (pressed)="save()">Save{{ changeCount() ? ' (' + changeCount() + ')' : '' }}</app-button>
        </div>
      </div>
      <p class="hint">Type <b>150</b> per shipment, <b>30/kg</b>, <b>10/pc</b> or <b>5%</b> of freight; add <b>min 300</b> for a minimum, or <b>off</b> to stop
        offering it. COD slabs: <b>1-10000 2%; 10000-50000 1.5%</b>. FOV and Insurance are separate charges, each a % of the shipment value up to the limit,
        the % above on the rest, and at least the min. Grey text is what applies while the cell is empty. You can paste a block of cells from Excel.
        A booking uses the most exact column: service type with package type, then service type, then package type, then All Modes.</p>
      @if (problems().length) {
        <ul class="bad" role="alert">@for (p of problems(); track p) { <li>{{ p }}</li> }</ul>
      }
      <div class="grid app-card app-scroll">
        <table [attr.aria-label]="'Charges of ' + customerName()">
          <thead>
            <tr><th class="side" rowspan="2" scope="col">Charge</th>
              @for (g of groups(); track g.id) { <th class="svc" [attr.colspan]="g.columns.length" scope="colgroup"><span>{{ g.label }}</span></th> }</tr>
            <tr>
              @for (g of groups(); track g.id) { @for (c of g.columns; track c.id; let first = $first) {
                <th class="pkg" [class.edge]="first" [class.err]="scopeOf(c).message" scope="col">{{ c.pack }}</th>
              } }
            </tr>
          </thead>
          <tbody (keydown)="move($event)">
            @for (row of rows; track row.key; let y = $index) {
              <tr><th class="side" scope="row">{{ row.label }}</th>
                @for (g of groups(); track g.id) { @for (c of g.columns; track c.id; let first = $first) {
                  <td [class.edge]="first" [class.changed]="isChanged(c, row.key)" [attr.title]="row.kind === 'slabs' ? scopeOf(c).value.codSlabs || inherited(c, 'codSlabs') || null : null">
                    @if (row.kind === 'fuelOn') {
                      <select [attr.data-y]="y" [attr.data-c]="c.id" [attr.aria-label]="label(row, c)" [disabled]="saving() || !scopeOf(c).value.fuelPercent.trim()"
                              (change)="type(c, row.key, $event)">
                        @if (!scopeOf(c).value.fuelPercent.trim()) { <option value="" selected>{{ fuelOnText(inherited(c, 'fuelOn')) }}</option> }
                        <option value="TOTAL" [selected]="scopeOf(c).value.fuelOn === 'TOTAL'">Freight + all charges</option>
                        <option value="FREIGHT" [selected]="scopeOf(c).value.fuelOn === 'FREIGHT'">Freight only</option>
                      </select>
                    } @else {
                      <input type="text" autocomplete="off" [attr.data-y]="y" [attr.data-c]="c.id" [attr.aria-label]="label(row, c)" [placeholder]="inherited(c, row.key)"
                             [disabled]="saving()" [value]="scopeOf(c).value[row.key]" (input)="type(c, row.key, $event)" (paste)="paste(c, y, $event)" />
                    }
                  </td>
                } }
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: [`
    .tools { display:flex; flex-wrap:wrap; gap:12px; justify-content:space-between; align-items:flex-end; margin:0 0 10px; }
    .picks { display:grid; gap:6px; min-width:0; flex:1 1 420px; }
    .row { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
    .row > span { width:110px; color:var(--content-muted); font:500 14px var(--font-sans); }
    .chip { border:1px solid var(--surface-border); border-radius:999px; background:var(--surface); color:var(--content-muted); padding:4px 12px; font:500 14px var(--font-sans); cursor:pointer; }
    .chip.on { background:var(--brand-50); border-color:var(--brand-600); color:var(--brand-700); }
    .acts { display:flex; flex-wrap:wrap; gap:8px; }
    .hint { margin:0 0 12px; color:var(--content-muted); font:400 14px var(--font-sans); }
    .hint b { color:var(--content-fg); font-weight:600; }
    .bad { margin:0 0 12px; padding:10px 14px 10px 30px; border:1px solid var(--danger); border-radius:10px; color:var(--danger); font:500 15px var(--font-sans); }
    .empty { color:var(--content-muted); padding:24px; }
    .grid { overflow:auto; max-height:calc(100vh - 260px); min-height:320px; }
    table { border-collapse:separate; border-spacing:0; font:400 15px var(--font-sans); }
    th { background:var(--surface-muted); color:var(--content-muted); font:600 14px var(--font-sans); text-align:left; padding:8px 10px; box-sizing:border-box;
      border-right:1px solid var(--surface-border); border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    thead th { position:sticky; z-index:2; }
    .svc { top:0; height:38px; color:var(--content-fg); border-left:2px solid var(--surface-border); }
    .svc span { position:sticky; left:170px; }
    .pkg { top:38px; }
    .side { position:sticky; left:0; z-index:1; min-width:150px; color:var(--content-fg); }
    thead .side { top:0; z-index:3; }
    .edge { border-left:2px solid var(--surface-border); }
    .err { color:var(--danger); }
    td { padding:0; min-width:120px; border-right:1px solid var(--surface-border); border-bottom:1px solid var(--surface-border); background:var(--surface); }
    td input, td select { display:block; width:100%; min-width:120px; height:36px; box-sizing:border-box; border:0; border-radius:0; padding:0 8px; background:transparent;
      font:400 15px var(--font-sans); color:var(--content-fg); }
    td input::placeholder { color:var(--content-muted); opacity:.65; }
    td input:focus, td select:focus { outline:2px solid var(--brand-500); outline-offset:-2px; }
    td select:disabled { color:var(--content-muted); }
    td.changed { background:var(--warning-bg); }
    .lnk { border:0; background:none; color:var(--brand-600); font:600 15px var(--font-sans); cursor:pointer; }
    @media (max-width: 760px) { .side { min-width:110px; } .svc span { left:120px; } .row > span { width:100%; } }
  `]
})
export class CustomerChargeSheet {
  readonly customerId = input.required<string>();
  /** "Name (CODE)". */
  readonly customerName = input('');
  readonly company = input<BookingChargeRate[]>([]);
  readonly services = input<SelectOption[]>([]);
  readonly packages = input<SelectOption[]>([]);

  private readonly service = inject(BookingChargeService);
  private readonly notify = inject(NotificationService);
  private readonly dialogs = inject(DialogService);
  private readonly dialog = inject(MatDialog);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly rows = COLUMNS;
  protected readonly fuelOnText = fuelOnText;
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly downloading = signal(false);
  protected readonly uploading = signal(false);
  private readonly scopes = signal<Record<string, Scope>>({});
  protected readonly hiddenServices = signal<ReadonlySet<string>>(new Set());
  protected readonly hiddenPacks = signal<ReadonlySet<string>>(new Set());
  private loadSub?: Subscription;

  readonly changeCount = computed(() => Object.values(this.scopes()).reduce((n, s) => n + changes(s), 0));

  /** Every column, All Modes / all package types first; a type no longer in use keeps its column while something is set for it. */
  protected readonly columns = computed<Column[]>(() => {
    const own = Object.keys(this.scopes()).map((id) => id.split('|'));
    const withOld = (opts: SelectOption[], ids: string[], all: string, old: string) => {
      const known = shortNames(opts);
      const missing = [...new Set(ids)].filter((id) => id && !known.some((k) => k.id === id));
      return [{ id: '', label: all }, ...known, ...missing.map((id, i) => ({ id, label: missing.length > 1 ? `${old} ${i + 1}` : old }))];
    };
    const services = withOld(this.services(), own.map((x) => x[0]), ALL_MODES, 'Other service type');
    const packs = withOld(this.packages(), own.map((x) => x[1]), ALL_PACKAGES, 'Other package type');
    return services.flatMap((s) => packs.map((p) => ({ id: columnId(s.id, p.id), serviceTypeId: s.id || null, packageTypeId: p.id || null,
      service: s.label, pack: p.label })));
  });
  protected readonly servicePicks = computed(() => this.picks((c) => c.serviceTypeId, (c) => c.service, this.hiddenServices()));
  protected readonly packPicks = computed(() => this.picks((c) => c.packageTypeId, (c) => c.pack, this.hiddenPacks()));
  private readonly shown = computed(() => this.columns().filter((c) =>
    !this.hiddenServices().has(c.serviceTypeId ?? '') && !this.hiddenPacks().has(c.packageTypeId ?? '')));
  protected readonly groups = computed(() => {
    const out: { id: string; label: string; columns: Column[] }[] = [];
    for (const c of this.shown()) {
      const id = c.serviceTypeId ?? '';
      if (out.at(-1)?.id !== id) out.push({ id, label: c.service, columns: [] });
      out.at(-1)!.columns.push(c);
    }
    return out;
  });
  protected readonly problems = computed(() => this.columns().flatMap((c) => {
    const m = this.scopes()[c.id]?.message;
    return m ? [`${c.service}, ${c.pack}: ${m}`] : [];
  }));
  /** The company's own charges: what applies when the customer has nothing. */
  private readonly companyCells = computed<Cells>(() => {
    const out = { ...EMPTY };
    putCharges(out, this.company().filter((r) => r.active));
    return out;
  });

  constructor() {
    effect(() => { this.customerId(); untracked(() => this.load()); });
  }

  protected load(): void {
    this.loadSub?.unsubscribe();
    this.loading.set(true);
    this.loadError.set(null);
    this.scopes.set({});
    this.loadSub = this.service.customerRowsOf(this.customerId()).subscribe({
      next: (rows) => {
        this.scopes.set(Object.fromEntries(rows.map((r) => [columnId(r.serviceTypeId, r.packageTypeId ?? null), this.toScope(r)])));
        this.loading.set(false);
      },
      error: (e: HttpErrorResponse) => { this.loadError.set(e.error?.message ?? 'Could not load the charges.'); this.loading.set(false); }
    });
  }
  private toScope(r: CustomerChargeRow): Scope {
    const cells = cellsOf({ settings: { ...NO_SETTINGS, ...r.settings }, charges: r.charges ?? [] });
    return { original: cells, value: { ...cells }, message: null };
  }

  private picks(id: (c: Column) => string | null, label: (c: Column) => string, hidden: ReadonlySet<string>): Pick[] {
    return [...new Map(this.columns().map((c) => [id(c) ?? '', label(c)]))].map(([k, l]) => ({ id: k, label: l, on: !hidden.has(k) }));
  }
  /** Shows or hides a type's columns; the last one shown stays. */
  protected toggle(target: typeof this.hiddenServices, id: string): void {
    const next = new Set(target());
    if (!next.delete(id)) next.add(id);
    const total = target === this.hiddenServices ? this.servicePicks().length : this.packPicks().length;
    if (next.size < total) target.set(next);
  }
  private showAll(): void { this.hiddenServices.set(new Set()); this.hiddenPacks.set(new Set()); }

  protected scopeOf(c: Column): Scope { return this.scopes()[c.id] ?? { original: EMPTY, value: EMPTY, message: null }; }
  protected isChanged(c: Column, k: CellKey): boolean { return differs(this.scopeOf(c), k); }
  protected label(row: ChargeColumn, c: Column): string { return `${row.label}, ${c.service}, ${c.pack}`; }
  /** What applies while the cell is empty: the customer's less exact columns, then the company's charge. */
  protected inherited(c: Column, k: CellKey): string {
    const wider = [columnId(c.serviceTypeId, null), columnId(null, c.packageTypeId), columnId(null, null)]
      .filter((id) => id !== c.id).flatMap((id) => this.scopes()[id]?.value ?? []);
    return inheritedCell(this.scopeOf(c).value, [...wider, this.companyCells()], k);
  }

  protected type(c: Column, k: CellKey, e: Event): void {
    this.put([{ c, k, text: (e.target as HTMLInputElement | HTMLSelectElement).value }]);
  }
  private put(cells: { c: Column; k: CellKey; text: string }[]): void {
    const next = { ...this.scopes() };
    for (const { c, k, text } of cells) {
      const s = next[c.id] ?? { original: EMPTY, value: EMPTY, message: null };
      next[c.id] = { ...s, value: withCell(s.value, s.original, k, text), message: null };
    }
    this.scopes.set(next);
  }

  /** A block copied from Excel fills the cells to the right and below; one cell pastes as usual. */
  protected paste(c: Column, y: number, e: ClipboardEvent): void {
    const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault();
    const x = this.shown().findIndex((s) => s.id === c.id);
    let skipped = 0;
    const cells = text.split('\n').flatMap((line, dy) => line.split('\t').flatMap((t, dx) => {
      const row = this.rows[y + dy];
      const col = this.shown()[x + dx];
      if (!row || !col) { if (t.trim()) skipped++; return []; }
      return [{ c: col, k: row.key, text: pasted(row, t) }];
    }));
    this.put(cells);
    if (skipped) this.notify.error(`${skipped} pasted cell${skipped === 1 ? '' : 's'} did not fit in the sheet.`);
  }

  /** Enter and the up / down arrows move between rows, as in Excel. */
  protected move(e: KeyboardEvent): void {
    const el = e.target as HTMLElement;
    if (el.tagName !== 'INPUT') return;
    const step = e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey) ? 1 : e.key === 'ArrowUp' || e.key === 'Enter' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    for (let y = Number(el.dataset['y']) + step; y >= 0 && y < this.rows.length; y += step) {
      const to = this.host.nativeElement.querySelector<HTMLInputElement>(`[data-y="${y}"][data-c="${el.dataset['c']}"]:not(:disabled)`);
      if (to) { to.focus(); if (to.tagName === 'INPUT') to.select(); return; }
    }
  }

  /** Copies saved charges, so typed ones are saved or undone first. */
  protected copyCharges(): void {
    if (this.changeCount()) { this.notify.error('Save or undo your changes first.'); return; }
    this.dialog.open(CopyChargesDialog, { data: { fromCustomerId: this.customerId() }, autoFocus: false, panelClass: 'app-dialog' })
      .afterClosed().subscribe((to?: string[] | null) => { if (to?.includes(this.customerId())) this.load(); });
  }

  protected undo(): void {
    this.scopes.update((all) => Object.fromEntries(Object.entries(all).map(([id, s]) => [id, { ...s, value: { ...s.original }, message: null }])));
  }

  /** Checks every changed column first: with a cell that cannot be read, nothing is saved. */
  protected save(): void {
    if (this.saving()) return;
    const changed = this.columns().filter((c) => changes(this.scopeOf(c)));
    const bodies = changed.map((c) => ({ c, body: rowInput(this.scopeOf(c).original, this.scopeOf(c).value) }));
    const wrong = bodies.filter((b) => typeof b.body === 'string');
    this.scopes.update((all) => {
      const next = { ...all };
      for (const { c, body } of bodies) next[c.id] = { ...next[c.id], message: typeof body === 'string' ? body : null };
      return next;
    });
    if (wrong.length) { this.notify.error('Nothing saved. Correct the cells listed above the sheet.'); return; }
    if (!bodies.length) return;
    this.saving.set(true);
    let failed = 0;
    from(bodies).pipe(concatMap(({ c, body }) => this.saveColumn(c, body as Exclude<typeof body, string>))).subscribe({
      next: (ok) => { if (!ok) failed++; },
      complete: () => {
        this.saving.set(false);
        if (failed) this.notify.error(`${bodies.length - failed} column(s) saved, ${failed} not saved. See the list above the sheet.`);
        else this.notify.success('Charges saved. New bookings use them.');
      }
    });
  }
  private saveColumn(c: Column, body: Exclude<ReturnType<typeof rowInput>, string>): Observable<boolean> {
    return this.service.saveCustomerRow(this.customerId(), c.serviceTypeId, c.packageTypeId, body).pipe(
      map((saved) => { this.scopes.update((all) => ({ ...all, [c.id]: this.toScope(saved) })); return true; }),
      catchError((e: HttpErrorResponse) => {
        this.scopes.update((all) => ({ ...all, [c.id]: { ...all[c.id], message: e.error?.message ?? 'Could not save.' } }));
        return of(false);
      })
    );
  }

  /** The whole sheet as it is on screen, hidden columns included. */
  protected download(): void {
    const cols = this.columns();
    const text = (row: ChargeColumn, c: Column) => row.kind === 'fuelOn' ? fuelOnText(this.scopeOf(c).value.fuelOn) : this.scopeOf(c).value[row.key];
    const rows = [[HEAD.customer, this.customerName()], [HEAD.service, ...cols.map((c) => c.service)], [HEAD.pack, ...cols.map((c) => c.pack)],
      ...this.rows.map((r) => [r.label, ...cols.map((c) => text(r, c))])];
    this.downloading.set(true);
    this.service.sheetFile(rows, NOTES).subscribe({
      next: (blob) => { this.downloading.set(false); saveBlob(blob, `charges-${codeOf(this.customerName()).replace(/[^\w-]+/g, '-')}.xlsx`); },
      error: async (e) => { this.downloading.set(false); this.notify.error(await blobErrorMessage(e, 'Could not make the Excel file.')); }
    });
  }

  protected upload(picker: HTMLInputElement): void {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file) return;
    this.uploading.set(true);
    this.service.readSheet(file).subscribe({
      next: (grid) => { this.uploading.set(false); this.fill(grid ?? []); },
      error: (e: HttpErrorResponse) => { this.uploading.set(false); this.notify.error(e.error?.message ?? 'Could not read the file.'); }
    });
  }

  /** Puts an uploaded sheet's cells in place, as changes to check and save; refuses a file it cannot match completely. */
  private fill(grid: string[][]): void {
    const [customer = [], services = [], packs = []] = grid;
    if (key(services[0] ?? '') !== key(HEAD.service) || key(packs[0] ?? '') !== key(HEAD.pack)) {
      this.notify.error('This is not a charge sheet. Download the Excel file from here, fill it in and upload it.');
      return;
    }
    const unknown: string[] = [];
    const targets: (Column | null)[] = [null];
    const width = Math.max(...grid.slice(1).map((r) => r.length));
    for (let x = 1; x < width; x++) {
      const [s, p] = [services[x] ?? '', packs[x] ?? ''];
      const c = this.columns().find((k) => key(k.service) === key(s) && key(k.pack) === key(p)) ?? null;
      if (c && targets.includes(c)) unknown.push(`${s} / ${p} is there twice`);
      if (!c && grid.slice(1).some((r) => (r[x] ?? '').trim())) unknown.push(`${s || 'column ' + (x + 1)} / ${p || 'no package type'}`);
      targets.push(c);
    }
    const cells: { c: Column; k: CellKey; text: string }[] = [];
    const seen = new Set<CellKey>();
    for (const line of grid.slice(3)) {
      if (!line.some((t) => t.trim())) continue;
      const row = this.rows.find((r) => [r.label, r.was ?? r.label].some((l) => key(l) === key(line[0] ?? '')));
      if (!row || seen.has(row.key)) { unknown.push(`row "${line[0] ?? ''}"`); continue; }
      seen.add(row.key);
      targets.forEach((c, x) => { if (c) cells.push({ c, k: row.key, text: pasted(row, line[x] ?? '') }); });
    }
    if (unknown.length) {
      this.notify.error(`Nothing filled in. Not found on this sheet: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? '…' : ''}.`);
      return;
    }
    const whose = customer[1] ?? '';
    const apply = () => {
      this.showAll();
      this.put(cells.filter(({ c, k, text }) => this.scopeOf(c).value[k].trim() !== text));
      const n = this.changeCount();
      const removed = Object.values(this.scopes()).reduce((t, s) => t + this.rows.filter((r) => differs(s, r.key) && !s.value[r.key].trim()).length, 0);
      if (n) this.notify.success(`${n} change${n === 1 ? '' : 's'} filled in${removed ? `, ${removed} of them empt${removed === 1 ? 'ies a cell' : 'y cells'}` : ''}. Check the yellow cells, then Save.`);
      else this.notify.success('The file has the same charges. Nothing to save.');
    };
    if (key(codeOf(whose)) === key(codeOf(this.customerName()))) { apply(); return; }
    this.dialogs.confirm({ title: 'Use another customer\'s sheet?', confirmLabel: 'Fill in',
      message: `This file is for ${whose || 'no named customer'}. Its charges will be filled in for ${this.customerName()}. Nothing is saved until you press Save.` })
      .subscribe((ok) => { if (ok) apply(); });
  }
}
