import { Observable, concat, map, mergeMap, of, range, scan, switchMap, toArray } from 'rxjs';
import { Page, PageQuery } from '@core/models/page.model';

/** The most rows the server gives on one page. */
export const EXPORT_PAGE_SIZE = 100;

/**
 * The most shipments the server gives on one page. A server that still stops at 100 answers with 100 and its own number
 * of pages, so every row is read either way.
 */
export const SHIPMENT_PAGE_SIZE = 500;

/**
 * Every row of a paged list, with no upper limit: the first page, then the rest four at a time. Pages arrive in any order
 * and a row added meanwhile pushes another onto the next page, so rows come out in page order and each one once.
 */
export function allPages<T>(
  pageOf: (page: number) => Observable<{ content: T[]; totalPages: number }>, idOf: (row: T) => string
): Observable<T[]> {
  return pageOf(0).pipe(switchMap((first) => first.totalPages <= 1 ? of(first.content)
    : range(1, first.totalPages - 1).pipe(
      mergeMap((page) => pageOf(page).pipe(map((p) => ({ page, content: p.content }))), 4),
      toArray(),
      map((rest) => [...new Map([{ page: 0, content: first.content }, ...rest].sort((a, b) => a.page - b.page)
        .flatMap((p) => p.content).map((row) => [idOf(row), row])).values()])
    )));
}

/**
 * Every row matching a list screen's filters, for its Export. `tieBreak` is a field (or several, comma separated) that
 * settles rows equal on the chosen sort: without it a row could be repeated on one page and missing from another.
 * `defaultSort` is the list's own order when the screen sends none.
 */
export function exportAllRows<T extends { id: string }>(
  list: (query: PageQuery) => Observable<Page<T>>, query: PageQuery, tieBreak: string, defaultSort = `${tieBreak},asc`,
  size = EXPORT_PAGE_SIZE
): Observable<T[]> {
  const sort = settledSort(query.sort ?? defaultSort, tieBreak);
  return allPages((page) => list({ ...query, sort, page, size }), (row) => row.id);
}

/** The sort with the tie-break fields added after the chosen ones. */
function settledSort(sort: string, tieBreak: string): string {
  const parts = sort.split(',');
  const direction = parts.length > 1 ? parts.pop()! : 'asc';
  return [...new Set([...parts, ...tieBreak.split(',')]), direction].join(',');
}

/** How far {@link loadAllRows} has come: the first page at once, then only the count, and every row when `done`. */
export interface RowsSoFar<T> { rows: T[]; loaded: number; total: number; done: boolean; }

/**
 * Every row matching a report's filters, for a report that filters, sorts and totals in the browser. Same rows and order as
 * {@link exportAllRows}, but the first page is given as soon as it is there. Fails as a whole when any page fails, so a
 * report never passes off part of its rows as all of them.
 */
export function loadAllRows<T extends { id: string }>(
  list: (query: PageQuery) => Observable<Page<T>>, query: PageQuery, tieBreak: string, defaultSort = `${tieBreak},asc`,
  size = EXPORT_PAGE_SIZE
): Observable<RowsSoFar<T>> {
  const sort = settledSort(query.sort ?? defaultSort, tieBreak);
  return loadAllPages((page) => list({ ...query, sort, page, size }), (row) => row.id);
}

/** {@link loadAllRows} for a list that has its own query and an order of its own that no two rows share. */
export function loadAllPages<T>(
  pageOf: (page: number) => Observable<Pick<Page<T>, 'content' | 'totalPages' | 'totalElements'>>, idOf: (row: T) => string
): Observable<RowsSoFar<T>> {
  return pageOf(0).pipe(switchMap((first) => {
    const total = first.totalElements;
    if (first.totalPages <= 1) return of({ rows: first.content, loaded: first.content.length, total, done: true });
    const start = { rows: first.content, loaded: first.content.length, total, done: false };
    const pages: T[][] = [first.content];
    return concat(of(start), range(1, first.totalPages - 1).pipe(
      mergeMap((page) => pageOf(page).pipe(map((p) => ({ page, content: p.content }))), 4),
      scan((so, p) => {
        pages[p.page] = p.content;
        const got = so.got + 1;
        const done = got === first.totalPages;
        const rows = done ? [...new Map(pages.flat().map((r) => [idOf(r), r])).values()] : first.content;
        return { got, rows, loaded: done ? rows.length : so.loaded + p.content.length, total, done };
      }, { got: 1, ...start }),
      map(({ rows, loaded, total: t, done }): RowsSoFar<T> => ({ rows, loaded, total: t, done }))
    ));
  }));
}
