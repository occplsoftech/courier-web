import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { Customer, CustomerSearchRequest } from '@core/models/customer.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { CustomerFilter } from '../customer/components/customer-filter';
import { CustomerStatusBadge } from '../customer/components/customer-status-badge';
import { CustomerService } from '../customer/customer.service';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { ReportFilters, ReportStat, ReportStats } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * Customer Report — read-only (no create/edit/activate — Customer List already owns
 * those). Stat tiles are four cheap `size=1` reads of `totalElements`, since there is no
 * dedicated aggregate endpoint and Customer's own data volumes are a company's own
 * master list, not large enough to need one. Same filter/pagination/export shape as
 * `CustomerList`, plus `createdDate` on the export.
 */
@Component({
  selector: 'app-customer-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, UiButton, UiDrawer, CustomerFilter, CustomerStatusBadge, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Customer Report</h1>
          <p class="text-caption">Customers of the company.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dirty]="activeFilters() > 0 || grid.filterCount() > 0" (cleared)="reset()">
        <app-button variant="stroked" icon="filter_list" (pressed)="filterOpen.set(true)">
          More filters@if (activeFilters()) { <span class="fbadge">{{ activeFilters() }}</span> }
        </app-button>
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Customer Report" noun="customer(s)"
                        emptyTitle="No customers" emptyHint="Nothing matches this filter yet." [clickable]="true" (rowClick)="view($event)">
        <ng-template #row let-c>
          <td class="mono">{{ c.customerCode }}</td>
          <td>{{ c.displayName }}</td>
          <td>{{ c.customerType === 'INDIVIDUAL' ? 'Individual' : 'Business' }}</td>
          <td>{{ c.mobile }}</td>
          <td>{{ c.email || '—' }}</td>
          <td><app-customer-status-badge [status]="c.status" /></td>
          <td>{{ c.createdDate ? (c.createdDate | date: 'mediumDate') : '—' }}</td>
        </ng-template>
      </app-report-table>

      <app-drawer [open]="filterOpen()" title="Advanced filters" subtitle="Narrow the customer report." (closed)="filterOpen.set(false)">
        @for (n of [resets()]; track n) {
          <app-customer-filter (changed)="onFilter($event)" />
        }
      </app-drawer>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .fbadge { display:inline-grid; place-items:center; min-width:18px; height:18px; padding:0 5px; margin-left:2px;
      background:var(--brand-600); color:#fff; border-radius:999px; font:700 14px var(--font-sans); }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
  `]
})
export class CustomerReport implements OnInit {
  private readonly service = inject(CustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  protected readonly filterOpen = signal(false);
  /** Goes up with every Reset, which makes the drawer's form anew. */
  protected readonly resets = signal(0);
  protected readonly data = new ReportRows<Customer>();

  protected readonly columns: ReportColumn<Customer>[] = [
    { key: 'customerCode', header: 'Code' },
    { key: 'displayName', header: 'Name' },
    { key: 'customerType', header: 'Type', value: (c) => c.customerType === 'INDIVIDUAL' ? 'Individual' : 'Business' },
    { key: 'mobile', header: 'Mobile' },
    { key: 'email', header: 'Email' },
    { key: 'status', header: 'Status', value: (c) => c.status.charAt(0) + c.status.slice(1).toLowerCase() },
    { key: 'createdDate', header: 'Created', type: 'datetime' }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { sort: { key: 'customerCode', direction: 'asc' } });
  protected readonly stats = computed<ReportStat[]>(() => {
    const count = (test: (c: Customer) => boolean) => String(this.grid.shown().filter(test).length);
    return [
      { icon: 'groups', label: 'Total', value: count(() => true) },
      { icon: 'check_circle', label: 'Active', value: count((c) => c.status === 'ACTIVE') },
      { icon: 'block', label: 'Inactive', value: count((c) => c.status === 'INACTIVE') },
      { icon: 'person', label: 'Individual', value: count((c) => c.customerType === 'INDIVIDUAL') },
      { icon: 'business', label: 'Business', value: count((c) => c.customerType === 'BUSINESS') }
    ];
  });

  private readonly filters = signal<CustomerSearchRequest>({});
  protected readonly activeFilters = computed(() =>
    Object.values(this.filters()).filter((v) => v != null && (!Array.isArray(v) || v.length)).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Customer Report' }]);
    this.load();
  }

  private load(): void {
    const f = this.filters();
    this.data.load(loadAllRows((q) => this.service.list(q), {
      sort: 'customerCode,asc', customerType: f.customerType as unknown as string | undefined, status: f.status as unknown as string | undefined
    }, 'customerCode'));
  }

  onFilter(f: CustomerSearchRequest): void { this.filters.set(f); this.filterOpen.set(false); this.load(); }

  reset(): void {
    this.filters.set({});
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
    this.load();
  }

  view(c: Customer): void { this.router.navigate(['/customers', c.id]); }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('customer-report')} customer(s).`); }
}
