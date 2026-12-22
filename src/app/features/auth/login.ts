import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { PlatformSsoService } from '@core/auth/platform-sso.service';
import { NotificationService } from '@core/services/notification.service';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '@env/environment';
import { companyCodeForHostname } from '@core/config/company-domain-map';
import { PUBLIC_PAGE_LINKS } from '@features/public/public-page.content';

/** Sign-in. Company slug (company code) is optional — the backend resolves it. The
 *  identifier field accepts either an email or a registered mobile number. */
@Component({
  selector: 'app-login',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, UiInput, UiButton],
  template: `
    <div class="login-wrap">
    <div class="login app-card">
      <div class="login__head">
        <h1 class="text-h1">Welcome back</h1>
        <p class="text-caption">Sign in to your Courier SaaS console.</p>
      </div>
      <a class="login__track" routerLink="/track-shipment">Track your shipment without signing in →</a>
      <form class="login__form" [formGroup]="form" (ngSubmit)="submit()">
        @if (devMode || companyLocked()) {
          <app-input [control]="ctrl('companyCode')" label="Company code" placeholder="e.g. ACME_LOGISTICS"
                     icon="apartment" autocomplete="organization" [maxLength]="50" />
          @if (companyLocked()) {
            <button type="button" class="login__unlock" (click)="clearCompanyLock()">Not your company? Sign in without one</button>
          }
        }
        <app-input [control]="ctrl('email')" label="Email, Mobile Number or Username" type="text" placeholder="you@company.com, mobile number or username"
                   icon="mail" [required]="true" autocomplete="username" [maxLength]="255" />
        <app-input [control]="ctrl('password')" label="Password" type="password" placeholder="••••••••"
                   icon="lock" [required]="true" [togglePassword]="true" autocomplete="current-password" [maxLength]="72" />
        @if (firstSignIn()) {
          <p class="login__first">First sign-in: set your own password (at least 10 characters, with letters and digits).</p>
          <app-input [control]="ctrl('newPassword')" label="New password" type="password" placeholder="••••••••"
                     icon="lock_reset" [required]="true" [togglePassword]="true" autocomplete="new-password" [maxLength]="72" />
          <app-input [control]="ctrl('confirmPassword')" label="Confirm new password" type="password" placeholder="••••••••"
                     icon="lock_reset" [required]="true" [togglePassword]="true" autocomplete="new-password" [maxLength]="72" />
        }
        <div class="login__row">
          <label class="login__remember">
            <input type="checkbox" formControlName="rememberMe" /> <span>Remember me</span>
          </label>
          <a class="login__forgot" routerLink="/forgot-password">Forgot password?</a>
        </div>
        <app-button type="submit" [loading]="loading()" [disabled]="form.invalid">{{ firstSignIn() ? 'Set password and sign in' : 'Sign in' }}</app-button>
        @if (error()) { <p class="login__error">{{ error() }}</p> }
      </form>
      @if (ssoAvailable()) {
        <a class="login__sso" routerLink="/sso">Sign in with OCCPL</a>
      }
    </div>

    <footer class="login-public">
      <nav class="login-public__links">
        @for (link of publicLinks; track link.key) {
          <a [routerLink]="'/' + link.key">{{ link.label }}</a>
        }
      </nav>
      <p class="text-caption">© {{ year }} All rights reserved.</p>
    </footer>
    </div>
  `,
  styles: [`
    .login-wrap { width:400px; max-width:100%; display:flex; flex-direction:column; gap:20px; }
    .login { padding:36px; }
    .login__head { margin-bottom:16px; }
    .login__track { display:inline-block; margin-bottom:20px; font:600 16px var(--font-sans); color:var(--brand-600); text-decoration:none; }
    .login__track:hover { text-decoration:underline; }
    .login__form { display:flex; flex-direction:column; gap:16px; }
    .login__row { display:flex; align-items:center; justify-content:space-between; }
    .login__remember { display:flex; align-items:center; gap:8px; font:500 16px var(--font-sans); color:var(--content-muted); cursor:pointer; }
    .login__sso { display:block; text-align:center; margin-top:12px; padding:10px 12px; border:1px solid var(--brand-600); border-radius:8px; font:600 17px var(--font-sans); color:var(--brand-600); text-decoration:none; }
    .login__forgot { font:500 16px var(--font-sans); color:var(--brand-600); text-decoration:none; }
    .login__first { margin:4px 0 0; font:500 14px var(--font-sans); color:var(--brand-700, #9b1230); }
    .login__error { background:var(--danger-bg); color:var(--danger); padding:10px 12px; border-radius:10px; font:500 16px var(--font-sans); margin:0; }
    app-button { display:block; }
    .login__unlock { align-self:flex-start; margin-top:-8px; padding:0; border:0; background:none; color:var(--brand-600);
      font:500 15px var(--font-sans); cursor:pointer; text-decoration:underline; }
    .login-public { display:flex; flex-direction:column; align-items:center; gap:10px; text-align:center; padding:0 4px; }
    .login-public__links { display:flex; flex-wrap:wrap; justify-content:center; gap:6px 16px; }
    .login-public__links a { font:500 15px var(--font-sans); color:var(--content-muted); text-decoration:none; }
    .login-public__links a:hover { color:var(--brand-600); text-decoration:underline; }
  `]
})
export class Login {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notify = inject(NotificationService);
  private readonly sso = inject(PlatformSsoService);
  /** True once the platform sign-in is switched on and this browser has used it before. */
  readonly ssoAvailable = signal(false);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Development builds always show the company code field. */
  readonly devMode = !environment.production;
  /** True while the company code is prefilled from this hostname's own domain map
   *  (see {@link companyCodeForHostname}) — shows the field (even outside devMode)
   *  with an escape hatch, since a platform-role account (SUPER_ADMIN/PLATFORM_ADMIN)
   *  has no company and must be able to clear it rather than be silently locked into
   *  whichever company this domain maps to. */
  readonly companyLocked = signal(false);
  protected readonly publicLinks = PUBLIC_PAGE_LINKS;
  protected readonly year = new Date().getFullYear();

