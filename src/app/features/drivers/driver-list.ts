import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { Page, PageQuery, emptyPage } from '@core/models/page.model';
import { NavigationService } from '@core/navigation/navigation.service';
import { UiTable, TableColumn } from '@shared/components/ui-table/ui-table';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { StatusBadge } from '@shared/components/status-badge/status-badge';

interface Driver {
  id: string;
  displayName: string;
  mobile: string | null;
  email: string | null;
  designation: string | null;
  branchId: string | null;
  status: string;
}

/**
 * Drivers and delivery boys (GET /users/drivers, right DRIVER_READ), held by the server to the caller's own branch or hub.
 * They are users: adding, editing and deactivating one happens on the Users screens, for whoever may open those.
 */
@Component({
  selector: 'app-driver-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiTable, UiPagination, UiSearch, UiButton, StatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Drivers</h1><p class="text-caption">Drivers and delivery boys — {{ page().totalElements }} in all.</p></div>
        <div class="page__actions">
          <app-search placeholder="Search name, mobile, email…" (changed)="onSearch($event)" />
          @if (canAdd) { <app-button icon="person_add" (pressed)="add()">Add Driver</app-button> }
        </div>
      </header>
      <app-table [columns]="columns" [rows]="page().content" [loading]="loading()" [startIndex]="page().page * page().size"
                 emptyTitle="No drivers found" emptyHint="Drivers and delivery boys of your branch are listed here."
                 (rowClick)="open($event)" idKey="id">
        <ng-template #row let-d>
          <td><div class="cs">{{ d.displayName }}</div><div class="text-caption">{{ d.designation || '' }}</div></td>
          <td>{{ d.mobile || '—' }}</td>
          <td>{{ d.email || '—' }}</td>
          <td><app-status-badge [value]="d.status" /></td>
        </ng-template>
      </app-table>
      <app-pagination [page]="page()" (pageChange)="onPage($event)" />
    </div>
  `,
  styles: [`.cs{font:600 17px var(--font-sans)}`]
})
export class DriverList implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly canOpenUsers = inject(NavigationService).canOpen('/users');
  protected readonly canAdd = this.canOpenUsers
    && inject(PermissionService).canAccess({ roles: [AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER], permissions: ['USER_CREATE'] });

  protected readonly loading = signal(true);
  protected readonly page = signal<Page<Driver>>(emptyPage<Driver>());
  private query: PageQuery = { page: 0, size: 20, sort: 'displayName,asc' };

  protected readonly columns: TableColumn<Driver>[] = [
    { key: 'displayName', header: 'Name' },
    { key: 'mobile', header: 'Mobile' },
    { key: 'email', header: 'Email' },
    { key: 'status', header: 'Status', width: '120px' }
  ];

  constructor() { inject(BreadcrumbService).set([{ label: 'Administration' }, { label: 'Drivers' }]); }

  ngOnInit(): void { this.load(); }

  private load(): void {
    this.loading.set(true);
    this.api.page<Driver>(`${API.users}/drivers`, this.query).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  protected onSearch(t: string): void { this.query = { ...this.query, search: t || undefined, page: 0 }; this.load(); }
  protected onPage(i: number): void { this.query = { ...this.query, page: i }; this.load(); }
  protected add(): void { this.router.navigate(['/users/new']); }
  protected open(d: Driver): void { if (this.canOpenUsers) this.router.navigate(['/users', d.id]); }
}
