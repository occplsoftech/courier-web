import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { reportCity } from '@shared/utils/report-city';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { Shipment, ShipmentSearchRequest } from '@core/models/shipment.model';
import { PageQuery } from '@core/models/page.model';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentFilter } from './components/shipment-filter';
import { ShipmentStatusBadge } from './components/shipment-status-badge';
import { ShipmentService } from './shipment.service';
import { ShipmentPrintService } from './shipment-print.service';
import { paymentLabel } from './consignment-note-print.util';
import { ReportDates, ReportFilters, ReportStat, ReportStats, kilos } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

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
  imports: [DatePipe, DecimalPipe, RouterLink, UiButton, UiDrawer, ShipmentFilter, ShipmentStatusBadge, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Shipment Booking Report</h1>
          <p class="text-caption">Shipments booked {{ myBranchId ? 'at your branch' : 'across the company' }}.</p></div>
        <div class="page__actions">
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" [dirty]="activeFilters() > 0 || !!searchText() || grid.filterCount() > 0" (changed)="load()" (cleared)="reset()">
        <input class="search" type="search" placeholder="Shipment no., name or phone" aria-label="Search"
               [value]="searchText()" (keydown.enter)="onSearch($event)" (search)="onSearch($event)" />
        <app-button variant="stroked" icon="filter_list" (pressed)="filterOpen.set(true)">
          More filters@if (activeFilters()) { <span class="fbadge">{{ activeFilters() }}</span> }
        </app-button>
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      @if (chosen().size) {
        <div class="picked" data-picked role="status">
          <span><b>{{ chosen().size }}</b> cash booking(s) selected, ₹{{ chosenTotal() | number: '1.2-2' }}</span>
          <app-button icon="receipt_long" data-combined-bill (pressed)="combinedBill()">{{ chosen().size > 1 ? 'Create One Bill' : 'Create Bill' }}</app-button>
          <app-button variant="stroked" (pressed)="clearChosen()">Clear</app-button>
        </div>
      }

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Shipment Booking Report" noun="shipment(s)" [caption]="'Booked: ' + dates.label()"
                        emptyTitle="No bookings" emptyHint="Pick another date range or filter."
                        [selectable]="cashModes().size > 0" [selectedIds]="chosenIds()" [canSelect]="canChoose" (selectRows)="onChoose($event)">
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
      </app-report-table>

      <app-drawer [open]="filterOpen()" title="Advanced filters" subtitle="Narrow the shipment booking report." (closed)="filterOpen.set(false)">
        @for (n of [resets()]; track n) {
          <app-shipment-filter mode="booking" [hideDates]="true" [lockBookingBranch]="!!myBranchId" (changed)="onFilter($event)" />
        }
      </app-drawer>
    </div>
  `,
  styles: [`
    td.addr { white-space:normal; min-width:240px; max-width:380px; line-height:1.35; }
    .rev-tag { margin-left:6px; padding:1px 6px; border-radius:6px; font:600 12px var(--font-sans); background:var(--warning-subtle, #fff3cd); color:var(--warning-strong, #7a5200); }
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .search { height:44px; min-width:240px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field);
      background:var(--surface); color:var(--content-fg); font:400 15px var(--font-sans); }
    .fbadge { display:inline-grid; place-items:center; min-width:18px; height:18px; padding:0 5px; margin-left:2px;
      background:var(--brand-600); color:#fff; border-radius:999px; font:700 14px var(--font-sans); }
    .picked { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:12px; padding:10px 14px; border:1px solid var(--surface-border);
      border-radius:var(--r-card); background:var(--surface-muted); }
    .mono { font:600 15px var(--font-mono, ui-monospace); }
    .awb { color:var(--brand-600); }
    .awb:hover { text-decoration:underline; }
    .num { text-align:right; }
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
  protected readonly filterOpen = signal(false);
  protected readonly busy = signal<string | null>(null);
  protected readonly searchText = signal('');
  /** Goes up with every Reset, which makes the drawer's form anew. */
  protected readonly resets = signal(0);
  protected readonly dates = new ReportDates('last30');
  protected readonly data = new ReportRows<Shipment>();

  /** The cash bookings ticked for one bill, kept while paging and filtering. */
  protected readonly chosen = signal<ReadonlyMap<string, Shipment>>(new Map());
  protected readonly chosenIds = computed(() => new Set(this.chosen().keys()));
  protected readonly chosenTotal = computed(() => [...this.chosen().values()].reduce((t, s) => t + (s.netAmount ?? 0), 0));
  protected readonly canChoose = (s: Shipment): boolean => this.isCash(s) && (s.status as string) !== 'CANCELLED';

  protected readonly fullAddress = fullAddress;
  protected readonly columns: ReportColumn<Shipment>[] = [
    { key: 'shipmentNumber', header: 'Shipment No.' },
    { key: 'forwarderNumber', header: 'Forwarder No.', value: (s) => forwarderNumbers(s).join(' / ') },
    { key: 'bookingDate', header: 'Booking Date', type: 'date' },
    { key: 'bookingBranchId', header: 'Booking Branch', value: (s) => this.branchLabel(s.bookingBranchId) },
    { key: 'numberOfPackages', header: 'Qty', type: 'int', total: true },
    // Plain characters: Excel garbles × and – in a CSV.
    { key: 'boxes', header: 'L x B x H (cm)', value: (s) => boxSizes(s).replace(/×/g, 'x').replace(/–/g, '-') },
    { key: 'actualWeight', header: 'Actual Wt. (kg)', type: 'number', total: true },
    { key: 'chargeableWeight', header: 'Chargeable Wt. (kg)', type: 'number', total: true },
    { key: 'senderName', header: 'Sender' },
    { key: 'senderContact', header: 'Sender Mobile' },
    { key: 'fromCity', header: 'Origin' },
    { key: 'pickupPincode', header: 'Origin Pincode' },
    { key: 'receiverName', header: 'Receiver' },
    { key: 'receiverContact', header: 'Receiver Mobile' },
    { key: 'receiverAddress', header: 'Full Address', value: fullAddress },
    { key: 'toCity', header: 'Destination', value: reportCity },
    { key: 'deliveryDistrict', header: 'District' },
    { key: 'deliveryState', header: 'Destination State' },
    { key: 'deliveryPincode', header: 'Dest. Pincode' },
    { key: 'deliveryBranchId', header: 'Delivery Branch', value: (s) => this.branchLabel(s.deliveryBranchId) },
    { key: 'status', header: 'Status', shipmentStatus: true },
    { key: 'deliveredAt', header: 'Delivered On', type: 'datetime' },
    { key: 'deliveredBy', header: 'Delivery Operator' },
    { key: 'currentLocationId', header: 'Current Branch', value: (s) => this.branchNow(s) },
    { key: 'id', header: 'Print', actions: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { sort: { key: 'bookingDate', direction: 'desc' } });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'inventory_2', label: 'Shipments', value: String(this.grid.shown().length) },
    { icon: 'widgets', label: 'Parcels', value: String(this.grid.sum('numberOfPackages')) },
    { icon: 'scale', label: 'Actual weight', value: kilos(this.grid.sum('actualWeight')) },
    { icon: 'scale', label: 'Chargeable weight', value: kilos(this.grid.sum('chargeableWeight')) }
  ]);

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

  load(): void {
    const f = this.filters();
    const search = this.searchText().trim();
    const query: PageQuery = {
      sort: 'bookingDate,desc',
      status: f.status as unknown as string | undefined,
      bookingBranchId: this.myBranchId ?? f.bookingBranchId, deliveryBranchId: f.deliveryBranchId,
      bookingDateFrom: this.dates.from() || undefined, bookingDateTo: this.dates.to() || undefined,
      paymentModeId: f.paymentModeId, returnPickup: f.returnPickup, businessCustomerId: f.businessCustomerId,
      ...(search ? { search } : {})
    };
    this.data.load(this.service.loadAll(query));
  }

  onFilter(f: ShipmentSearchRequest): void { this.filters.set(f); this.filterOpen.set(false); this.load(); }

  onSearch(e: Event): void {
    const text = (e.target as HTMLInputElement).value;
    // Enter in a search box may fire both events.
    if (text === this.searchText()) return;
    this.searchText.set(text);
    this.load();
  }

  reset(): void {
    this.filters.set({});
    this.searchText.set('');
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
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

  /** Every shipment the filters leave, not only the page on screen. */
  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('shipment-booking-report')} booking(s).`); }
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
