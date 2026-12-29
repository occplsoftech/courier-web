import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { map } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { WalletSummary } from '@core/models/wallet.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { BranchWalletService } from '@features/branch-wallet/branch-wallet.service';
import { ReportStat, ReportStats, rupees } from '@features/reports/report-filters';
import { ReportColumn, reportGrid } from '@features/reports/report-grid';
import { ReportRows } from '@features/reports/report-rows';
import { ReportTable } from '@features/reports/report-table';

/**
 * Finance Report — a branch-scoped caller (has `myBranchId`) sees their own wallet's
 * existing `summary()` (nothing new); a company-wide caller (`COMPANY_ADMIN`/
 * `FINANCE_USER`, no own branch) sees `companySummary()`'s one row per active branch plus
 * a summed total row. Read-only — recharge/credit/debit stay on Branch Wallet's own pages.
 */
@Component({
  selector: 'app-finance-report',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, UiButton, ReportStats, ReportTable],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Finance Report</h1>
          <p class="text-caption">Wallet position {{ myBranchId ? 'for your branch' : 'across every branch' }}.</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="refresh" (pressed)="load()">Refresh</app-button>
          @if (!myBranchId) {
            <app-button icon="download" [disabled]="data.loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
          }
        </div>
      </header>

      <app-report-stats [stats]="stats()" [loading]="data.loading()" />

      @if (!myBranchId) {
        <app-report-table [grid]="grid" [loading]="data.loading()" [progress]="data.progress()" [problem]="data.problem()"
                        label="Finance Report" noun="branch(es)"
                        emptyTitle="No branches" emptyHint="No active branch has a wallet yet." [clickable]="true" (rowClick)="view($event)">
          <ng-template #row let-w>
            <td>{{ w.branchName || '—' }}</td>
            <td class="mono">{{ w.branchCode || '—' }}</td>
            <td class="num">₹{{ w.availableBalance | number: '1.2-2' }}</td>
            <td class="num">₹{{ w.todayCredit | number: '1.2-2' }}</td>
            <td class="num">₹{{ w.todayDebit | number: '1.2-2' }}</td>
            <td class="num">₹{{ w.totalCredit | number: '1.2-2' }}</td>
            <td class="num">₹{{ w.totalDebit | number: '1.2-2' }}</td>
            <td class="num">{{ w.transactionCount }}</td>
          </ng-template>
        </app-report-table>
      } @else {
        <p class="text-caption hint">Full ledger and recharge live on
          <a (click)="router.navigate(['/finance/branch-wallet'])">Branch Wallet</a>.</p>
      }
    </div>
  `,
  styles: [`
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:12px; }
    .page__actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .mono { font:600 16px var(--font-mono, ui-monospace); color:var(--content-fg); }
    .num { text-align:right; }
    .hint { margin-top:12px; }
    .hint a { color:var(--brand-600); cursor:pointer; }
  `]
})
export class FinanceReport implements OnInit {
  private readonly service = inject(BranchWalletService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);
  protected readonly router = inject(Router);

  protected readonly myBranchId = this.auth.user()?.branchId ?? null;

  protected readonly data = new ReportRows<WalletSummary>();

  protected readonly columns: ReportColumn<WalletSummary>[] = [
    { key: 'branchName', header: 'Branch' },
    { key: 'branchCode', header: 'Code' },
    { key: 'availableBalance', header: 'Balance', type: 'money', total: true },
    { key: 'todayCredit', header: "Today's Credit", type: 'money', total: true },
    { key: 'todayDebit', header: "Today's Debit", type: 'money', total: true },
    { key: 'totalCredit', header: 'Lifetime Credit', type: 'money', total: true },
    { key: 'totalDebit', header: 'Lifetime Debit', type: 'money', total: true },
    { key: 'transactionCount', header: 'Entries', type: 'int', total: true }
  ];
  protected readonly grid = reportGrid(this.columns, () => this.data.rows(), { footer: true });
  protected readonly stats = computed<ReportStat[]>(() => [
    { icon: 'account_balance_wallet', label: this.myBranchId ? 'Balance' : 'Total Balance', value: rupees(this.grid.sum('availableBalance')) },
    { icon: 'south_west', label: "Today's Credit", value: rupees(this.grid.sum('todayCredit')) },
    { icon: 'north_east', label: "Today's Debit", value: rupees(this.grid.sum('todayDebit')) },
    { icon: 'savings', label: 'Lifetime Credit', value: rupees(this.grid.sum('totalCredit')) },
    { icon: 'payments', label: 'Lifetime Debit', value: rupees(this.grid.sum('totalDebit')) }
  ]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'Finance Report' }]);
    this.load();
  }

  load(): void {
    this.data.load(this.myBranchId ? this.service.summary(this.myBranchId).pipe(map((s) => [s])) : this.service.companySummary());
  }

  view(w: WalletSummary): void {
    if (!this.myBranchId) this.router.navigate(['/finance/branch-wallet'], { queryParams: { branchId: w.branchId } });
  }

  exportCsv(): void { this.notify.info(`Exported ${this.grid.export('finance-report')} branch row(s).`); }
}
