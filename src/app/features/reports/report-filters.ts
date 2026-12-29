import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { addDays } from '@features/attendance/attendance.util';
import { todayIst } from './today-ist';

export type DatePreset = 'all' | 'today' | 'yesterday' | 'last7' | 'last30' | 'month' | 'lastMonth';

const LABELS: Record<DatePreset, string> = {
  all: 'All dates', today: 'Today', yesterday: 'Yesterday', last7: 'Last 7 days', last30: 'Last 30 days', month: 'This month', lastMonth: 'Last month'
};

/** The days a preset stands for, counted from today; '' is no limit. */
function rangeOf(p: DatePreset, today: string): { from: string; to: string } {
  const monthStart = today.slice(0, 8) + '01';
  switch (p) {
    case 'all': return { from: '', to: '' };
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: addDays(today, -1), to: addDays(today, -1) };
    case 'last7': return { from: addDays(today, -6), to: today };
    case 'last30': return { from: addDays(today, -29), to: today };
    case 'month': return { from: monthStart, to: today };
    case 'lastMonth': { const end = addDays(monthStart, -1); return { from: end.slice(0, 8) + '01', to: end }; }
  }
}

/** A report's From and To: a preset ("This month") or two dates of the user's own; '' is no limit. */
export class ReportDates {
  readonly today = todayIst();
  readonly preset = signal<DatePreset | null>(null);
  readonly from = signal('');
  readonly to = signal('');
  readonly changed = computed(() => this.preset() !== this.start);
  /** For the table's caption. */
  readonly label = computed(() => {
    const day = (d: string) => d.split('-').reverse().join('-');
    const [f, t] = [this.from(), this.to()];
    if (!f && !t) return 'All dates';
    if (!t) return `From ${day(f)}`;
    if (!f) return `Up to ${day(t)}`;
    return f === t ? day(f) : `${day(f)} to ${day(t)}`;
  });

  /** `maxDays`: the most days the server answers for at once; such a report always has both dates. */
  constructor(private readonly start: DatePreset, private readonly maxDays = 0) { this.apply(start); }

  apply(p: DatePreset): void {
    const range = rangeOf(p, this.today);
    this.preset.set(p);
    this.from.set(range.from);
    this.to.set(range.to);
  }

  /** One date of the user's own; the other follows when it would end up on the wrong side. */
  set(which: 'from' | 'to', value: string): void {
    if (this.maxDays && !value) return;
    this[which].set(value);
    if (this.from() && this.to() && this.from() > this.to()) (which === 'from' ? this.to : this.from).set(value);
    if (this.maxDays && this.to() > addDays(this.from(), this.maxDays - 1)) {
      if (which === 'from') this.to.set(addDays(value, this.maxDays - 1)); else this.from.set(addDays(value, 1 - this.maxDays));
    }
    this.preset.set(!this.from() && !this.to() ? 'all' : null);
  }

  reset(): void { this.apply(this.start); }

  /** Whether a day (yyyy-MM-dd) lies in the range, for a report that filters its rows itself. */
  holds(day: string): boolean { return (!this.from() || day >= this.from()) && (!this.to() || day <= this.to()); }
}

