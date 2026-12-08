import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { OverlayModule } from '@angular/cdk/overlay';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { Observable, Subject, catchError, map, of, switchMap, timer } from 'rxjs';
import { ShipmentStatus } from '@core/models/shipment.model';
import { ShipmentStatusBadge } from '../shipment/components/shipment-status-badge';
import { MisColumn, MisColumnFilter, MisColumnValues } from './mis-report.service';

/**
 * The filter button on a report heading, working as Excel's does: search, tick the values to keep, Apply. The list comes
 * from the server (the page on screen is only part of the report) and holds at most 500 values, so "all but these" is
 * kept as such rather than as the list of everything ticked.
 */
@Component({
  selector: 'app-mis-column-filter',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [OverlayModule, MatIconModule, ShipmentStatusBadge],
  template: `
    <button type="button" class="btn" [class.btn--on]="filter()" cdkOverlayOrigin #origin="cdkOverlayOrigin"
            [attr.aria-label]="'Filter ' + column().header + (filter() ? ' (on)' : '')" [attr.aria-expanded]="open()" (click)="show()">
      <mat-icon>{{ filter() ? 'filter_alt' : 'arrow_drop_down' }}</mat-icon>
    </button>
    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin" [cdkConnectedOverlayOpen]="open()"
                 [cdkConnectedOverlayHasBackdrop]="true" cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop"
                 [cdkConnectedOverlayPush]="true" (backdropClick)="open.set(false)" (detach)="open.set(false)">
      <div class="panel" role="dialog" [attr.aria-label]="'Filter ' + column().header">
        <input class="search" type="search" [placeholder]="'Search ' + column().header" aria-label="Search values" [value]="search()"
               (input)="onSearch($event)" (keydown.enter)="apply()" />
        <div class="list app-scroll" [class.list--busy]="loading()">
          @if (failed()) {
            <p class="note" role="alert">The values could not be loaded. Close and try again.</p>
          } @else if (values().length) {
            <label class="opt opt--all"><input type="checkbox" [checked]="all()" [indeterminate]="!all() && !none()" (change)="toggleAll()" />
              <span class="opt__v">{{ search().trim() ? '(Select all search results)' : '(Select all)' }}</span></label>
            @for (v of values(); track v.value) {
              <label class="opt"><input type="checkbox" [checked]="ticked(v.value)" (change)="toggle(v.value)" />
                <span class="opt__v" [title]="v.value">
                  @if (!v.value) { (Blanks) }
                  @else if (column().key === 'status') { <app-shipment-status-badge [status]="status(v.value)" /> }
                  @else { {{ format()(v.value) }} }
                </span>
                <span class="opt__n">{{ v.count }}</span></label>
            }
            @if (more()) { <p class="note">Only the first {{ values().length }} values are listed. Search to find others.</p> }
          } @else {
            <p class="note">{{ loading() ? 'Loading…' : 'No matching values' }}</p>
          }
        </div>
        <div class="foot">
          <button type="button" class="act" [disabled]="!filter()" (click)="clear()">Clear filter</button>
          <button type="button" class="act act--main" [disabled]="none()" (click)="apply()">Apply</button>
        </div>
      </div>
    </ng-template>
  `,
  styles: [`
    .btn { display:inline-grid; place-items:center; width:24px; height:24px; padding:0; margin-left:4px; vertical-align:middle;
      border:1px solid var(--surface-border); border-radius:6px; background:var(--surface); color:var(--content-muted); cursor:pointer; }
    .btn:hover { border-color:var(--brand-400); color:var(--brand-600); }
    .btn--on { background:var(--brand-600); border-color:var(--brand-600); color:#fff; }
    .btn--on:hover { color:#fff; }
    .btn mat-icon { font-size:18px; width:18px; height:18px; }
    .panel { display:flex; flex-direction:column; gap:10px; width:290px; padding:12px; background:var(--surface); color:var(--content-fg);
      border:1px solid var(--surface-border); border-radius:12px; box-shadow:0 12px 32px rgba(0,0,0,.18); font:400 14px var(--font-sans); }
    .search { height:38px; padding:0 10px; border:1px solid var(--surface-border); border-radius:8px; background:var(--surface);
      color:var(--content-fg); font:400 14px var(--font-sans); }
    .list { max-height:260px; min-height:60px; overflow:auto; border:1px solid var(--surface-border); border-radius:8px; padding:4px 0; }
    .list--busy { opacity:.55; }
    .opt { display:flex; align-items:center; gap:8px; padding:5px 10px; cursor:pointer; }
    .opt:hover { background:var(--brand-50); }
    .opt input { width:16px; height:16px; flex:none; accent-color:var(--brand-600); }
    .opt--all { font-weight:600; }
    .opt__v { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .opt__n { color:var(--content-muted); font-size:12px; }
    .note { margin:0; padding:8px 10px; color:var(--content-muted); }
    .foot { display:flex; justify-content:space-between; gap:8px; }
    .act { height:34px; padding:0 14px; border-radius:8px; border:1px solid var(--surface-border); background:var(--surface);
      color:var(--content-fg); font:600 14px var(--font-sans); cursor:pointer; }
    .act--main { background:var(--brand-600); border-color:var(--brand-600); color:#fff; }
    .act:disabled { opacity:.5; cursor:default; }
  `]
})
export class MisColumnFilterButton {
  readonly column = input.required<MisColumn>();
  readonly filter = input<MisColumnFilter | null>(null);
  /** The column's values that contain the text. */
  readonly load = input.required<(contains: string) => Observable<MisColumnValues>>();
  readonly format = input<(value: string) => string>((v) => v);
  /** The new filter, or null when nothing is filtered out. */
  readonly changed = output<MisColumnFilter | null>();

