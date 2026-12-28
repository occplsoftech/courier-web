import { ChangeDetectionStrategy, Component, OnInit, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, map, of, switchMap } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { CreateUserRequest, UpdateUserRequest } from '@core/models/user.model';
import { CompanyRole } from '@core/models/role.model';
import { Department } from '@core/models/department.model';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { UserForm } from './components/user-form';
import { PartnerApplicationService } from '@features/partner-application/partner-application.service';
import { userPrefill } from '@features/partner-application/partner-application.models';
import { Lookup, UserService } from './user.service';

/** Create User — wraps UserForm in create mode, forkJoins the dropdown lookups, posts. */
@Component({
  selector: 'app-user-create',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiLoader, UserForm],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">New User</h1><p class="text-caption">Create a staff account. Leave the password blank for a reset-to-activate account.</p></div>
      </header>
      @if (loading()) {
        <app-loader [minHeight]="280" caption="Loading…" />
      } @else {
        <app-user-form mode="create" [prefill]="prefill()" [roles]="roles()" [departments]="departments()" [branches]="branches()" [hubs]="hubs()"
                       [managers]="managers()" [saving]="saving()" (saved)="save($event)" (cancelled)="cancel()" />
      }
    </div>
  `
})
export class UserCreate implements OnInit {
  private readonly service = inject(UserService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  private readonly form = viewChild(UserForm);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly prefill = signal<Record<string, unknown> | null>(null);
  private readonly applications = inject(PartnerApplicationService);
  private readonly route = inject(ActivatedRoute);
  readonly roles = signal<CompanyRole[]>([]);
  readonly departments = signal<Department[]>([]);
  readonly branches = signal<Lookup[]>([]);
  readonly hubs = signal<Lookup[]>([]);
  readonly managers = signal<Lookup[]>([]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Users', route: '/users' }, { label: 'New' }]);
    this.startFrom(this.route.snapshot.queryParamMap.get('application'));
    forkJoin({
      roles: this.service.roles(), departments: this.service.departments(),
      branches: this.service.branches(), hubs: this.service.hubs(), managers: this.service.managers()
    }).subscribe({
        next: (l) => {
          this.roles.set(l.roles); this.departments.set(l.departments); this.branches.set(l.branches);
          this.hubs.set(l.hubs); this.managers.set(l.managers); this.loading.set(false);
        },
        error: () => this.loading.set(false)
      });
  }

  /** Opened from an approved "Join with us" application: start from its answers. */
  private startFrom(applicationId: string | null): void {
    if (!applicationId) return;
    this.applications.get(applicationId).subscribe({
      next: (a) => { if (a.kind === 'RIDER') this.prefill.set(userPrefill(a)); },
      error: () => this.notify.error('Could not read the application. Fill in the details by hand.')
    });
  }

  save(body: CreateUserRequest | UpdateUserRequest): void {
    this.saving.set(true);
    this.service.create(body as CreateUserRequest).pipe(
      switchMap((u) => (this.form()?.saveBranchTicks(u.id) ?? of(null)).pipe(map(() => u)))
    ).subscribe({
      next: (u) => {
        this.saving.set(false);
        this.notify.success(u.passwordGenerated
          ? 'User created as PENDING — reset their password to activate.'
          : 'User created and active.');
        this.router.navigate(['/users', u.id]);
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        if (err.status === 409) this.notify.error(err.error?.message ?? 'Email, username or employee code already in use.');
        else if (err.status === 400 || err.status === 422) this.notify.error(err.error?.message ?? 'Please correct the highlighted fields.');
        else this.notify.error('Could not create the user.');
      }
    });
  }

  cancel(): void { this.router.navigate(['/users']); }
}