/** The filter card of a report, as on the MIS report: date presets, From and To, then the report's own filters (content) and Reset. */
@Component({
  selector: 'app-report-filters',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <section class="app-card filters" aria-label="Filters">
      @if (dates(); as d) {
        <div class="presets">
          @for (p of presets(); track p) {
            <button type="button" class="chip" [attr.data-preset]="p" [class.chip--on]="d.preset() === p" (click)="d.apply(p); changed.emit()">{{ labels[p] }}</button>
          }
        </div>
      }
      <div class="filters__row">
        @if (dates(); as d) {
          <label class="fld"><span class="fld__label">{{ dateLabel() }} from</span>
            <input class="clay-inset fld__input" type="date" aria-label="From" [value]="d.from()" [max]="d.today" (change)="onDate('from', $event)" /></label>
          <label class="fld"><span class="fld__label">{{ dateLabel() }} to</span>
            <input class="clay-inset fld__input" type="date" aria-label="To" [value]="d.to()" [max]="d.today" (change)="onDate('to', $event)" /></label>
        }
        <ng-content />
        @if (dirty() || dates()?.changed()) {
          <button type="button" class="reset" data-reset (click)="onReset()"><mat-icon>restart_alt</mat-icon> Reset</button>
        }
      </div>
    </section>
  `,
  styles: [`
    .filters { padding:16px 18px; display:flex; flex-direction:column; gap:14px; }
    .presets { display:flex; gap:8px; flex-wrap:wrap; }
    .chip { font:600 13px var(--font-sans); padding:6px 14px; border-radius:999px; cursor:pointer;
      border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); }
    .chip:hover { border-color:var(--brand-400); }
    .chip--on { background:var(--brand-600); border-color:var(--brand-600); color:#fff; }
    .filters__row { display:flex; gap:14px; flex-wrap:wrap; align-items:flex-end; }
    .fld { display:flex; flex-direction:column; gap:6px; min-width:160px; }
    .fld__label { font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld__input { height:44px; padding:0 12px; border:0; font:500 15px var(--font-sans); color:var(--content-fg); }
    .reset { display:flex; gap:4px; align-items:center; height:44px; border:0; background:none; cursor:pointer;
      font:600 14px var(--font-sans); color:var(--brand-600); }
    .reset mat-icon { font-size:18px; width:18px; height:18px; }
  `]
})
export class ReportFilters {
  readonly dates = input<ReportDates | null>(null);
  /** What the dates are: "Booked", "Delivered". */
  readonly dateLabel = input('Booked');
  /** Whether one of the report's own filters or a column filter is set, so Reset is offered. */
  readonly dirty = input(false);
  /** The dates changed. */
  readonly changed = output<void>();
  /** Reset was pressed: the dates are back already, the page resets its own filters and loads. */
  readonly cleared = output<void>();

  /** False for a report the server answers only for a limited range. */
  readonly allDates = input(true);

  protected readonly presets = computed<DatePreset[]>(() =>
    [...(this.allDates() ? ['all' as const] : []), 'today', 'yesterday', 'last7', 'last30', 'month', 'lastMonth']);
  protected readonly labels = LABELS;

  protected onDate(which: 'from' | 'to', e: Event): void { 
    const input = e.target as HTMLInputElement;
    this.dates()?.set(which, input.value);
    // An emptied date a report cannot do without comes back.
    input.value = this.dates()?.[which]() ?? '';
    this.changed.emit();
  }
  protected onReset(): void { this.dates()?.reset(); this.cleared.emit(); }
}

export interface ReportStat { icon: string; label: string; value: string; }

/** The totals over the shown rows, as on the MIS report. */
@Component({
  selector: 'app-report-stats',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <div class="stats" aria-label="Totals">
      @for (s of stats(); track s.label) {
        <div class="stat"><span class="stat__icon"><mat-icon>{{ s.icon }}</mat-icon></span>
          <span><span class="stat__l">{{ s.label }}</span><span class="stat__v">{{ loading() ? '—' : s.value }}</span></span></div>
      }
    </div>
  `,
  styles: [`
    .stats { display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:12px; }
    .stat { display:flex; gap:12px; align-items:center; padding:14px 18px; background:var(--surface);
      border:1px solid var(--surface-border); border-radius:var(--r-card); box-shadow:var(--shadow-clay-sm); }
    .stat > span:last-child { display:flex; flex-direction:column; gap:2px; }
    .stat__icon { display:grid; place-items:center; flex:none; width:42px; height:42px; border-radius:12px; background:var(--brand-50); color:var(--brand-600); }
    .stat__l { font:500 14px var(--font-sans); color:var(--content-muted); }
    .stat__v { font:700 22px var(--font-sans); color:var(--content-fg); }
  `]
})
export class ReportStats {
  readonly stats = input.required<ReportStat[]>();
  /** Until every row is here the totals would be wrong, so they are dashes. */
  readonly loading = input(false);
}

/** ₹1,234.50 and 12.5 kg, as the MIS report writes its totals. */
export function rupees(n: number): string { return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
export function kilos(n: number): string { return n.toLocaleString('en-IN', { maximumFractionDigits: 3 }) + ' kg'; }
