import { Signal, computed, signal } from '@angular/core';
import { Page } from '@core/models/page.model';

/** Rows per page on a list the browser pages itself (the server's default page size too). */
export const CLIENT_PAGE_SIZE = 20;

/** One page of a list that is already fully loaded, for `<app-pagination>`. */
export interface ClientPager<T> {
  /** The rows of the current page. */
  readonly rows: Signal<T[]>;
  /** The current page as the backend's envelope, for `<app-pagination [page]>`. */
  readonly page: Signal<Page<T>>;
  /** Index of the first row of this page in the whole list (for a "#" column). */
  readonly offset: Signal<number>;
  /** True when the list is longer than one page (show the pager only then). */
  readonly paged: Signal<boolean>;
  /** Go to page `index` (0-based); out of range is clamped. */
  go(index: number): void;
}

/**
 * Pages a list the page already holds in full (a search, a filter or a selection works on every row; only what is drawn
 * is one page). When the list shrinks below the current page (a filter, a reload) it moves back to the last page there is.
 */
export function clientPager<T>(source: () => readonly T[] | T[] | null | undefined, size: number | (() => number) = CLIENT_PAGE_SIZE): ClientPager<T> {
  const sizeOf = typeof size === 'function' ? size : () => size;
  const wanted = signal(0);
  const all = computed<T[]>(() => [...(source() ?? [])]);
  const per = computed(() => Math.max(1, sizeOf()));
  const totalPages = computed(() => Math.ceil(all().length / per()));
  const current = computed(() => Math.min(wanted(), Math.max(0, totalPages() - 1)));
  const offset = computed(() => current() * per());
  const rows = computed(() => all().slice(offset(), offset() + per()));
  const page = computed<Page<T>>(() => ({
    content: rows(), page: current(), size: per(), totalElements: all().length, totalPages: totalPages(),
    first: current() === 0, last: current() >= totalPages() - 1, hasNext: current() < totalPages() - 1
  }));
  return {
    rows, page, offset,
    paged: computed(() => all().length > per()),
    go: (index: number) => wanted.set(Math.max(0, Math.min(index, Math.max(0, totalPages() - 1))))
  };
}
