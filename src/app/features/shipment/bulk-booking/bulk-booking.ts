import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { FormControl } from '@angular/forms';
import { AuthService } from '@core/auth/auth.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { BulkBooked, BulkBookingService, BulkPreview, BulkRow } from './bulk-booking.service';

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Bulk Shipment Booking (OCCPL Operation): download the template, fill one row per shipment, upload it and see every row
 * checked and priced exactly as a single booking would be (a row with a Customer Code is a credit booking billed to that
 * customer, one without is a cash booking). Fix a row on screen if needed, tick what to book, confirm. Nothing is booked
 * before the confirm; each row then books on its own.
 */
@Component({
  selector: 'app-bulk-booking',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiCard, UiAutocomplete, DecimalPipe, RouterLink],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Bulk Shipment Booking</h1>
          <p class="text-caption">Book many shipments from one Excel sheet: credit customers and cash, checked and priced before anything is booked.</p></div>
        <div class="page__actions"><app-button icon="download" variant="stroked" (pressed)="downloadTemplate()">Download template</app-button></div>
      </header>

      @if (!results()) {
        <app-card title="1 · Customer, branch and file" subtitle="Pick the business customer, then upload their sheet: one row per shipment, up to 200. Use the template as it is.">
          <div class="cust">
            <app-autocomplete [control]="customerCtl" label="Business customer" [options]="customerOpts()"
                              placeholder="Type a name or code — leave empty for cash" />
            <p class="cust__hint">{{ customerId() ? 'Every row is booked as Credit (To Be Billed) for ' + customerLabel() + ', at their rates.'
              : 'No customer picked: rows are cash bookings (or use the Customer Code column for a mixed sheet).' }}</p>
          </div>
          <div class="file">
            @if (ownBranch()) {
              <span class="branch">Booking branch: <b>{{ ownBranchLabel() }}</b></span>
            } @else {
              <label class="branch">Booking branch
                <select data-branch [value]="branchId()" (change)="setBranch($any($event.target).value)">
                  <option value="">— choose —</option>
                  @for (b of branches(); track b.id) { <option [value]="b.id">{{ b.label }}</option> }
                </select>
              </label>
            }
            <input #f type="file" accept=".xlsx" hidden (change)="choose(f.files); f.value = ''" />
            <app-button icon="upload" [loading]="checking()" [disabled]="!branchId() || busy()" (pressed)="f.click()">{{ preview() ? 'Choose another file' : 'Choose file' }}</app-button>
            @if (fileName(); as n) { <span class="fname">{{ n }}</span> }
          </div>
          <ul class="rules">
            <li>With a <b>business customer</b> picked, every row is billed to them; the sender may be left empty (the customer's name, mobile, address and pincode are used).</li>
            <li><b>Shipment No</b>: optional. Filled = that number is used; empty = the next number is given.</li>
            <li><b>Booking Date</b> (DD-MM-YYYY), <b>Forwarding Number</b> and <b>Branch</b>: optional. Empty date = today; empty branch = the booking branch above.</li>
            <li>Freight, ODA, FOV and fuel are worked out as on a single booking. Charge columns: <b>Y</b> = as set in the Charges Master, a number = that amount. COD rows get the COD charge automatically.</li>
          </ul>
        </app-card>
      }

      @if (preview(); as p) {
        @if (!results()) {
          <app-card title="2 · Check" [subtitle]="p.rows.length + ' row(s) in the sheet'">
            <div class="stats">
              <span class="stat"><b>{{ p.okCount }}</b> ready</span>
              <span class="stat" [class.stat--err]="p.errorCount > 0"><b>{{ p.errorCount }}</b> with errors</span>
              <span class="stat">Selected <b>{{ picked().size }}</b> · total <b>₹{{ selectedTotal() | number: '1.2-2' }}</b></span>
            </div>
            <div class="scroll">
              <table>
                <thead><tr>
                  <th><input type="checkbox" aria-label="Select all ready rows" [checked]="allPicked()" (change)="toggleAll()" /></th>
                  <th>Row</th><th>Customer</th><th>Booking Date</th><th>Branch</th><th>Shipment No</th><th>Forwarding No</th><th>Receiver</th><th>Pincode</th><th class="num">Weight</th><th>Service</th><th>Payment</th><th class="num">Total</th><th></th>
                </tr></thead>
                <tbody>
                  @for (r of p.rows; track r.row) {
                    <tr [class.err]="!r.ok">
                      <td>@if (r.ok) { <input type="checkbox" [checked]="picked().has(r.row)" (change)="toggle(r.row)" [attr.aria-label]="'Book row ' + r.row" /> }</td>
                      <td>{{ r.row }}</td>
                      <td class="wrap">{{ r.credit ? (r.customerName || r.fields['Customer Code']) : 'Cash' }}</td>
                      <td>{{ r.fields['Booking Date'] || 'Today' }}</td>
                      <td class="wrap">{{ r.fields['Branch'] || branchLabel() }}</td>
                      <td>{{ r.awb || 'Auto' }}</td>
                      <td>{{ r.fields['Forwarding Number'] || '—' }}</td>
                      <td class="wrap">{{ r.receiverName || '—' }}</td>
                      <td>{{ r.deliveryPincode || '—' }}</td>
                      <td class="num">{{ r.weightKg ?? '—' }}</td>
                      @if (r.ok) {
                        <td>{{ r.serviceType }}</td><td>{{ r.paymentMode }}</td>
                        <td class="num">₹{{ r.total | number: '1.2-2' }}</td>
                      } @else {
                        <td colspan="3" class="msg">{{ r.error }}</td>
                      }
                      <td><button type="button" class="link" (click)="edit(r)">{{ editing() === r.row ? 'Close' : 'Edit' }}</button></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (editing() !== null) {
              <section class="editor" aria-label="Edit row">
                <h2 class="editor__title">Edit row {{ editing() }}</h2>
                <div class="grid">
                  @for (k of p.headings; track k) {
                    <label><span>{{ k }}</span><input type="text" [value]="draft()[k] ?? ''" (input)="setDraft(k, $any($event.target).value)" /></label>
                  }
                </div>
                <div class="actions">
                  <app-button [loading]="checking()" (pressed)="recheck()">Save and check again</app-button>
                  <app-button variant="stroked" (pressed)="editing.set(null)">Cancel</app-button>
                </div>
              </section>
            }
            @if (p.errorCount > 0) { <p class="warn">Rows with errors are not booked. Click Edit to fix a row here, or fix the sheet and upload it again.</p> }
            <div class="actions">
              <app-button icon="done_all" [loading]="booking()" [disabled]="busy() || picked().size === 0" (pressed)="book()">
                Book {{ picked().size }} shipment{{ picked().size === 1 ? '' : 's' }}</app-button>
            </div>
          </app-card>
        }
      }

      @if (results(); as rs) {
        <app-card title="Booked">
          <p class="okmsg"><b>{{ bookedCount() }}</b> booked · <span [class.bad]="rs.length - bookedCount() > 0"><b>{{ rs.length - bookedCount() }}</b> not booked</span></p>
          <div class="scroll">
            <table class="small">
              <thead><tr><th>Row</th><th>Result</th><th>Shipment No</th><th class="num">Total</th></tr></thead>
              <tbody>
                @for (r of rs; track r.row) {
                  <tr [class.err]="!r.booked">
                    <td>{{ r.row }}</td>
                    <td class="wrap" [class.msg]="!r.booked">{{ r.booked ? 'Booked' : r.message }}</td>
                    <td>@if (r.shipmentId) { <a [routerLink]="['/shipments', r.shipmentId]">{{ r.shipmentNumber }}</a> } @else { — }</td>
                    <td class="num">{{ r.total != null ? '₹' + (r.total | number: '1.2-2') : '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="actions">
            <app-button icon="download" variant="stroked" (pressed)="downloadResults()">Download results</app-button>
            <app-button variant="stroked" (pressed)="reset()">Book another sheet</app-button>
          </div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .cust { max-width:520px; margin-bottom:16px; }
    .cust__hint { margin:6px 0 0; font:400 15px var(--font-sans); color:var(--content-muted); }
    .file { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .branch { display:flex; align-items:center; gap:10px; font:400 16px var(--font-sans); }
    .fname { font:500 16px var(--font-sans); color:var(--content-muted); overflow-wrap:anywhere; }
    select { min-width:240px; max-width:100%; padding:8px 10px; border:1px solid var(--surface-border); border-radius:8px; font:400 15px var(--font-sans); background:var(--surface, #fff); color:inherit; }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .stats { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .stat { border:1px solid var(--surface-border); border-radius:999px; padding:6px 14px; font:400 15px var(--font-sans); }
    .stat--err b, .bad b { color:var(--danger, #b3123a); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:1320px; border-collapse:collapse; font:400 15px var(--font-sans); }
    table.small { min-width:620px; }
    th, td { padding:9px 12px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; }
    tbody tr:last-child td { border-bottom:0; }
    .num { text-align:right; }
    td.wrap { white-space:normal; min-width:140px; overflow-wrap:anywhere; }
    td.msg { white-space:normal; color:var(--danger, #b3123a); overflow-wrap:anywhere; }
    tr.err td { background:var(--danger-bg, #fdecee); }
    .link { background:none; border:0; color:var(--primary, #1b5fd1); font:600 14px var(--font-sans); cursor:pointer; padding:0; }
    .editor { margin-top:16px; padding:16px; border:1px solid var(--surface-border); border-radius:10px; background:var(--surface-muted); }
    .editor__title { margin:0 0 12px; font:700 16px var(--font-sans); }
    .grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(200px, 1fr)); gap:12px 16px; }
    .grid label { display:flex; flex-direction:column; gap:4px; font:500 13px var(--font-sans); color:var(--content-muted); min-width:0; }
    .grid input { width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid var(--surface-border); border-radius:8px; background:var(--surface, #fff); color:inherit; font:400 15px var(--font-sans); }
    .warn { margin:14px 0 0; padding:10px 14px; border-radius:10px; background:#fff4e0; color:#8a5300; font:500 15px var(--font-sans); }
    .okmsg { margin:0 0 14px; font:500 17px var(--font-sans); }
    .actions { display:flex; gap:12px; margin-top:16px; flex-wrap:wrap; }
  `]
})
export class BulkBooking implements OnInit {
  private readonly service = inject(BulkBookingService);
  private readonly masters = inject(MasterDataService);
  private readonly auth = inject(AuthService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly customers = inject(BusinessCustomerService);

  /** The business customer the whole sheet is booked for; none = cash (or each row's Customer Code). */
  protected readonly customerCtl = new FormControl<string>('', { nonNullable: true });
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly customerId = signal<string | null>(null);
  protected readonly customerLabel = computed(() => this.customerOpts().find((o) => o.value === this.customerId())?.label ?? '');

  /** A branch user books from their own branch; a company admin (no branch) picks one. */
  protected readonly ownBranch = computed(() => this.auth.user()?.branchId ?? null);
  protected readonly branches = signal<{ id: string; label: string }[]>([]);
  protected readonly branchId = signal<string>(this.auth.user()?.branchId ?? '');
  protected readonly ownBranchLabel = computed(() => this.branches().find((b) => b.id === this.ownBranch())?.label ?? 'Your branch');

  /** The branch a row without its own Branch is booked from. */
  protected readonly branchLabel = computed(() => this.branches().find((b) => b.id === this.branchId())?.label ?? '—');

  protected readonly fileName = signal('');
  protected readonly preview = signal<BulkPreview | null>(null);
  protected readonly picked = signal<Set<number>>(new Set());
  protected readonly results = signal<BulkBooked[] | null>(null);
  protected readonly checking = signal(false);
  protected readonly booking = signal(false);
  protected readonly busy = computed(() => this.checking() || this.booking());
  protected readonly editing = signal<number | null>(null);
  protected readonly draft = signal<Record<string, string | null>>({});

  protected readonly readyRows = computed(() => (this.preview()?.rows ?? []).filter((r) => r.ok));
  protected readonly allPicked = computed(() => this.readyRows().length > 0 && this.readyRows().every((r) => this.picked().has(r.row)));
  protected readonly selectedTotal = computed(() =>
    this.readyRows().filter((r) => this.picked().has(r.row)).reduce((s, r) => s + (Number(r.total) || 0), 0));
  protected readonly bookedCount = computed(() => (this.results() ?? []).filter((r) => r.booked).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'OCCPL Operation' }, { label: 'Bulk Shipment Booking' }]);
    this.customers.businessCustomers().subscribe({
      next: (p) => this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))),
      error: () => this.notify.error('Could not load the business customers.')
    });
    this.customerCtl.valueChanges.subscribe((v) => this.setCustomer(v && this.customerOpts().some((o) => o.value === v) ? v : null));
    this.masters.branchDirectory().subscribe((list) => this.branches.set(list
      .filter((b) => b.branchType !== 'PICKUP_DELIVERY_PARTNER')
      .map((b) => ({ id: b.id, label: `${b.branchName} (${b.branchCode})` }))
      .sort((a, b) => a.label.localeCompare(b.label))));
  }

  /** A sheet checked for another customer must be checked again. */
  protected setCustomer(id: string | null): void {
    if (id === this.customerId()) return;
    this.customerId.set(id);
    this.clearCheck();
  }

  private clearCheck(): void {
    this.preview.set(null);
    this.picked.set(new Set());
    this.editing.set(null);
    this.fileName.set('');
  }

  protected setBranch(id: string): void {
    if (id === this.branchId()) return;
    this.branchId.set(id);
    // Prices and rules depend on the booking branch: a sheet checked for another branch must be checked again.
    this.preview.set(null);
    this.picked.set(new Set());
    this.editing.set(null);
    this.fileName.set('');
  }

  protected downloadTemplate(): void {
    this.service.template().subscribe({
      next: (b) => {
        const url = URL.createObjectURL(b);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'bulk-booking-template.xlsx';
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.notify.error('The template could not be downloaded.')
    });
  }

  protected choose(files: FileList | null): void {
    const file = files?.[0];
    if (!file || !this.branchId()) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) { this.notify.error('Choose an Excel (.xlsx) file.'); return; }
    if (file.size > MAX_BYTES) { this.notify.error('The file is larger than 5 MB.'); return; }
    this.fileName.set(file.name);
    this.checking.set(true);
    this.preview.set(null);
    this.editing.set(null);
    this.service.preview(file, this.branchId(), this.customerId()).subscribe({
      next: (p) => {
        this.preview.set(p);
        this.picked.set(new Set(p.rows.filter((r) => r.ok).map((r) => r.row)));
        this.checking.set(false);
      },
      error: (e: HttpErrorResponse) => { this.checking.set(false); this.notify.error(e.error?.message ?? 'The file could not be checked.'); }
    });
  }

  protected toggle(row: number): void {
    const next = new Set(this.picked());
    if (!next.delete(row)) next.add(row);
    this.picked.set(next);
  }

  protected toggleAll(): void {
    this.picked.set(this.allPicked() ? new Set() : new Set(this.readyRows().map((r) => r.row)));
  }

  protected edit(r: BulkRow): void {
    if (this.editing() === r.row) { this.editing.set(null); return; }
    this.draft.set({ ...r.fields });
    this.editing.set(r.row);
  }

  protected setDraft(key: string, value: string): void { this.draft.update((d) => ({ ...d, [key]: value })); }

  /** Sends the edited row back for the same checks and pricing; it replaces the row and, when now fine, is ticked. */
  protected recheck(): void {
    const row = this.editing();
    if (row === null) return;
    this.checking.set(true);
    this.service.checkRow(this.branchId(), this.customerId(), row, this.draft()).subscribe({
      next: (fresh) => {
        const p = this.preview();
        if (p) {
          const rows = p.rows.map((r) => (r.row === row ? fresh : r));
          const ok = rows.filter((r) => r.ok);
          this.preview.set({ ...p, rows, okCount: ok.length, errorCount: rows.length - ok.length,
            okTotal: ok.reduce((s, r) => s + (Number(r.total) || 0), 0) });
          const next = new Set(this.picked());
          if (fresh.ok) next.add(row); else next.delete(row);
          this.picked.set(next);
        }
        this.checking.set(false);
        if (fresh.ok) { this.editing.set(null); this.notify.success(`Row ${row} is ready.`); }
        else this.notify.error(fresh.error ?? `Row ${row} still has an error.`);
      },
      error: (e: HttpErrorResponse) => { this.checking.set(false); this.notify.error(e.error?.message ?? 'The row could not be checked.'); }
    });
  }

  protected book(): void {
    const rows = this.readyRows().filter((r) => this.picked().has(r.row)).map((r) => ({ row: r.row, fields: r.fields }));
    if (!rows.length) return;
    this.booking.set(true);
    this.service.book(this.branchId(), this.customerId(), rows).subscribe({
      next: (rs) => {
        this.results.set(rs);
        this.booking.set(false);
        const ok = rs.filter((r) => r.booked).length;
        if (ok === rs.length) this.notify.success(`${ok} shipment${ok === 1 ? '' : 's'} booked.`);
        else this.notify.error(`${ok} of ${rs.length} shipments booked; see the rows not booked.`);
      },
      error: (e: HttpErrorResponse) => {
        this.booking.set(false);
        this.notify.error(e.error?.message ?? 'The bookings could not be completed. Check Shipment Search before trying again.');
      }
    });
  }

  protected downloadResults(): void {
    const names = new Map((this.preview()?.rows ?? []).map((r) => [r.row, r.receiverName] as const));
    downloadCsv('bulk-booking-results.csv', ['Row', 'Receiver', 'Result', 'Shipment No', 'Total'],
      (this.results() ?? []).map((r) => [r.row, names.get(r.row) ?? '', r.booked ? 'Booked' : r.message,
        r.shipmentNumber ?? '', r.total ?? '']));
  }

  protected reset(): void {
    this.results.set(null);
    this.preview.set(null);
    this.picked.set(new Set());
    this.editing.set(null);
    this.fileName.set('');
  }
}
