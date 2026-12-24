import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Subject, merge, of } from 'rxjs';
import { catchError, debounceTime, filter, map, switchMap } from 'rxjs/operators';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { IntlShipment, InternationalService } from './international.service';
import { printIntlReceipt } from './intl-print';

function istDay(offsetDays = 0): string {
  return new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * International Shipments (V248): the international bookings of a period, newest first. The search (IS028) runs as you
 * type (debounced) and looks at every date: shipment / AWB, tracking or forward number, consigner, consignee or the
 * destination country, partial and any case. Print the receipt again, or cancel a booking with a reason. A company admin sees every branch.
 */
@Component({
  selector: 'app-intl-shipments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink, UiButton],
  template: `
    <div class="is">
      <header class="is__head">
        <div><h1 class="text-h1">International Shipments</h1>
          <p class="text-caption">Export and import bookings. The courier's airway number is the Shipment No.</p></div>
        @if (canBook) { <a class="pill pill--dark" routerLink="/shipments/international/new"><mat-icon>add</mat-icon> New booking</a> }
      </header>

      <section class="card filters" aria-label="Filters">
        @if (companyWide) {
          <label class="f"><span class="f__l">Branch</span>
            <select class="in" [value]="branchId()" (change)="branchId.set(v($event)); load()">
              <option value="">All branches</option>
              @for (b of branchOptions(); track b.value) { <option [value]="b.value">{{ b.label }}</option> }
            </select></label>
        }
        <label class="f"><span class="f__l">From</span><input class="in" type="date" [value]="from()" (change)="from.set(v($event)); load()" /></label>
        <label class="f"><span class="f__l">To</span><input class="in" type="date" [value]="to()" (change)="to.set(v($event)); load()" /></label>
        <label class="f grow"><span class="f__l">Search</span>
          <input class="in" type="search" data-search [value]="q()" (input)="onSearch(v($event))" (keyup.enter)="load()"
            placeholder="Shipment No., AWB / forward no, consigner, consignee or country" aria-label="Search international shipments" /></label>
        <div class="acts">
          <app-button icon="search" (pressed)="load()">Search</app-button>
          <app-button icon="download" variant="stroked" [disabled]="!rows().length" (pressed)="exportCsv()">Export</app-button>
        </div>
      </section>

      @if (searched()) { <p class="muted hint" data-search-note>Showing matches for '{{ searched() }}' from every date; clear the search to see the period.</p> }
      <div class="sum" data-summary>
        <span><b>{{ live().length }}</b> booked</span><span><b>{{ boxes() }}</b> boxes</span>
        <span><b>{{ weight() }}</b> kg chargeable</span><span><b>{{ inr(value()) }}</b> grand total</span>
      </div>

      <section class="card">
        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (!rows().length) {
          @if (searched()) { <p class="muted" data-empty>No international shipments match '{{ searched() }}'.</p> }
          @else { <p class="muted" data-empty>No international bookings in this period.</p> }
        }
        @else {
          <div class="scroll"><table class="t">
            <thead><tr><th>Date</th><th>Shipment No.</th><th>Courier</th><th>Type</th><th>Consigner</th><th>Consignee</th><th>Country</th>
              <th class="n">Boxes</th><th class="n">Chg. wt</th><th class="n">Grand total</th><th>Bill / paid</th><th>Status</th><th></th></tr></thead>
            <tbody>@for (s of rows(); track s.id) {
              <tr [class.off]="s.status === 'CANCELLED'" [attr.data-awb]="s.awbNo">
                <td>{{ s.bookingDate }}</td><td class="mono"><a class="awb" [routerLink]="['/shipments', s.id]" target="_blank" rel="noopener" data-awb-link><b>{{ s.awbNo }}</b></a>@if (s.forwardNo) { <small>{{ s.forwardNo }}</small> }</td>
                <td>{{ s.courierName }}</td><td>{{ s.direction === 'EXPORT' ? 'Export' : 'Import' }}</td>
                <td>{{ s.consignerName }}</td><td>{{ s.consigneeName }}</td><td>{{ s.countryName }}</td>
                <td class="n">{{ s.totalBoxes }}</td><td class="n">{{ s.chargeableWeight }}</td><td class="n">{{ inr(s.grandTotal) }}</td>
                <td>{{ s.billType === 'CASH' ? 'Cash' : 'Credit' }} · {{ payLabel(s.payBy) }}</td>
                <td><span class="st" [class.st--off]="s.status === 'CANCELLED'" [attr.title]="s.cancelReason" data-status>{{ statusLabel(s) }}</span></td>
                <td class="r">
                  <button type="button" class="ico" (click)="print(s)" [attr.aria-label]="'Print ' + s.awbNo"><mat-icon>print</mat-icon></button>
                  @if (canBook && cancellable(s)) {
                    <a class="ico" [routerLink]="['/shipments/international', s.id, 'edit']" [attr.aria-label]="'Edit ' + s.awbNo" title="Edit" data-edit><mat-icon>edit</mat-icon></a>
                    <button type="button" class="ico" (click)="cancel(s)" [attr.aria-label]="'Cancel ' + s.awbNo" data-cancel><mat-icon>block</mat-icon></button>
                  }
                </td></tr>
            }</tbody></table></div>
        }
      </section>
    </div>
  `,
  styles: [`
    .awb { color: inherit; text-decoration: none; } .awb:hover { text-decoration: underline; }
    .is { display:flex; flex-direction:column; gap:16px; }
    .is__head { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; } .is__head h1 { margin:0; }
    .card { background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-card); padding:18px; box-shadow:var(--shadow-clay-sm); }
    .filters { display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap; }
    .f { display:flex; flex-direction:column; gap:6px; } .grow { flex:1 1 220px; } .f__l { font:500 14px var(--font-sans); color:var(--content-muted); }
    .in { height:42px; padding:0 10px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 15px var(--font-sans); }
    .acts { display:flex; gap:8px; }
    .sum { display:flex; gap:18px; flex-wrap:wrap; font:500 15px var(--font-sans); color:var(--content-muted); } .sum b { color:var(--content-fg); }
    .pill { display:inline-flex; align-items:center; gap:4px; border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg);
      border-radius:999px; padding:8px 16px; font:600 14px var(--font-sans); cursor:pointer; text-decoration:none; }
    .pill--dark { background:var(--content-fg); color:var(--surface); border-color:var(--content-fg); }
    .ico { border:0; background:none; cursor:pointer; color:var(--content-muted); padding:2px; vertical-align:middle; }
    .ico mat-icon { font-size:20px; width:20px; height:20px; }
    .scroll { overflow-x:auto; } .t { width:100%; border-collapse:collapse; }
    .t th, .t td { text-align:left; padding:9px 6px; border-bottom:1px solid var(--surface-border); font:400 14px var(--font-sans); white-space:nowrap; }
    .t th { color:var(--content-muted); font-weight:600; font-size:12px; text-transform:uppercase; letter-spacing:.04em; }
    .t small { display:block; color:var(--content-muted); } .mono { font-family:var(--font-mono, monospace); }
    .n { text-align:right; } .r { text-align:right; }
    .off td { color:var(--content-muted); } .st { padding:2px 10px; border-radius:999px; background:var(--success-bg); color:var(--success); font:600 13px var(--font-sans); }
    .hint { font:400 13px var(--font-sans); }
    .st--off { background:var(--danger-bg, #fde8e8); color:var(--danger); } .muted { color:var(--content-muted); margin:0; }
    @media (max-width:560px) { .filters .f, .acts { flex:1 1 100%; } .acts app-button { flex:1; } }
  `]
})
export class IntlShipments {
  private readonly service = inject(InternationalService);
  private readonly masters = inject(MasterDataService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(DialogService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  /** A load now (filters, Enter, Search, after a cancel). */
  private readonly reload$ = new Subject<void>();
  /** The search box as typed: loads 300 ms after typing stops. */
  private readonly typed$ = new Subject<string>();

  protected readonly companyWide = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER]);
  protected readonly canBook = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.BOOKING_OPERATOR]);
  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly branchId = signal('');
  protected readonly from = signal(istDay(-30));
  protected readonly to = signal(istDay());
  protected readonly q = signal('');
  protected readonly rows = signal<IntlShipment[]>([]);
  protected readonly loading = signal(false);
  /** The term the rows on screen were found with ('' = the whole period). */
  protected readonly searched = signal('');

  protected readonly live = computed(() => this.rows().filter((s) => s.status !== 'CANCELLED'));
  protected readonly boxes = computed(() => this.live().reduce((a, s) => a + s.totalBoxes, 0));
  protected readonly weight = computed(() => Math.round(this.live().reduce((a, s) => a + Number(s.chargeableWeight), 0) * 1000) / 1000);
  protected readonly value = computed(() => this.live().reduce((a, s) => a + Number(s.grandTotal), 0));

  constructor() {
    inject(BreadcrumbService).set([{ label: 'OCCPL Operation' }, { label: 'International Shipments' }]);
    if (this.companyWide) this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    // switchMap: only the latest request's rows land, so a slow older answer never shows rows for another term.
    merge(this.reload$, this.typed$.pipe(debounceTime(300), map((t) => t.trim()), filter((t) => t !== this.searched())))
      .pipe(
        switchMap(() => {
          const term = this.q().trim();
          this.loading.set(true);
          return this.service.list({ branchId: this.branchId() || null, from: this.from() || null, to: this.to() || null, q: term || null })
            .pipe(map((rows) => ({ rows, term, error: null as HttpErrorResponse | null })),
              catchError((error: HttpErrorResponse) => of({ rows: [] as IntlShipment[], term, error })));
        }),
        takeUntilDestroyed(this.destroyRef))
      .subscribe(({ rows, term, error }) => {
        this.loading.set(false);
        if (error) { this.notify.error(error.error?.message ?? 'Could not load the bookings.'); return; }
        this.rows.set(rows);
        this.searched.set(term);
      });
    this.load();
  }

  protected onSearch(value: string): void {
    this.q.set(value);
    this.typed$.next(value);
  }

  protected v(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected inr(n: number): string {
    return '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  protected payLabel(p: string): string {
    return ({ CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK_TRANSFER: 'Bank', CREDIT: 'Credit' } as Record<string, string>)[p] ?? p;
  }

  load(): void {
    this.reload$.next();
  }

  protected print(s: IntlShipment): void {
    this.service.get(s.id).subscribe({
      next: (full) => printIntlReceipt(full, this.auth.companyName()),
      error: () => this.notify.error('Could not open the booking.')
    });
  }

  /** The shipment's own status in words (Booked, Manifest created, In transit…); Cancelled for a cancelled booking. */
  protected statusLabel(s: IntlShipment): string {
    const st = s.status === 'CANCELLED' ? 'CANCELLED' : (s.shipmentStatus ?? s.status);
    return st.charAt(0) + st.slice(1).toLowerCase().replace(/_/g, ' ');
  }

  /** Only a booking still waiting at its branch can be edited or cancelled: once out-scanned it has left. */
  protected cancellable(s: IntlShipment): boolean {
    return s.status !== 'CANCELLED' && (s.shipmentStatus ?? 'BOOKED') === 'BOOKED';
  }

  protected cancel(s: IntlShipment): void {
    this.dialog.prompt({
      title: `Cancel ${s.awbNo}?`, message: s.billType === 'CASH' && s.payBy === 'CASH'
        ? 'Its cash leaves the booking user’s petty cash.' : 'The booking stays in the list as cancelled.',
      label: 'Reason', confirmLabel: 'Cancel booking', danger: true, maxLength: 255
    }).subscribe((reason) => {
      if (!reason?.trim()) return;
      this.service.cancel(s.id, reason.trim()).subscribe({
        next: () => { this.notify.success(`${s.awbNo} cancelled.`); this.load(); },
        error: (err: HttpErrorResponse) => this.notify.error(err.error?.message ?? 'Could not cancel the booking.')
      });
    });
  }

  protected exportCsv(): void {
    const header = ['Date', 'Shipment No.', 'Forward no', 'Courier', 'Forwarder', 'Type', 'Consigner', 'Consigner contact', 'Consignee', 'Country',
      'Boxes', 'Actual kg', 'Chargeable kg', 'Total', 'Fuel %', 'Fuel', 'Sub total', 'CGST', 'SGST', 'IGST', 'Grand total', 'Bill', 'Paid by', 'Ref no', 'Status'];
    const lines = this.rows().map((s) => [s.bookingDate, s.awbNo, s.forwardNo ?? '', s.courierName, s.forwarder ?? '', s.direction,
      s.consignerName, s.consignerContact, s.consigneeName, s.countryName, s.totalBoxes, s.actualWeight, s.chargeableWeight, s.total,
      s.fuelPercent, s.fuelAmount, s.subTotal, s.cgst, s.sgst, s.igst, s.grandTotal, s.billType, s.payBy, s.refNo ?? '', this.statusLabel(s)]);
    downloadCsv(`international-shipments-${this.from()}-to-${this.to()}.csv`, header, lines);
  }
}
