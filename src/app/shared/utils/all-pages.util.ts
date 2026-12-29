import { Observable, map, mergeMap, of, range, switchMap, toArray } from 'rxjs';
import { Page, PageQuery } from '@core/models/page.model';

/** The most rows the server gives on one page. */
export const EXPORT_PAGE_SIZE = 100;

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
  list: (query: PageQuery) => Observable<Page<T>>, query: PageQuery, tieBreak: string, defaultSort = `${tieBreak},asc`
): Observable<T[]> {
  const parts = (query.sort ?? defaultSort).split(',');
  const direction = parts.length > 1 ? parts.pop()! : 'asc';
  const fields = [...new Set([...parts, ...tieBreak.split(',')])];
  const sort = [...fields, direction].join(',');
  return allPages((page) => list({ ...query, sort, page, size: EXPORT_PAGE_SIZE }), (row) => row.id);
}
