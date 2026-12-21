import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { downloadCsv } from '@shared/utils/csv-export.util';
import {
  CashHandover, CashHandoverKind, PerformanceDetailRow, PerformanceQuery, UserPerformanceRow, UserPerformanceService
} from './user-performance.service';
import { CashHandoverDialog, CashHandoverDialogData } from './cash-handover-dialog';
import { todayIst } from './user-performance-report';

export type PettyPeriod = 'today' | 'week' | 'month' | 'custom';

/** One shipment whose cash the user took: paid at the booking counter, or collected on delivery. */
export interface CashShipment {
  at: string | null; day: string; shipmentNumber: string; how: 'BOOKING' | 'DELIVERY'; paymentMode: string;
  status: 'COLLECTED' | 'NOT_PAID' | 'CANCELLED'; amount: number;
}

const PREVIEW = 5;

/** yyyy-MM-dd of the Monday (IST) of the week holding `today`. */
export function weekStart(today: string): string {
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * My Petty Cash (owner, 2026-12-09, design option B): the signed-in user's own cash on one page. Four figures (cash in
 * hand now, cash collected, handed over, expenses), then three lists for the period: shipments whose cash they took,
 * their cash handovers (and cash handed to them), and their expenses, each with its status. Built from the Petty Cash
 * report's own row and its drill-downs plus the handovers list, which the backend already narrows to the caller.
 */
