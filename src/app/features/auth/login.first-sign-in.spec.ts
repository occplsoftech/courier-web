import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { Login } from './login';

const API = environment.apiBaseUrl;

function create() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const f = TestBed.createComponent(Login);
  f.detectChanges();
  return { f, c: f.componentInstance as any, http: TestBed.inject(HttpTestingController) };
}

describe('Login: first sign-in on a default password', () => {
  it('asks for a new password when the server requires one, then sends it with the sign-in', () => {
    const { f, c, http } = create();
    c.form.patchValue({ companyCode: 'OCCPL', email: 'manas.bhalerao', password: 'Pass@12345' });
    c.submit();
    http.expectOne((r) => r.url === `${API}/auth/login`).flush(
      { success: false, errorCode: 'PASSWORD_CHANGE_REQUIRED', message: 'This is your first sign-in: set a new password to continue.' },
      { status: 403, statusText: 'Forbidden' });
    f.detectChanges();
    expect(c.firstSignIn()).toBe(true);
    expect((f.nativeElement as HTMLElement).textContent).toContain('Set password and sign in');

    c.form.patchValue({ newPassword: 'Manas@2026!', confirmPassword: 'Manas@2026!' });
    c.submit();
    const req = http.expectOne((r) => r.url === `${API}/auth/login`);
    expect(req.request.body).toMatchObject({ email: 'manas.bhalerao', password: 'Pass@12345', newPassword: 'Manas@2026!' });
  });

  it('checks the new password before sending: length, match, and not the default', () => {
    const { c, http } = create();
    c.firstSignIn.set(true);
    c.form.patchValue({ email: 'manas.bhalerao', password: 'Pass@12345', newPassword: 'short1', confirmPassword: 'short1' });
    c.submit();
    expect(c.error()).toContain('at least 10');
    c.form.patchValue({ newPassword: 'Manas@2026!', confirmPassword: 'Manas@2027!' });
    c.submit();
    expect(c.error()).toContain('do not match');
    c.form.patchValue({ newPassword: 'Pass@12345', confirmPassword: 'Pass@12345' });
    c.submit();
    expect(c.error()).toContain('not the one you were given');
    http.expectNone((r) => r.url === `${API}/auth/login`);
  });

  it('an ordinary sign-in sends no new password', () => {
    const { c, http } = create();
    c.form.patchValue({ email: 'ops@occpl.test', password: 'Secret-pass-1' });
    c.submit();
    expect(http.expectOne((r) => r.url === `${API}/auth/login`).request.body.newPassword).toBeUndefined();
  });
});
