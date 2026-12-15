import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { environment } from '@env/environment';
import { PortalAccessCard } from './portal-access-card';

const url = `${environment.apiBaseUrl}/customers/c1/portal-access`;
const none = { hasAccount: false, userId: null, email: null, status: null, lastLoginAt: null };

describe('PortalAccessCard', () => {
  let http: HttpTestingController;

  function create(access: object = none) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()] });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PortalAccessCard);
    fixture.componentRef.setInput('customerId', 'c1');
    fixture.componentRef.setInput('customerEmail', 'shop@example.com');
    fixture.detectChanges();
    http.expectOne(url).flush({ success: true, data: access });
    fixture.detectChanges();
    return fixture;
  }

  it('offers to grant access when the customer has none', () => {
    const fixture = create();
    expect(fixture.nativeElement.textContent).toContain('no portal sign-in yet');
    expect(fixture.nativeElement.textContent).toContain('Grant portal access');
  });

  it('creates the account with the typed e-mail and shows the temporary password once', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    c.editing.set(true);
    expect(c.form.value.email).toBe('shop@example.com');

    c.grant();
    const req = http.expectOne(url);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'shop@example.com' });
    req.flush({ success: true, data: { userId: 'u1', email: 'shop@example.com', temporaryPassword: 'Tmp-Pass-123', activationEmailSent: false } });
    http.expectOne(url).flush({ success: true, data: { hasAccount: true, userId: 'u1', email: 'shop@example.com', status: 'ACTIVE', lastLoginAt: null } });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Tmp-Pass-123');
    // active at once: no activation e-mail to wait for
    expect(fixture.nativeElement.textContent).toContain('can sign in to the portal now');
    expect(fixture.nativeElement.textContent).not.toContain('activation');
  });

  it('shows the server message when the account cannot be created', () => {
    const fixture = create();
    const c = fixture.componentInstance;
    c.editing.set(true);
    c.grant();
    http.expectOne(url).flush({ message: 'Portal access is available only for an active business customer of this company.' },
      { status: 422, statusText: 'Unprocessable' });
    expect(c.error()).toContain('active business customer');
    expect(c.saving()).toBe(false);
  });

  it('shows an existing account\'s status', () => {
    const fixture = create({ hasAccount: true, userId: 'u1', email: 'shop@example.com', status: 'PENDING', lastLoginAt: null });
    expect(fixture.nativeElement.textContent).toContain('Waiting for the customer to activate');
    expect(fixture.nativeElement.textContent).toContain('Disable access');
  });

  it('a disabled account offers Enable access, which turns it back on', () => {
    const fixture = create({ hasAccount: true, userId: 'u1', email: 'old@priya.test', status: 'DISABLED', lastLoginAt: null });
    expect(fixture.nativeElement.textContent).toContain('Access is disabled');
    expect(fixture.nativeElement.textContent).not.toContain('Disable access');
    const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((b) => b.textContent?.includes('Enable access'));
    expect(button).toBeTruthy();
    button!.click();
    const req = http.expectOne(`${url}/enable`);
    expect(req.request.method).toBe('POST');
    req.flush({ success: true, data: { hasAccount: true, userId: 'u1', email: 'new@priya.test', status: 'ACTIVE', lastLoginAt: null } });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('new@priya.test');
    expect(fixture.nativeElement.textContent).toContain('Disable access');
  });

  const active = { hasAccount: true, userId: 'u1', email: 'shop@example.com', status: 'ACTIVE', lastLoginAt: null };

  it('Reset password with nothing typed generates one and shows it once', () => {
    const fixture = create(active);
    const c = fixture.componentInstance;
    expect(fixture.nativeElement.textContent).toContain('Reset password');
    c.startReset();
    c.resetPassword();
    const req = http.expectOne(`${url}/reset-password`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush({ success: true, data: { email: 'shop@example.com', temporaryPassword: 'New-Gen-456' } });
    http.expectOne(url).flush({ success: true, data: active });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('New-Gen-456');
    expect(fixture.nativeElement.textContent).toContain('signed out everywhere');
  });

  it('Reset password sends a typed password and does not show it back', () => {
    const fixture = create(active);
    const c = fixture.componentInstance;
    c.startReset();
    c.resetForm.controls.password.setValue('Typed!Pass1');
    c.resetPassword();
    const req = http.expectOne(`${url}/reset-password`);
    expect(req.request.body).toEqual({ password: 'Typed!Pass1' });
    req.flush({ success: true, data: { email: 'shop@example.com', temporaryPassword: null } });
    http.expectOne(url).flush({ success: true, data: active });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Password reset for shop@example.com');
    expect(fixture.nativeElement.textContent).not.toContain('Typed!Pass1');
  });

  it('Reset password shows the server message (e.g. password policy)', () => {
    const fixture = create(active);
    const c = fixture.componentInstance;
    c.startReset();
    c.resetForm.controls.password.setValue('abc');
    c.resetPassword();
    http.expectOne(`${url}/reset-password`).flush({ message: 'Password must be at least 8 characters.' }, { status: 422, statusText: 'Unprocessable' });
    expect(c.error()).toContain('at least 8');
    expect(c.resetting()).toBe(true);
  });
});