@Component({
  selector: 'app-my-petty-cash',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, MatIconModule, UiButton],
  template: `
    <div class="mpc">
      <header class="mpc__head">
        <div>
          <h1 class="text-h1">My Petty Cash</h1>
          <p class="text-caption">{{ auth.displayName() }} · cash you collected, handed over and spent</p>
        </div>
        <div class="mpc__ctrls">
          <div class="seg" role="group" aria-label="Period">
            @for (p of periods; track p.key) {
              <button type="button" [class.on]="period() === p.key" [attr.aria-pressed]="period() === p.key"
                      (click)="setPeriod(p.key)" [attr.data-period]="p.key">{{ p.label }}</button>
            }
          </div>
          @if (period() === 'custom') {
            <label class="dfld">From <input type="date" aria-label="From" [value]="from()" [max]="to()" (change)="onFrom($event)" /></label>
            <label class="dfld">To <input type="date" aria-label="To" [value]="to()" [min]="from()" [max]="today" (change)="onTo($event)" /></label>
          }
          <app-button variant="stroked" icon="download" [disabled]="!loaded()" (pressed)="exportCsv()">Excel</app-button>
          <app-button variant="stroked" icon="receipt_long" [disabled]="!canSubmit" (pressed)="addExpense()" data-expense>Add expense</app-button>
          <app-button icon="payments" [disabled]="!canSubmit" (pressed)="handOver()" data-handover>Cash handover</app-button>
        </div>
      </header>

      @if (!canSubmit) {
        <p class="empty">My Petty Cash is for users placed at a branch. You are not placed at one.</p>
      } @else {
        <section class="cards" aria-label="Summary">
          <div class="card card--dark" data-card="in-hand">
            <span class="card__l">Cash in hand now</span>
            <span class="card__v">{{ money(row()?.closingOutstanding) }}</span>
            <span class="card__s">{{ money(free()) }} free to hand over</span>
          </div>
          <div class="card" style="--c:#3b4bd8" data-card="collected">
            <span class="card__l">Cash collected (shipments)</span>
            <span class="card__v">{{ money(row()?.cashCollected) }}</span>
            <span class="card__s">{{ collectedCount() }} shipment{{ collectedCount() === 1 ? '' : 's' }}</span>
          </div>
          <div class="card" style="--c:var(--brand-600, #d61f45)" data-card="handed">
            <span class="card__l">Handed over</span>
            <span class="card__v">{{ money(row()?.handedOver) }}</span>
            <span class="card__s">approved · {{ money(row()?.awaitingApproval) }} waiting</span>
          </div>
          <div class="card" style="--c:#b45309" data-card="expenses">
            <span class="card__l">Expenses</span>
            <span class="card__v">{{ money(row()?.expenses ?? 0) }}</span>
            <span class="card__s">approved · {{ money(rejectedExpenses()) }} rejected</span>
          </div>
        </section>
        @if (row()) {
          <p class="sum" data-sum>Opening {{ money(row()!.openingOutstanding) }} + collected {{ money(row()!.cashCollected) }}
            @if (row()!.cashGiven) { + sent by admin {{ money(row()!.cashGiven) }} }
            @if (row()!.cashTaken) { − debited by admin {{ money(row()!.cashTaken) }} }
            − handed over {{ money(row()!.handedOver) }} − expenses {{ money(row()!.expenses ?? 0) }}
            = <b>{{ money(row()!.closingOutstanding) }}</b> in hand</p>
        }

        <!-- 1. shipments -->
        <section class="sec" data-section="shipments">
          <div class="sec__h">
            <h2><span class="ic ic--s"><mat-icon>inventory_2</mat-icon></span>Shipments (cash)</h2>
            <span class="sec__t">{{ collectedCount() }} collected · Total <b>{{ money(row()?.cashCollected) }}</b></span>
          </div>
          <div class="tbl">
            <table>
              <thead><tr><th>Date</th><th>Shipment no.</th><th>Collected</th><th>Mode</th><th>Status</th><th class="r">Amount</th></tr></thead>
              <tbody>
                @for (s of shown(shipments(), 'shipments'); track s.shipmentNumber + s.how) {
                  <tr [class.muted]="s.status !== 'COLLECTED'">
                    <td>{{ when(s.at, s.day) }}</td>
                    <td><b>{{ s.shipmentNumber }}</b></td>
                    <td>{{ s.how === 'BOOKING' ? 'At booking' : 'On delivery' }}</td>
                    <td>{{ s.paymentMode }}</td>
                    <td><span [class]="'chip chip--' + shipmentTone(s)">{{ shipmentStatus(s) }}</span></td>
                    <td class="r">{{ money(s.amount) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="none">{{ loading() ? 'Loading…' : 'No cash shipments in this period.' }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (shipments().length > preview) { <button type="button" class="more" (click)="toggle('shipments')">{{ moreLabel(shipments().length, 'shipments') }}</button> }
        </section>

        <!-- 2. handovers -->
        <section class="sec" data-section="handovers">
          <div class="sec__h">
            <h2><span class="ic ic--h"><mat-icon>swap_horiz</mat-icon></span>Cash handovers</h2>
            <span class="sec__t">Approved <b>{{ money(sumOf(handovers(), 'APPROVED')) }}</b> · Waiting <b>{{ money(sumOf(handovers(), 'PENDING')) }}</b></span>
          </div>
          <div class="tbl">
            <table>
              <thead><tr><th>Date</th><th>Handed to</th><th>Mode</th><th>Reference / proof</th><th>Status</th><th class="r">Amount</th></tr></thead>
              <tbody>
                @for (h of shown(handovers(), 'handovers'); track h.id) {
                  <tr [class.muted]="h.status !== 'APPROVED'" [class.incoming]="incoming(h)" [attr.data-debit]="debited(h) ? '' : null">
                    <td>{{ when(h.submittedAt, h.handoverDate) }}</td>
                    <td>@if (debited(h)) { <span class="dir">Debited by</span> {{ h.userName || 'admin' }} }
                      @else if (incoming(h)) { <span class="dir">From</span> {{ h.userName || 'a colleague' }} } @else { {{ h.toUserName || 'Branch desk' }} }</td>
                    <td>{{ modeLabel(h) }}</td>
                    <td>{{ h.reference || h.shipmentNumber || (debited(h) ? h.remarks : null) || '—' }}
                      @if (h.proofImageUrl) { · <button type="button" class="link" (click)="viewProof(h)">view proof</button> }</td>
                    <td><span [class]="'chip chip--' + tone(h)">{{ statusLabel(h) }}</span>
                      @if (canDecide(h)) {
                        <span class="acts">
                          <button type="button" class="act act--ok" [disabled]="busy() === h.id" (click)="approve(h)" data-approve
                                  [attr.aria-label]="'Approve ' + money(h.amount) + ' from ' + (h.userName || 'a colleague')">Approve</button>
                          <button type="button" class="act act--bad" [disabled]="busy() === h.id" (click)="reject(h)" data-reject
                                  [attr.aria-label]="'Reject ' + money(h.amount) + ' from ' + (h.userName || 'a colleague')">Reject</button>
                        </span>
                      }</td>
                    <td class="r">{{ debited(h) ? '−' : incoming(h) ? '+' : '' }}{{ money(h.amount) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="none">{{ loading() ? 'Loading…' : 'No handovers in this period.' }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (handovers().length > preview) { <button type="button" class="more" (click)="toggle('handovers')">{{ moreLabel(handovers().length, 'handovers') }}</button> }
        </section>

        <!-- 3. expenses -->
        <section class="sec" data-section="expenses">
          <div class="sec__h">
            <h2><span class="ic ic--e"><mat-icon>receipt_long</mat-icon></span>Expenses</h2>
            <span class="sec__t">Approved <b>{{ money(sumOf(expenses(), 'APPROVED')) }}</b> · Rejected <b>{{ money(rejectedExpenses()) }}</b></span>
          </div>
          <div class="tbl">
            <table>
              <thead><tr><th>Date</th><th>Spent on</th><th>Note</th><th>Bill</th><th>Status</th><th class="r">Amount</th></tr></thead>
              <tbody>
                @for (h of shown(expenses(), 'expenses'); track h.id) {
                  <tr [class.muted]="h.status !== 'APPROVED'">
                    <td>{{ when(h.submittedAt, h.handoverDate) }}</td>
                    <td>{{ h.categoryLabel || h.category || 'Expense' }}</td>
                    <td>{{ h.remarks || '—' }}</td>
                    <td>@if (h.proofImageUrl) { <button type="button" class="link" (click)="viewProof(h)">view</button> } @else { — }</td>
                    <td><span [class]="'chip chip--' + tone(h)">{{ statusLabel(h) }}</span></td>
                    <td class="r">{{ money(h.amount) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="none">{{ loading() ? 'Loading…' : 'No expenses in this period.' }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (expenses().length > preview) { <button type="button" class="more" (click)="toggle('expenses')">{{ moreLabel(expenses().length, 'expenses') }}</button> }
        </section>
      }
    </div>
  `,
  styles: [`
    .mpc { display:flex; flex-direction:column; gap:18px; }
    .mpc__head { display:flex; justify-content:space-between; align-items:flex-end; gap:16px; flex-wrap:wrap; }
    .mpc__head h1 { margin:0; }
    .mpc__ctrls { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
    .seg { display:flex; background:var(--surface-card, #fff); border:1px solid var(--surface-border); border-radius:var(--r-pill); padding:4px; }
    .seg button { border:0; background:none; padding:7px 14px; border-radius:var(--r-pill); font:600 15px var(--font-sans);
      color:var(--content-muted); cursor:pointer; }
    .seg button.on { background:var(--content-fg); color:var(--surface-card, #fff); }
    .dfld { display:flex; align-items:center; gap:6px; font:600 15px var(--font-sans); color:var(--content-muted); }
    .dfld input { height:38px; border:1px solid var(--surface-border); border-radius:var(--r-field); padding:0 10px;
      background:var(--surface-card, #fff); color:var(--content-fg); font:500 15px var(--font-sans); }
    .cards { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:14px; }
    @media (max-width:1100px){ .cards { grid-template-columns:repeat(2, minmax(0,1fr)); } }
    @media (max-width:560px){
      .cards { grid-template-columns:repeat(2, minmax(0,1fr)); gap:10px; }
      .card--dark, .card:last-child { grid-column:1 / -1; }
      .card { padding:12px 14px; } .card__v { font-size:22px; } .card--dark .card__v { font-size:30px; }
      .mpc__ctrls app-button { flex:1 1 auto; }
    }
    .card { display:flex; flex-direction:column; gap:4px; padding:16px 18px; border-radius:18px; background:var(--surface-card, #fff);
      border-top:4px solid var(--c, var(--surface-border)); box-shadow:var(--shadow-clay-sm); }
    .card--dark { background:linear-gradient(155deg,#1e1b3a,#3a3570); color:#fff; border-top-color:#1e1b3a; }
    .card__l { font:500 15px var(--font-sans); color:var(--content-muted); }
    .card__v { font:700 28px var(--font-sans); }
    .card__s { font:500 14px var(--font-sans); color:var(--content-muted); }
    .card--dark .card__l, .card--dark .card__s { color:#c9c6e6; }
    .sum { margin:-6px 0 0; font:500 15px var(--font-sans); color:var(--content-muted); }
    .sum b { color:var(--content-fg); }
    .sec { background:var(--surface-card, #fff); border-radius:20px; padding:18px 20px; box-shadow:var(--shadow-clay-sm); }
    .sec__h { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:10px; }
    .sec__h h2 { margin:0; display:flex; align-items:center; gap:10px; font:700 19px var(--font-sans); color:var(--content-fg); }
    .sec__t { font:500 15px var(--font-sans); color:var(--content-muted); }
    .sec__t b { color:var(--content-fg); }
    .ic { width:32px; height:32px; border-radius:10px; display:grid; place-items:center; }
    .ic mat-icon { font-size:19px; width:19px; height:19px; }
    .ic--s { background:#ebedfd; color:#3b4bd8; } .ic--h { background:#fde7ee; color:#d61f45; } .ic--e { background:#fdf3e2; color:#b45309; }
    .tbl { overflow:auto; }
    table { border-collapse:collapse; width:100%; font:400 15px var(--font-sans); color:var(--content-fg); }
    th { text-align:left; font:500 13px var(--font-sans); text-transform:uppercase; letter-spacing:.04em; color:var(--content-muted);
      padding:10px 8px; border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    td { padding:11px 8px; border-bottom:1px solid var(--surface-border); vertical-align:middle; }
    .r { text-align:right; white-space:nowrap; }
    tr.muted td.r { color:var(--content-muted); font-weight:400; }
    td.r { font-weight:600; }
    tr.incoming td.r { color:var(--success, #047857); }
    .dir { font:600 13px var(--font-sans); color:var(--success, #047857); }
    .none { text-align:center; color:var(--content-muted); padding:18px; }
    .chip { display:inline-block; padding:3px 10px; border-radius:var(--r-pill); font:600 13px var(--font-sans); white-space:nowrap; }
    .chip--ok { background:#e7f6ef; color:#047857; } .chip--auto { background:#e8f8f1; color:#05875f; }
    .chip--wait { background:#fdf3e2; color:#b45309; } .chip--bad { background:#fdeaea; color:#b91c1c; }
    .chip--muted { background:var(--surface-muted); color:var(--content-muted); }
    .link { border:0; background:none; padding:0; color:var(--brand-600); font:600 15px var(--font-sans); text-decoration:underline; cursor:pointer; }
    .more { display:block; margin:10px auto 0; border:0; background:none; color:var(--content-muted); font:600 15px var(--font-sans); cursor:pointer; }
    .acts { display:inline-flex; gap:6px; margin-left:8px; vertical-align:middle; }
    .act { border:1px solid currentColor; background:none; border-radius:var(--r-pill); padding:3px 12px; font:600 13px var(--font-sans); cursor:pointer; }
    .act--ok { color:#047857; } .act--ok:hover { background:#e7f6ef; }
    .act--bad { color:#b91c1c; } .act--bad:hover { background:#fdeaea; }
    .act:disabled { opacity:.5; cursor:default; }
    @media (max-width:560px){ .acts { display:flex; margin:6px 0 0; } }
    .empty { padding:24px; text-align:center; color:var(--content-muted); }
  `]
})
export class MyPettyCash implements OnInit {
  private readonly service = inject(UserPerformanceService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(MatDialog);
  private readonly dialogs = inject(DialogService);
  protected readonly auth = inject(AuthService);

  protected readonly periods: { key: PettyPeriod; label: string }[] = [
    { key: 'today', label: 'Today' }, { key: 'week', label: 'This week' }, { key: 'month', label: 'This month' }, { key: 'custom', label: 'Custom' }
  ];
  protected readonly preview = PREVIEW;
  protected readonly today = todayIst();
  private readonly selfId = this.auth.user()?.userId ?? null;
  private readonly branchId = this.auth.user()?.branchId ?? null;
  /** Company admin / finance: the API wants their branch named; everyone else is resolved to their own. */
  private readonly companyWide = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER]);
  protected readonly canSubmit = !!this.branchId && !!this.selfId;

  protected readonly period = signal<PettyPeriod>('week');
  protected readonly from = signal(weekStart(this.today));
  protected readonly to = signal(this.today);
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly row = signal<UserPerformanceRow | null>(null);
  protected readonly shipments = signal<CashShipment[]>([]);
  private readonly all = signal<CashHandover[]>([]);
  private readonly expanded = signal<Set<string>>(new Set());
  /** The handover being approved / rejected, so its buttons can't be pressed twice. */
  protected readonly busy = signal<string | null>(null);

  protected readonly handovers = computed(() => this.all().filter((h) => kindOf(h) !== 'EXPENSE'));
  protected readonly expenses = computed(() => this.all().filter((h) => kindOf(h) === 'EXPENSE' && h.userId === this.selfId));
  protected readonly collectedCount = computed(() => this.shipments().filter((s) => s.status === 'COLLECTED').length);
  protected readonly rejectedExpenses = computed(() => this.sumOf(this.expenses(), 'REJECTED'));
  protected readonly free = computed(() => {
    const r = this.row();
    return r ? Math.max(0, r.closingOutstanding - r.awaitingApproval) : 0;
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Finance' }, { label: 'My Petty Cash' }]);
    if (this.canSubmit) this.load();
  }

  setPeriod(p: PettyPeriod): void {
    this.period.set(p);
    if (p === 'today') { this.from.set(this.today); this.to.set(this.today); }
    if (p === 'week') { this.from.set(weekStart(this.today)); this.to.set(this.today); }
    if (p === 'month') { this.from.set(this.today.slice(0, 8) + '01'); this.to.set(this.today); }
    if (p !== 'custom') this.load();
  }

  onFrom(e: Event): void { const v = (e.target as HTMLInputElement).value; if (v) { this.from.set(v); this.load(); } }
  onTo(e: Event): void { const v = (e.target as HTMLInputElement).value; if (v) { this.to.set(v); this.load(); } }

  private query(): PerformanceQuery {
    return { branchId: this.companyWide ? this.branchId : null, from: this.from(), to: this.to(), attribution: 'WORK' };
  }

  load(): void {
    if (!this.canSubmit) return;
    const q = this.query();
    this.loading.set(true);
    this.expanded.set(new Set());
    forkJoin({
      report: this.service.report(q),
      counter: this.service.details(q, this.selfId, 'COUNTER').pipe(catchError(() => of([] as PerformanceDetailRow[]))),
      deliveries: this.service.details(q, this.selfId, 'DELIVERIES').pipe(catchError(() => of([] as PerformanceDetailRow[]))),
      handovers: this.service.listHandovers(q, this.selfId).pipe(catchError(() => of([] as CashHandover[])))
    }).subscribe({
      next: ({ report, counter, deliveries, handovers }) => {
        this.row.set(report.rows.find((r) => r.userId === this.selfId) ?? null);
        this.shipments.set(cashShipments(counter, deliveries));
        this.all.set([...handovers].sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '')));
        this.loading.set(false);
        this.loaded.set(true);
      },
      error: (e) => { this.loading.set(false); this.notify.error(e?.error?.message ?? 'Could not load your petty cash.'); }
    });
  }

  handOver(): void { this.openCashDialog('HANDOVER'); }
  addExpense(): void { this.openCashDialog('EXPENSE'); }

  private openCashDialog(kind: 'HANDOVER' | 'EXPENSE'): void {
    const data: CashHandoverDialogData = { branchId: this.companyWide ? this.branchId : null, outstanding: this.free(), today: this.today, kind };
    this.dialog.open(CashHandoverDialog, { data, autoFocus: false, panelClass: 'app-dialog' })
      .afterClosed().subscribe((saved: CashHandover | null) => { if (saved) this.load(); });
  }

  viewProof(h: CashHandover): void {
    if (h.proofImageUrl) this.dialogs.previewImage(h.proofImageUrl, `${this.modeLabel(h)} · ${this.money(h.amount)}`);
  }

  /**
   * Approve / reject from this page: only cash handed to you (or money sent to you) that is still waiting for you. Your
   * own handovers and expenses are decided by whoever they went to, so they keep their "Awaiting …" label.
   */
  protected canDecide(h: CashHandover): boolean { return h.status === 'PENDING' && this.incoming(h); }

  approve(h: CashHandover): void {
    this.dialogs.confirm({
      title: 'Approve handover', confirmLabel: 'Approve',
      message: `Approve ${this.money(h.amount)} from ${h.userName || 'a colleague'}? Confirm you have checked the proof and received the money.`
    }).subscribe((ok) => {
      if (!ok) return;
      this.busy.set(h.id);
      this.service.approveHandover(h.id).subscribe({
        next: () => { this.busy.set(null); this.notify.success('Handover approved.'); this.load(); },
        error: (e) => { this.busy.set(null); this.notify.error(e?.error?.message ?? 'Could not approve the handover.'); }
      });
    });
  }

  reject(h: CashHandover): void {
    this.dialogs.prompt({
      title: 'Reject handover', danger: true, confirmLabel: 'Reject', maxLength: 500, label: 'Reason',
      message: `Reject ${this.money(h.amount)} from ${h.userName || 'a colleague'}? They will see your reason and can send it again.`
    }).subscribe((reason) => {
      if (!reason) return;
      this.busy.set(h.id);
      this.service.rejectHandover(h.id, reason).subscribe({
        next: () => { this.busy.set(null); this.notify.success('Handover rejected.'); this.load(); },
        error: (e) => { this.busy.set(null); this.notify.error(e?.error?.message ?? 'Could not reject the handover.'); }
      });
    });
  }

  // ------------------------------------------------------------------------------------------------ view helpers

  protected shown<T>(list: T[], key: string): T[] {
    return this.expanded().has(key) ? list : list.slice(0, PREVIEW);
  }

  toggle(key: string): void {
    const next = new Set(this.expanded());
    if (next.has(key)) next.delete(key); else next.add(key);
    this.expanded.set(next);
  }

  protected moreLabel(n: number, key: string): string {
    return this.expanded().has(key) ? 'Show less ▴' : `Show all ${n} ▾`;
  }

  protected incoming(h: CashHandover): boolean {
    return h.userId !== this.selfId && h.toUserId === this.selfId && kindOf(h) !== 'CASH_TAKEN';
  }

  /** V279: a company admin took this off the signed-in user's petty cash. */
  protected debited(h: CashHandover): boolean { return kindOf(h) === 'CASH_TAKEN' && h.toUserId === this.selfId; }

  protected sumOf(list: CashHandover[], status: CashHandover['status']): number {
    return list.filter((h) => h.status === status && !this.incoming(h) && !this.debited(h)).reduce((s, h) => s + h.amount, 0);
  }

  protected modeLabel(h: CashHandover): string {
    if (kindOf(h) === 'UPI_BOOKING') return 'QR/UPI booking';
    // V247: money an admin sent; the app is in the remarks ("Sent by Google Pay · …").
    if (kindOf(h) === 'CASH_GIVEN') return /^Sent by ([^·]+)/.exec(h.remarks ?? '')?.[1].trim() || 'UPI';
    if (kindOf(h) === 'EXPENSE') return h.categoryLabel || 'Expense';
    if (kindOf(h) === 'CASH_TAKEN') return 'Debit';
    return h.mode === 'BANK_DEPOSIT' ? 'Bank deposit' : h.mode === 'UPI' ? 'UPI' : 'Cash';
  }

  protected statusLabel(h: CashHandover): string {
    switch (h.status) {
      case 'PENDING': return this.incoming(h) ? 'Waiting for you' : h.toUserName ? `Awaiting ${h.toUserName}` : 'Awaiting approval';
      case 'APPROVED': if (kindOf(h) === 'CASH_GIVEN') return this.incoming(h) ? 'Received' : 'Sent';
        if (kindOf(h) === 'CASH_TAKEN') return 'Debited';
        return isAuto(h) ? 'Auto-approved' : h.decidedByName ? `Approved by ${h.decidedByName}` : 'Approved';
      case 'REJECTED': return h.decisionRemarks ? `Rejected · ${h.decisionRemarks}` : 'Rejected';
      case 'VOIDED': return h.voidReason ? `Voided · ${h.voidReason}` : 'Voided';
    }
  }

  protected tone(h: CashHandover): string {
    switch (h.status) {
      case 'APPROVED': return isAuto(h) ? 'auto' : 'ok';
      case 'PENDING': return 'wait';
      case 'REJECTED': return 'bad';
      default: return 'muted';
    }
  }

  protected shipmentStatus(s: CashShipment): string {
    return s.status === 'COLLECTED' ? 'Cash collected' : s.status === 'CANCELLED' ? 'Cancelled' : 'Not paid yet';
  }

  protected shipmentTone(s: CashShipment): string {
    return s.status === 'COLLECTED' ? 'ok' : s.status === 'CANCELLED' ? 'muted' : 'wait';
  }

  protected when(at: string | null, day: string): string {
    const d = at ? new Date(at) : new Date(day + 'T00:00:00+05:30');
    const date = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' }).format(d);
    if (!at) return date;
    const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
    return `${date}, ${time}`;
  }

  protected money(v: number | null | undefined): string {
    if (v == null) return '—';
    return '₹' + new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(v);
  }

  exportCsv(): void {
    const rows: (string | number)[][] = [
      ...this.shipments().map((s) => ['Shipment', this.when(s.at, s.day), s.shipmentNumber,
        s.how === 'BOOKING' ? 'At booking' : 'On delivery', this.shipmentStatus(s), s.amount]),
      ...this.handovers().map((h) => [this.debited(h) ? 'Debited by admin' : kindOf(h) === 'CASH_GIVEN' ? (this.incoming(h) ? 'Money received from admin' : 'Money sent') : this.incoming(h) ? 'Handover received' : 'Handover', this.when(h.submittedAt, h.handoverDate),
        this.debited(h) ? `By ${h.userName ?? ''}` : this.incoming(h) ? `From ${h.userName ?? ''}` : (h.toUserName || 'Branch desk'),
        this.debited(h) ? `Debit · ${h.remarks ?? ''}` : this.modeLabel(h), this.statusLabel(h), this.debited(h) ? -h.amount : h.amount]),
      ...this.expenses().map((h) => ['Expense', this.when(h.submittedAt, h.handoverDate), h.categoryLabel || '', h.remarks || '',
        this.statusLabel(h), h.amount])
    ];
    downloadCsv(`my-petty-cash-${this.from()}-to-${this.to()}.csv`, ['Type', 'Date', 'Shipment / to', 'Detail', 'Status', 'Amount'], rows, [5]);
  }
}

