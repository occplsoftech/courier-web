import { ChangeDetectionStrategy, Component, TemplateRef, contentChild, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { of } from 'rxjs';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { MisColumnFilterButton } from './mis-column-filter';
import { MisColumn } from './mis-report.service';
import { ReportColumn, ReportGrid, readable } from './report-grid';

/**
 * The table of a report, laid out and working as the MIS report's: a filter on every heading, click a heading to sort, rows
 * per page, headings and the first column staying in view. The state is the page's {@link ReportGrid}; the page draws the
 * cells in a `#row` template, one `<td>` per column.
 */
@Component({
  selector: 'app-report-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, MatIconModule, UiPagination, MisColumnFilterButton],
  template: `
    @if (problem(); as msg) {
      <div class="problem" role="alert"><mat-icon>error_outline</mat-icon><span>{{ msg }}</span></div>
    }
    <section class="app-card grid">
      <div class="grid__head">
        <div>
          <h2 class="text-h3" data-count>{{ loading() ? 'Loading…' : grid().shown().length + ' ' + noun() }}</h2>
          @if (progress(); as p) { <p class="text-caption" role="status">{{ p.loaded }} of {{ p.total }} loaded. Filters and totals work when all are here.</p> }
          @else if (caption()) { <p class="text-caption">{{ caption() }}</p> }
        </div>
        @if (grid().filterCount(); as n) {
          <button type="button" class="clear" data-clear-columns (click)="grid().clearFilters()">
            <mat-icon>filter_alt_off</mat-icon> Clear {{ n }} column filter{{ n > 1 ? 's' : '' }}</button>
        }
        <label class="size">Rows
          <select aria-label="Rows per page" (change)="onSize($event)">
            @for (n of sizes; track n) { <option [value]="n" [selected]="n === grid().size()">{{ n }}</option> }
          </select>
        </label>
      </div>

      <div class="tbl app-scroll" [class.tbl--busy]="loading() && grid().shown().length" [class.tbl--sel]="selectable()">
        <table [attr.aria-label]="label()">
          <thead><tr>
            @if (selectable()) {
              <th class="sel"><input type="checkbox" aria-label="Select all on this page" [checked]="allSelected()"
                [indeterminate]="someSelected() && !allSelected()" (change)="onSelectPage($event)" /></th>
            }
            <th class="sno">#</th>
            @for (c of grid().columns(); track c.key) {
              <th [class.num]="isNum(c)" [style.min-width]="c.width" [attr.aria-sort]="sorted(c)">@if (c.actions) { {{ c.header }} } @else {
                <button type="button" class="sort" [attr.data-sort]="c.key" (click)="grid().sortBy(c.key)">{{ c.header }}@if (sorted(c); as s) {
                  <mat-icon aria-hidden="true">{{ s === 'ascending' ? 'arrow_upward' : 'arrow_downward' }}</mat-icon> }</button>
                <span [attr.inert]="loading() ? '' : null"><app-mis-column-filter [column]="filterColumn(c)" [filter]="grid().filters()[c.key] ?? null"
                  [load]="valuesOf(c)" [format]="textOf(c)" (changed)="grid().filter(c.key, $event)" /></span>
              }</th>
            }
          </tr></thead>
          <tbody>
            @if (loading() && !grid().shown().length) {
              @for (i of skeleton; track i) { <tr class="sk"><td [attr.colspan]="span()"><span class="sk__bar"></span></td></tr> }
            }
            @for (r of grid().pager.rows(); track $index) {
              <tr [class.go]="clickable()" [class.void]="faded()(r)" (click)="rowClick.emit(r)">
                @if (selectable()) {
                  <td class="sel" (click)="$event.stopPropagation()">@if (canSelect()(r)) {
                    <input type="checkbox" [attr.aria-label]="'Select row ' + (grid().pager.offset() + $index + 1)" [checked]="isSelected(r)"
                           (change)="onSelectRow(r, $event)" /> }</td>
                }
                <td class="sno">{{ grid().pager.offset() + $index + 1 }}</td>
                <ng-container [ngTemplateOutlet]="row() ?? null" [ngTemplateOutletContext]="{ $implicit: r }" />
              </tr>
            }
          </tbody>
          @if (grid().footer && grid().shown().length && !loading()) {
            <tfoot><tr>
              @if (selectable()) { <td></td> }<td></td>
              @for (c of grid().columns(); track c.key; let first = $first) {
                <td [class.num]="isNum(c)">{{ c.total ? totalOf(c) : first ? 'Total' : '' }}</td>
              }
            </tr></tfoot>
          }
        </table>
        @if (!loading() && !grid().shown().length) {
          <div class="empty">
            <mat-icon>inbox</mat-icon>
            <strong>{{ emptyTitle() }}</strong>
            <span class="text-caption">{{ grid().filterCount() ? 'Nothing matches the column filters.' : emptyHint() }}</span>
          </div>
        }
      </div>
      @if (grid().shown().length) { <app-pagination [page]="grid().pager.page()" (pageChange)="grid().pager.go($event)" /> }
    </section>
  `,
  styles: [`
    :host { display:flex; flex-direction:column; gap:12px; min-width:0; }
    .problem { display:flex; gap:10px; align-items:center; padding:12px 16px; border-radius:var(--r-card);
      background:var(--danger-subtle, #fdecef); color:var(--danger-strong, #9b1c31); font:600 15px var(--font-sans); }
    .grid { padding:16px 18px 6px; display:flex; flex-direction:column; gap:12px; min-width:0; }
    .grid__head { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; }
    .clear { display:flex; gap:4px; align-items:center; height:34px; margin-left:auto; border:0; background:none; cursor:pointer;
      font:600 14px var(--font-sans); color:var(--brand-600); }
    .clear mat-icon { font-size:18px; width:18px; height:18px; }
    .size { display:flex; gap:8px; align-items:center; font:500 14px var(--font-sans); color:var(--content-muted); }
    .size select { height:34px; padding:0 8px; border-radius:10px; border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); }
    .tbl { overflow:auto; max-height:62vh; border:1px solid var(--surface-border); border-radius:12px; position:relative; transition:opacity .15s ease; }
    .tbl--busy { opacity:.55; }
    table { border-collapse:separate; border-spacing:0; width:max-content; min-width:100%; font:400 14px var(--font-sans); }
    th { position:sticky; top:0; z-index:2; padding:10px 14px; white-space:nowrap; text-align:left; border-bottom:1px solid var(--surface-border);
      background:var(--surface-muted); font:700 12px var(--font-sans); text-transform:uppercase; letter-spacing:.04em; color:var(--content-muted); }
    .sort { padding:0; border:0; background:none; cursor:pointer; color:inherit; font:inherit; letter-spacing:inherit; text-transform:inherit; }
    .sort:hover { color:var(--brand-600); }
    .sort mat-icon { font-size:14px; width:14px; height:14px; vertical-align:middle; }
    /* The cells come from the page's own template, so they are reached with ng-deep; :where keeps the page's own cell styles stronger. */
    .tbl ::ng-deep :where(td) { padding:10px 14px; white-space:nowrap; max-width:380px; overflow:hidden; text-overflow:ellipsis;
      border-bottom:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); }
    .tbl ::ng-deep tbody tr:nth-child(even) > td { background:color-mix(in srgb, var(--surface-muted) 45%, var(--surface)); }
    .tbl ::ng-deep tbody tr:hover > td { background:var(--brand-50); }
    .tbl:not(.tbl--sel) ::ng-deep tbody tr > td:nth-child(2):not([colspan]), .tbl--sel ::ng-deep tbody tr > td:nth-child(3) {
      position:sticky; left:0; z-index:1; box-shadow:1px 0 0 var(--surface-border); }
    .tbl:not(.tbl--sel) th:nth-child(2), .tbl--sel th:nth-child(3) { left:0; z-index:3; box-shadow:1px 0 0 var(--surface-border); }
    .go { cursor:pointer; }
    .tbl ::ng-deep tr.void > td { color:var(--content-muted); text-decoration:line-through; }
    th.num, td.num { text-align:right; font-variant-numeric:tabular-nums; }
    .sno { width:44px; text-align:right; color:var(--content-muted); }
    .sel { width:44px; text-align:center; }
    .sel input { width:18px; height:18px; cursor:pointer; accent-color:var(--brand-600); }
    tfoot td { position:sticky; bottom:0; z-index:2; background:var(--surface-muted); font-weight:700; border-top:1px solid var(--surface-border); }
    /* "Total" stays with the first column, or a scrolled total would sit under its heading. */
    .tbl:not(.tbl--sel) tfoot td:nth-child(2), .tbl--sel tfoot td:nth-child(3) { left:0; z-index:3; box-shadow:1px 0 0 var(--surface-border); }
    .sk__bar { display:block; height:12px; width:60%; border-radius:6px; background:var(--surface-muted); animation:pulse 1.2s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity:.4; } }
    .empty { display:flex; flex-direction:column; align-items:center; gap:6px; padding:40px 16px; color:var(--content-muted); }
    .empty mat-icon { font-size:40px; width:40px; height:40px; color:var(--brand-400); }
    .empty strong { color:var(--content-fg); font:600 16px var(--font-sans); }
    @media (prefers-reduced-motion: reduce) { .sk__bar { animation:none; } .tbl { transition:none; } }
  `]
})
export class ReportTable<T> {
  readonly grid = input.required<ReportGrid<T>>();
  readonly loading = input(false);
  /** How many rows are here while the rest still load; null otherwise. */
  readonly progress = input<{ loaded: number; total: number } | null>(null);
  /** Why the rows could not be loaded. */
  readonly problem = input<string | null>(null);
  readonly label = input('Report');
  /** What the rows are, after their count: "shipment(s)". */
  readonly noun = input('row(s)');
  readonly caption = input('');
  readonly emptyTitle = input('No records');
  readonly emptyHint = input('Nothing matches these filters.');
  /** Whether a click on a row leads somewhere (`rowClick`). */
  readonly clickable = input(false);
  readonly rowClick = output<T>();
  /** Rows to draw struck through (a cancelled invoice). */
  readonly faded = input<(row: T) => boolean>(() => false);
  readonly row = contentChild<TemplateRef<{ $implicit: T }>>('row');

  /** Row checkboxes and a "select all on this page"; the page keeps the selected ids. */
  readonly selectable = input(false);
  readonly selectedIds = input<ReadonlySet<unknown>>(new Set());
  readonly canSelect = input<(row: T) => boolean>(() => true);
  readonly selectRows = output<{ rows: T[]; selected: boolean }>();

  protected readonly sizes = [25, 50, 100, 200];
  protected readonly skeleton = [0, 1, 2, 3, 4, 5];

  protected isNum(c: ReportColumn<T>): boolean { return c.type === 'money' || c.type === 'number' || c.type === 'int'; }
  protected span(): number { return this.grid().columns().length + (this.selectable() ? 2 : 1); }
  protected sorted(c: ReportColumn<T>): 'ascending' | 'descending' | null {
    const s = this.grid().sort();
    return s?.key !== c.key ? null : s.direction === 'asc' ? 'ascending' : 'descending';
  }
  /** The filter button draws the values of a column keyed "status" as shipment badges; only shipment statuses may be. */
  protected filterColumn(c: ReportColumn<T>): MisColumn {
    return { key: c.shipmentStatus ? 'status' : `column-${c.key}`, header: c.header, type: c.type ?? 'text' };
  }
  protected valuesOf(c: ReportColumn<T>) { return (contains: string) => of(this.grid().values(c, contains)); }
  protected textOf(c: ReportColumn<T>) { return (v: string) => readable(c, v); }
  protected totalOf(c: ReportColumn<T>): string { return readable(c, String(this.grid().sum(c.key))); }
  protected onSize(e: Event): void { this.grid().size.set(Number((e.target as HTMLSelectElement).value)); this.grid().pager.go(0); }

  private choosable(): T[] { return this.grid().pager.rows().filter((x) => this.canSelect()(x)); }
  protected isSelected(r: T): boolean { return this.selectedIds().has((r as { id?: unknown }).id); }
  protected allSelected(): boolean { const r = this.choosable(); return r.length > 0 && r.every((x) => this.isSelected(x)); }
  protected someSelected(): boolean { return this.choosable().some((x) => this.isSelected(x)); }
  protected onSelectRow(r: T, e: Event): void { this.selectRows.emit({ rows: [r], selected: (e.target as HTMLInputElement).checked }); }
  protected onSelectPage(e: Event): void { this.selectRows.emit({ rows: this.choosable(), selected: (e.target as HTMLInputElement).checked }); }
}
