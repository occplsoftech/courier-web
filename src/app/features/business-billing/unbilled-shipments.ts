import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, concatMap, from, map, of, toArray } from 'rxjs';
import { AppRole } from '@core/models/role.model';
import { PermissionService } from '@core/auth/permission.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UnbilledShipment } from '@core/models/customer-invoice.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { TableColumn, UiTable } from '@shared/components/ui-table/ui-table';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { BusinessBillingService } from './business-billing.service';

/** What one customer's ticked shipments are billed with. */
export interface BillGroup { customerId: string; customerName: string; from: string; to: string; shipmentIds: string[]; }
interface BillResult { group: BillGroup; invoiceId?: string; invoiceNumber?: string; error?: string; }

/** One proforma per customer, for the days from their first to their last ticked booking. */
export function billGroups(rows: UnbilledShipment[]): BillGroup[] {
  const groups = new Map<string, BillGroup>();
  for (const r of rows) {
    const g = groups.get(r.customerId);
    if (!g) {
      groups.set(r.customerId, { customerId: r.customerId, customerName: r.customerName || r.customerCode || 'Customer',
        from: r.bookingDate, to: r.bookingDate, shipmentIds: [r.shipmentId] });
      continue;
    }
    if (r.bookingDate < g.from) g.from = r.bookingDate;
    if (r.bookingDate > g.to) g.to = r.bookingDate;
    g.shipmentIds.push(r.shipmentId);
  }
  return [...groups.values()];
}

/**
 * Unbilled shipments report: every business customer's booking that is not on an invoice yet. Tick shipments (or every one
 * shown) and Generate proforma bills exactly those, one proforma per customer. A booking without a rate is listed but
 * cannot be ticked: it has no amount to bill.
 */
