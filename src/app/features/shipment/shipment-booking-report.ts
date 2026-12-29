import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { reportCity } from '@shared/utils/report-city';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { Shipment, ShipmentSearchRequest } from '@core/models/shipment.model';
import { Page, PageQuery, emptyPage } from '@core/models/page.model';
import { SortState, TableColumn, UiTable } from '@shared/components/ui-table/ui-table';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { MasterDataService } from '@features/masters/master-data.service';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { ShipmentFilter } from './components/shipment-filter';
import { ShipmentStatusBadge } from './components/shipment-status-badge';
import { ShipmentService } from './shipment.service';
import { ShipmentPrintService } from './shipment-print.service';
import { paymentLabel } from './consignment-note-print.util';

/** As the server allows. */
const MAX_ON_BILL = 50;

/** The forwarder numbers a row has: the courier partner's AWB (hub forward) and the co-loader's number (outscan). */
export function forwarderNumbers(s: Pick<Shipment, 'forwardProvider' | 'forwardAwb' | 'forwarderNumber'>): string[] {
  const out: string[] = [];
  if (s.forwardAwb) out.push(s.forwardProvider ? `${s.forwardAwb} (${s.forwardProvider})` : s.forwardAwb);
  if (s.forwarderNumber && s.forwarderNumber !== s.forwardAwb) out.push(s.forwarderNumber);
  return out;
}

/** "30 × 20 × 10" per box size, with "(2)" after it when there are several such boxes; a side not entered is "–". */
export function boxSizes(s: Pick<Shipment, 'boxes'>): string {
  return (s.boxes ?? []).map((b) => [b.lengthCm, b.widthCm, b.heightCm].map((v) => v ?? '–').join(' × ')
    + (b.quantity > 1 ? ` (${b.quantity})` : '')).join(', ');
}

/**
 * OCCPL Operation › Shipment Booking report: per booked shipment only the AWB, the forwarder number (if any), the
 * booking details and the delivery details, with Delivery Challan, Shipment Copy and Print Label on each row.
 * Only the shipment number opens the shipment; a click elsewhere on the row does nothing.
 * A branch user sees their own branch's bookings.
 */
