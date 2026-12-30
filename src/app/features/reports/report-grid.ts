import { Signal, WritableSignal, computed, signal } from '@angular/core';
import { ClientPager, clientPager } from '@shared/utils/client-pager';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { MisColumn, MisColumnFilter, MisColumnValues } from './mis-report.service';

type Cell = string | number | boolean | null | undefined;

/** Values listed under a heading at once, as on the MIS reports. */
const MAX_VALUES = 500;

export interface ReportColumn<T> {
  key: string;
  header: string;
  /** Text unless said otherwise; numbers, money and dates sort, align and read as such. */
  type?: MisColumn['type'];
  /** What the heading's filter, the sort and the export work on; the row's own `key` when left out. */
  value?: (row: T) => Cell;
  width?: string;
  /** How a value reads in the cell ("485" as "8 h 5 m"), for its filter and the export; sorting stays on the value. */
  text?: (value: string) => string;
  /** A shipment status: the filter lists it as the coloured badge. */
  shipmentStatus?: boolean;
  /** A column of buttons: no filter, no sort, not exported. */
  actions?: boolean;
  /** Only in the Excel export. */
  exportOnly?: boolean;
  /** Added up under the column in the export (and in the table's footer, when the report has one). */
  total?: boolean;
}

export interface ReportSort { key: string; direction: 'asc' | 'desc'; }

export interface ReportGridOptions<T> {
  sort?: ReportSort;
  /** Shows a Total row under the table. */
  footer?: boolean;
  /** Rows that are listed but left out of the totals answer false (a cancelled invoice). */
  counted?: (row: T) => boolean;
  /** Narrows the rows further than the headings do (a card that was picked); null for all of them. */
  pick?: () => ((row: T) => boolean) | null;
}

/**
 * A report's rows with the MIS report's features: a filter on every heading, sorting, rows per page, totals and an export.
 * All of them work on every row given, never on one page only, so a report must hand over all its rows.
 */
export interface ReportGrid<T> {
  readonly columns: Signal<ReportColumn<T>[]>;
  readonly filters: Signal<Partial<Record<string, MisColumnFilter>>>;
  readonly filterCount: Signal<number>;
  readonly sort: WritableSignal<ReportSort | null>;
  readonly size: WritableSignal<number>;
  /** The rows the heading filters leave, sorted: what is on screen, totalled and exported. */
  readonly shown: Signal<T[]>;
  /** What the heading filters leave, before `pick`: for the counts on the cards one picks from. */
  readonly matched: Signal<T[]>;
  readonly pager: ClientPager<T>;
  readonly footer: boolean;
  filter(key: string, f: MisColumnFilter | null): void;
  clearFilters(): void;
  sortBy(key: string): void;
  /** The column's different values that contain the text, within every other filter. */
  values(column: ReportColumn<T>, contains: string): MisColumnValues;
  /** The sum of a column over the shown rows. */
  sum(key: string): number;
  /** Saves the shown rows as a file Excel opens; answers how many. */
  export(name: string): number;
}

