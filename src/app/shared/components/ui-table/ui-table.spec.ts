import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { UiTable } from './ui-table';

function render(inputs: Record<string, unknown>) {
  const f = TestBed.createComponent(UiTable);
  for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
  f.detectChanges();
  return f;
}
const rows = Array.from({ length: 45 }, (_, i) => ({ id: String(i + 1), name: 'Row ' + (i + 1) }));
const columns = [{ key: 'name', label: 'Name' }];

describe('UiTable paging', () => {
  it('draws every row and no pager by default (a caller with its own server pager)', () => {
    const el = render({ columns, rows }).nativeElement as HTMLElement;
    expect(el.querySelectorAll('tbody tr').length).toBe(45);
    expect(el.querySelector('app-pagination')).toBeNull();
  });

  it('pages a full list itself with pageSize, numbering rows across pages', () => {
    const f = render({ columns, rows, pageSize: 20 });
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('tbody tr').length).toBe(20);
    expect(el.querySelector('app-pagination')!.textContent).toContain('1–20 of 45');
    (el.querySelectorAll('app-pagination button')[1] as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelector('tbody tr td')!.textContent!.trim()).toBe('21');
    expect(el.querySelector('tbody')!.textContent).toContain('Row 21');
  });

  it('shows no pager when the list fits one page', () => {
    const el = render({ columns, rows: rows.slice(0, 5), pageSize: 20 }).nativeElement as HTMLElement;
    expect(el.querySelector('app-pagination')).toBeNull();
  });
});