@Component({
  selector: 'app-shipment-booking-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, RouterLink, UiTable, UiPagination, UiButton, UiDrawer, ShipmentFilter, ShipmentStatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Shipment Booking Report</h1>
          <p class="text-caption">{{ page().totalElements }} shipment(s) booked {{ myBranchId ? 'at your branch' : 'across the company' }}.</p></div>
        <div class="page__actions">
          <input class="search" type="search" placeholder="Shipment no., name or phone" aria-label="Search"
                 [value]="searchText()" (keydown.enter)="onSearch($event)" (search)="onSearch($event)" />
          <app-button variant="stroked" icon="filter_list" (pressed)="filterOpen.set(true)">
            Filters@if (activeFilters()) { <span class="fbadge">{{ activeFilters() }}</span> }
          </app-button>
          <app-button variant="stroked" icon="download" [loading]="exporting()" (pressed)="exportCsv()">Export</app-button>
        </div>
      </header>

      @if (chosen().size) {
        <div class="picked" data-picked role="status">
          <span><b>{{ chosen().size }}</b> cash booking(s) selected, ₹{{ chosenTotal() | number: '1.2-2' }}</span>
          <app-button icon="receipt_long" data-combined-bill (pressed)="combinedBill()">{{ chosen().size > 1 ? 'Create One Bill' : 'Create Bill' }}</app-button>
          <app-button variant="stroked" (pressed)="clearChosen()">Clear</app-button>
        </div>
      }

      <app-table [columns]="columns" [rows]="page().content" [loading]="loading()" [sort]="sort()"
                 [selectable]="cashModes().size > 0" [selectedIds]="chosenIds()" [canSelect]="canChoose" (selectRows)="onChoose($event)"
                 [startIndex]="page().page * page().size"
                 emptyTitle="No bookings" emptyHint="Nothing matches this filter yet."
                 (sortChange)="onSort($event)">
        <ng-template #row let-s>
          <td><a class="mono awb" data-awb [routerLink]="['/shipments', s.id]" target="_blank" rel="noopener">{{ s.shipmentNumber }}</a>@if (s.returnPickup) { <span class="rev-tag" title="Reverse shipment: collected from the sender, delivered to the business customer">Reverse</span> }</td>
          <td data-forwarder>@if (forwarders(s).length) { <a class="mono awb" [routerLink]="['/shipments', s.id]" target="_blank" rel="noopener">{{ forwarders(s).join(' / ') }}</a> } @else { — }</td>
          <td>{{ s.bookingDate | date: 'dd-MM-yyyy' }}</td>
          <td>{{ branchLabel(s.bookingBranchId) }}</td>
          <td class="num" data-qty>{{ s.numberOfPackages ?? '—' }}</td>
          <td data-boxes>{{ sizes(s) || '—' }}</td>
          <td class="num" data-weight>{{ s.actualWeight != null ? (s.actualWeight | number: '1.3-3') : '—' }}</td>
          <td class="num" data-chargeable>{{ s.chargeableWeight != null ? (s.chargeableWeight | number: '1.3-3') : '—' }}</td>
          <td>{{ s.senderName }}</td>
          <td>{{ s.senderContact }}</td>
          <td>{{ s.fromCity || '—' }}</td>
          <td>{{ s.pickupPincode || '—' }}</td>
          <td>{{ s.receiverName }}</td>
          <td>{{ s.receiverContact }}</td>
          <td class="addr">{{ fullAddress(s) || '—' }}</td>
          <td>{{ reportCity(s) || '—' }}</td>
          <td>{{ s.deliveryDistrict || '—' }}</td>
          <td>{{ s.deliveryState || '—' }}</td>
          <td>{{ s.deliveryPincode || '—' }}</td>
          <td>{{ s.deliveryBranchId ? branchLabel(s.deliveryBranchId) : '—' }}</td>
          <td><app-shipment-status-badge [status]="s.status" /></td>
          <td>{{ s.deliveredAt ? (s.deliveredAt | date: 'dd-MM-yyyy h:mm a') : '—' }}</td>
          <td data-operator>{{ s.deliveredBy || '—' }}</td>
          <td data-current-branch>{{ branchNow(s) || '—' }}</td>
          <td>
            <div class="acts">
              <app-button variant="stroked" icon="receipt" [loading]="busy() === s.id + ':challan'" data-delivery-challan
                          (pressed)="printChallan(s)">Delivery Challan</app-button>
              <app-button variant="stroked" icon="receipt_long" [loading]="busy() === s.id + ':dlc2'" data-dlc2
                          (pressed)="printDlc2(s)">DLC 2</app-button>
              <app-button variant="stroked" icon="print" [loading]="busy() === s.id + ':copy'" data-shipment-copy
                          (pressed)="printCopy(s)">Shipment Copy</app-button>
              <app-button variant="stroked" icon="label" [loading]="busy() === s.id + ':label'" data-print-label
                          (pressed)="printLabel(s)">Print Label</app-button>
              @if (isCash(s)) {
                <app-button variant="stroked" icon="receipt_long" data-cash-bill
                            (pressed)="cashBill(s)">Cash Bill (GST)</app-button>
              }
            </div>
          </td>
        </ng-template>
      </app-table>

      <app-pagination [page]="page()" (pageChange)="onPage($event)" />

      <app-drawer [open]="filterOpen()" title="Advanced filters" subtitle="Narrow the shipment booking report." (closed)="filterOpen.set(false)">
        <app-shipment-filter mode="booking" [lockBookingBranch]="!!myBranchId" (changed)="onFilter($event)" />
      </app-drawer>
    </div>
  `,
  styles: [`
    td.addr { white-space:normal; min-width:240px; max-width:380px; line-height:1.35; }
    .rev-tag { margin-left:6px; padding:1px 6px; border-radius:6px; font:600 12px var(--font-sans); background:var(--warning-subtle, #fff3cd); color:var(--warning-strong, #7a5200); }
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .search { height:40px; min-width:240px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field);
      background:var(--surface); color:var(--content-fg); font:400 15px var(--font-sans); }
    .fbadge { display:inline-grid; place-items:center; min-width:18px; height:18px; padding:0 5px; margin-left:2px;
      background:var(--brand-600); color:#fff; border-radius:999px; font:700 14px var(--font-sans); }
    .picked { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:12px; padding:10px 14px; border:1px solid var(--surface-border);
      border-radius:var(--r-card); background:var(--surface-muted); }
    .mono { font:600 15px var(--font-mono, ui-monospace); }
    .awb { color:var(--brand-600); }
    .awb:hover { text-decoration:underline; }
    .num { text-align:right; }
    td { white-space:nowrap; }
    .acts { display:flex; gap:6px; flex-wrap:nowrap; }
  `]
})
export class ShipmentBookingReport implements OnInit {
  protected readonly reportCity = reportCity;
  private readonly service = inject(ShipmentService);
  private readonly printer = inject(ShipmentPrintService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);

  protected readonly cashModes = signal<ReadonlySet<string>>(new Set());
  protected readonly myBranchId = this.auth.user()?.branchId ?? null;

  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly loading = signal(true);
  protected readonly exporting = signal(false);
  protected readonly filterOpen = signal(false);
  protected readonly busy = signal<string | null>(null);
  protected readonly searchText = signal('');
  protected readonly page = signal<Page<Shipment>>(emptyPage<Shipment>());
  protected readonly sort = signal<SortState | null>({ active: 'bookingDate', direction: 'desc' });

  /** The cash bookings ticked for one bill, kept while paging and filtering. */
  protected readonly chosen = signal<ReadonlyMap<string, Shipment>>(new Map());
  protected readonly chosenIds = computed(() => new Set(this.chosen().keys()));
  protected readonly chosenTotal = computed(() => [...this.chosen().values()].reduce((t, s) => t + (s.netAmount ?? 0), 0));
  protected readonly canChoose = (s: Shipment): boolean => this.isCash(s) && (s.status as string) !== 'CANCELLED';

  protected readonly fullAddress = fullAddress;
  protected readonly columns: TableColumn<Shipment>[] = [
    { key: 'shipmentNumber', header: 'Shipment No.' },
    { key: 'forwarderNumber', header: 'Forwarder No.' },
    { key: 'bookingDate', header: 'Booking Date', sortable: true },
    { key: 'bookingBranchId', header: 'Booking Branch' },
    { key: 'numberOfPackages', header: 'Qty', align: 'right' },
    { key: 'boxes', header: 'L × B × H (cm)' },
    { key: 'actualWeight', header: 'Actual Wt. (kg)', align: 'right' },
    { key: 'chargeableWeight', header: 'Chargeable Wt. (kg)', align: 'right' },
    { key: 'senderName', header: 'Sender' },
    { key: 'senderContact', header: 'Sender Mobile' },
    { key: 'fromCity', header: 'Origin' },
    { key: 'pickupPincode', header: 'Origin Pincode' },
    { key: 'receiverName', header: 'Receiver' },
    { key: 'receiverContact', header: 'Receiver Mobile' },
    { key: 'receiverAddress', header: 'Full Address' },
    { key: 'toCity', header: 'Destination' },
    { key: 'deliveryDistrict', header: 'District' },
    { key: 'deliveryState', header: 'Destination State' },
    { key: 'deliveryPincode', header: 'Dest. Pincode' },
    { key: 'deliveryBranchId', header: 'Delivery Branch' },
    { key: 'status', header: 'Status' },
    { key: 'deliveredAt', header: 'Delivered On' },
    { key: 'deliveredBy', header: 'Delivery Operator' },
    { key: 'currentLocationId', header: 'Current Branch' },
    { key: 'id', header: 'Print' }
  ];

  private query: PageQuery = { page: 0, size: 20, sort: 'bookingDate,desc' };
  private readonly filters = signal<ShipmentSearchRequest>({});
  protected readonly activeFilters = computed(() =>
    Object.values(this.filters()).filter((v) => v != null && (!Array.isArray(v) || v.length)).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'OCCPL Operation' }, { label: 'Shipment Booking Report' }]);
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    if (this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.BOOKING_OPERATOR])) {
      this.masters.options('payment-modes').subscribe((o) =>
        this.cashModes.set(new Set(o.filter((m) => paymentLabel(m.label) === 'Cash').map((m) => m.value))));
    }
    this.load();
  }

  private buildQuery(): PageQuery {
    const f = this.filters();
    const search = this.searchText().trim();
    return {
      ...this.query,
      status: f.status as unknown as string | undefined,
      bookingBranchId: this.myBranchId ?? f.bookingBranchId, deliveryBranchId: f.deliveryBranchId,
      bookingDateFrom: f.bookingDateFrom, bookingDateTo: f.bookingDateTo, paymentModeId: f.paymentModeId, returnPickup: f.returnPickup, businessCustomerId: f.businessCustomerId,
      ...(search ? { search } : {})
    };
  }

  private load(): void {
    this.loading.set(true);
    this.service.list(this.buildQuery()).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: () => { this.loading.set(false); this.notify.error('Could not load the bookings.'); }
    });
  }

  onPage(i: number) { this.query = { ...this.query, page: i }; this.load(); }
  onSort(s: SortState) { this.sort.set(s); this.query = { ...this.query, sort: `${s.active},${s.direction}`, page: 0 }; this.load(); }
  onFilter(f: ShipmentSearchRequest) {
    this.filters.set(f); this.query = { ...this.query, page: 0 }; this.filterOpen.set(false); this.load();
  }
  onSearch(e: Event) {
    this.searchText.set((e.target as HTMLInputElement).value);
    this.query = { ...this.query, page: 0 };
    this.load();
  }

  protected forwarders(s: Shipment): string[] { return forwarderNumbers(s); }
  protected sizes(s: Shipment): string { return boxSizes(s); }
  protected branchLabel(id: string | null | undefined): string {
    return this.branchOptions().find((o) => o.value === id)?.label ?? '—';
  }

  /** Where the shipment is now; once delivered, the last branch that had it. Blank when cancelled or not known. */
  protected branchNow(s: Shipment): string {
    const at = s.currentLocationId ?? (s.status === 'BOOKED' ? s.bookingBranchId : null);
    const here = at ? this.branchLabel(at) : '';
    switch (s.status) {
      case 'CANCELLED': return '';
      case 'DELIVERED': case 'RETURNED': return here && `Last branch: ${here}`;
      case 'FORWARDED': return here && `With courier, sent from ${here}`;
      case 'OUT_FOR_DELIVERY': return here && `Out for delivery from ${here}`;
      case 'DISPATCHED': return s.nextLocationId ? `In transit to ${this.branchLabel(s.nextLocationId)}` : here && `In transit from ${here}`;
      default: return here;
    }
  }

  /** Paid bookings, for booking staff (the payment modes are loaded only for them). */
  protected isCash(s: Shipment): boolean { return this.cashModes().has(s.paymentModeId); }

  cashBill(s: Shipment): void {
    this.printer.openCashBill({ shipmentId: s.id, shipmentNumber: s.shipmentNumber });
  }

  onChoose(e: { rows: Shipment[]; selected: boolean }): void {
    const next = new Map(this.chosen());
    for (const s of e.rows) if (e.selected) next.set(s.id, s); else next.delete(s.id);
    if (e.selected && next.size > MAX_ON_BILL) {
      this.notify.error(`One bill can have at most ${MAX_ON_BILL} shipments.`);
      this.chosen.update((c) => new Map(c));
      return;
    }
    this.chosen.set(next);
  }
  clearChosen(): void { this.chosen.set(new Map()); }

  /** One GST bill for the ticked bookings, in the order they were ticked. */
  combinedBill(): void {
    const all = [...this.chosen().values()];
    if (all.length === 1) this.printer.openCashBill({ shipmentId: all[0].id, shipmentNumber: all[0].shipmentNumber, created: () => this.clearChosen() });
    else if (all.length) this.printer.openCashBill({ shipmentId: all[0].id, shipmentNumber: all[0].shipmentNumber,
      shipmentIds: all.map((s) => s.id), created: () => this.clearChosen() });
  }

  printChallan(s: Shipment): void {
    this.busy.set(s.id + ':challan');
    this.printer.printChallan(s.id).subscribe({
      next: () => this.busy.set(null),
      error: () => { this.busy.set(null); this.notify.error(`Could not print the delivery challan of ${s.shipmentNumber}.`); }
    });
  }

  printDlc2(s: Shipment): void {
    this.busy.set(s.id + ':dlc2');
    this.printer.printDlc2(s.id).subscribe({
      next: () => this.busy.set(null),
      error: () => { this.busy.set(null); this.notify.error(`Could not print DLC 2 of ${s.shipmentNumber}.`); }
    });
  }

  printCopy(s: Shipment): void {
    this.busy.set(s.id + ':copy');
    this.printer.printCopy(s.id).subscribe({
      next: () => this.busy.set(null),
      error: () => { this.busy.set(null); this.notify.error(`Could not print the shipment copy of ${s.shipmentNumber}.`); }
    });
  }

  printLabel(s: Shipment): void {
    this.busy.set(s.id + ':label');
    this.printer.printLabels(s.id).subscribe({
      next: () => this.busy.set(null),
      error: () => { this.busy.set(null); this.notify.error(`Could not print the label of ${s.shipmentNumber}.`); }
    });
  }

  /** Every shipment the filters match, not only the page on screen. */
  exportCsv(): void {
    this.exporting.set(true);
    this.service.exportAll(this.buildQuery()).subscribe({
      next: (rows) => { this.download(rows); this.exporting.set(false); },
      error: () => { this.exporting.set(false); this.notify.error('Export failed.'); }
    });
  }

  private download(rows: Shipment[]): void {
    const header = ['Shipment No.', 'Forwarder No.', 'Booking Date', 'Booking Branch', 'Qty', 'L x B x H (cm)',
      'Actual Wt. (kg)', 'Chargeable Wt. (kg)', 'Sender', 'Sender Mobile', 'Origin',
      'Origin Pincode', 'Receiver', 'Receiver Mobile', 'Full Address', 'Destination', 'District', 'Destination State', 'Dest. Pincode', 'Delivery Branch', 'Status', 'Delivered On', 'Delivery Operator', 'Current Branch'];
    const lines = rows.map((r) => [r.shipmentNumber, forwarderNumbers(r).join(' / '), r.bookingDate,
      this.branchLabel(r.bookingBranchId), r.numberOfPackages,
      // Plain characters: Excel garbles × and – in a CSV.
      boxSizes(r).replace(/×/g, 'x').replace(/–/g, '-'), r.actualWeight, r.chargeableWeight, r.senderName, r.senderContact, r.fromCity ?? '', r.pickupPincode ?? '',
      r.receiverName, r.receiverContact, fullAddress(r), reportCity(r), r.deliveryDistrict ?? '', r.deliveryState ?? '', r.deliveryPincode ?? '',
      r.deliveryBranchId ? this.branchLabel(r.deliveryBranchId) : '', r.status, r.deliveredAt ?? '', r.deliveredBy ?? '', this.branchNow(r)]);
    downloadCsv(`shipment-booking-report-${new Date().toISOString().slice(0, 10)}.csv`, header, lines, [4, 6, 7]);
    this.notify.info(`Exported ${rows.length} booking(s).`);
  }
}

/** The receiver's whole address in one line: street, city, district (unless it is the city), state, pincode (once). */
export function fullAddress(s: { receiverAddress?: string | null; toCity?: string | null; deliveryDistrict?: string | null;
                                  deliveryState?: string | null; deliveryPincode?: string | null }): string {
  const street = (s.receiverAddress ?? '').trim();
  const city = (s.toCity ?? '').trim();
  const district = (s.deliveryDistrict ?? '').trim();
  const pin = (s.deliveryPincode ?? '').trim();
  return [street, city, district.toLowerCase() === city.toLowerCase() ? '' : district, (s.deliveryState ?? '').trim(),
    pin && !street.includes(pin) ? pin : ''].filter(Boolean).join(', ');
}