@Component({
  selector: 'app-unbilled-shipments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, DatePipe, DecimalPipe, UiAutocomplete, UiButton, UiInput, UiSearch, UiSelect, UiTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Unbilled Shipments</h1>
          <p class="text-caption">Shipments of business customers that are not on an invoice yet — {{ rows().length }} shown.</p></div>
        <div class="page__actions">
          <app-search placeholder="Shipment no., consignee, city…" (changed)="search.set($event)" />
          <app-button variant="stroked" icon="download" [disabled]="!rows().length" (pressed)="export()">Export</app-button>
        </div>
      </header>

      <div class="filters">
        <app-autocomplete [control]="customer" label="Customer" [options]="customerOpts()" placeholder="All customers — type a name or code" />
        <app-input [control]="fromDate" label="Booked from" type="date" />
        <app-input [control]="toDate" label="Booked to" type="date" />
        <app-select [control]="show" label="Show" [options]="showOpts" />
      </div>
      @if (rangeError()) { <p class="err" role="alert">Booked from is after Booked to.</p> }

      <div class="sum" data-totals>
        <span><b>{{ rows().length }}</b> shipment(s)</span>
        <span><b>{{ total().quantity }}</b> package(s)</span>
        <span><b>{{ total().weight | number: '1.0-3' }}</b> kg</span>
        <span><b>₹{{ total().amount | number: '1.2-2' }}</b> to bill</span>
        @if (pending()) { <span class="warn" data-pending><b>{{ pending() }}</b> without a rate: add the rate and recalculate before billing</span> }
      </div>

      @if (canCreate()) {
        <div class="bar">
          <app-button variant="stroked" [disabled]="!billable().length" (pressed)="toggleAll()">{{ allChosen() ? 'Clear selection' : 'Select all ' + billable().length }}</app-button>
          <span data-chosen>{{ chosen().length }} selected · ₹{{ chosenAmount() | number: '1.2-2' }}</span>
          <app-button icon="receipt_long" [loading]="generating()" [disabled]="!chosen().length" (pressed)="generate()">Generate proforma</app-button>
        </div>
      }

      @if (results().length) {
        <ul class="done" data-results>
          @for (r of results(); track r.group.customerId) {
            <li [class.bad]="r.error">{{ r.group.customerName }}:
              @if (r.invoiceId) { <a [routerLink]="['/business-customer/billing', r.invoiceId]">{{ r.invoiceNumber }}</a> ({{ r.group.shipmentIds.length }} shipment(s)) }
              @else { {{ r.error }} }</li>
          }
        </ul>
      }

      <app-table [pageSize]="50" idKey="shipmentId" [columns]="columns" [rows]="rows()" [loading]="loading()"
                 [selectable]="canCreate()" [selectedIds]="chosenIds()" [canSelect]="canBill" (selectRows)="onSelect($event)"
                 emptyTitle="Nothing left to bill" emptyHint="Every shipment for these filters is on an invoice.">
        <ng-template #row let-r>
          <td>{{ r.bookingDate | date: 'dd-MM-yyyy' }}</td>
          <td><a [routerLink]="['/shipments', r.shipmentId]">{{ r.shipmentNumber }}</a></td>
          <td>{{ r.customerName || '—' }}<div class="sub">{{ r.customerCode }}</div></td>
          <td>{{ r.consignee || '—' }}</td>
          <td>{{ r.destinationCity || '—' }}<div class="sub">{{ r.destinationPincode }}</div></td>
          <td>{{ r.mode || '—' }}</td>
          <td>{{ r.paymentMode || '—' }}</td>
          <td class="n">{{ r.quantity }}</td>
          <td class="n">{{ r.weight | number: '1.0-3' }}</td>
          @if (r.ratePending) { <td class="n warn" colspan="4">Rate pending</td> }
          @else {
            <td class="n">{{ r.taxable | number: '1.2-2' }}</td>
            <td class="n">{{ r.gst | number: '1.2-2' }}</td>
            <td class="n">{{ r.expense | number: '1.2-2' }}</td>
            <td class="n"><strong>{{ r.amount | number: '1.2-2' }}</strong></td>
          }
        </ng-template>
      </app-table>
    </div>
  `,
  styles: [`
    .filters { display:grid; grid-template-columns:2fr repeat(3,minmax(0,1fr)); gap:16px; margin:0 0 12px; align-items:end; }
    .sum, .bar { display:flex; flex-wrap:wrap; gap:10px 22px; align-items:center; margin:0 0 14px; font:400 16px var(--font-sans); }
    .warn { color:#9a5b00; } .err { color:var(--danger); font:500 16px var(--font-sans); margin:0 0 12px; }
    .sub { color:var(--content-muted); font-size:14px; } td.n { text-align:right; }
    td a, .done a { color:var(--brand-700); font-weight:600; }
    .done { margin:0 0 14px; padding:12px 16px 12px 32px; border-radius:10px; background:var(--surface-muted); font:400 16px var(--font-sans); }
    .done .bad { color:var(--danger); }
    @media (max-width:860px){ .filters { grid-template-columns:1fr; } }
  `]
})
export class UnbilledShipments implements OnInit {
  private readonly billing = inject(BusinessBillingService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(DialogService);
  private readonly perms = inject(PermissionService);
  private readonly router = inject(Router);

  protected readonly columns: TableColumn<UnbilledShipment>[] = [
    { key: 'bookingDate', header: 'Booked' }, { key: 'shipmentNumber', header: 'Shipment no.' }, { key: 'customerName', header: 'Customer' },
    { key: 'consignee', header: 'Consignee' }, { key: 'destinationCity', header: 'To' }, { key: 'mode', header: 'Mode' },
    { key: 'paymentMode', header: 'Payment' }, { key: 'quantity', header: 'Pkgs', align: 'right' }, { key: 'weight', header: 'Weight', align: 'right' },
    { key: 'taxable', header: 'Taxable', align: 'right' }, { key: 'gst', header: 'GST', align: 'right' },
    { key: 'expense', header: 'Other ch.', align: 'right' }, { key: 'amount', header: 'Amount', align: 'right' }
  ];
  protected readonly showOpts: SelectOption[] = [
    { value: 'ALL', label: 'All unbilled' }, { value: 'READY', label: 'Ready to bill' }, { value: 'PENDING', label: 'Rate pending' }
  ];

  protected readonly customer = new FormControl<string>('', { nonNullable: true });
  protected readonly fromDate = new FormControl<string>('', { nonNullable: true });
  protected readonly toDate = new FormControl<string>('', { nonNullable: true });
  protected readonly show = new FormControl<string>('ALL', { nonNullable: true });
  private readonly customerValue = toSignal(this.customer.valueChanges, { initialValue: '' });
  private readonly showValue = toSignal(this.show.valueChanges, { initialValue: 'ALL' });
  protected readonly search = signal('');

  private readonly all = signal<UnbilledShipment[]>([]);
  protected readonly loading = signal(true);
  protected readonly generating = signal(false);
  protected readonly rangeError = signal(false);
  protected readonly results = signal<BillResult[]>([]);
  private readonly ticked = signal<ReadonlySet<string>>(new Set());
  private request = 0;

  protected readonly canCreate = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_CREATE'] }));
  /** Only customers that have something unbilled in the period. */
  protected readonly customerOpts = computed<SelectOption[]>(() => {
    const seen = new Map<string, string>();
    for (const r of this.all()) if (!seen.has(r.customerId)) seen.set(r.customerId, `${r.customerName || '—'} (${r.customerCode || '—'})`);
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  });
  protected readonly rows = computed(() => {
    const id = this.customerValue();
    // The box holds typed text until a customer is chosen: only a real id filters.
    const byCustomer = this.customerOpts().some((o) => o.value === id);
    const text = this.search().trim().toLowerCase();
    const show = this.showValue();
    return this.all().filter((r) => (!byCustomer || r.customerId === id)
      && (show === 'ALL' || r.ratePending === (show === 'PENDING'))
      && (!text || [r.shipmentNumber, r.consignee, r.destinationCity, r.destinationPincode, r.customerName, r.customerCode]
        .some((v) => v?.toLowerCase().includes(text))));
  });
  protected readonly billable = computed(() => this.rows().filter((r) => !r.ratePending));
  protected readonly pending = computed(() => this.rows().length - this.billable().length);
  protected readonly total = computed(() => ({
    quantity: sum(this.rows(), 'quantity', 1), weight: sum(this.rows(), 'weight', 1000), amount: sum(this.billable(), 'amount', 100)
  }));
  /** Ticked and still shown: a shipment hidden by a filter is never billed unseen. */
  protected readonly chosen = computed(() => this.billable().filter((r) => this.ticked().has(r.shipmentId)));
  protected readonly chosenIds = computed<ReadonlySet<unknown>>(() => new Set(this.chosen().map((r) => r.shipmentId)));
  protected readonly chosenAmount = computed(() => sum(this.chosen(), 'amount', 100));
  protected readonly allChosen = computed(() => this.billable().length > 0 && this.chosen().length === this.billable().length);
  protected readonly canBill = (r: UnbilledShipment): boolean => !r.ratePending;

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Unbilled Shipments' }]);
    [this.fromDate, this.toDate].forEach((c) => c.valueChanges.subscribe(() => { this.results.set([]); this.load(); }));
    this.load();
  }

  protected load(): void {
    const start = this.fromDate.value, end = this.toDate.value;
    const request = ++this.request; // a slower earlier answer must not replace a later one
    this.rangeError.set(!!start && !!end && start > end);
    if (this.rangeError()) { this.set([]); return; }
    this.loading.set(true);
    this.billing.unbilledShipments(start || undefined, end || undefined).subscribe({
      next: (list) => { if (request === this.request) this.set(list ?? []); },
      error: (e) => {
        if (request !== this.request) return;
        this.set([]);
        this.notify.error(e?.error?.message ?? 'Could not load the unbilled shipments.');
      }
    });
  }

  private set(list: UnbilledShipment[]): void {
    this.all.set(list);
    this.ticked.set(new Set());
    this.loading.set(false);
  }

  protected onSelect(e: { rows: UnbilledShipment[]; selected: boolean }): void {
    this.tick(e.rows.filter(this.canBill), e.selected);
  }
  /** Every shipment shown, on all pages. */
  protected toggleAll(): void { this.tick(this.billable(), !this.allChosen()); }

  private tick(rows: UnbilledShipment[], on: boolean): void {
    const next = new Set(this.ticked());
    rows.forEach((r) => on ? next.add(r.shipmentId) : next.delete(r.shipmentId));
    this.ticked.set(next);
  }

  protected generate(): void {
    const groups = billGroups(this.chosen());
    if (!groups.length || this.generating()) return;
    const count = this.chosen().length;
    this.dialog.confirm({
      title: groups.length === 1 ? 'Generate the proforma?' : `Generate ${groups.length} proformas?`,
      message: groups.length === 1 ? `${count} shipment(s) of ${groups[0].customerName} go on one proforma.`
        : `${count} shipments of ${groups.length} customers: one proforma for each customer.`,
      confirmLabel: 'Generate'
    }).subscribe((ok) => { if (ok) this.bill(groups); });
  }

  /** One after another: each takes the next proforma number. One failing does not stop the others. */
  private bill(groups: BillGroup[]): void {
    this.generating.set(true);
    this.results.set([]);
    from(groups).pipe(
      concatMap((group) => this.billing.generateFor(group.customerId, group.from, group.to, group.shipmentIds).pipe(
        map((i): BillResult => ({ group, invoiceId: i.id, invoiceNumber: i.invoiceNumber })),
        catchError((e) => of<BillResult>({ group, error: e?.error?.message ?? 'Could not generate the proforma.' })))),
      toArray()
    ).subscribe((results) => {
      this.generating.set(false);
      const made = results.filter((r) => r.invoiceId);
      if (made.length) this.notify.success(made.length === 1 ? `Proforma ${made[0].invoiceNumber} generated. Check it, then Create invoice.`
        : `${made.length} proformas generated.`);
      if (made.length === 1 && results.length === 1) { this.router.navigate(['/business-customer/billing', made[0].invoiceId]); return; }
      if (!made.length) this.notify.error(results[0].error!);
      this.results.set(results);
      this.load();
    });
  }

  protected export(): void {
    downloadCsv(`unbilled-shipments-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Sr', 'Booking Date', 'Shipment No', 'Customer A/C', 'Customer', 'Consignee', 'City', 'Pincode', 'Mode', 'Payment',
        'Packages', 'Weight (kg)', 'Taxable', 'GST', 'Other Charges', 'Amount', 'Status'],
      this.rows().map((r, n) => [n + 1, r.bookingDate, r.shipmentNumber, r.customerCode, r.customerName, r.consignee, r.destinationCity,
        r.destinationPincode, r.mode, r.paymentMode, r.quantity, r.weight,
        ...(r.ratePending ? ['', '', '', '', 'Rate pending'] : [r.taxable, r.gst, r.expense, r.amount, 'Unbilled'])]),
      [10, 11, 12, 13, 14, 15]);
  }
}

/** Adds a column and rounds it to 1/`unit`. */
function sum(rows: UnbilledShipment[], key: 'quantity' | 'weight' | 'amount', unit: number): number {
  return Math.round(rows.reduce((s, r) => s + (Number(r[key]) || 0), 0) * unit) / unit;
}