/** Call it where signals may be read (a component field): `columns` and `rows` may use other signals, such as branch names. */
export function reportGrid<T>(
  columns: ReportColumn<T>[] | (() => ReportColumn<T>[]), rows: () => T[], options: ReportGridOptions<T> = {}
): ReportGrid<T> {
  const allColumns = computed(() => typeof columns === 'function' ? columns() : columns);
  const byKey = computed(() => new Map(allColumns().map((c) => [c.key, c])));
  const filters = signal<Partial<Record<string, MisColumnFilter>>>({});
  const sort = signal<ReportSort | null>(options.sort ?? null);
  const size = signal(50);

  const passing = (skip?: string): T[] => {
    // A filter on a column this view does not have (the other tab's) filters nothing.
    const tests = Object.entries(filters()).flatMap(([key, f]) => {
      const column = byKey().get(key);
      return f && column && key !== skip ? [tester(column, f)] : [];
    });
    return tests.length ? rows().filter((r) => tests.every((t) => t(r))) : rows();
  };

  const picked = (list: T[]): T[] => {
    const wanted = options.pick?.();
    return wanted ? list.filter(wanted) : list;
  };
  const matched = computed(() => passing());

  const shown = computed(() => {
    const list = picked(matched());
    const s = sort();
    const column = s && byKey().get(s.key);
    if (!s || !column) return list;
    const sign = s.direction === 'asc' ? 1 : -1;
    return list.map((row) => ({ row, v: cellOf(column, row) }))
      .sort((a, b) => blank(a.v) || blank(b.v) ? Number(blank(a.v)) - Number(blank(b.v)) : sign * compare(column, a.v, b.v))
      .map((x) => x.row);
  });
  const pager = clientPager(shown, () => size());
  const counted = computed(() => options.counted ? shown().filter(options.counted) : shown());
  const sum = (key: string): number => {
    const column = byKey().get(key);
    if (!column) return 0;
    return Math.round(counted().reduce((t, r) => t + (Number(cellOf(column, r)) || 0), 0) * 1000) / 1000;
  };

  return {
    columns: computed(() => allColumns().filter((c) => !c.exportOnly)),
    filters, sort, size, shown, matched, pager, sum,
    filterCount: computed(() => Object.keys(filters()).filter((k) => byKey().has(k)).length),
    footer: !!options.footer,
    filter(key, f) {
      const { [key]: _, ...rest } = filters();
      filters.set(f ? { ...rest, [key]: f } : rest);
      pager.go(0);
    },
    clearFilters() { filters.set({}); pager.go(0); },
    sortBy(key) {
      const s = sort();
      sort.set({ key, direction: s?.key === key && s.direction === 'asc' ? 'desc' : 'asc' });
      pager.go(0);
    },
    values(column, contains) {
      const wanted = contains.trim().toLowerCase();
      const found = new Map<string, { value: string; count: number }>();
      for (const row of picked(passing(column.key))) {
        const value = filterText(column, row);
        if (wanted && !matches(column, value, wanted)) continue;
        const seen = found.get(value.toLowerCase());
        if (seen) seen.count++; else found.set(value.toLowerCase(), { value, count: 1 });
      }
      const values = [...found.values()].sort((a, b) =>
        !a.value || !b.value ? Number(!a.value) - Number(!b.value) : compare(column, a.value, b.value));
      return { values: values.slice(0, MAX_VALUES), more: values.length > MAX_VALUES };
    },
    export(name) {
      const cols = allColumns().filter((c) => !c.actions);
      const list = shown();
      const totals = cols.flatMap((c, i) => c.total ? [i] : []);
      const out = new Set(options.counted ? list.filter((r) => !options.counted!(r)) : []);
      const lines = list.map((r) => cols.map((c) => out.has(r) && c.total ? 0 : exportCell(c, r)));
      downloadCsv(`${name}-${localDay(new Date())}.csv`, cols.map((c) => c.header), lines, totals.length ? totals : null);
      return list.length;
    }
  };
}

function cellOf<T>(c: ReportColumn<T>, row: T): Cell {
  const v = c.value ? c.value(row) : (row as Record<string, Cell>)[c.key];
  // Lookups answer a dash for "none": a blank cell to the filter, the sort and the export.
  return v === '—' ? '' : v;
}

function blank(v: Cell): boolean { return v === null || v === undefined || v === ''; }

function isNumber(c: { type?: MisColumn['type'] }): boolean { return c.type === 'number' || c.type === 'money' || c.type === 'int'; }

function compare(c: { type?: MisColumn['type'] }, a: Cell, b: Cell): number {
  return isNumber(c) ? Number(a) - Number(b) : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function pad(n: number): string { return String(n).padStart(2, '0'); }
/** The day of a moment, yyyy-MM-dd, in the time the cells are shown in. */
export function localDay(d: Date): string { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

/** The day a date or a moment falls on, yyyy-MM-dd, in the time the cells are shown in. */
function dayOf(v: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  return isNaN(d.getTime()) ? v : localDay(d);
}

/** The cell as its filter knows it: a moment by its day, everything else as text; '' when blank. */
function filterText<T>(c: ReportColumn<T>, row: T): string {
  const v = cellOf(c, row);
  if (blank(v)) return '';
  if (c.type === 'date' || c.type === 'datetime') return dayOf(String(v));
  return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v).trim();
}

interface Readable { type?: MisColumn['type']; text?: (value: string) => string; }

/** A search finds what is stored and what is read on screen (24-12-2026 as well as 2026-12-24). */
function matches(c: Readable, value: string, wanted: string): boolean {
  return value.toLowerCase().includes(wanted) || readable(c, value).toLowerCase().includes(wanted);
}

function tester<T>(c: ReportColumn<T>, f: MisColumnFilter): (row: T) => boolean {
  const wanted = f.contains.trim().toLowerCase();
  const picked = new Set(f.values.map((v) => v.toLowerCase()));
  return (row) => {
    const value = filterText(c, row);
    return (!wanted || matches(c, value, wanted)) && picked.has(value.toLowerCase()) !== f.exclude;
  };
}

/** A filter value written as the MIS cells are. */
export function readable(c: Readable, value: string): string {
  if (!value) return value;
  if (c.text) return c.text(value);
  switch (c.type) {
    case 'money': return '₹' + Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'number': return Number(value).toLocaleString('en-IN', { maximumFractionDigits: 3 });
    case 'date': case 'datetime': return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('-') : value;
    default: return value;
  }
}

function exportCell<T>(c: ReportColumn<T>, row: T): Cell {
  const v = cellOf(c, row);
  if (blank(v)) return '';
  if (c.text) return c.text(String(v));
  if (c.type === 'datetime') {
    const d = new Date(String(v));
    return isNaN(d.getTime()) ? v : `${localDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v;
}
