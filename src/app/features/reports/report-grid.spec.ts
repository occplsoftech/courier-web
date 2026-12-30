import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { NEVER, Observable, Subject, firstValueFrom, of, throwError, toArray } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Page, PageQuery } from '@core/models/page.model';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { ReportDates } from './report-filters';
import { ReportColumn, reportGrid } from './report-grid';
import { ReportRows } from './report-rows';

interface Row { id: string; city: string | null; amount: number | null; day: string; branch: string; void?: boolean; }
const row = (id: string, city: string | null, amount: number | null, day = '2026-12-24', branch = 'b1'): Row => ({ id, city, amount, day, branch });
const names = signal(new Map([['b1', 'Pune'], ['b2', 'Nagpur']]));
const COLUMNS: ReportColumn<Row>[] = [
  { key: 'id', header: 'No.' }, { key: 'city', header: 'City' }, { key: 'amount', header: 'Amount', type: 'money', total: true },
  { key: 'day', header: 'Day', type: 'date' }, { key: 'branch', header: 'Branch', value: (r) => names().get(r.branch) ?? '—' },
  { key: 'note', header: 'Note', exportOnly: true, value: () => 'n' }, { key: 'print', header: 'Print', actions: true }
];
const only = (...values: string[]) => ({ contains: '', exclude: false, values });
const ids = (rows: Row[]) => rows.map((r) => r.id).join('');

describe('report grid', () => {
  afterEach(() => vi.restoreAllMocks());

  it('filters over every row, not one page, and sums what is left', () => {
    const rows = Array.from({ length: 120 }, (_, i) => row(String(i), i % 2 ? 'Latur' : 'PUNE', 10));
    const g = reportGrid(COLUMNS, () => rows);
    expect(g.pager.rows()).toHaveLength(50);
    g.pager.go(2);
    g.filter('city', only('PUNE'));
    expect(g.shown()).toHaveLength(60);
    expect(g.pager.page().page).toBe(0);
    expect(g.sum('amount')).toBe(600);
    g.clearFilters();
    expect(g.sum('amount')).toBe(1200);
  });

  it('lists one spelling of a value once, blanks last, within the other filters', () => {
    const g = reportGrid(COLUMNS, () => [row('1', 'Latur', 1), row('2', 'latur ', 2), row('3', null, 3), row('4', 'Beed', 4, '2026-12-24', 'b2')]);
    const city = COLUMNS[1];
    expect(g.values(city, '')).toEqual({ values: [{ value: 'Beed', count: 1 }, { value: 'Latur', count: 2 }, { value: '', count: 1 }], more: false });
    g.filter('branch', only('Pune'));
    expect(g.values(city, '').values.map((v) => v.value)).toEqual(['Latur', '']);
    g.filter('city', only('Latur'));
    expect(ids(g.shown())).toBe('12');
    // The column's own filter does not shorten its own list.
    expect(g.values(city, '').values).toHaveLength(2);
    g.filter('city', { contains: '', exclude: true, values: ['latur'] });
    expect(ids(g.shown())).toBe('3');
  });

  it('searches a date and an amount as they are read on screen', () => {
    const g = reportGrid(COLUMNS, () => [row('1', 'A', 1234.5, '2026-12-24'), row('2', 'A', 5, '2026-11-01')]);
    g.filter('day', { contains: '24-12', exclude: true, values: [] });
    expect(ids(g.shown())).toBe('1');
    g.clearFilters();
    g.filter('amount', { contains: '1,234', exclude: true, values: [] });
    expect(ids(g.shown())).toBe('1');
  });

  it('sorts numbers as numbers, blanks last either way', () => {
    const g = reportGrid(COLUMNS, () => [row('1', 'A', 9), row('2', 'A', null), row('3', 'A', 100)]);
    g.sortBy('amount');
    expect(ids(g.shown())).toBe('132');
    g.sortBy('amount');
    expect(ids(g.shown())).toBe('312');
  });

  it('exports the shown rows with the export-only columns, and counts a void row as nothing', () => {
    const save = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const g = reportGrid(COLUMNS, () => [row('1', 'A', 9), { ...row('2', 'A', 5), void: true }, row('3', 'B', 100)], { counted: (r) => !r.void });
    g.filter('city', only('A'));
    expect(g.sum('amount')).toBe(9);
    expect(g.export('x')).toBe(2);
    return (save.mock.calls[0][0] as Blob).text().then((text) => {
      const lines = text.split('\n');
      expect(lines[0]).toBe('"No.","City","Amount","Day","Branch","Note"');
      expect(lines).toHaveLength(4);
      expect(lines[2]).toContain('"2","A","0"');
      expect(lines[3]).toContain('"Total","","9"');
    });
  });
});

const page = (content: { id: string }[], n: number, totalPages: number): Page<{ id: string }> =>
  ({ content, page: n, size: 100, totalElements: 3, totalPages, first: n === 0, last: n === totalPages - 1, hasNext: n < totalPages - 1 });

describe('loading every row', () => {
  it('gives the first page at once and all rows, in page order and once each, at the end', async () => {
    const late = new Subject<Page<{ id: string }>>();
    const asked: PageQuery[] = [];
    const list = (q: PageQuery): Observable<Page<{ id: string }>> => {
      asked.push(q);
      return q.page === 0 ? of(page([{ id: 'a' }], 0, 3)) : q.page === 1 ? late : of(page([{ id: 'b' }, { id: 'c' }], 2, 3));
    };
    const seen = firstValueFrom(loadAllRows(list, { sort: 'day,desc', branch: 'x' }, 'no').pipe(toArray()));
    late.next(page([{ id: 'b' }], 1, 3));
    late.complete();
    const steps = await seen;
    expect(steps[0]).toMatchObject({ rows: [{ id: 'a' }], done: false, total: 3 });
    expect(steps.at(-1)).toEqual({ rows: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], loaded: 3, total: 3, done: true });
    expect(asked[1]).toMatchObject({ sort: 'day,no,desc', branch: 'x', size: 100 });
  });

  it('shows no rows when a later page fails, and an earlier load never replaces a newer one', () => {
    const data = TestBed.runInInjectionContext(() => new ReportRows<{ id: string }>());
    data.load(loadAllRows((q) => q.page === 0 ? of(page([{ id: 'a' }], 0, 2)) : throwError(() => ({ error: { message: 'Too many days.' } })), {}, 'no'));
    expect(data.rows()).toEqual([]);
    expect(data.loading()).toBe(false);
    expect(data.problem()).toBe('Too many days.');
    const slow = new Subject<{ id: string }[]>();
    data.load(slow);
    data.load(of([{ id: 'new' }]));
    slow.next([{ id: 'old' }]);
    expect(data.rows()).toEqual([{ id: 'new' }]);
    expect(data.problem()).toBeNull();
    data.load(NEVER);
    expect(data.loading()).toBe(true);
  });
});

describe('report dates', () => {
  it('moves the other date along and names no limit All dates', () => {
    const d = new ReportDates('last30');
    expect(d.from() < d.to()).toBe(true);
    expect(d.changed()).toBe(false);
    d.set('to', '2026-01-10');
    expect(d.from()).toBe('2026-01-10');
    expect(d.label()).toBe('10-01-2026');
    d.set('from', ''); d.set('to', '');
    expect(d.preset()).toBe('all');
    expect(d.label()).toBe('All dates');
    expect(d.holds('1999-01-01')).toBe(true);
    d.reset();
    expect(d.preset()).toBe('last30');
  });
});
