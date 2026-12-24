import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { RIGHT } from '@core/auth/right-access';
import { AuthService } from '@core/auth/auth.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { AppRole } from '@core/models/role.model';
import { Shipment, ShipmentSearchRequest } from '@core/models/shipment.model';
import { Page, PageQuery, emptyPage } from '@core/models/page.model';
import { SortState } from '@shared/components/ui-table/ui-table';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentTable, ShipmentPerms, ShipmentAction } from './components/shipment-table';
import { ShipmentFilter } from './components/shipment-filter';
import { ShipmentService } from './shipment.service';
import { excludingCancelled } from '../reports/non-cancelled.util';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { MatDialog } from '@angular/material/dialog';
import { BulkBookingDateDialog, BulkBookingDateData } from './components/bulk-booking-date-dialog';
import { ShipmentEditQueue } from './shipment-edit-queue';
import { rememberForEditTable } from './shipment-edit-table';

/** Today's date in India, yyyy-MM-dd. */
function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

const WRITERS = [AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.BOOKING_OPERATOR];

/**
 * Shipment list — server pagination, sort, debounced search (shipment number / AWB),
 * advanced filter drawer and CSV export. Row actions (view, edit while BOOKED, cancel
 * while still cancellable) route through the list, mirroring ShipmentServiceImpl's own
 * `isEditable`/`isCancellable` rules client-side so a disabled action is never a surprise.
 */
@Component({
  selector: 'app-shipment-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiPagination, UiSearch, UiButton, UiDrawer, ShipmentTable, ShipmentFilter],
  template: `
    <div class="page">
      <header class="page__head" data-tour="shipment-search-head">
        <div><h1 class="text-h1">Shipments</h1>
          <p class="text-caption">{{ page().totalElements }} booked {{ myBranchId ? 'at your branch' : 'in all' }}.</p></div>
        <div class="page__actions">
          <app-search placeholder="Search shipment or forwarder no…" (changed)="onSearch($event)" />
          <app-button variant="stroked" icon="filter_list" (pressed)="filterOpen.set(true)">
            Filters@if (activeFilters()) { <span class="fbadge">{{ activeFilters() }}</span> }
          </app-button>
          @if (can().export) { <app-button variant="stroked" icon="download" [loading]="exporting()" (pressed)="exportCsv()">Export</app-button> }
          @if (can().create) { <app-button icon="add" (pressed)="create()">New Shipment</app-button> }
        </div>
      </header>

      @if (selected().size) {
        <div class="selbar" role="region" aria-label="Selected shipments">
          <span class="selbar__n"><b>{{ selected().size }}</b> selected</span>
          @if (can().update) {
            <app-button icon="table_view" (pressed)="editInTable()">Edit in table</app-button>
            <app-button variant="stroked" icon="edit_note" (pressed)="editOneByOne()">Edit one by one</app-button>
          }
          @if (can().changeDate) {
            <app-button variant="stroked" icon="event" (pressed)="changeBookingDate()">Change booking date</app-button>
          }
          <app-button variant="stroked" icon="close" (pressed)="clearSelection()">Clear</app-button>
        </div>
      }

      <app-shipment-table [selectable]="can().changeDate" [selectedIds]="selectedIds()" (selectRows)="onSelect($event)"
        [showCompanyCommission]="showsCompanyCommission" [rows]="page().content" [loading]="loading()" [sort]="sort()" [perms]="tablePerms()"
        [startIndex]="page().page * page().size"
                          [branchOptions]="branchOptions()" [paymentModeOptions]="paymentModeOptions()"
                          (sortChange)="onSort($event)" (action)="onAction($event)" />

      <app-pagination [page]="page()" (pageChange)="onPage($event)" />

      <app-drawer [open]="filterOpen()" title="Advanced filters" subtitle="Narrow the shipment list." (closed)="filterOpen.set(false)">
        <app-shipment-filter [excludeCancelled]="true" [lockBookingBranch]="!!myBranchId" (changed)="onFilter($event)" />
      </app-drawer>
    </div>
  `,
  styles: [`
    .selbar { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:10px 14px; margin-bottom:12px;
      background:var(--surface); border:1px solid var(--brand-200, var(--surface-border)); border-radius:var(--r-card); }
    .selbar__n { font:500 17px var(--font-sans); color:var(--content-fg); margin-right:auto; }
    .fbadge { display:inline-grid; place-items:center; min-width:18px; height:18px; padding:0 5px; margin-left:2px;
      background:var(--brand-600); color:#fff; border-radius:999px; font:700 14px var(--font-sans); }
  `]
})
export class ShipmentList implements OnInit {
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly confirm = inject(DialogService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly editQueue = inject(ShipmentEditQueue);

  /** Picked across pages, in the order picked; Edit one by one walks them in that order. */
  readonly selected = signal(new Map<string, Shipment>());
  readonly selectedIds = computed<ReadonlySet<unknown>>(() => new Set(this.selected().keys()));
  private readonly isAdmin = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);