  protected readonly open = signal(false);
  protected readonly search = signal('');
  /** The values that differ from the rest: unticked ones when `exclude`, else the only ticked ones. */
  private readonly picked = signal<ReadonlySet<string>>(new Set());
  private readonly exclude = signal(true);
  protected readonly values = signal<MisColumnValues['values']>([]);
  protected readonly more = signal(false);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly all = computed(() => this.exclude() && !this.picked().size);
  protected readonly none = computed(() => !this.exclude() && !this.picked().size);

  private readonly wanted = new Subject<{ text: string; wait: number }>();

  constructor() {
    this.wanted.pipe(
      switchMap(({ text, wait }) => timer(wait).pipe(
        switchMap(() => this.load()(text)),
        map((r): MisColumnValues | null => r),
        catchError(() => of(null)))),
      takeUntilDestroyed(inject(DestroyRef))
    ).subscribe((r) => {
      this.loading.set(false);
      this.failed.set(!r);
      this.values.set(r?.values ?? []);
      this.more.set(!!r?.more);
    });
  }

  protected show(): void {
    const f = this.filter();
    this.search.set(f?.contains ?? '');
    this.exclude.set(f?.exclude ?? true);
    this.picked.set(new Set(f?.values ?? []));
    this.values.set([]);
    this.open.set(true);
    this.fetch(0);
  }

  protected onSearch(e: Event): void {
    this.search.set((e.target as HTMLInputElement).value);
    this.exclude.set(true);
    this.picked.set(new Set());
    this.fetch(300);
  }

  private fetch(wait: number): void {
    this.loading.set(true);
    this.failed.set(false);
    this.wanted.next({ text: this.search().trim(), wait });
  }

  protected ticked(v: string): boolean { return this.exclude() !== this.picked().has(v); }
  protected status(v: string): ShipmentStatus { return v as ShipmentStatus; }

  protected toggle(v: string): void {
    const next = new Set(this.picked());
    if (!next.delete(v)) next.add(v);
    this.picked.set(next);
  }

  protected toggleAll(): void {
    this.exclude.set(!this.all());
    this.picked.set(new Set());
  }

  protected apply(): void {
    if (this.none()) return;
    const contains = this.search().trim();
    this.open.set(false);
    this.changed.emit(this.all() && !contains ? null : { contains, exclude: this.exclude(), values: [...this.picked()] });
  }

  protected clear(): void { this.open.set(false); this.changed.emit(null); }
}
