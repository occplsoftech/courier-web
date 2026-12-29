import { of } from 'rxjs';
import { Page, PageQuery } from '@core/models/page.model';
import { exportAllRows } from './all-pages.util';

describe('exportAllRows', () => {
  const run = (total: number, query: PageQuery, tie = 'code', defaultSort?: string) => {
    const asked: PageQuery[] = [];
    const list = (q: PageQuery) => {
      asked.push(q);
      const from = q.page! * q.size!;
      const content = Array.from({ length: Math.max(0, Math.min(q.size!, total - from)) }, (_, i) => ({ id: `r${from + i}` }));
      return of({ content, page: q.page, totalPages: Math.ceil(total / q.size!) } as Page<{ id: string }>);
    };
    let rows: { id: string }[] = [];
    exportAllRows(list, query, tie, defaultSort).subscribe((r) => (rows = r));
    return { asked, rows };
  };

  it('gives every row past the first 100, with the same filters on every page', () => {
    const { asked, rows } = run(1234, { page: 4, size: 20, sort: 'status,desc', branchId: 'b1' });
    expect(rows.length).toBe(1234);
    expect(rows[1233].id).toBe('r1233');
    expect(asked.map((q) => q.page)).toEqual(Array.from({ length: 13 }, (_, i) => i));
    expect(asked.every((q) => q['branchId'] === 'b1' && q.size === 100 && q.sort === 'status,code,desc')).toBe(true);
  });

  it('asks once for a short or empty list', () => {
    expect(run(100, {}).asked.length).toBe(1);
    expect(run(0, {})).toMatchObject({ rows: [] });
  });

  it('does not repeat the tie-break field, and keeps the list\'s own order when none is chosen', () => {
    expect(run(1, { sort: 'code,desc' }).asked[0].sort).toBe('code,desc');
    expect(run(1, {}).asked[0].sort).toBe('code,asc');
    expect(run(1, {}, 'code', 'displayOrder,name,asc').asked[0].sort).toBe('displayOrder,name,code,asc');
  });
});
