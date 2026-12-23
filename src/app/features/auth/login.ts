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
import { signInCompanyCode } from '@core/config/company-domain-map';

/** Sign-in. The company code is filled in and hidden; "Super admin login" shows it. The
 *  identifier field accepts either an email or a registered mobile number. */
@Component({
  selector: 'app-login',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, UiInput, UiButton],
  template: `
    <div class="login app-card">
      <h1 class="text-h1 login__title">{{ superAdmin() ? 'Super admin sign in' : 'Sign in' }}</h1>
      <form class="login__form" [formGroup]="form" (ngSubmit)="submit()">
        @if (superAdmin()) {
          <div>
            <app-input [control]="ctrl('companyCode')" label="Company code" placeholder="Optional"
                       icon="apartment" autocomplete="organization" [maxLength]="50" />
            <p class="login__hint">Leave empty for super admin. Enter a code to sign in to that company.</p>
          </div>
        }
        <app-input [control]="ctrl('email')" label="Email, mobile number or username" type="text" placeholder="Enter any one"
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
        <app-button type="submit" [block]="true" [loading]="loading()" [disabled]="form.invalid">{{ firstSignIn() ? 'Set password and sign in' : 'Sign in' }}</app-button>
        @if (error()) { <p class="login__error">{{ error() }}</p> }
      </form>
      @if (ssoAvailable()) {
        <a class="login__sso" routerLink="/sso">Sign in with OCCPL</a>
      }
      <button type="button" class="login__switch" (click)="toggleSuperAdmin()">
        {{ superAdmin() ? '← Back to staff sign in' : 'Super admin login' }}
      </button>
    </div>
  `,
  styles: [`
    .login { padding:40px 44px 32px; border-radius:26px; }
    .login__title { margin:0 0 20px; }
    .login__form { display:flex; flex-direction:column; gap:16px; }
    .login__row { display:flex; align-items:center; justify-content:space-between; }
    .login__remember { display:flex; align-items:center; gap:8px; font:500 16px var(--font-sans); color:var(--content-muted); cursor:pointer; }
    .login__sso { display:block; text-align:center; margin-top:12px; padding:10px 12px; border:1px solid var(--brand-600); border-radius:8px; font:600 17px var(--font-sans); color:var(--brand-600); text-decoration:none; }
    .login__forgot { font:500 16px var(--font-sans); color:var(--brand-600); text-decoration:none; }
    .login__first { margin:4px 0 0; font:500 14px var(--font-sans); color:var(--brand-700, #9b1230); }
    .login__error { background:var(--danger-bg); color:var(--danger); padding:10px 12px; border-radius:10px; font:500 16px var(--font-sans); margin:0; }
    app-button { display:block; }
    .login__hint { margin:6px 0 0; font:500 14px var(--font-sans); color:var(--content-muted); }
    .login__switch { display:block; margin:18px auto 0; padding:4px 8px; border:0; background:none; color:var(--content-muted);
      font:600 15px var(--font-sans); cursor:pointer; }
    .login__switch:hover { color:var(--brand-600); text-decoration:underline; }
    @media (max-width: 480px) { .login { padding:28px 22px; } }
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
  /** The company signed in to when no code is shown: this address's own company, else OCCPL. */
  private readonly homeCompany = signInCompanyCode(window.location.hostname);
  /**
   * "Super admin login" was chosen: the company code is shown and starts empty, because the server signs a platform
   * account (SUPER_ADMIN / PLATFORM_ADMIN) in only without one. A code typed there signs in to that company instead.
   */
  readonly superAdmin = signal(false);

  readonly form = this.fb.nonNullable.group({
    companyCode: [this.homeCompany, Validators.maxLength(50)],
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
  }

  toggleSuperAdmin(): void {
    this.superAdmin.update((on) => !on);
    this.form.controls.companyCode.setValue(this.superAdmin() ? '' : this.homeCompany);
    this.form.patchValue({ newPassword: '', confirmPassword: '' });
    this.firstSignIn.set(false);
    this.error.set(null);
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
    this.auth.login({ companyCode: companyCode.trim() || undefined, email, password, rememberMe,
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
