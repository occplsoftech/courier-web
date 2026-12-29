import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { DrsSummary } from '@core/models/shipment.model';
import { CoLoaderService } from '@features/manifest/co-loader.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentMovementService } from '@features/shipment-movement/shipment-movement.service';
import { Lookup } from '@features/users/user.service';
import { ReportDates, ReportFilters, ReportStat, ReportStats } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * DRS Report — one row per DRS "run" (delivery user + delivery branch + calendar day),
 * grouped server-side from `DeliveryAssignment` since a DRS is generated on the fly by
 * Out For Delivery's "Generate DRS" action and never persisted as its own entity (see
 * `MEMORY/modules/shipment-movement.md`). Row click drills into the shipments on that run —
 * the same table `printDrs()` renders — via `drs-detail.ts`. Defaults to every pending run
 * (no date bound, "Pending only" checked) so nothing outstanding falls outside a 30-day
 * window; the date fields and checkbox narrow that down.
 */
@Component({
  selector: 'app-drs-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, UiButton, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">DRS Report</h1>
          <p class="text-caption">DRS runs {{ myBranchId ? 'at your branch' : 'across the company' }}{{ pendingOnly() ? ', pending' : '' }}{{ selfOnly() ? ', self DRS only' : '' }}.</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="refresh" (pressed)="load()">Refresh</app-button>
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" dateLabel="Run" [dirty]="!pendingOnly() || selfOnly() || grid.filterCount() > 0" (changed)="load()" (cleared)="reset()">
        <label class="cfld">
          <input type="checkbox" [checked]="pendingOnly()" (change)="onPendingOnly($event)" />
          Pending only
        </label>
        <label class="cfld">
          <input type="checkbox" [checked]="selfOnly()" (change)="onSelfOnly($event)" />
          Self DRS only
        </label>
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="DRS Report" noun="DRS run(s)" [caption]="dates.label()"
                        emptyTitle="No DRS runs" [emptyHint]="pendingOnly() ? 'Nothing pending.' : 'Nothing generated in this date range yet.'" [clickable]="true" (rowClick)="view($event)">
        <ng-template #row let-r>
          <td class="mono">{{ r.drsNumber ?? '—' }}
            @if (r.selfMade) { <span class="self-drs" title="The delivery boy made this DRS himself in the app">Self DRS</span> }
            @if (r.selfMade) { <span class="verified" data-verified>{{ r.verifiedBy ? 'Verified by ' + (r.verifiedByName || 'staff') : 'Not verified yet' }}</span> }
          </td>
          <td>{{ deliveryBy(r) }}</td>
          <td class="mono">{{ userContact(r.deliveryUserId) }}</td>
          <td>{{ branchLabel(r.deliveryBranchId) }}</td>
          <td>{{ r.runDate | date: 'dd-MM-yyyy' }}</td>
          <td class="num">{{ r.shipmentCount }}</td>
          <td class="num">{{ r.deliveredCount }}</td>
          <td class="num">{{ r.pendingCount }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:flex-end; gap:10px; flex-wrap:wrap; }
    .cfld { display:flex; align-items:center; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); height:44px; white-space:nowrap; }
    .num { text-align:right; }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .verified { display:block; margin-top:2px; font:500 13px var(--font-sans); color:var(--content-muted); }
    .self-drs { display:inline-block; margin-left:6px; padding:1px 8px; border-radius:999px; font:600 13px var(--font-sans);
      color:#6D28D9; background:#EDE9FE; white-space:nowrap; vertical-align:middle; }
  `]
})
export class DrsReport implements OnInit {
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly masters = inject(MasterDataService);
  private readonly movementService = inject(ShipmentMovementService);
  private readonly coLoaderService = inject(CoLoaderService);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;

  protected readonly data = new ReportRows<DrsSummary>();
  protected readonly rows = this.data.rows;
  protected readonly loading = this.data.loading;
  /** All dates by default: a pending shipment can be old and must not silently fall outside the range. */
  protected readonly dates = new ReportDates('all');
  protected readonly pendingOnly = signal(true);
  /** Only the runs delivery boys made themselves in the app (Make my DRS). */
  protected readonly selfOnly = signal(false);
  protected readonly visibleRows = computed(() => this.rows()
    .filter((r) => !this.pendingOnly() || r.pendingCount > 0)
    .filter((r) => !this.selfOnly() || !!r.selfMade));

  private readonly branches = signal<Map<string, string>>(new Map());
  private readonly coLoaders = signal<Map<string, string>>(new Map());
  private readonly users = signal<Map<string, string>>(new Map());
  private readonly userContacts = signal<Map<string, { name: string; mobile: string }>>(new Map());

  protected readonly columns: ReportColumn<DrsSummary>[] = [
    { key: 'drsNumber', header: 'DRS No.' },
    { key: 'selfMade', header: 'Self DRS', value: (r) => !!r.selfMade, exportOnly: true },
    { key: 'verifiedByName', header: 'Verified By', value: (r) => r.verifiedBy ? r.verifiedByName || 'staff' : '', exportOnly: true },
    { key: 'deliveryUserId', header: 'Delivery by', value: (r) => this.deliveryBy(r) },
    { key: 'deliveryUserContact', header: 'Contact No.', value: (r) => r.deliveryUserId ? this.userContact(r.deliveryUserId) : '' },
    { key: 'deliveryBranchId', header: 'Delivery Branch', value: (r) => this.branchLabel(r.deliveryBranchId) },
    { key: 'runDate', header: 'Date', type: 'date' },
    { key: 'shipmentCount', header: 'Shipments', type: 'int', total: true },
    { key: 'deliveredCount', header: 'Delivered', type: 'int', total: true },
    { key: 'pendingCount', header: 'Pending', type: 'int', total: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.visibleRows());
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'assignment', label: 'DRS runs', value: String(this.grid.shown().length) },
    { icon: 'inventory_2', label: 'Shipments', value: String(this.grid.sum('shipmentCount')) },
    { icon: 'task_alt', label: 'Delivered', value: String(this.grid.sum('deliveredCount')) },
    { icon: 'pending_actions', label: 'Pending', value: String(this.grid.sum('pendingCount')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'DRS Report' }]);
    this.masters.branchDirectory().subscribe((list) =>
      this.branches.set(new Map(list.map((b) => [b.id, `${b.branchName} (${b.branchCode})`]))));
    this.movementService.userOptions().subscribe((list: Lookup[]) =>
      this.users.set(new Map(list.map((u) => [u.id, u.label]))));
    this.coLoaderService.list(true).subscribe({ next: (c) => this.coLoaders.set(new Map(c.map((x) => [x.id, x.name]))), error: () => undefined });
    this.movementService.userDirectory().subscribe((m) => this.userContacts.set(m));
    this.load();
  }

  load(): void {
    this.data.load(this.movementService.listDrs(this.dates.from() || null, this.dates.to() || null, this.myBranchId));
  }

  reset(): void {
    this.pendingOnly.set(true);
    this.selfOnly.set(false);
    this.grid.clearFilters();
    this.load();
  }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('drs-report')} DRS run(s).`); }

  onPendingOnly(e: Event): void { this.pendingOnly.set((e.target as HTMLInputElement).checked); }
  onSelfOnly(e: Event): void { this.selfOnly.set((e.target as HTMLInputElement).checked); }

  /** Who takes the run out: the delivery boy, or the co-loader or vendor named on it. */
  protected deliveryBy(r: DrsSummary): string {
    if (r.coLoaderId) return `${this.coLoaders().get(r.coLoaderId) ?? '—'} (co-loader)`;
    if (r.vendorBranchId) return `${this.branches().get(r.vendorBranchId) ?? '—'} (vendor)`;
    return (r.deliveryUserId && this.users().get(r.deliveryUserId)) || '—';
  }
  protected branchLabel(id: string): string { return this.branches().get(id) ?? id; }
  protected userContact(id: string): string { return this.userContacts().get(id)?.mobile ?? '—'; }

  view(r: DrsSummary): void {
    // "-": no delivery boy on the run; the co-loader or vendor goes in the query instead.
    this.router.navigate(['/reports/drs', r.deliveryUserId ?? '-', r.deliveryBranchId, r.runDate], { queryParams: {
      ...(r.drsNumber ? { drs: r.drsNumber } : {}), ...(r.coLoaderId ? { coLoader: r.coLoaderId } : {}),
      ...(r.vendorBranchId ? { vendor: r.vendorBranchId } : {}) } });
  }
}
