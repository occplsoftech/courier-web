import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { MasterDataService } from '@features/masters/master-data.service';
import {
  Attribution, CashHandover, PerformanceDetailRow, PerformanceMetric, PerformanceQuery, UserPerformanceResult,
  UserPerformanceRow, UserPerformanceService
} from './user-performance.service';
import { ReportDates, ReportFilters, ReportStat, ReportStats, rupees } from './report-filters';
import { ReportColumn, reportGrid } from './report-grid';
import { ReportTable } from './report-table';
import { CashHandoverDialog, CashHandoverDialogData } from './cash-handover-dialog';
import { GiveCashDialog, GiveCashDialogData } from './give-cash-dialog';
import { todayIst } from './today-ist';
import { TakeCashDialog, TakeCashDialogData } from './take-cash-dialog';

export { todayIst };

const METRIC_TITLES: Record<PerformanceMetric, string> = {
  BOOKINGS: 'Bookings', COUNTER: 'Counter payments', DELIVERIES: 'Deliveries', WALLET: 'Wallet entries',
  HANDOVERS: 'Cash handovers'
};

const count = (key: keyof UserPerformanceRow & string, header: string): ReportColumn<UserPerformanceRow> => ({ key, header, type: 'int', total: true });
const cash = (key: keyof UserPerformanceRow & string, header: string): ReportColumn<UserPerformanceRow> =>
  ({ key, header, type: 'money', total: true, value: (r) => Number(r[key] ?? 0) });

const USER_COLUMNS: ReportColumn<UserPerformanceRow>[] = [
  { key: 'userName', header: 'User' },
  count('booked', 'Booked'), count('cancelled', 'Cancelled'), cash('bookingValue', 'Booking value'),
  count('paidCount', 'Paid'), count('toPayCount', 'To-Pay'), count('codCount', 'COD'), count('creditCount', 'Credit'),
  cash('counterCash', 'Counter cash'), cash('counterOnline', 'Counter UPI / online'), { ...cash('counterPending', 'Counter online pending'), exportOnly: true },
  count('delivered', 'Delivered'), count('deliveryPending', 'Delivery pending'), { ...count('failedAttempts', 'Failed attempts'), exportOnly: true },
  { key: 'successRate', header: 'Success', type: 'number', text: (v) => v + '%' }, cash('deliveryCash', 'Delivery collected'),
  cash('walletDebit', 'Wallet debit'), cash('walletRefund', 'Wallet refund'), cash('walletNet', 'Wallet net'), { ...cash('commission', 'Commission'), exportOnly: true },
  cash('cashCollected', 'Cash collected'), cash('openingOutstanding', 'Opening'), cash('cashGiven', 'Sent by admin'), cash('cashTaken', 'Debited by admin'),
  cash('handedOver', 'Handed over'), cash('expenses', 'Expenses'), cash('awaitingApproval', 'Awaiting approval'), cash('closingOutstanding', 'Outstanding')
];

/**
 * Petty Cash (`finance/petty-cash`, formerly Reports > User Performance). Per user of a branch: bookings, counter cash, deliveries,
 * cash collected on delivery, branch-wallet debits under their name, cash handed over and still outstanding — with a
 * drill-down behind every figure and a Cash Handovers tab. Scope is the backend's: a company admin / finance user picks
 * a branch, managers see their branch's users, everyone else sees only their own row ("My Performance").
 */
