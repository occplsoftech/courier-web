import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe, DatePipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { catchError, concatMap, from, map, of, toArray } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import {
  APPROVAL_LABELS, ApprovalStatus, EMAIL_LABELS, INVOICE_STATUS_LABELS, InvoiceStatus, InvoiceSummary, UnbilledSummary
} from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { StatusBadge } from '@shared/components/status-badge/status-badge';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { BusinessBillingService } from './business-billing.service';
import { SendMailsData, SendMailsDialog } from './send-mails-dialog';

/** The server's limit for one "Send mail". */
const MAX_MAILS = 100;
const APPROVAL_OPTS: SelectOption[] = (Object.keys(APPROVAL_LABELS) as ApprovalStatus[]).map((s) => ({ value: s, label: APPROVAL_LABELS[s] }));
const STATUS_OPTS: SelectOption[] = (Object.keys(INVOICE_STATUS_LABELS) as InvoiceStatus[])
  .map((s) => ({ value: s, label: INVOICE_STATUS_LABELS[s] }));

/**
 * Business customer invoices. Invoices are issued automatically when a customer's weekly /
 * 15-day / monthly cycle closes; this screen lists them, and lets an admin bill a customer
 * right now (everything unbilled up to a date) or run the cycle for the company.
 */
@Component({
  selector: 'app-billing-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiPagination, ReactiveFormsModule, DecimalPipe, DatePipe, UiButton, UiCard, UiInput, UiSearch, UiSelect, UiAutocomplete, StatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Business Customer Billing</h1>
          <p class="text-caption">Invoices per billing cycle, payments received and what is still owed — {{ rows().length }} shown.</p></div>
        <div class="page__actions">
          <app-search placeholder="Search invoice / proforma no…" (changed)="onSearch($event)" />
          <app-button variant="stroked" icon="summarize" (pressed)="goReports()">Invoice reports</app-button>
          @if (canCreate()) {
            <app-button variant="stroked" icon="settings" (pressed)="goSettings()">Invoice settings</app-button>
            <app-button variant="stroked" icon="autorenew" [loading]="running()" (pressed)="runCycle()">Run billing cycle</app-button>
            <app-button icon="add" (pressed)="genOpen.set(!genOpen())">Generate proforma</app-button>
          }
        </div>
      </header>

      <div class="sums">
        <div class="sum"><span>Invoiced</span><strong>₹{{ totalInvoiced() | number: '1.2-2' }}</strong></div>
        <div class="sum"><span>Received</span><strong>₹{{ totalReceived() | number: '1.2-2' }}</strong></div>
        <div class="sum sum--due"><span>Outstanding</span><strong>₹{{ totalOutstanding() | number: '1.2-2' }}</strong></div>
      </div>

      @if (genOpen()) {
        <app-card title="Generate proforma invoice" subtitle="A proforma for the customer's bookings between the two dates that are not on an invoice yet. Leave From empty to include everything unbilled up to the end date. Check and edit it, then Create invoice makes it final.">
          <div class="gen">
            <app-autocomplete [control]="genCustomer" label="Business Customer" [options]="customerOpts()" placeholder="Search business customer…" />
            <app-input [control]="genFrom" label="From (booking date)" type="date" />
            <app-input [control]="genDate" label="To (booking date)" type="date" />
            <app-button icon="receipt_long" [disabled]="!genCustomerId() || !!rangeError()" [loading]="generating()" (pressed)="generate()">Generate</app-button>
          </div>
          @if (unbilled(); as u) {
            <p class="hint">{{ u.shipments }} unbilled booking(s) · {{ u.quantity }} package(s) · {{ u.weight | number: '1.0-3' }} kg · ₹{{ u.amount | number: '1.2-2' }}
              @if (u.prepaid > 0) { (₹{{ u.prepaid | number: '1.2-2' }} already paid at booking) }</p>
            @if ((u.olderUnbilled ?? 0) > 0) {
              <p class="hint hint--warn">{{ u.olderUnbilled }} older unbilled booking(s) before the From date are not on this invoice.</p>
            }
            @if ((u.ratePending ?? 0) > 0) {
              <p class="hint hint--warn" data-rate-pending>{{ u.ratePending }} booking(s) have no rate yet (rate pending) and are not on this invoice. Set up the rate, then use Recalculate charges.</p>
            }
          }
          @if (rangeError()) { <p class="hint hint--warn">{{ rangeError() }}</p> }
        </app-card>
      }

      <div class="filters">
        <app-select [control]="customerFilter" label="Customer" [options]="customerOpts()" [allowEmpty]="true" emptyLabel="All customers" placeholder="All customers" />
        <app-select [control]="approvalFilter" label="Proforma / final" [options]="approvalOpts" [allowEmpty]="true" emptyLabel="All" placeholder="All" />
        <app-select [control]="statusFilter" label="Payment status" [options]="statusOpts" [allowEmpty]="true" emptyLabel="All" placeholder="All" />
        <app-input [control]="fromFilter" label="From" type="date" />
        <app-input [control]="toFilter" label="To" type="date" />
      </div>

      @if (selected().length) {
        <div class="bar" data-selection-bar>
          <span><strong>{{ selected().length }} selected</strong> · ₹{{ selectedTotal() | number: '1.2-2' }}</span>
          <span class="bar__act">
            <app-button variant="stroked" icon="close" [disabled]="cancelling()" (pressed)="clearSelection()">Clear</app-button>
            @if (canMail()) { <app-button icon="forward_to_inbox" [disabled]="cancelling()" (pressed)="mailSelected()">Send mail</app-button> }
            @if (canCancel()) { <app-button variant="danger" icon="block" [disabled]="selectedPaid() > 0" [loading]="cancelling()" (pressed)="cancelSelected()">Cancel selected</app-button> }
          </span>
          @if (canCancel() && selectedPaid()) { <span class="sub bar__note">{{ selectedPaid() }} of them has a payment recorded, so these cannot be cancelled together.</span> }
        </div>
      }

      <app-card>
        @if (loading()) { <p class="empty">Loading…</p> }
        @else if (!rows().length && hiddenCancelled()) {
          <p class="empty" data-cancelled-hidden>{{ hiddenCancelled() }} cancelled invoice(s) match. Choose Cancelled in Payment status to see them.</p>
        }
        @else if (!rows().length) { <p class="empty">No invoices yet. Proformas are raised automatically when a billing cycle closes, or use Generate proforma.</p> }
        @else {
          <div class="tw"><table class="t">
            <thead><tr>
              @if (canSelect()) {
                <th class="sel"><input type="checkbox" aria-label="Select all on this page" [disabled]="cancelling() || !pageChoosable().length"
                  [checked]="pageAllSelected()" [indeterminate]="pageSomeSelected() && !pageAllSelected()" (change)="selectPage($event)" /></th>
              }
              <th>Invoice / proforma</th><th>Customer</th><th>Period</th><th class="n">Bookings</th><th class="n">Total</th>
              <th class="n">Received</th><th class="n">Balance</th><th>Approval</th><th>Payment</th></tr></thead>
            <tbody>
              @for (r of rowsPager.rows(); track r.id) {
                <tr (click)="open(r)" [class.on]="selectedIds().has(r.id)">
                  @if (canSelect()) {
                    <td class="sel" (click)="$event.stopPropagation()">
                      @if (r.status !== 'CANCELLED') {
                        <input type="checkbox" [attr.aria-label]="'Select ' + r.invoiceNumber" [checked]="selectedIds().has(r.id)"
                          [disabled]="cancelling() || !choosable(r)" [title]="choosable(r) ? '' : 'Has a payment recorded, so it cannot be cancelled'"
                          (change)="selectRow(r, $event)" />
                      }
                    </td>
                  }
                  <td><strong>{{ r.invoiceNumber }}</strong>
                    <div class="sub">{{ r.invoiceDate | date: 'mediumDate' }} · {{ r.source === 'AUTO' ? 'Auto' : 'Manual' }}
                      @if (r.proforma && r.plannedInvoiceNumber) { · to be {{ r.plannedInvoiceNumber }} }
                      @if (!r.proforma && r.proformaNumber && r.proformaNumber !== r.invoiceNumber) { · from {{ r.proformaNumber }} }
                      @if (mailNote(r); as m) { · <span [class.due]="r.emailStatus === 'FAILED'">{{ m }}</span> }</div></td>
                  <td>{{ r.customerName || '—' }}</td>
                  <td>{{ r.periodFrom | date: 'dd MMM' }} – {{ r.periodTo | date: 'dd MMM yyyy' }}</td>
                  <td class="n">{{ r.shipmentsCount }}</td>
                  <td class="n">₹{{ r.totalAmount | number: '1.2-2' }}</td>
                  <td class="n">₹{{ r.prepaidAmount + r.amountPaid | number: '1.2-2' }}</td>
                  <td class="n" [class.due]="r.balance > 0 && r.status !== 'CANCELLED'">₹{{ r.balance | number: '1.2-2' }}</td>
                  <td>@if (r.status !== 'CANCELLED') { <app-status-badge [value]="r.approvalStatus === 'APPROVED' ? 'ACTIVE' : 'PENDING'" [label]="approvalLabel(r.approvalStatus)" /> }</td>
                  <td><app-status-badge [value]="r.status" [label]="label(r.status)" /></td>
                </tr>
              }
            </tbody>
          </table>
        @if (rowsPager.paged()) { <app-pagination [page]="rowsPager.page()" (pageChange)="rowsPager.go($event)" /> }</div>
        }
      </app-card>
    </div>
  `,
  styles: [`
    .sums { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:16px; margin-bottom:16px; }
    .sum { background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-field); padding:14px 16px; display:flex; flex-direction:column; gap:4px; }
    .sum span { font:500 16px var(--font-sans); color:var(--content-muted); } .sum strong { font:700 25px var(--font-sans); }
    .sum--due strong { color:var(--danger); }
    app-card { display:block; margin-bottom:16px; }
    .gen { display:grid; grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) auto; gap:16px; align-items:end; }
    .hint { font:400 16px var(--font-sans); color:var(--content-muted); margin:12px 0 0; }
    .hint--warn { color:var(--warning); }
    .filters { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:16px; margin:0 0 16px; }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:20px; margin:0; }
    .tw { overflow-x:auto; } .t { width:100%; border-collapse:collapse; font:400 17px var(--font-sans); }
    .t th { text-align:left; font:600 15px var(--font-sans); color:var(--content-muted); text-transform:uppercase; letter-spacing:.04em; padding:8px 10px; border-bottom:1px solid var(--surface-border); }
    .t td { padding:10px; border-bottom:1px solid var(--surface-border); vertical-align:top; } .t .n { text-align:right; }
    .t tbody tr { cursor:pointer; } .t tbody tr:hover { background:var(--surface-muted); }
    .t .sel { width:44px; text-align:center; cursor:default; } .sel input { width:18px; height:18px; cursor:pointer; accent-color:var(--brand-600); }
    .sel input:disabled { cursor:not-allowed; } .t tbody tr.on { background:var(--brand-50); }
    .bar { position:sticky; top:8px; z-index:2; box-shadow:var(--shadow-clay-sm); display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; padding:10px 14px; background:var(--brand-50); border-radius:var(--r-field); font:400 17px var(--font-sans); }
    .bar__note { flex-basis:100%; }
    .bar__act { display:flex; flex-wrap:wrap; gap:10px; }
    .sub { font:400 15px var(--font-sans); color:var(--content-muted); } .due { color:var(--danger); font-weight:700; }
    @media (max-width:860px){ .sums, .filters, .gen { grid-template-columns:1fr; } }
  `]
})
export class BillingList implements OnInit {
  /** One page of rows() at a time (the whole list stays loaded for search, filters and selection). */
  protected readonly rowsPager = clientPager(() => this.rows());
  private readonly billing = inject(BusinessBillingService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly confirm = inject(DialogService);
  private readonly dialog = inject(MatDialog);

  protected readonly rows = signal<InvoiceSummary[]>([]);
  /** Cancelled invoices are listed only when Payment status asks for them; this many were left out. */
  protected readonly hiddenCancelled = signal(0);
  protected readonly loading = signal(true);
  protected readonly running = signal(false);
  protected readonly generating = signal(false);
  protected readonly genOpen = signal(false);
  protected readonly unbilled = signal<UnbilledSummary | null>(null);
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly statusOpts = STATUS_OPTS;
  protected readonly approvalOpts = APPROVAL_OPTS;
  protected readonly approvalFilter = new FormControl<string>('', { nonNullable: true });
  private search = '';

  protected readonly customerFilter = new FormControl<string>('', { nonNullable: true });
  protected readonly statusFilter = new FormControl<string>('', { nonNullable: true });
  protected readonly fromFilter = new FormControl<string>('', { nonNullable: true });
  protected readonly toFilter = new FormControl<string>('', { nonNullable: true });
  protected readonly genCustomer = new FormControl<string>('', { nonNullable: true });
  protected readonly genDate = new FormControl<string>(new Date().toISOString().slice(0, 10), { nonNullable: true });
  /** Start of the billing period; filled with the day after the customer's last invoice, editable. */
  protected readonly genFrom = new FormControl<string>('', { nonNullable: true });
  private readonly genRange = signal({ from: '', to: this.genDate.value });
  protected readonly rangeError = computed(() => {
    const { from, to } = this.genRange();
    return from && to && from > to ? 'From date is after the To date.' : '';
  });
  /** The autocomplete holds typed text until an option is chosen: only a real customer id counts. */
  protected readonly genCustomerId = signal('');

  protected readonly canCreate = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_CREATE'] }));
  protected readonly canCancel = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_DELETE'] }));

  protected readonly canMail = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_UPDATE'] }));
  protected readonly canSelect = computed(() => this.canMail() || this.canCancel());

  /** Ticked rows, kept across pages; only rows still in the list that can be mailed or cancelled count. */
  private readonly ticked = signal<ReadonlySet<string>>(new Set());
  protected readonly cancelling = signal(false);
  protected readonly selected = computed(() => this.rows().filter((r) => this.ticked().has(r.id) && this.choosable(r)));
  protected readonly selectedPaid = computed(() => this.selected().filter((r) => !this.cancellable(r)).length);
  protected readonly selectedIds = computed<ReadonlySet<string>>(() => new Set(this.selected().map((r) => r.id)));
  protected readonly selectedTotal = computed(() => this.selected().reduce((a, r) => a + r.totalAmount, 0));
  protected readonly pageChoosable = computed(() => this.rowsPager.rows().filter((r) => this.choosable(r)));
  protected readonly pageSomeSelected = computed(() => this.pageChoosable().some((r) => this.selectedIds().has(r.id)));
  protected readonly pageAllSelected = computed(() => this.pageChoosable().length > 0 && this.pageChoosable().every((r) => this.selectedIds().has(r.id)));

  protected readonly live = computed(() => this.rows().filter((r) => r.status !== 'CANCELLED'));
  protected readonly totalInvoiced = computed(() => this.live().reduce((a, r) => a + r.totalAmount, 0));
  protected readonly totalReceived = computed(() => this.live().reduce((a, r) => a + r.prepaidAmount + r.amountPaid, 0));
  protected readonly totalOutstanding = computed(() => this.live().reduce((a, r) => a + r.balance, 0));

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Billing' }]);
    this.customers.businessCustomers().subscribe((p) =>
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))));
    [this.customerFilter, this.statusFilter, this.approvalFilter, this.fromFilter, this.toFilter].forEach((c) => c.valueChanges.subscribe(() => this.load()));
    this.genCustomer.valueChanges.subscribe((raw) => {
      const id = this.customerOpts().some((o) => o.value === raw) ? raw : '';
      this.genCustomerId.set(id);
      this.suggestFrom(id);
    });
    [this.genDate, this.genFrom].forEach((c) => c.valueChanges.subscribe(() => {
      this.genRange.set({ from: this.genFrom.value, to: this.genDate.value });
      this.refreshUnbilled();
    }));
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    const cancelled = this.statusFilter.value === 'CANCELLED';
    this.billing.invoices({
      customerId: this.customerFilter.value || undefined, status: (this.statusFilter.value || undefined) as InvoiceStatus | undefined,
      approval: (this.approvalFilter.value || undefined) as ApprovalStatus | undefined,
      from: this.fromFilter.value || undefined, to: this.toFilter.value || undefined, search: this.search || undefined
    }).subscribe({ next: (r) => {
      const all = r ?? [];
      const shown = cancelled ? all : all.filter((i) => i.status !== 'CANCELLED');
      this.rows.set(shown);
      this.hiddenCancelled.set(all.length - shown.length);
      this.loading.set(false);
    }, error: () => this.loading.set(false) });
  }

  /** From = the day after the customer's last live invoice ends, so periods follow on without gaps or overlaps. */
  private suggestFrom(id: string): void {
    if (!id) { this.genFrom.setValue(''); return; }
    this.billing.invoices({ customerId: id }).subscribe({
      next: (list) => {
        const ends = (list ?? []).filter((i) => i.status !== 'CANCELLED').map((i) => i.periodTo).sort();
        this.genFrom.setValue(ends.length ? nextDay(ends[ends.length - 1]) : '');
      },
      error: () => this.genFrom.setValue('')
    });
  }

  private refreshUnbilled(): void {
    const id = this.genCustomerId();
    if (!id || this.rangeError()) { this.unbilled.set(null); return; }
    this.billing.unbilled(id, this.genDate.value || undefined, this.genFrom.value || undefined)
      .subscribe({ next: (u) => this.unbilled.set(u), error: () => this.unbilled.set(null) });
  }

  /** The server's own rule: a cancelled invoice is done, and one with a payment recorded cannot be cancelled. */
  protected cancellable(r: InvoiceSummary): boolean { return r.status !== 'CANCELLED' && !(r.amountPaid > 0); }
  /** Any live invoice can be mailed, a paid one too; someone who may only cancel ticks what can be cancelled. */
  protected choosable(r: InvoiceSummary): boolean { return this.canMail() ? r.status !== 'CANCELLED' : this.cancellable(r); }
  protected mailNote(r: InvoiceSummary): string { return r.emailStatus && r.emailStatus !== 'NOT_SENT' ? EMAIL_LABELS[r.emailStatus] : ''; }

  /** "Send mail" for the ticked invoices: one mail each. */
  protected mailSelected(): void {
    const ids = this.selected().map((r) => r.id);
    if (ids.length > MAX_MAILS) { this.notify.error(`Choose at most ${MAX_MAILS} invoices at a time; ${ids.length} are selected.`); return; }
    this.dialog.open<SendMailsDialog, SendMailsData, boolean>(SendMailsDialog,
      { data: { ids }, autoFocus: false, panelClass: 'app-dialog', maxWidth: '95vw' }).afterClosed().subscribe((sent) => {
      if (!sent) return;
      this.clearSelection();
      this.load();
    });
  }
  protected selectRow(r: InvoiceSummary, e: Event): void { this.tick([r], (e.target as HTMLInputElement).checked); }
  protected selectPage(e: Event): void { this.tick(this.pageChoosable(), (e.target as HTMLInputElement).checked); }
  protected clearSelection(): void { this.ticked.set(new Set()); }
  private tick(list: InvoiceSummary[], on: boolean): void {
    const next = new Set(this.selectedIds());
    list.forEach((r) => (on ? next.add(r.id) : next.delete(r.id)));
    this.ticked.set(next);
  }

  /** Cancels the ticked invoices one after another; one that is refused stays ticked and does not stop the rest. */
  protected cancelSelected(): void {
    const list = this.selected();
    if (!list.length || this.selectedPaid() || this.cancelling()) return;
    this.confirm.confirm({
      title: `Cancel ${list.length} selected?`, message: cancelMessage(list), confirmLabel: `Yes, cancel ${list.length}`, danger: true
    }).subscribe((ok) => {
      if (!ok) return;
      this.cancelling.set(true);
      from(list).pipe(
        concatMap((r) => this.billing.cancel(r.id).pipe(
          map(() => ({ r, error: '' })),
          catchError((e) => of({ r, error: (e?.error?.message as string) || 'could not be cancelled' })))),
        toArray()
      ).subscribe((results) => {
        const failed = results.filter((x) => x.error);
        const done = results.length - failed.length;
        this.cancelling.set(false);
        this.ticked.set(new Set(failed.map((x) => x.r.id)));
        // One message: a second one would replace the first on screen.
        if (failed.length) this.notify.error(`${done} cancelled, ${failed.length} not cancelled. ` + failed.map((x) => `${x.r.invoiceNumber}: ${x.error}`).join(' '));
        else this.notify.success(`${done} cancelled. Their bookings can be billed again.`);
        this.load();
      });
    });
  }

  protected onSearch(t: string): void { this.search = t; this.load(); }
  protected approvalLabel(s: ApprovalStatus): string { return APPROVAL_LABELS[s]; }
  protected label(s: InvoiceStatus): string { return INVOICE_STATUS_LABELS[s]; }
  /** Opens the proforma/invoice in a new tab so the list stays where it was; same tab if pop-ups are blocked. */
  protected open(r: InvoiceSummary): void {
    const w = window.open(this.billUrl(r.id), '_blank');
    if (!w) this.router.navigate(['/business-customer/billing', r.id]);
  }
  private billUrl(id: number | string): string {
    return this.router.serializeUrl(this.router.createUrlTree(['/business-customer/billing', id]));
  }
  protected goReports(): void { this.router.navigate(['/business-customer/billing/reports']); }
  protected goSettings(): void { this.router.navigate(['/business-customer/billing/settings']); }

  protected generate(): void {
    this.generating.set(true);
    // Open the tab now, inside the click, so pop-up blockers allow it; point it at the proforma once it exists.
    const w = window.open('', '_blank');
    this.billing.generate(this.genCustomerId(), this.genDate.value, this.genFrom.value || null).subscribe({
      next: (inv) => {
        this.generating.set(false);
        this.notify.success(`Proforma ${inv.invoiceNumber} generated. Check it, then Create invoice.`);
        if (w) w.location.href = this.billUrl(inv.id);
        else this.router.navigate(['/business-customer/billing', inv.id]);
      },
      error: (e) => { w?.close(); this.generating.set(false); this.notify.error(e?.error?.message ?? 'Could not generate the proforma.'); }
    });
  }

  protected runCycle(): void {
    this.running.set(true);
    this.billing.runCycle().subscribe({
      next: (r) => { this.running.set(false); this.notify.success(r.invoicesIssued ? `${r.invoicesIssued} proforma invoice(s) raised.` : 'Nothing to bill — every closed cycle is already invoiced.'); this.load(); },
      error: (e) => { this.running.set(false); this.notify.error(e?.error?.message ?? 'Could not run the billing cycle.'); }
    });
  }
}

/** What the confirmation says: how many of each kind, which ones (the first 10), and what cancelling does. */
export function cancelMessage(list: Pick<InvoiceSummary, 'invoiceNumber' | 'proforma'>[]): string {
  const finals = list.filter((r) => !r.proforma).length;
  const proformas = list.length - finals;
  const kinds = [proformas ? `${proformas} proforma(s)` : '', finals ? `${finals} final invoice(s)` : ''].filter(Boolean).join(' and ');
  const names = list.slice(0, 10).map((r) => r.invoiceNumber).join(', ') + (list.length > 10 ? ` and ${list.length - 10} more` : '');
  return `${kinds}: ${names}. Their bookings become billable again.`
    + (finals ? ' The number of a cancelled final invoice is given to the next invoice.' : '') + ' This cannot be undone.';
}

/** 'YYYY-MM-DD' + 1 day, as 'YYYY-MM-DD' (UTC arithmetic, no time-zone drift). */
export function nextDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
