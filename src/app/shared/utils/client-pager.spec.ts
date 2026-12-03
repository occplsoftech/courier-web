import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { clientPager } from './client-pager';

describe('clientPager', () => {
  it('shows 20 rows a page and moves between pages', () => {
    TestBed.runInInjectionContext(() => {
      const list = signal(Array.from({ length: 45 }, (_, i) => i + 1));
      const p = clientPager(() => list());
      expect(p.rows()).toEqual(list().slice(0, 20));
      expect(p.page()).toMatchObject({ page: 0, size: 20, totalElements: 45, totalPages: 3, first: true, last: false });
      expect(p.paged()).toBe(true);
      p.go(2);
      expect(p.rows()).toEqual([41, 42, 43, 44, 45]);
      expect(p.offset()).toBe(40);
      expect(p.page().last).toBe(true);
      p.go(9);
      expect(p.page().page).toBe(2);
    });
  });

  it('goes back to the last page there is when the list shrinks, and hides the pager for one page', () => {
    const list = signal(Array.from({ length: 45 }, (_, i) => i));
    const p = clientPager(() => list());
    p.go(2);
    list.set(list().slice(0, 25));
    expect(p.page().page).toBe(1);
    expect(p.rows().length).toBe(5);
    list.set([1, 2, 3]);
    expect(p.paged()).toBe(false);
    expect(p.rows()).toEqual([1, 2, 3]);
  });

  it('treats a list not loaded yet as empty', () => {
    const p = clientPager<number>(() => null);
    expect(p.rows()).toEqual([]);
    expect(p.page().totalElements).toBe(0);
  });
});
