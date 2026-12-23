import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AuthLayout } from '@layouts/auth-layout/auth-layout';
import { PUBLIC_PAGE_LINKS } from '@features/public/public-page.content';
import { ForgotPassword } from './forgot-password';
import { Login } from './login';

describe('Login page', () => {
  it('has no quick fill buttons and no company name', () => {
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    const fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.textContent).toContain('Sign in');
    expect(page.textContent).not.toMatch(/quick fill/i);
    expect(page.textContent).not.toMatch(/amazing/i);
    expect(page.querySelectorAll('.login__dev-btn').length).toBe(0);
  });

  it('hides the company code, signs in to OCCPL, and shows the code only for "Super admin login"', () => {
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    const fixture = TestBed.createComponent(Login);
    const http = TestBed.inject(HttpTestingController);
    const page = fixture.nativeElement as HTMLElement;
    const toggle = () => { page.querySelector<HTMLButtonElement>('.login__switch')!.click(); fixture.detectChanges(); };
    const sent = () => {
      fixture.componentInstance.submit();
      const req = http.expectOne((r) => r.url.endsWith('/auth/login'));
      req.flush({ message: 'no' }, { status: 401, statusText: 'Unauthorized' });
      return req.request.body.companyCode;
    };
    fixture.detectChanges();
    fixture.componentInstance.form.patchValue({ email: 'ops@occpl.test', password: 'Secret-pass-1' });
    expect(page.textContent).not.toContain('Company code');
    expect(sent()).toBe('OCCPL');

    toggle();
    expect(page.textContent).toContain('Company code');
    expect(sent()).toBeUndefined(); // the server accepts a super admin only without a company
    fixture.componentInstance.form.patchValue({ companyCode: ' ACME ' });
    expect(sent()).toBe('ACME');

    toggle();
    expect(page.textContent).not.toContain('Company code');
    expect(sent()).toBe('OCCPL');
  });

  it('asks for a reset link with the company code the server expects', () => {
    TestBed.configureTestingModule({
      imports: [ForgotPassword],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    const fixture = TestBed.createComponent(ForgotPassword);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Company code');
    fixture.componentInstance.form.patchValue({ email: 'ops@occpl.test' });
    fixture.componentInstance.submit();
    const req = TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/auth/forgot-password'));
    expect(req.request.body).toEqual({ companyCode: 'OCCPL', email: 'ops@occpl.test' });
  });

  it('keeps every public page linked, and tracking open without signing in', () => {
    TestBed.configureTestingModule({ imports: [AuthLayout], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AuthLayout);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(Array.from(page.querySelectorAll('.auth__links a')).map((a) => a.getAttribute('href')))
      .toEqual(PUBLIC_PAGE_LINKS.map((l) => '/' + l.key));
    expect(page.querySelector('.auth__track')?.getAttribute('href')).toBe('/track-shipment');
    expect(page.querySelector('.auth__logo')?.getAttribute('alt')).toContain('OCCPL Logistics');
    expect(page.querySelector('.truck text')?.textContent).toBe('OCCPL');
    expect(page.querySelectorAll('.auth__parcel').length).toBe(9);
    expect(page.querySelectorAll('.auth__line').length).toBe(9); // every city but Mumbai, next to Pune
  });
});