  /** A branch-tier viewer sees only their own branch's bookings — booking branch is
   *  fixed to it in every query and the filter's own picker is hidden. Company-level
   *  roles carry no branchId and keep the unscoped company-wide view. */
  protected readonly myBranchId = this.auth.user()?.branchId ?? null;
  /** Company-level viewers only; Customer Service at head office has no branch either, but commission is not its business. */
  protected readonly showsCompanyCommission = !this.myBranchId && !this.auth.hasAnyRole([AppRole.CUSTOMER_SERVICE]);

  readonly branchOptions = signal<SelectOption[]>([]);
  readonly paymentModeOptions = signal<SelectOption[]>([]);
  readonly loading = signal(true);
  readonly exporting = signal(false);
  readonly filterOpen = signal(false);
  readonly page = signal<Page<Shipment>>(emptyPage<Shipment>());
  readonly sort = signal<SortState | null>({ active: 'createdDate', direction: 'desc' });

  private query: PageQuery = { page: 0, size: 20, sort: 'createdDate,desc' };
  private readonly filters = signal<ShipmentSearchRequest>({});
  readonly activeFilters = computed(() =>
    Object.values(this.filters()).filter((v) => v != null && (!Array.isArray(v) || v.length)).length);

  readonly can = computed(() => ({
    // The OPS ticks below count only for created-role-only callers (as on the server) and only where the server and
    // target page admit them: New Shipment opens a page that needs the Booking READ tick, so it takes CREATE and READ together.
    create: this.perms.canAccess({ roles: WRITERS, permissions: ['SHIPMENT_CREATE'] })
      || (this.perms.onlyCreatedRoles() && this.perms.hasAllPermissions(['OPS_BOOKING_CREATE', 'OPS_BOOKING_READ'])),
    update: this.perms.canAccess({ roles: WRITERS, permissions: ['SHIPMENT_UPDATE'], ...RIGHT.editShipment }),
    cancel: this.perms.canAccess({ roles: WRITERS, permissions: ['SHIPMENT_DELETE'], orPermissions: ['OPS_SHIPMENT_SEARCH_CANCEL'] }),
    // Change booking date is widened on the server (OPS_SHIPMENT_SEARCH_UPDATE), so a ticked created role can select rows for it.
    // (Cancel above is the same: canAccess honours orPermissions for created-role-only callers.)
    changeDate: this.perms.canAccess({ roles: WRITERS, permissions: ['SHIPMENT_UPDATE'], orRight: RIGHT.editShipment.orRight,
      orPermissions: ['OPS_SHIPMENT_SEARCH_UPDATE', ...RIGHT.editShipment.orPermissions] }),
    // Export: unchanged (always shown) for built-in roles; a created-role-only caller needs the Shipment Search EXPORT tick.
    export: !this.perms.onlyCreatedRoles() || this.perms.hasPermission('OPS_SHIPMENT_SEARCH_EXPORT')
  }));
  readonly tablePerms = computed<ShipmentPerms>(() => ({ update: this.can().update, cancel: this.can().cancel }));

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Shipments' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.masters.options('payment-modes').subscribe((o) => this.paymentModeOptions.set(o));
    this.load();
  }

  private buildQuery(size?: number): PageQuery {
    const f = this.filters();
    return {
      ...this.query, ...(size ? { size, page: 0 } : {}),
      status: excludingCancelled(f.status) as unknown as string,
      bookingBranchId: this.myBranchId ?? f.bookingBranchId, deliveryBranchId: f.deliveryBranchId,
      bookingDateFrom: f.bookingDateFrom, bookingDateTo: f.bookingDateTo, paymentModeId: f.paymentModeId,
      returnPickup: f.returnPickup, businessCustomerId: f.businessCustomerId
    };
  }

  private load(): void {
    this.loading.set(true);
    this.service.list(this.buildQuery()).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  onSearch(t: string) { this.query = { ...this.query, search: t || undefined, page: 0 }; this.load(); }
  onPage(i: number) { this.query = { ...this.query, page: i }; this.load(); }
  onSort(s: SortState) { this.sort.set(s); this.query = { ...this.query, sort: `${s.active},${s.direction}`, page: 0 }; this.load(); }
  onFilter(f: ShipmentSearchRequest) { this.filters.set(f); this.query = { ...this.query, page: 0 }; this.filterOpen.set(false); this.load(); }

  create() { this.router.navigate(['/shipments/new']); }

  onSelect({ rows, selected }: { rows: Shipment[]; selected: boolean }): void {
    const next = new Map(this.selected());
    for (const r of rows) { if (selected) next.set(r.id, r); else next.delete(r.id); }
    this.selected.set(next);
  }

  clearSelection(): void { this.selected.set(new Map()); }

  /** Opens the first selected shipment's edit page; Save or Skip there moves on to the next. */
  editOneByOne(): void {
    const all = [...this.selected().values()];
    // Same rule as the backend: BOOKED for everyone, any status but cancelled for the company admin.
    const editable = all.filter((s) => this.isAdmin ? s.status !== 'CANCELLED' : s.status === 'BOOKED');
    if (!editable.length) { this.notify.error('None of the selected shipments can be edited (only BOOKED ones).'); return; }
    if (editable.length < all.length) {
      this.notify.info(`${all.length - editable.length} of ${all.length} skipped: only BOOKED shipments can be edited.`);
    }
    this.editQueue.start(editable.map((s) => ({ id: s.id, number: s.shipmentNumber })));
    this.router.navigate(['/shipments', editable[0].id, 'edit']);
  }

  /** All selected shipments in one editable table. */
  editInTable(): void {
    rememberForEditTable([...this.selected().keys()]);
    this.router.navigate(['/shipments/edit-table']);
  }

  changeBookingDate(): void {
    const data: BulkBookingDateData = { shipmentIds: [...this.selected().keys()], today: todayIst() };
    this.dialog.open(BulkBookingDateDialog, { data, autoFocus: false, panelClass: 'app-dialog' })
      .afterClosed().subscribe((changed) => { if (changed) { this.clearSelection(); this.load(); } });
  }

  onAction({ type, shipment }: { type: ShipmentAction; shipment: Shipment }): void {
    switch (type) {
      case 'view': return void this.router.navigate(['/shipments', shipment.id]);
      case 'edit': return void this.router.navigate(['/shipments', shipment.id, 'edit']);
      case 'cancel': return this.cancel(shipment);
    }
  }

  private cancel(shipment: Shipment): void {
    this.confirm.prompt({
      title: 'Cancel shipment', message: `"${shipment.shipmentNumber}" will be cancelled. This cannot be undone once it has left the branch.`,
      label: 'Reason (optional)', placeholder: 'Booked in error, customer request…', confirmLabel: 'Cancel Shipment', danger: true
    }).subscribe((reason) => {
      if (reason === undefined) return;
      this.service.cancel(shipment.id, reason).subscribe({
        next: () => { this.notify.success('Shipment cancelled.'); this.load(); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not cancel the shipment.')
      });
    });
  }

  exportCsv(): void {
    this.exporting.set(true);
    this.service.list(this.buildQuery(100)).subscribe({
      next: (p) => { this.download(p.content); this.exporting.set(false); },
      error: () => { this.exporting.set(false); this.notify.error('Export failed.'); }
    });
  }

  private branchLabel(id: string | null | undefined): string { return this.branchOptions().find((o) => o.value === id)?.label ?? id ?? '—'; }

  private download(rows: Shipment[]): void {
    const withCompany = this.showsCompanyCommission;
    const header = ['shipmentNumber', 'bookingDate', 'bookingBranch', 'deliveryBranch',
      'sender', 'senderContact', 'receiver', 'receiverContact', 'chargeableWeight', 'netAmount',
      'totalCommission', 'commissionOnBasicFreight', 'branchCommissionOnOtherAmount',
      ...(withCompany ? ['companyCommissionOnBasicFreight'] : []), 'status'];
    const lines = rows.map((r) => [r.shipmentNumber, r.bookingDate,
      this.branchLabel(r.bookingBranchId), this.branchLabel(r.deliveryBranchId),
      r.senderName, r.senderContact, r.receiverName, r.receiverContact,
      r.chargeableWeight, r.netAmount ?? '',
      r.totalCommission ?? '', r.commissionOnBasicFreight ?? '', r.branchCommissionOnOtherAmount ?? '',
      ...(withCompany ? [r.companyCommissionOnBasicFreight ?? ''] : []), r.status]);
    downloadCsv(`shipments-${new Date().toISOString().slice(0, 10)}.csv`, header, lines,
      withCompany ? [9, 10, 11, 12, 13, 14] : [9, 10, 11, 12, 13]);
    this.notify.info(`Exported ${rows.length} shipment(s).`);
  }
}
