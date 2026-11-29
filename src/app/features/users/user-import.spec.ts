import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { UserImport, UserImportReport } from './user-import';

const API = environment.apiBaseUrl;
const report = (over: Partial<UserImportReport> = {}): UserImportReport => ({
  applied: false, rows: 2, create: 1, exists: 0, errors: 1, defaultPassword: 'Pass@12345',
  lines: [
    { row: 2, username: 'manas.bhalerao', name: 'MANAS BHALERAO', email: 'manas.bhalerao@no-email.invalid',
      emailNote: 'Email shared with other rows: signs in with the username.', mobile: null, role: 'Delivery Operator',
      branch: 'BC0001 HO PUNE', action: 'CREATE', message: null },
    { row: 3, username: 'someone', name: 'Someone', email: null, emailNote: null, mobile: null, role: null,
      branch: 'BC0099', action: 'ERROR', message: 'No active branch with code "BC0099".' }
  ], ...over
});

function create() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const f = TestBed.createComponent(UserImport);
  f.detectChanges();
  return { f, c: f.componentInstance as any, http: TestBed.inject(HttpTestingController) };
}

describe('Import Users', () => {
  it('checks the list as soon as it is chosen and shows each row', () => {
    const { f, c, http } = create();
    c.choose([new File(['x'], 'user_master.xlsx')] as unknown as FileList);
    http.expectOne(`${API}/users/import/preview`).flush({ success: true, data: report() });
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('manas.bhalerao');
    expect(text).toContain('BC0001 HO PUNE');
    expect(text).toContain('No active branch');
    expect(text).toContain('Create 1 user(s)');
  });

  it('creates the users and says which password to give them', () => {
    const { f, c, http } = create();
    c.choose([new File(['x'], 'user_master.xlsx')] as unknown as FileList);
    http.expectOne(`${API}/users/import/preview`).flush({ success: true, data: report() });
    c.apply();
    http.expectOne(`${API}/users/import`).flush({ success: true, data: report({ applied: true }) });
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('1 user(s) created');
    expect(text).toContain('Pass@12345');
    expect(text).toContain('Row 3');
  });

  it('refuses a file that is not .xlsx', () => {
    const { c, http } = create();
    c.choose([new File(['x'], 'users.csv')] as unknown as FileList);
    http.expectNone(`${API}/users/import/preview`);
  });
});
