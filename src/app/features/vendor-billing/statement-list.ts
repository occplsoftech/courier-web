import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { forkJoin } from 'rxjs';
import { Page } from '@core/models/page.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { BILLING_CSS } from './billing-styles';
import { today } from './rate-card-list';
import {
  STATEMENT_STATUSES, STATEMENT_STATUS_LABEL, StatementRow, StatementStatus, TdsRow, ToPay, financialYear, lastMonth, netLabel,
  periodLabel
} from './statement.model';
import { CostSplit, costSplit, monthRange } from './cost-line.model';
import { CostLineService } from './cost-line.service';
import { StatementService } from './statement.service';
import { BillingPartner } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

type Tab = 'statements' | 'to-pay' | 'tds';

/**
 * Vendor Billing → Statements: each partner's month of priced work and approved notes, with GST, TDS and what is owed
 * either way. Statements are drafted on the 1st for the month before; an admin can also draft them now. The To pay tab
 * builds the bank upload file; the TDS register lists what was deducted in a financial year.
 */
@Component({
  selector: 'app-statement-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule, RouterLink, UiPagination],
  template: `
    <div class="pg">
      <header class="page__head">
        <div><h1 class="text-h1">Billing &amp; Statements</h1>
          <p class="text-caption">Each partner's month: priced work and approved notes, GST, TDS, and the net to pay or receive.</p></div>
        <div class="head-acts">
          <a class="pill" routerLink="/vendor-billing/notes"><mat-icon>note_add</mat-icon> Notes and disputes</a>
        </div>
      </header>

      <nav class="tabs" aria-label="Statement views">
        <button type="button" class="tab" [class.on]="tab() === 'statements'" (click)="go('statements')">Statements</button>
        <button type="button" class="tab" [class.on]="tab() === 'to-pay'" (click)="go('to-pay')">To pay</button>
        <button type="button" class="tab" [class.on]="tab() === 'tds'" (click)="go('tds')">TDS register</button>
      </nav>

      @switch (tab()) {
        @case ('statements') {
          <section class="pay" aria-label="Payable">
            <div class="ptile"><span class="ptile__k">Vendor-side payable</span><b>{{ split() ? '₹' + (split()!.vendorSide | number: '1.2-2') : '—' }}</b>
              <span class="sub">Pickup, delivery, RTO and reverse work</span></div>
            <div class="ptile"><span class="ptile__k">Co-loader payable</span><b>{{ split() ? '₹' + (split()!.coLoader | number: '1.2-2') : '—' }}</b>
              <span class="sub">Manifest transport</span></div>
            <a class="ptile" [class.ptile--warn]="(split()?.waiting ?? 0) > 0" routerLink="/vendor-billing/cost-lines"><span class="ptile__k">Pending verification</span>
              <b>{{ split() ? split()!.waiting : '—' }}</b> <span class="sub">Line(s) with no final price yet</span></a>
            <p class="sub pay__n">Work done in {{ filter().period ? period(filter().period) : 'every month' }}@if (partnerName(); as n) { by {{ n }} }, priced from the rate cards,
              before GST, TDS and notes. Each handover is charged once.</p>
          </section>
          <section class="card">
            <h2>Draft statements</h2>
            <div class="filters">
              <label class="fld"><span>Month</span>
                <input class="in" type="month" aria-label="Month to draft" [max]="latest" [value]="genPeriod()" (change)="genPeriod.set($any($event.target).value)" /></label>
              <label class="fld"><span>Partner</span>
                <select class="in" aria-label="Partner to draft for" [value]="genPartner()" (change)="genPartner.set($any($event.target).value)">
                  <option value="">Every partner with work</option>
                  @for (p of partners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
                </select></label>
              <button type="button" class="pill pill--main" [disabled]="busy() || !genPeriod()" (click)="generate()"><mat-icon>post_add</mat-icon> Draft statements</button>
            </div>
            <p class="sub">A month can be billed once it is over. Drafting again only adds partners who have no statement yet; work priced
              later goes on next month's statement. Drafts are also made automatically on the 1st.</p>
          </section>

          <section class="card">
            <div class="filters">
              <label class="fld"><span>Month</span>
                <input class="in" type="month" aria-label="Month" [value]="filter().period" (change)="set({ period: $any($event.target).value })" /></label>
              <label class="fld"><span>Partner</span>
                <select class="in" aria-label="Partner" [value]="filter().partnerId" (change)="set({ partnerId: $any($event.target).value })">
                  <option value="">All partners</option>
                  @for (p of partners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
                </select></label>
              <label class="fld"><span>Status</span>
                <select class="in" aria-label="Status" [value]="filter().status" (change)="set({ status: $any($event.target).value })">
                  <option value="">All statuses</option>
                  @for (s of statuses; track s) { <option [value]="s">{{ statusLabel[s] }}</option> }
                </select></label>
            </div>
            @if (loading()) { <p class="muted">Loading…</p> }
            @else if (!page()?.content?.length) { <p class="muted">No statements match. Draft the month above once it is over.</p> }
            @else {
              <table class="t">
                <thead><tr><th>Statement</th><th>Partner</th><th class="num">Lines</th><th class="num">Taxable</th><th class="num">GST to partner</th>
                  <th class="num">TDS</th><th class="num">Net</th><th>Status</th></tr></thead>
                <tbody>@for (s of page()!.content; track s.id) {
                  <tr class="row" tabindex="0" (click)="open(s)" (keydown.enter)="open(s)">
                    <td><b>{{ s.statementNo }}</b><div class="sub">{{ period(s.period) }}</div></td>
                    <td>{{ s.partnerName }}</td>
                    <td class="num">{{ s.lineCount }}</td>
                    <td class="num">₹{{ s.taxable | number: '1.2-2' }}</td>
                    <td class="num">₹{{ s.forwardGst | number: '1.2-2' }}</td>
                    <td class="num">₹{{ s.tdsAmount | number: '1.2-2' }}</td>
                    <td class="num"><b>₹{{ abs(s.net) | number: '1.2-2' }}</b><div class="sub" [class.warn]="s.net < 0">{{ net(s.net) }}</div></td>
                    <td><span class="st" [attr.data-s]="s.status">{{ statusLabel[s.status] }}</span>
                      @if (s.dueDate && s.status === 'APPROVED') { <div class="sub">due {{ s.dueDate | date: 'd MMM' }}</div> }</td>
                  </tr>
                }</tbody>
              </table>
              @if (page()!.totalPages > 1) { <app-pagination [page]="page()!" (pageChange)="set({ page: $event }, false)" /> }
            }
          </section>
        }

        @case ('to-pay') {
          <section class="card">
            <h2>Approved and waiting for payment</h2>
            @if (!toPay()) { <p class="muted">Loading…</p> }
            @else if (!toPay()!.length) { <p class="muted">Nothing is waiting: every approved statement has been paid.</p> }
            @else {
              <table class="t">
                <thead><tr><th><input type="checkbox" aria-label="Choose every statement with a bank account" [checked]="allPicked()" (change)="pickAll($any($event.target).checked)" /></th>
                  <th>Statement</th><th>Partner</th><th>Pay to</th><th class="num">Amount</th><th>Due</th></tr></thead>
                <tbody>@for (r of toPay()!; track r.statementId) {
                  <tr>
                    <td><input type="checkbox" [attr.aria-label]="'Choose ' + r.statementNo" [disabled]="!r.hasBank" [checked]="picked().has(r.statementId)" (change)="pick(r.statementId)" /></td>
                    <td><a [routerLink]="['/vendor-billing/statements', r.statementId]">{{ r.statementNo }}</a><div class="sub">{{ period(r.period) }}</div></td>
                    <td>{{ r.partnerName }}</td>
                    <td>@if (r.hasBank) { {{ r.accountHolder }}<div class="sub">{{ r.accountMasked }} · {{ r.ifsc }}</div> }
                      @else { <span class="warn">No approved bank account</span> }</td>
                    <td class="num">₹{{ r.net | number: '1.2-2' }}</td>
                    <td class="nw" [class.bad]="overdue(r)">{{ r.dueDate ? (r.dueDate | date: 'd MMM y') : '—' }}</td>
                  </tr>
                }</tbody>
                <tfoot><tr><td></td><td colspan="3">{{ picked().size }} chosen</td><td class="num">₹{{ pickedTotal() | number: '1.2-2' }}</td><td></td></tr></tfoot>
              </table>
              <div class="head-acts" style="margin-top: 14px">
                <button type="button" class="pill pill--main" [disabled]="busy() || !picked().size" (click)="bankFile()"><mat-icon>download</mat-icon> Bank upload file</button>
                <span class="sub">Upload the file to the bank, then record each payment on its statement with the bank reference.</span>
              </div>
            }
          </section>
        }

        @case ('tds') {
          <section class="card">
            <div class="filters">
              <label class="fld"><span>Financial year</span>
                <select class="in" aria-label="Financial year" [value]="fy()" (change)="loadTds(+$any($event.target).value)">
                  @for (y of years; track y) { <option [value]="y">{{ y }}–{{ (y + 1) % 100 }}</option> }
                </select></label>
              <button type="button" class="pill" [disabled]="!tds()?.length" (click)="exportTds()"><mat-icon>download</mat-icon> Download</button>
            </div>
            @if (!tds()) { <p class="muted">Loading…</p> }
            @else if (!tds()!.length) { <p class="muted">No TDS was deducted on approved statements in this year.</p> }
            @else {
              <table class="t">
                <thead><tr><th>Statement</th><th>Partner</th><th>PAN</th><th>Section</th><th class="num">Rate</th><th class="num">On</th><th class="num">TDS</th><th>Paid</th></tr></thead>
                <tbody>@for (r of tds()!; track r.statementNo) {
                  <tr><td>{{ r.statementNo }}<div class="sub">{{ period(r.period) }}</div></td><td>{{ r.partnerName }}</td>
                    <td>{{ r.pan || 'No PAN' }}</td><td>{{ r.section }}</td><td class="num">{{ r.rate }}%</td>
                    <td class="num">₹{{ r.base | number: '1.2-2' }}</td><td class="num">₹{{ r.tds | number: '1.2-2' }}</td>
                    <td class="nw">{{ r.paidOn ? (r.paidOn | date: 'd MMM y') : statusLabel[r.status] }}</td></tr>
                }</tbody>
                <tfoot><tr><td colspan="6">Total</td><td class="num">₹{{ tdsTotal() | number: '1.2-2' }}</td><td></td></tr></tfoot>
              </table>
            }
          </section>
        }
      }
    </div>
  `,
  styles: [`
    .pay { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; } .pay__n { grid-column: 1 / -1; margin: 0; }
    .ptile { display: flex; flex-direction: column; gap: 4px; padding: 16px; border: 1px solid var(--surface-border); border-radius: var(--r-card); background: var(--surface); box-shadow: var(--shadow-clay-sm); color: var(--content-fg); text-decoration: none; }
    .ptile b { font: 700 24px var(--font-sans); } .ptile__k { color: var(--content-muted); font: 600 13px var(--font-sans); text-transform: uppercase; letter-spacing: .04em; }
    .ptile--warn { border-color: #e0a800; background: #fff9e8; }
    @media (max-width: 900px) { .pay { grid-template-columns: 1fr; } }
  `, BILLING_CSS]
})
export class StatementList {
  private readonly service = inject(StatementService);
  private readonly costApi = inject(CostLineService);
  private readonly partnersApi = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  private readonly on = today();
  protected readonly latest = lastMonth(this.on);
  protected readonly statuses = STATEMENT_STATUSES;
  protected readonly statusLabel = STATEMENT_STATUS_LABEL;
  protected readonly years = [0, 1, 2, 3].map((n) => financialYear(this.on) - n);
  protected readonly period = periodLabel;
  protected readonly net = netLabel;
  protected readonly abs = Math.abs;

