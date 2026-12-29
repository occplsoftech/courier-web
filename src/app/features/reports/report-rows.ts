import { DestroyRef, inject, signal } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { RowsSoFar } from '@shared/utils/all-pages.util';

/**
 * The rows of a report and how their loading stands. Starting a load drops the one before it, so a slow earlier answer never
 * replaces a later one; a failed load leaves no rows, so nothing is totalled or exported as if it were complete.
 */
export class ReportRows<T> {
  readonly rows = signal<T[]>([]);
  readonly loading = signal(true);
  readonly progress = signal<{ loaded: number; total: number } | null>(null);
  readonly problem = signal<string | null>(null);
  private request?: Subscription;

  constructor() { inject(DestroyRef).onDestroy(() => this.request?.unsubscribe()); }

  load(source: Observable<T[] | RowsSoFar<T>>): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.problem.set(null);
    this.progress.set(null);
    this.request = source.subscribe({
      next: (r) => {
        const all: RowsSoFar<T> = Array.isArray(r) ? { rows: r, loaded: r.length, total: r.length, done: true } : r;
        this.rows.set(all.rows);
        this.loading.set(!all.done);
        this.progress.set(all.done ? null : { loaded: all.loaded, total: all.total });
      },
      error: (e: { error?: { message?: unknown } }) => {
        this.rows.set([]);
        this.loading.set(false);
        this.progress.set(null);
        const said = e?.error?.message;
        this.problem.set(typeof said === 'string' && said ? said : 'The report could not be loaded. Please try again.');
      }
    });
  }
}
