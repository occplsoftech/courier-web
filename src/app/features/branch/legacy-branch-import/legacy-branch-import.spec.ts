import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { LegacyBranchImport } from './legacy-branch-import';

const API = environment.apiBaseUrl;
const line = (over: Record<string, unknown>) => ({ row: 2, oldCode: 'BC0002', oldName: 'BANER BR', action: 'CREATE', branchId: null,
  branchCode: null, branchName: null, city: 'Pune City', district: 'Pune', state: 'Maharashtra', message: 'New branch', warnings: [], ...over });
const report = (lines: unknown[], over: Record<string, unknown> = {}) => ({ applied: false, rows: lines.length, create: 1, update: 1, unchanged: 0,
  errors: 0, branches: [{ id: 'b-kot', code: 'KOTHRUD', name: 'Kothrud Branch' }], lines, ...over });

describe('Import Old Branches', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(LegacyBranchImport);
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController) };
  };
  const file = (name: string) => ({ 0: new File(['x'], name), length: 1, item: () => null }) as unknown as FileList;

  it('checks, lets the admin pick a branch here or New, imports and shows the new logins once', () => {
    const { c, http, f } = setup();
    c['choose'](file('branch_master.xlsx'));
    http.expectOne(`${API}/legacy-branches/import/preview`).flush({ success: true, data: report([
      line({}), line({ row: 3, oldCode: 'BC0003', oldName: 'KOTHRUD BR', action: 'UPDATE', branchId: 'b-kot', branchName: 'Kothrud Branch' })]) });
    f.detectChanges();
    const lines = c['preview']().lines;
    expect(c['pick'](lines[0])).toBe('NEW');
    expect(c['pick'](lines[1])).toBe('b-kot');
    expect(c['geo'](lines[0])).toBe('Pune City · Pune · Maharashtra');
    c['choose2']('BC0002', 'b-kot');
    const again = http.expectOne(`${API}/legacy-branches/import/preview`);
    expect((again.request.body as FormData).get('choices')).toBe('{"BC0002":"b-kot"}');
    again.flush({ success: true, data: report([line({})]) });
    c['apply']();
    http.expectOne((r) => r.url === `${API}/legacy-branches/import`).flush({ success: true, data: report([
      line({ login: 'bc0002@occpl.local', temporaryPassword: 'Tmp#1' }), line({ row: 3, oldCode: 'BC0003', action: 'UPDATE' })], { applied: true }) });
    f.detectChanges();
    expect(c['logins']().map((l: { login: string }) => l.login)).toEqual(['bc0002@occpl.local']);
    expect(f.nativeElement.textContent).toContain('Tmp#1');
  });

  it('shows the default password new branch logins get, before and after the import', () => {
    const { c, http, f } = setup();
    c['choose'](file('branch_master.xlsx'));
    http.expectOne(`${API}/legacy-branches/import/preview`).flush({ success: true, data: report([line({})], { defaultPassword: 'Pass@12345' }) });
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-default-password]')?.textContent).toContain('Pass@12345');
    c['apply']();
    http.expectOne((r) => r.url === `${API}/legacy-branches/import`).flush({ success: true, data: report([
      line({ login: 'bc0002@occpl.local', temporaryPassword: null })], { applied: true, defaultPassword: 'Pass@12345' }) });
    f.detectChanges();
    const row = f.nativeElement.querySelector('table tbody tr')?.textContent ?? '';
    expect(row).toContain('bc0002@occpl.local');
    expect(row).toContain('Pass@12345');
  });
});