  protected readonly tab = signal<Tab>('statements');
  protected readonly partners = signal<BillingPartner[]>([]);
  protected readonly filter = signal<{ period: string; status: StatementStatus | ''; partnerId: string; page: number }>(
    { period: this.latest, status: '', partnerId: '', page: 0 });
  protected readonly page = signal<Page<StatementRow> | null>(null);
  protected readonly loading = signal(true);
  /** What the chosen month's work costs; null while loading or when it could not be read. */
  protected readonly split = signal<CostSplit | null>(null);
  protected readonly partnerName = computed(() => this.partners().find((p) => p.id === this.filter().partnerId)?.name ?? '');
  protected readonly busy = signal(false);
  protected readonly genPeriod = signal(this.latest);
  protected readonly genPartner = signal('');
  protected readonly toPay = signal<ToPay[] | null>(null);
  protected readonly picked = signal<Set<string>>(new Set());
  protected readonly fy = signal(financialYear(this.on));
  protected readonly tds = signal<TdsRow[] | null>(null);

  protected readonly pickedTotal = computed(() => (this.toPay() ?? []).filter((r) => this.picked().has(r.statementId))
    .reduce((s, r) => Math.round((s + r.net) * 100) / 100, 0));
  protected readonly allPicked = computed(() => {
    const can = (this.toPay() ?? []).filter((r) => r.hasBank);
    return can.length > 0 && can.every((r) => this.picked().has(r.statementId));
  });
  protected readonly tdsTotal = computed(() => (this.tds() ?? []).reduce((s, r) => Math.round((s + r.tds) * 100) / 100, 0));

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor' }, { label: 'Billing & Statements' }]);
    this.partnersApi.list().subscribe({ next: (p) => this.partners.set([...p].sort((a, b) => a.name.localeCompare(b.name))), error: () => undefined });
    this.load();
    this.loadSplit();
  }

  protected go(t: Tab): void {
    this.tab.set(t);
    if (t === 'to-pay') this.loadToPay();
    if (t === 'tds') this.loadTds(this.fy());
  }

  protected set(change: Partial<{ period: string; status: StatementStatus | ''; partnerId: string; page: number }>, resetPage = true): void {
    this.filter.update((f) => ({ ...f, ...change, ...(resetPage ? { page: 0 } : {}) }));
    this.load();
    if ('period' in change || 'partnerId' in change) this.loadSplit();
  }

  private loadSplit(): void {
    const { period, partnerId } = this.filter();
    const f = { partnerId, leg: '' as const, status: '' as const, ...monthRange(period, this.on), q: '', page: 0 };
    this.split.set(null);
    forkJoin([this.costApi.search(f), this.costApi.search({ ...f, leg: 'LINEHAUL' })]).subscribe({
      next: ([all, haul]) => {
        const now = this.filter();
        if (now.period === period && now.partnerId === partnerId) this.split.set(costSplit(all.totals, haul.totals));
      },
      error: () => undefined
    });
  }

  private load(): void {
    this.loading.set(true);
    this.service.search(this.filter()).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loading.set(false); this.notify.error(e.error?.message ?? 'Could not load the statements.'); }
    });
  }

  protected open(s: StatementRow): void { this.router.navigate(['/vendor-billing/statements', s.id]); }

  protected generate(): void {
    const p = this.genPeriod();
    if (p > this.latest) { this.notify.error(`${periodLabel(p)} can be billed once it is over.`); return; }
    this.busy.set(true);
    this.service.generate(p, this.genPartner() || undefined).subscribe({
      next: (g) => {
        this.busy.set(false);
        const parts = [`${g.created} statement(s) drafted for ${periodLabel(g.period)}`];
        if (g.existing) parts.push(`${g.existing} already drafted`);
        if (g.unpriced) parts.push(`${g.unpriced} line(s) still unpriced and left out — price them on DRS / Manifest Activities`);
        if (g.created || g.existing) this.notify.success(parts.join('; ') + '.');
        else this.notify.error(`Nothing to bill for ${periodLabel(g.period)}${g.unpriced ? `: ${g.unpriced} line(s) are still unpriced` : ''}.`);
        this.set({ period: g.period });
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not draft the statements.'); }
    });
  }

  private loadToPay(): void {
    this.toPay.set(null);
    this.service.toPay().subscribe({
      next: (r) => { this.toPay.set(r); this.picked.set(new Set()); },
      error: (e: HttpErrorResponse) => { this.toPay.set([]); this.notify.error(e.error?.message ?? 'Could not load what is to pay.'); }
    });
  }

  protected pick(id: string): void {
    this.picked.update((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  protected pickAll(on: boolean): void {
    this.picked.set(new Set(on ? (this.toPay() ?? []).filter((r) => r.hasBank).map((r) => r.statementId) : []));
  }
  protected overdue(r: ToPay): boolean { return !!r.dueDate && r.dueDate < this.on; }

  protected bankFile(): void {
    this.busy.set(true);
    this.service.bankFile([...this.picked()]).subscribe({
      next: (b) => {
        this.busy.set(false);
        const url = URL.createObjectURL(b);
        const a = document.createElement('a');
        a.href = url;
        a.download = `partner-payments-${this.on}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => { this.busy.set(false); this.notify.error('Could not make the bank file.'); }
    });
  }

  protected loadTds(fy: number): void {
    this.fy.set(fy);
    this.tds.set(null);
    this.service.tds(fy).subscribe({
      next: (r) => this.tds.set(r),
      error: (e: HttpErrorResponse) => { this.tds.set([]); this.notify.error(e.error?.message ?? 'Could not load the TDS register.'); }
    });
  }

  protected exportTds(): void {
    downloadCsv(`tds-register-${this.fy()}-${(this.fy() + 1) % 100}.csv`,
      ['Statement', 'Month', 'Partner', 'PAN', 'Section', 'Rate %', 'Amount paid or credited', 'TDS', 'Paid on'],
      (this.tds() ?? []).map((r) => [r.statementNo, r.period, r.partnerName, r.pan, r.section, r.rate, r.base, r.tds, r.paidOn]), [6, 7]);
  }
}