  readonly form = this.fb.nonNullable.group({
    companyCode: ['', Validators.maxLength(50)],
    // No Validators.email — this field accepts a mobile number too (direct request:
    // "user able to login using there contact number as well"); the backend resolves
    // either shape to the account's own email, or fails with the usual invalid-
    // credentials message, so no client-side shape check is needed here.
    email: ['', [Validators.required, Validators.maxLength(255)]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(72)]],
    rememberMe: [false],
    // Shown only at a first sign-in on a default password (the server answers PASSWORD_CHANGE_REQUIRED).
    newPassword: ['', Validators.maxLength(72)],
    confirmPassword: ['', Validators.maxLength(72)]
  });

  /** The server asked for a new password: this is the user's first sign-in on a default one. */
  readonly firstSignIn = signal(false);

  constructor() {
    if (this.sso.lastCompany) {
      this.sso.config().subscribe((config) => this.ssoAvailable.set(config !== null));
    }
    const companyCode = companyCodeForHostname(window.location.hostname);
    if (companyCode) {
      this.form.controls.companyCode.setValue(companyCode);
      this.companyLocked.set(true);
    }
  }

  clearCompanyLock(): void {
    this.form.controls.companyCode.setValue('');
    this.companyLocked.set(false);
  }

  ctrl(name: 'companyCode' | 'email' | 'password' | 'newPassword' | 'confirmPassword') { return this.form.controls[name]; }

  submit(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const { companyCode, email, password, rememberMe, newPassword, confirmPassword } = this.form.getRawValue();
    if (this.firstSignIn()) {
      if (newPassword.length < 10) { this.error.set('The new password needs at least 10 characters.'); return; }
      if (newPassword !== confirmPassword) { this.error.set('The two new passwords do not match.'); return; }
      if (newPassword === password) { this.error.set('Choose a new password, not the one you were given.'); return; }
    }
    this.loading.set(true); this.error.set(null);
    this.auth.login({ companyCode: companyCode || undefined, email, password, rememberMe,
      ...(this.firstSignIn() ? { newPassword } : {}) }).subscribe({
      next: () => {
        this.notify.success('Signed in.');
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/dashboard';
        this.router.navigateByUrl(returnUrl);
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        if (err.error?.errorCode === 'PASSWORD_CHANGE_REQUIRED') {
          this.firstSignIn.set(true);
          this.error.set('This is your first sign-in: set your own password below.');
          return;
        }
        this.error.set(err.error?.message ?? 'Invalid credentials. Please try again.');
      }
    });
  }
}