function kindOf(h: CashHandover): CashHandoverKind { return h.kind ?? 'HANDOVER'; }

/** Approved on saving (petrol / tea, backend note "Auto-approved: …"). */
function isAuto(h: CashHandover): boolean {
  return h.status === 'APPROVED' && kindOf(h) === 'EXPENSE' && (h.decisionRemarks ?? '').startsWith('Auto-approved');
}

/** Cash taken at the booking counter (method CASH) and cash collected on delivery, newest first. */
export function cashShipments(counter: PerformanceDetailRow[], deliveries: PerformanceDetailRow[]): CashShipment[] {
  const booked: CashShipment[] = counter.filter((r) => r.type === 'CASH').map((r) => ({
    at: r.at, day: r.day, shipmentNumber: r.reference, how: 'BOOKING' as const, paymentMode: 'Cash',
    status: r.status === 'PAID' ? 'COLLECTED' as const : r.status === 'CANCELLED' ? 'CANCELLED' as const : 'NOT_PAID' as const,
    amount: r.amount
  }));
  const delivered: CashShipment[] = deliveries.filter((r) => r.status === 'DELIVERED' && r.amount > 0).map((r) => ({
    at: r.at, day: r.day, shipmentNumber: r.reference, how: 'DELIVERY' as const, paymentMode: r.type === 'TO_PAY' ? 'To pay (cash)' : r.type === 'COD' ? 'COD (cash)' : r.type,
    status: 'COLLECTED' as const, amount: r.amount
  }));
  return [...booked, ...delivered].sort((a, b) => (b.at ?? b.day).localeCompare(a.at ?? a.day));
}
