import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { RechargeAttempt, RechargeAttemptStatus, RechargeMode, formatMoney } from '@core/models/wallet.model';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { StatusBadge } from '@shared/components/status-badge/status-badge';
import { loadAllRows } from '@shared/utils/all-pages.util';
import { BranchWalletService } from './branch-wallet.service';
import { RechargeDialog } from './components/recharge-dialog';
import { ReportDates, ReportFilters, ReportStat, ReportStats, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

const VIEWERS = [AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER, AppRole.BRANCH_MANAGER];
/** Same gate as the Recharge button on Branch Wallet. */
const RECHARGERS = [AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.FINANCE_USER];

const MODE_TABS: { value: RechargeMode | null; label: string }[] = [
  { value: null, label: 'All modes' }, { value: 'ONLINE', label: 'Razorpay' }, { value: 'MANUAL', label: 'Manual' }
];

const STATUS_TABS: { value: RechargeAttemptStatus | null; label: string }[] = [
  { value: null, label: 'All' }, { value: 'PENDING', label: 'Pending' },
  { value: 'SUCCESS', label: 'Success' }, { value: 'FAILED', label: 'Failed' }
];

/**
 * Wallet Recharge Report — every recharge, online (Razorpay) and manual, across every branch,
 * with its status: `PENDING` (waiting on the gateway / the scheduler), `SUCCESS` (the wallet
 * was credited — only then does a wallet transaction exist) or `FAILED` (with the reason).
 * `COMPANY_ADMIN`/`FINANCE_USER` see every branch; a branch manager sees only their own branch
 * (the backend scopes the rows — `GET /branch-wallet/recharge-report`).
 */
@Component({
  selector: 'app-wallet-recharge-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, UiSearch, UiButton, StatusBadge, ReportFilters, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">Wallet Recharge Report</h1>
          <p class="text-caption">Every recharge by outcome — pending, success or failed. Pending online ones are re-checked with the gateway every 2 minutes; bank settlement is checked every 3 hours.</p>
        </div>
        <div class="page__actions">
          <app-button variant="stroked" icon="refresh" (pressed)="reload()">Refresh</app-button>
          @if (canRecharge) {
            <app-button icon="add_card" [loading]="opening()" (pressed)="recharge()">Recharge</app-button>
          }
          <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-filters [dates]="dates" dateLabel="Started" [dirty]="!!mode() || !!status() || !!search() || grid.filterCount() > 0" (changed)="load()" (cleared)="reset()">
        <div class="tabs" role="tablist">
          @for (t of modeTabs; track t.label) {
            <button type="button" role="tab" [attr.aria-selected]="mode() === t.value"
                    [class.tab--active]="mode() === t.value" (click)="onMode(t.value)">{{ t.label }}</button>
          }
        </div>
        <div class="tabs" role="tablist">
          @for (t of tabs; track t.label) {
            <button type="button" role="tab" [attr.aria-selected]="status() === t.value"
                    [class.tab--active]="status() === t.value" (click)="onStatus(t.value)">{{ t.label }}</button>
          }
        </div>
        @for (n of [resets()]; track n) {
          <app-search placeholder="Search transaction no, order or payment id…" (changed)="onSearch($event)" />
        }
      </app-report-filters>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Wallet Recharge Report" noun="recharge(s)" [caption]="'Started: ' + dates.label()"
                        emptyTitle="No recharge attempts" emptyHint="A recharge started from Branch Wallet will appear here.">
        <ng-template #row let-a>
          <td><div class="tc">{{ a.createdAt | date:'dd MMM y' }}</div>
              <div class="tc__sub">{{ a.createdAt | date:'HH:mm:ss' }}</div></td>
          <td>{{ a.branchName || (a.customerId ? 'Customer wallet' : '—') }}<div class="tc__sub">{{ a.branchCode }}</div></td>
          <td><span class="mono">{{ a.transactionNo }}</span></td>
          <td><app-status-badge [value]="a.mode" [label]="a.mode === 'ONLINE' ? 'Razorpay' : 'Manual'"
                                 [tone]="a.mode === 'ONLINE' ? 'info' : 'neutral'" /></td>
          <td class="amt">{{ money(a.amount) }}</td>
          <td><app-status-badge [value]="a.status" [label]="label(a.status)" /></td>
          <td>
            @if (a.failureReason) { <span class="reason">{{ a.failureReason }}</span> }
            @else if (a.remarks) { <span class="dash">{{ a.remarks }}</span> }
            @else if (a.status === 'PENDING') { <span class="dash">Waiting for the gateway</span> }
            @else { <span class="dash">—</span> }
          </td>
          <td><span class="mono">{{ a.gatewayOrderId || '—' }}</span></td>
          <td><span class="mono">{{ a.gatewayPaymentId || '—' }}</span></td>
          <td>{{ a.recordedByName || '—' }}</td>
          <td>
            @if (a.settledAt) { {{ a.settledAt | date:'dd MMM, HH:mm' }} }
            @else if (a.lastCheckedAt) { <span class="dash">checked {{ a.lastCheckedAt | date:'HH:mm' }}</span> }
            @else { <span class="dash">—</span> }
          </td>
          <td>
            @if (a.bankSettlementStatus === 'SETTLED') {
              <app-status-badge value="SETTLED" label="Settled to bank" tone="success" />
              <div class="tc__sub">{{ a.bankSettledAt | date:'dd MMM y' }}</div>
              <div class="tc__sub">UTR <span class="mono">{{ a.bankSettlementUtr || '—' }}</span></div>
              <div class="tc__sub">{{ a.bankSettlementId }}</div>
            } @else if (a.bankSettlementStatus === 'AWAITING') {
              <app-status-badge value="AWAITING" label="Awaiting settlement" tone="warning" />
              @if (a.settlementLastCheckedAt) { <div class="tc__sub">checked {{ a.settlementLastCheckedAt | date:'dd MMM, HH:mm' }}</div> }
            } @else { <span class="dash">—</span> }
          </td>
          <td>
            @if (a.status === 'PENDING' || a.bankSettlementStatus === 'AWAITING') {
              <app-button variant="stroked" icon="sync" [loading]="checkingId() === a.id"
                          [disabled]="checkingId() !== null" (pressed)="check(a)">{{ a.status === 'PENDING' ? 'Check status' : 'Check settlement' }}</app-button>
            }
          </td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .tabs { display:inline-flex; background:var(--surface-muted); border-radius:var(--r-pill); padding:3px; gap:2px; }
    .tabs button { border:0; background:transparent; padding:7px 16px; border-radius:var(--r-pill);
      font:600 16px var(--font-sans); color:var(--content-muted); cursor:pointer; }
    .tab--active { background:var(--surface); color:var(--content-fg); box-shadow:var(--shadow-clay); }
    .tc { font:600 16px var(--font-sans); }
    .tc__sub { font:400 15px var(--font-sans); color:var(--content-muted); }
    .mono { font:600 15px var(--font-mono, ui-monospace); color:var(--content-fg); word-break:break-all; }
    .amt { font:700 17px var(--font-mono, ui-monospace); white-space:nowrap; }
    .reason { font:400 16px var(--font-sans); color:var(--danger); }
    .dash { color:var(--content-muted); font:400 16px var(--font-sans); }
  `]
})
export class WalletRechargeReport implements OnInit {
  private readonly service = inject(BranchWalletService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);

  readonly tabs = STATUS_TABS;
  readonly modeTabs = MODE_TABS;
  readonly mode = signal<RechargeMode | null>(null);
  readonly checkingId = signal<string | null>(null);
  readonly opening = signal(false);
  protected readonly canRecharge = this.perms.canAccess({ roles: RECHARGERS, permissions: ['WALLET_RECHARGE'] });
  readonly status = signal<RechargeAttemptStatus | null>(null);
  readonly search = signal('');
  /** Goes up with every Reset, which empties the search box. */
  protected readonly resets = signal(0);
  protected readonly dates = new ReportDates('all');
  protected readonly data = new ReportRows<RechargeAttempt>();

  readonly columns: ReportColumn<RechargeAttempt>[] = [
    { key: 'createdAt', header: 'Started', type: 'datetime' },
    { key: 'branchCode', header: 'Branch Code', exportOnly: true },
    { key: 'branchName', header: 'Branch', value: (a) => a.branchName || (a.customerId ? 'Customer wallet' : '') },
    { key: 'transactionNo', header: 'Transaction No' },
    { key: 'mode', header: 'Mode', value: (a) => a.mode === 'ONLINE' ? 'Razorpay' : 'Manual' },
    { key: 'amount', header: 'Amount', type: 'money', total: true },
    { key: 'status', header: 'Status', value: (a) => this.label(a.status) },
    { key: 'failureReason', header: 'Reason / Remarks', value: (a) => a.failureReason || a.remarks || (a.status === 'PENDING' ? 'Waiting for the gateway' : '') },
    { key: 'gatewayOrderId', header: 'Gateway Order' },
    { key: 'gatewayPaymentId', header: 'Payment Id' },
    { key: 'recordedByName', header: 'Recorded By' },
    { key: 'settledAt', header: 'Settled / Checked', type: 'datetime', value: (a) => a.settledAt || a.lastCheckedAt },
    { key: 'bankSettlementStatus', header: 'Bank Settlement',
      value: (a) => a.bankSettlementStatus === 'SETTLED' ? 'Settled to bank' : a.bankSettlementStatus === 'AWAITING' ? 'Awaiting settlement' : '' },
    { key: 'bankSettledAt', header: 'Bank Settled On', type: 'datetime', exportOnly: true },
    { key: 'bankSettlementId', header: 'Bank Settlement Id', exportOnly: true },
    { key: 'bankSettlementUtr', header: 'Bank UTR', exportOnly: true },
    { key: 'check', header: '', actions: true, width: '150px' }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { sort: { key: 'createdAt', direction: 'desc' } });
  protected readonly stats = computed<ReportStat[]>(() => {
    const of = (s: RechargeAttemptStatus) => {
      const rows = this.grid.shown().filter((a) => a.status === s);
      return `${rows.length} · ${rupees(rows.reduce((t, a) => t + Number(a.amount), 0))}`;
    };
    return [
      { icon: 'receipt_long', label: 'Recharges', value: String(this.grid.shown().length) },
      { icon: 'check_circle', label: 'Success', value: of('SUCCESS') },
      { icon: 'pending_actions', label: 'Pending', value: of('PENDING') },
      { icon: 'error_outline', label: 'Failed', value: of('FAILED') }
    ];
  });

  ngOnInit(): void {
    if (!this.perms.canAccess({ roles: VIEWERS, permissions: ['WALLET_READ', 'WALLET_SEARCH'] })) {
      this.router.navigate(['/unauthorized']); return;
    }
    this.breadcrumb.set([{ label: 'Finance' }, { label: 'Branch Wallet', route: '/finance/branch-wallet' },
      { label: 'Recharge Report' }]);
    this.load();
  }

  load(): void {
    this.data.load(loadAllRows((q) => this.service.rechargeAttempts(q), {
      sort: 'createdAt,desc', status: this.status() ?? undefined, mode: this.mode() ?? undefined, search: this.search() || undefined,
      fromDate: this.dates.from() || undefined, toDate: this.dates.to() || undefined
    }, 'createdDate'));
  }

  reset(): void {
    this.status.set(null);
    this.mode.set(null);
    this.search.set('');
    this.resets.update((n) => n + 1);
    this.grid.clearFilters();
    this.load();
  }

  reload() { this.load(); }

  /** Razorpay recharge for the caller's own branch wallet, right from the report. An admin has no
   *  branch of their own — they pick the branch on Branch Wallet instead. The report reloads
   *  afterwards whatever happened, since even a cancelled checkout leaves a row behind. */
  recharge(): void {
    this.opening.set(true);
    this.service.get().subscribe({
      next: (w) => {
        this.opening.set(false);
        this.dialog.open(RechargeDialog, {
          autoFocus: false, panelClass: 'app-dialog',
          data: { branchId: w.branchId, walletName: w.branchName || w.walletNumber, currency: w.currency }
        }).afterClosed().subscribe(() => this.load());
      },
      error: () => {
        this.opening.set(false);
        this.notify.info('Choose the branch to recharge on the Branch Wallet page.');
        this.router.navigate(['/finance/branch-wallet']);
      }
    });
  }

  /** Asks the gateway about one pending attempt right now, then reports what became of it. */
  check(a: RechargeAttempt): void {
    this.checkingId.set(a.id);
    this.service.checkRechargeAttempt(a.id).subscribe({
      next: (r) => {
        this.checkingId.set(null);
        this.data.rows.update((rows) => rows.map((x) => (x.id === r.id ? r : x)));
        if (a.status === 'SUCCESS') {
          if (r.bankSettlementStatus === 'SETTLED') this.notify.success(`Settled to bank — UTR ${r.bankSettlementUtr ?? 'not reported'}.`);
          else this.notify.info('Not settled yet — Razorpay has not paid this out to the bank.');
        } else if (r.status === 'SUCCESS') this.notify.success(`Payment received — ${this.money(r.amount)} credited to the wallet.`);
        else if (r.status === 'FAILED') this.notify.error(r.failureReason ?? 'The payment failed.');
        else this.notify.info('Still pending — the gateway has no completed payment for it yet.');
      },
      error: (e) => { this.checkingId.set(null); this.notify.error(e?.error?.message ?? 'Could not check the payment.'); }
    });
  }
  onSearch(t: string) { this.search.set(t); this.load(); }
  onMode(m: RechargeMode | null) { this.mode.set(m); this.load(); }
  onStatus(s: RechargeAttemptStatus | null) { this.status.set(s); this.load(); }

  label(s: RechargeAttemptStatus): string { return s.charAt(0) + s.slice(1).toLowerCase(); }
  money(n: number): string { return formatMoney(n); }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('wallet-recharge-report')} attempt(s).`); }
}