@Component({
  selector: 'app-user-performance-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiPagination, DatePipe, MatIconModule, UiButton, UiDrawer, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">{{ teamView() ? 'Petty Cash' : 'My Petty Cash' }}</h1>
          <p class="text-caption">
            {{ teamView() ? 'Bookings, deliveries, cash and wallet debits per user of the branch.' : 'What you booked, delivered and collected.' }}
            @if (report()?.trackingFrom; as tf) { Outstanding cash counted from {{ tf | date: 'd MMM y' }}. }
          </p>
        </div>
        <div class="page__actions">
          <app-button icon="payments" (pressed)="handOver()">Hand over cash</app-button>
          <app-button variant="stroked" icon="receipt_long" (pressed)="addExpense()">Add expense</app-button>
          @if (isAdmin) {
            <app-button variant="stroked" icon="send_to_mobile" (pressed)="giveCash()" data-give-cash>Money sent to user</app-button>
            <app-button variant="stroked" icon="remove_circle" (pressed)="takeCash()" data-take-cash>Debit petty cash</app-button>
          }
          <app-button icon="download" [disabled]="!canExport()" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" dateLabel="Work" [allDates]="false" [dirty]="attribution() !== 'WORK' || grid.filterCount() > 0 || handoverGrid.filterCount() > 0"
                          (changed)="load()" (cleared)="reset()">
        @if (companyWide) {
          <label class="fld">Branch
            <select class="clay-inset" aria-label="Branch" (change)="onBranch($event)">
              @if (!branchId()) { <option value="">Select a branch</option> }
              @for (b of branchOptions(); track b.value) { <option [value]="b.value" [selected]="b.value === branchId()">{{ b.label }}</option> }
            </select>
          </label>
        }
        @if (teamView()) {
          <label class="fld" title="Work done: a debit counts for the user whose booking or delivery caused it. Entered by: whoever was signed in.">Debits by
            <select class="clay-inset" aria-label="Debits by" (change)="onAttribution($event)">
              <option value="WORK" [selected]="attribution() === 'WORK'">Work done</option>
              <option value="ENTERED_BY" [selected]="attribution() === 'ENTERED_BY'">Entered by</option>
            </select>
          </label>
        }
      </app-report-filters>

      @if (report()) {
        <nav class="tabs" role="tablist">
          <button role="tab" [class.on]="tab() === 'performance'" [attr.aria-selected]="tab() === 'performance'"
                  (click)="tab.set('performance')">Performance</button>
          <button role="tab" [class.on]="tab() === 'handovers'" [attr.aria-selected]="tab() === 'handovers'"
                  (click)="openHandovers()">Handovers &amp; expenses
            @if (pending().length) { <span class="count" aria-label="pending handovers">{{ pending().length }}</span> }</button>
        </nav>
      }

      @if (companyWide && !branchId()) {
        <p class="empty">Choose a branch to see its users.</p>
      } @else if (tab() === 'performance') {
        <app-report-stats [stats]="stats()" [loading]="loading()" />

        <app-report-table [grid]="grid" [loading]="loading()" [problem]="problem()" label="User performance" noun="user(s)" [caption]="dates.label()"
                          emptyTitle="Nothing to show" emptyHint="Nothing booked, delivered or collected on these days.">
          <ng-template #row let-r>
            <td class="name" [class.sys]="r.system">{{ r.userName }}</td>
            <td class="num"><button class="lnk" [disabled]="!r.booked" (click)="drill(r, 'BOOKINGS')">{{ r.booked }}</button></td>
            <td class="num">{{ r.cancelled || '—' }}</td>
            <td class="num">{{ money(r.bookingValue) }}</td>
            <td class="num">{{ r.paidCount }}</td><td class="num">{{ r.toPayCount }}</td><td class="num">{{ r.codCount }}</td><td class="num">{{ r.creditCount }}</td>
            <td class="num"><button class="lnk" [disabled]="!r.paidCount" (click)="drill(r, 'COUNTER')">{{ money(r.counterCash) }}</button></td>
            <td class="num">{{ money(r.counterOnline) }}
              @if (r.counterPending > 0) { <span class="pend" title="Razorpay QR not paid yet">+{{ money(r.counterPending) }} pending</span> }</td>
            <td class="num"><button class="lnk" [disabled]="!r.delivered && !r.deliveryPending" (click)="drill(r, 'DELIVERIES')">{{ r.delivered }}</button></td>
            <td class="num">{{ r.deliveryPending || '—' }}
              @if (r.failedAttempts) { <span class="pend">{{ r.failedAttempts }} failed</span> }</td>
            <td class="num">{{ r.successRate == null ? '—' : r.successRate + '%' }}</td>
            <td class="num">{{ money(r.deliveryCash) }}</td>
            <td class="num"><button class="lnk" [disabled]="!r.walletDebit && !r.walletRefund && !r.commission" (click)="drill(r, 'WALLET')">{{ money(r.walletDebit) }}</button></td>
            <td class="num">{{ money(r.walletRefund) }}</td>
            <td class="num strong">{{ money(r.walletNet) }}</td>
            <td class="num strong">{{ money(r.cashCollected) }}</td>
            <td class="num">{{ money(r.openingOutstanding) }}</td>
            <td class="num"><button class="lnk" [disabled]="!r.cashGiven" (click)="drill(r, 'HANDOVERS')">{{ money(r.cashGiven ?? 0) }}</button></td>
            <td class="num"><button class="lnk" [disabled]="!r.cashTaken" (click)="drill(r, 'HANDOVERS')">{{ money(r.cashTaken ?? 0) }}</button></td>
            <td class="num"><button class="lnk" [disabled]="!r.handedOver && r.system" (click)="drill(r, 'HANDOVERS')">{{ money(r.handedOver) }}</button></td>
            <td class="num"><button class="lnk" [disabled]="!r.expenses" (click)="drill(r, 'HANDOVERS')">{{ money(r.expenses ?? 0) }}</button></td>
            <td class="num" [class.wait]="r.awaitingApproval > 0">{{ money(r.awaitingApproval) }}</td>
            <td class="num strong" [class.due]="r.closingOutstanding > 0">{{ money(r.closingOutstanding) }}</td>
          </ng-template>
        </app-report-table>

        @if (report()?.reconciliation; as rc) {
          <section class="rec" aria-label="Branch wallet reconciliation">
            <h2 class="text-h3">Branch wallet on these days</h2>
            <div class="rec__grid">
              <span>Debits</span><strong>{{ money(rc.walletDebits) }}</strong>
              <span>Under users' names</span><strong>{{ money(rc.attributedDebits) }}</strong>
              <span>Not tied to a user (manual debits, penalties, transfers)</span>
              <strong><button class="lnk" [disabled]="!rc.unattributedDebits" (click)="drillUnattributed()">{{ money(rc.unattributedDebits) }}</button></strong>
              <span>Credits (recharges, refunds, commissions)</span><strong>{{ money(rc.walletCredits) }}</strong>
            </div>
            <p class="text-caption" [class.bad]="reconciles() === false">
              @if (reconciles()) { ✓ Every debit is accounted for. } @else { Debits do not add up — check the entries. }
            </p>
          </section>
        }
      } @else {
        <section class="sec" aria-label="Waiting for approval">
          <h2 class="text-h3">Waiting for approval</h2>
          <p class="text-caption">{{ report()?.canApproveHandover
            ? 'Check the proof and that the money reached you (or, for an expense, that it was spent for the branch), then approve. Approved amounts come off what that user still holds.'
            : 'Your handovers and expenses not checked yet, and cash handed to you: approve it once you have the money.' }}</p>
          @if (!pending().length) { <p class="muted">Nothing is waiting.</p> }
          <div class="cards">
            @for (h of pending(); track h.id) {
              <article class="card" [attr.aria-label]="(isExpense(h) ? 'Expense from ' : 'Handover from ') + h.userName">
                @if (h.proofImageUrl) {
                  <button class="card__proof" (click)="viewProof(h)" [attr.aria-label]="'View proof from ' + h.userName">
                    <img [src]="h.proofImageUrl" alt="Proof" loading="lazy" />
                  </button>
                } @else {
                  <div class="card__proof card__proof--none">No bill</div>
                }
                <div class="card__body">
                  <strong class="card__amt">{{ money(h.amount) }}</strong>
                  <span>{{ h.userName }}@if (h.toUserName) { → {{ h.toUserName }} } · {{ kindLabel(h) }}</span>
                  <span class="muted">{{ h.handoverDate | date: 'd MMM y' }}@if (h.reference) { · Ref {{ h.reference }} }</span>
                  @if (h.remarks) { <span class="muted">{{ h.remarks }}</span> }
                  <span class="muted">Sent {{ h.submittedAt | date: 'd MMM, h:mm a' }}</span>
                  @if (canDecide(h)) {
                    <div class="card__acts">
                      <button class="act" (click)="approve(h)" [attr.aria-label]="'Approve handover from ' + h.userName">Approve</button>
                      <button class="act act--danger" (click)="reject(h)" [attr.aria-label]="'Reject handover from ' + h.userName">Reject</button>
                    </div>
                  }
                </div>
              </article>
            }
          </div>
        </section>

        <h2 class="text-h3">Handovers and expenses on these days</h2>
        <app-report-stats [stats]="handoverStats()" [loading]="handoversLoading()" />
        <app-report-table [grid]="handoverGrid" [loading]="handoversLoading()" [problem]="handoversProblem()" label="Cash handovers" noun="entry(s)" [caption]="dates.label()"
                          emptyTitle="Nothing to show" emptyHint="No cash handed over or spent on these days." [faded]="undone">
          <ng-template #row let-h>
            <td>{{ h.handoverDate | date: 'd MMM y' }}</td>
            <td>{{ h.userName }}</td>
            <td>{{ h.toUserName || '—' }}</td>
            <td class="num strong">{{ money(h.amount) }}</td>
            <td>{{ kindLabel(h) }}</td>
            <td>{{ h.reference || '—' }}</td>
            <td>{{ h.remarks || '—' }}</td>
            <td>@if (h.proofImageUrl) { <button class="lnk" (click)="viewProof(h)">View</button> } @else { <span class="muted">No bill</span> }</td>
            <td><span [class]="'badge badge--' + h.status.toLowerCase()">{{ statusLabel(h.status) }}</span></td>
            <td>{{ reasonOf(h) || '—' }}</td>
            <td>{{ h.decidedByName || '—' }}</td>
            <td>{{ h.decidedAt ? (h.decidedAt | date: 'd MMM y, h:mm a') : '—' }}</td>
            <td>@if (h.status === 'APPROVED' && canVoid(h)) {
              <button class="act act--danger" (click)="voidHandover(h)" [attr.aria-label]="'Void handover from ' + h.userName">Void</button>
            }</td>
          </ng-template>
        </app-report-table>
      }

      <app-drawer [open]="!!drawer()" [title]="drawer()?.title ?? ''" [subtitle]="drawer()?.subtitle ?? ''" [width]="760"
                  (closed)="drawer.set(null)">
        @if (drawerLoading()) { <p class="muted">Loading…</p> }
        @else if (!detailRows().length) { <p class="muted">Nothing to show.</p> }
        @else {
          <table class="det" aria-label="Details">
            <thead><tr><th>Date</th><th>Reference</th><th>Type</th><th>Detail</th><th>Status</th><th class="num">Amount</th></tr></thead>
            <tbody>
              @for (d of detailRowsPager.rows(); track $index) {
                <tr><td>{{ (d.at ?? d.day) | date: 'd MMM, h:mm a' }}</td><td class="mono">{{ d.reference }}</td>
                  <td>{{ d.type }}</td><td>{{ d.detail }}</td><td>{{ d.status }}</td><td class="num">{{ money(d.amount) }}</td></tr>
              }
            </tbody>
          </table>
        @if (detailRowsPager.paged()) { <app-pagination [page]="detailRowsPager.page()" (pageChange)="detailRowsPager.go($event)" /> }
        }
        <div drawer-footer>
          <app-button variant="stroked" icon="download" [disabled]="!detailRows().length" (pressed)="exportDetails()">Export</app-button>
        </div>
      </app-drawer>
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .fld { display:flex; flex-direction:column; gap:6px; min-width:180px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld select { height:44px; padding:0 12px; border:0; font:500 15px var(--font-sans); color:var(--content-fg); }
    .tabs { display:flex; gap:4px; border-bottom:1px solid var(--surface-border); }
    .tabs button { border:0; background:transparent; padding:10px 14px; font:600 16px var(--font-sans); color:var(--content-muted);
      border-bottom:2px solid transparent; cursor:pointer; }
    .tabs button.on { color:var(--brand-600); border-bottom-color:var(--brand-600); }
    .empty { padding:32px; text-align:center; color:var(--content-muted); }
    .det { border-collapse:collapse; width:100%; font:400 14px var(--font-sans); color:var(--content-fg); }
    .det th, .det td { padding:9px 12px; border-bottom:1px solid var(--surface-border); text-align:left; }
    .det th { font:600 14px var(--font-sans); color:var(--content-muted); }
    .name { font-weight:600; }
    .sys { color:var(--content-muted); font-style:italic; }
    .wait { color:var(--brand-600); }
    .count { display:inline-block; min-width:20px; margin-left:6px; padding:0 6px; border-radius:999px; background:var(--danger);
      color:#fff; font:700 13px/20px var(--font-sans); text-align:center; }
    .sec { margin-bottom:0; }
    .cards { display:grid; grid-template-columns:repeat(auto-fill, minmax(320px, 1fr)); gap:12px; margin-top:10px; }
    .card { display:flex; gap:12px; padding:12px; background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .card__proof { flex:0 0 96px; height:96px; padding:0; border:1px solid var(--surface-border); border-radius:8px; overflow:hidden;
      background:var(--surface-sunken, var(--surface)); cursor:zoom-in; }
    .card__proof--none { display:flex; align-items:center; justify-content:center; font:500 13px var(--font-sans); color:var(--content-muted); background:var(--surface-muted); }
    .card__proof img { width:100%; height:100%; object-fit:cover; }
    .card__body { display:flex; flex-direction:column; gap:3px; font:400 15px var(--font-sans); min-width:0; }
    .card__amt { font:700 20px var(--font-sans); }
    .card__acts { display:flex; gap:8px; margin-top:6px; }
    .badge--pending { background:var(--brand-100); }
    .badge--approved { background:#dcfce7; color:#166534; }
    .badge--rejected, .badge--voided { background:transparent; border:1px solid var(--danger); color:var(--danger); }
    .num { text-align:right; font-variant-numeric:tabular-nums; }
    .strong { font-weight:700; }
    .due { color:var(--warning, #b45309); }
    .muted { color:var(--content-muted); }
    .pend { display:block; font-size:13px; color:var(--content-muted); }
    .lnk { border:0; background:transparent; padding:0; font:inherit; color:var(--brand-600); cursor:pointer; text-decoration:underline dotted; }
    .lnk:disabled { color:inherit; text-decoration:none; cursor:default; }
    .act { border:1px solid var(--brand-500); background:transparent; color:var(--brand-600); border-radius:6px; padding:4px 10px;
      font:600 14px var(--font-sans); cursor:pointer; }
    .act--danger { border-color:var(--danger); color:var(--danger); }
    .badge { font:600 13px var(--font-sans); padding:2px 8px; border-radius:999px; background:var(--brand-100); color:var(--brand-700, var(--brand-600)); }
    .rec { padding:16px 18px; background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-field); max-width:640px; }
    .rec__grid { display:grid; grid-template-columns:1fr auto; gap:6px 24px; margin:10px 0; font:400 15px var(--font-sans); }
    .rec__grid strong { text-align:right; font-variant-numeric:tabular-nums; }
    .bad { color:var(--danger); }
    .mono { font-family:var(--font-mono, monospace); }
  `]
})
export class UserPerformanceReport implements OnInit {
  /** One page of detailRows() at a time (the whole list stays loaded for search, filters and selection). */
  protected readonly detailRowsPager = clientPager(() => this.detailRows());
  private readonly service = inject(UserPerformanceService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly dialogs = inject(DialogService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  /** Company admin / finance user: pick any branch (mirrors backend FinanceBranchScope.companyWide). */
  protected readonly companyWide = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER]);
  protected readonly selfId = this.auth.user()?.userId ?? null;
  /** Records money sent to a user by Google Pay / PhonePe (V247). */
  protected readonly isAdmin = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);
  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly branchId = signal<string | null>(this.auth.user()?.branchId ?? null);
  protected readonly dates = new ReportDates('today');
  protected readonly attribution = signal<Attribution>('WORK');
  protected readonly tab = signal<'performance' | 'handovers'>('performance');

  protected readonly loading = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly handoversProblem = signal<string | null>(null);
  protected readonly report = signal<UserPerformanceResult | null>(null);
  protected readonly handovers = signal<CashHandover[]>([]);
  protected readonly handoversLoading = signal(false);
  protected readonly pending = signal<CashHandover[]>([]);

  protected readonly drawer = signal<{ title: string; subtitle: string; userId: string | null; metric: PerformanceMetric } | null>(null);
  protected readonly drawerLoading = signal(false);
  protected readonly detailRows = signal<PerformanceDetailRow[]>([]);

  protected readonly rows = computed(() => this.report()?.rows ?? []);
  protected readonly grid = reportGrid(USER_COLUMNS, () => this.rows(), { footer: true });
  protected readonly stats = computed<ReportStat[]>(() => {
    const sum = this.grid.sum;
    const [delivered, given, taken] = [sum('delivered'), sum('cashGiven'), sum('cashTaken')];
    const assigned = delivered + sum('deliveryPending');
    return [
      { icon: 'inventory_2', label: 'Booked', value: String(sum('booked')) },
      { icon: 'local_shipping', label: 'Delivered', value: assigned ? `${delivered} (${Math.round(delivered * 100 / assigned)}%)` : String(delivered) },
      { icon: 'payments', label: 'Cash collected', value: rupees(sum('cashCollected')) },
      ...(given ? [{ icon: 'send_to_mobile', label: 'Sent by admin', value: rupees(given) }] : []),
      ...(taken ? [{ icon: 'remove_circle', label: 'Debited by admin', value: rupees(taken) }] : []),
      { icon: 'handshake', label: 'Handed over', value: rupees(sum('handedOver')) },
      { icon: 'receipt_long', label: 'Expenses', value: rupees(sum('expenses')) },
      { icon: 'account_balance_wallet', label: 'Outstanding', value: rupees(sum('closingOutstanding')) },
      { icon: 'trending_down', label: 'Wallet debit', value: rupees(sum('walletDebit')) }
    ];
  });

  /** Rejected or voided: listed, but it moved no cash. */
  protected readonly undone = (h: CashHandover): boolean => h.status === 'REJECTED' || h.status === 'VOIDED';
  protected readonly handoverGrid = reportGrid<CashHandover>([
    { key: 'handoverDate', header: 'Date', type: 'date' }, { key: 'userName', header: 'User' }, { key: 'toUserName', header: 'Handed to' },
    { key: 'amount', header: 'Amount', type: 'money' }, { key: 'kind', header: 'Type', value: (h) => this.kindLabel(h) },
    { key: 'reference', header: 'Reference' }, { key: 'remarks', header: 'Remarks' },
    { key: 'proof', header: 'Proof', value: (h) => h.proofImageUrl ? 'Yes' : 'No bill' },
    { key: 'state', header: 'Status', value: (h) => this.statusLabel(h.status) }, { key: 'reason', header: 'Reason', value: (h) => this.reasonOf(h) },
    { key: 'decidedByName', header: 'Checked by' }, { key: 'decidedAt', header: 'Checked at', type: 'datetime' },
    { key: 'actions', header: '', actions: true }
  ], () => this.handovers());
  /** Approved cash by what it was, as the Performance tab counts it, and what still waits. */
  protected readonly handoverStats = computed<ReportStat[]>(() => {
    const sum = (test: (h: CashHandover) => boolean) => rupees(this.handoverGrid.shown().filter(test).reduce((t, h) => t + h.amount, 0));
    const approved = (kinds: string[]) => sum((h) => h.status === 'APPROVED' && kinds.includes(h.kind ?? 'HANDOVER'));
    return [
      { icon: 'handshake', label: 'Handed over', value: approved(['HANDOVER', 'UPI_BOOKING']) },
      { icon: 'receipt_long', label: 'Expenses', value: approved(['EXPENSE']) },
      { icon: 'send_to_mobile', label: 'Sent by admin', value: approved(['CASH_GIVEN']) },
      { icon: 'remove_circle', label: 'Debited by admin', value: approved(['CASH_TAKEN']) },
      { icon: 'hourglass_empty', label: 'Awaiting approval', value: sum((h) => h.status === 'PENDING') }
    ];
  });
  protected readonly canExport = computed(() => this.tab() === 'handovers'
    ? !this.handoversLoading() && !!this.handoverGrid.shown().length : !this.loading() && !!this.grid.shown().length);
  protected readonly teamView = computed(() => this.report()?.teamView ?? false);
  protected readonly reconciles = computed(() => {
    const rc = this.report()?.reconciliation;
    if (!rc) return null;
    return Math.abs(rc.walletDebits - rc.attributedDebits - rc.unattributedDebits) < 0.005;
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Finance' }, { label: 'Petty Cash' }]);
    if (this.companyWide) {
      this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    }
    this.load();
    // A cash handover notification opens ?tab=handovers — also while already on this page.
    this.route?.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      if (q.get('tab') === 'handovers' && this.tab() !== 'handovers') this.openHandovers();
    });
  }

  /** A slow earlier answer must not replace a later one. */
  private reportRequest?: Subscription;
  private handoversRequest?: Subscription;

  private query(): PerformanceQuery {
    return { branchId: this.companyWide ? this.branchId() : null, from: this.dates.from(), to: this.dates.to(), attribution: this.attribution() };
  }

  load(): void {
    if (this.companyWide && !this.branchId()) { this.report.set(null); return; }
    this.loading.set(true);
    this.problem.set(null);
    this.reportRequest?.unsubscribe();
    this.reportRequest = this.service.report(this.query()).subscribe({
      next: (r) => { this.report.set(r); this.loading.set(false); },
      error: (e) => { this.report.set(null); this.loading.set(false); this.problem.set(e?.error?.message ?? 'Could not load the report.'); }
    });
    this.loadPending();
    if (this.tab() === 'handovers') this.loadHandovers();
  }

  private loadPending(): void {
    this.service.pendingHandovers(this.companyWide ? this.branchId() : null).subscribe({
      next: (p) => this.pending.set(p),
      error: () => this.pending.set([])
    });
  }

  private loadHandovers(): void {
    this.handoversLoading.set(true);
    this.handoversProblem.set(null);
    this.handoversRequest?.unsubscribe();
    this.handoversRequest = this.service.listHandovers(this.query()).subscribe({
      next: (h) => { this.handovers.set(h); this.handoversLoading.set(false); },
      error: (e) => { this.handovers.set([]); this.handoversLoading.set(false); this.handoversProblem.set(e?.error?.message ?? 'Could not load handovers.'); }
    });
  }

  openHandovers(): void {
    this.tab.set('handovers');
    if (this.companyWide && !this.branchId()) return; // asks for a branch first; load() fetches once one is chosen
    this.loadHandovers();
  }

  onBranch(e: Event): void { this.branchId.set((e.target as HTMLSelectElement).value || null); this.load(); }
  /** The branch stays: it is what the page is about, not a filter on it. */
  protected reset(): void {
    this.attribution.set('WORK');
    this.grid.clearFilters();
    this.handoverGrid.clearFilters();
    this.load();
  }
  onAttribution(e: Event): void { this.attribution.set((e.target as HTMLSelectElement).value as Attribution); this.load(); }

  drill(r: UserPerformanceRow, metric: PerformanceMetric): void {
    this.openDrawer(METRIC_TITLES[metric], r.userName, r.userId, metric);
  }

  drillUnattributed(): void {
    this.openDrawer('Debits not tied to a user', 'Manual debits, penalties, transfers', null, 'WALLET');
  }

  private openDrawer(title: string, who: string, userId: string | null, metric: PerformanceMetric): void {
    this.drawer.set({ title, subtitle: `${who} · ${this.rangeLabel()}`, userId, metric });
    this.detailRows.set([]);
    this.drawerLoading.set(true);
    this.service.details(this.query(), userId, metric).subscribe({
      next: (rows) => { this.detailRows.set(rows); this.drawerLoading.set(false); },
      error: (e) => { this.drawerLoading.set(false); this.notify.error(e?.error?.message ?? 'Could not load the details.'); }
    });
  }

  /** The signed-in user records money spent from their cash in hand for the branch (V206), for approval. */
  addExpense(): void { this.openCashDialog('EXPENSE'); }

  /** The signed-in user hands over their own cash, with proof, for approval. */
  handOver(): void { this.openCashDialog('HANDOVER'); }

  /** Company admin: money sent to a user by Google Pay / PhonePe; it adds to their outstanding at once (V247). */
  giveCash(): void {
    const data: GiveCashDialogData = {
      branchId: this.branchId(),
      branchOptions: !this.branchId() ? this.branchOptions() : undefined,
      today: todayIst()
    };
    this.dialog.open(GiveCashDialog, { data, autoFocus: false, panelClass: 'app-dialog' })
      .afterClosed().subscribe((saved: CashHandover | null) => {
        if (!saved) return;
        if (!this.branchId()) this.branchId.set(saved.branchId);
        this.load();
      });
  }

  /** Company admin: take an amount off a user's petty cash, e.g. credited to the wrong user by mistake (V279). */
  takeCash(userId: string | null = null): void {
    const outstanding: Record<string, number> = {};
    for (const r of this.rows()) if (r.userId) outstanding[r.userId] = r.closingOutstanding;
    const data: TakeCashDialogData = {
      branchId: this.branchId(),
      branchOptions: !this.branchId() ? this.branchOptions() : undefined,
      userId,
      outstanding: this.branchId() ? outstanding : undefined,
      today: todayIst()
    };
    this.dialog.open(TakeCashDialog, { data, autoFocus: false, panelClass: 'app-dialog' })
      .afterClosed().subscribe((saved: CashHandover | null) => {
        if (!saved) return;
        if (!this.branchId()) this.branchId.set(saved.branchId);
        this.load();
      });
  }

  private openCashDialog(kind: 'HANDOVER' | 'EXPENSE'): void {
    const own = this.rows().find((r) => r.userId === this.selfId);
    const data: CashHandoverDialogData = {
      branchId: this.companyWide ? this.branchId() : null,
      // No branch picked yet: the dialog asks which branch the cash belongs to.
      branchOptions: this.companyWide && !this.branchId() ? this.branchOptions() : undefined,
      outstanding: own ? Math.max(0, own.closingOutstanding - own.awaitingApproval) : 0,
      today: todayIst(),
      kind
    };
    this.dialog.open(CashHandoverDialog, { data, autoFocus: false, panelClass: 'app-dialog' })
      .afterClosed().subscribe((saved: CashHandover | null) => {
        if (!saved) return;
        if (this.companyWide && !this.branchId()) this.branchId.set(saved.branchId);
        this.load();
      });
  }

  viewProof(h: CashHandover): void {
    if (!h.proofImageUrl) return;
    this.dialogs.previewImage(h.proofImageUrl, `${h.userName} · ${this.money(h.amount)} · ${this.kindLabel(h)}`);
  }

  approve(h: CashHandover): void {
    this.dialogs.confirm({
      title: this.isExpense(h) ? 'Approve expense' : 'Approve handover', confirmLabel: 'Approve',
      message: this.isExpense(h)
        ? `Approve the ${this.money(h.amount)} ${this.kindLabel(h)} of ${h.userName}? It comes off the cash they hold.`
        : `Approve ${this.money(h.amount)} from ${h.userName}? Confirm you have checked the proof and received the money.`
    }).subscribe((ok) => {
      if (!ok) return;
      this.service.approveHandover(h.id).subscribe({
        next: () => { this.notify.success(this.isExpense(h) ? 'Expense approved.' : 'Handover approved.'); this.refreshHandovers(); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not approve the handover.')
      });
    });
  }

  reject(h: CashHandover): void {
    this.dialogs.prompt({
      title: this.isExpense(h) ? 'Reject expense' : 'Reject handover', danger: true, confirmLabel: 'Reject', maxLength: 500, label: 'Reason',
      message: `Reject ${this.money(h.amount)} from ${h.userName}? They will see your reason and can send it again.`
    }).subscribe((reason) => {
      if (!reason) return;
      this.service.rejectHandover(h.id, reason).subscribe({
        next: () => { this.notify.success(this.isExpense(h) ? 'Expense rejected.' : 'Handover rejected.'); this.refreshHandovers(); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not reject the handover.')
      });
    });
  }

  protected isExpense(h: CashHandover): boolean { return h.kind === 'EXPENSE'; }

  /** "Petrol / Fuel expense" for an expense, the mode for a handover. */
  protected kindLabel(h: CashHandover): string {
    if (h.kind === 'UPI_BOOKING') return `QR/UPI booking${h.reference ? ' ' + h.reference : ''}`;
    if (h.kind === 'CASH_GIVEN') return 'Money sent by admin';
    if (h.kind === 'CASH_TAKEN') return 'Debited by admin';
    if (this.isExpense(h)) return `${h.categoryLabel ?? 'Other'} expense`;
    return h.shipmentNumber ? `${this.modeLabel(h.mode)} · shipment ${h.shipmentNumber}` : this.modeLabel(h.mode);
  }

  /** Approve / reject: never your own; an expense only by a company admin, finance or the accounts desk. */
  protected canDecide(h: CashHandover): boolean {
    if (h.userId === this.selfId) return false;
    // Handed to a colleague (V230): only they decide.
    if (h.toUserId) return h.toUserId === this.selfId;
    return this.isExpense(h) ? !!this.report()?.canApproveExpense : !!this.report()?.canApproveHandover;
  }

  protected canVoid(h: CashHandover): boolean {
    if (h.toUserId) return h.status === 'APPROVED' && (h.decidedBy === this.selfId || this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]));
    return !!(this.isExpense(h) ? this.report()?.canApproveExpense : this.report()?.canApproveHandover)
      && (h.decidedBy === this.selfId || this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]));
  }

  voidHandover(h: CashHandover): void {
    const message = h.kind === 'CASH_TAKEN'
      ? `Void the ${this.money(h.amount)} debit from ${h.toUserName ?? 'the user'}? It goes back on their cash in hand.`
      : h.kind === 'CASH_GIVEN'
        ? `Void the ${this.money(h.amount)} sent to ${h.toUserName ?? 'the user'}? It comes off their cash in hand.`
        : `Void ${this.money(h.amount)} from ${h.userName}? It counts as outstanding again.`;
    this.dialogs.prompt({
      title: this.isExpense(h) ? 'Void expense' : h.kind === 'CASH_TAKEN' ? 'Void debit' : 'Void handover', danger: true,
      confirmLabel: 'Void', maxLength: 500, label: 'Reason', message
    }).subscribe((reason) => {
      if (!reason) return;
      this.service.voidHandover(h.id, reason).subscribe({
        next: () => { this.notify.success('Handover voided.'); this.refreshHandovers(); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not void the handover.')
      });
    });
  }

  /** Report, pending list and (on this tab) the handover list — load() covers all three. */
  private refreshHandovers(): void { this.load(); }

  /** The table of the open tab. */
  exportCsv(): void {
    const n = this.tab() === 'handovers' ? this.handoverGrid.export('cash-handovers') : this.grid.export('petty-cash');
    this.notify.info(`Exported ${n} row(s).`);
  }

  exportDetails(): void {
    const d = this.drawer();
    if (!d) return;
    const lines = this.detailRows().map((r) => [r.day, r.at ?? '', r.reference, r.type, r.detail, r.status, r.amount]);
    downloadCsv(`${d.metric.toLowerCase()}-${d.subtitle.split(' · ')[0].replace(/\W+/g, '-')}-${this.dates.from()}.csv`,
      ['day', 'at', 'reference', 'type', 'detail', 'status', 'amount'], lines, [6]);
  }

  protected statusLabel(st: string): string {
    return st === 'PENDING' ? 'Awaiting approval' : st === 'APPROVED' ? 'Approved' : st === 'REJECTED' ? 'Rejected' : 'Voided';
  }
  protected reasonOf(h: CashHandover): string { return (h.status === 'VOIDED' ? h.voidReason : h.decisionRemarks) ?? ''; }
  protected modeLabel(m: string): string { return m === 'BANK_DEPOSIT' ? 'Bank deposit' : m === 'UPI' ? 'UPI' : 'Cash'; }
  protected money(v: number | null | undefined): string {
    if (v == null) return '—';
    return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  private rangeLabel(): string { return this.dates.label(); }
}
