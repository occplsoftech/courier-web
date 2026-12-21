import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { RouterLink } from '@angular/router';
import { Page } from '@core/models/page.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { saveBlob } from '@shared/utils/blob-download.util';
import { today } from './rate-card-list';
import { StatementRow, StatementStatus } from './statement.model';
import { StatementService } from './statement.service';
import { BillingPartner } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

/** One line of the payable register. */
export interface PayableRow {
  id: string; statementNo: string; partner: string; amount: number; approval: string; bank: string; paid: number; balance: number;
  utr: string | null;
}

const APPROVED: StatementStatus[] = ['APPROVED', 'PAID'];

/** Approval column: Approved once the statement is approved (or paid), Pending while it waits, else not submitted yet. */
export function approvalLabel(s: StatementStatus): string {
  if (APPROVED.includes(s)) return 'Approved';
  return s === 'PENDING_APPROVAL' ? 'Pending' : 'Not submitted';
}

/**
 * Payments register rows. Only statements that owe the partner money (net above zero) are payables. A PAID statement counts
 * as fully paid; its UTR comes from `utrs` (statement id → bank reference).
 */
export function payableRows(statements: StatementRow[], partners: BillingPartner[], utrs: Record<string, string | null>): PayableRow[] {
  const bank = new Map(partners.map((p) => [p.id, !!p.activeBank]));
  return statements
    .filter((s) => s.net > 0 && s.status !== 'DRAFT' && s.status !== 'CARRIED' && s.status !== 'SETTLED')
    .map((s) => {
      const paid = s.status === 'PAID' ? s.net : 0;
      return {
        id: s.id, statementNo: s.statementNo, partner: s.partnerName ?? '', amount: s.net, approval: approvalLabel(s.status),
        bank: bank.get(s.partnerId) ? 'Verified' : 'Pending', paid, balance: s.net - paid, utr: utrs[s.id] ?? null
      };
    });
}

/**
 * Vendor Billing → Payments: approved payables, bank upload file and UTR. Reads the statements; a payment is still recorded
 * on the statement itself (the UTR is the bank's reference).
 */
@Component({
  selector: 'app-billing-payments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, RouterLink],
  template: `
    <div class="bp">
      <header class="page__head">
        <div><h1 class="text-h1">Payments</h1><p class="text-caption">Approved payables, bank upload and UTR reconciliation.</p></div>
        <div class="head-acts"><button type="button" class="pill pill--main" [disabled]="busy()" (click)="prepare()">Prepare bank file</button></div>
      </header>

      <div class="notice">Only approved statements with verified beneficiary bank details can enter the bank file. File generation does not mark invoices paid.
        Record bank confirmation and UTR on the statement before it is marked paid.</div>

      <section class="card"><b>Payment lifecycle</b>
        <p class="life"><span class="step">Statement approved</span> → <span class="step">Bank verified</span> → <span class="step">Bank file prepared</span> →
          <span class="step">Bank confirmation</span> → <span class="step ok">UTR recorded / Paid</span></p></section>

      <section class="card">
        <h2 class="h2">Payable register</h2>
        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (!rows().length) { <p class="muted">No statements are waiting for payment.</p> }
        @else {
          <div class="tw"><table class="t">
            <thead><tr><th>Statement</th><th>Partner</th><th class="r">Amount</th><th>Approval</th><th>Bank</th><th class="r">Paid</th><th class="r">Balance</th><th>UTR</th></tr></thead>
            <tbody>@for (r of rows(); track r.id) {
              <tr><td><a class="name" [routerLink]="['/vendor-billing/statements', r.id]">{{ r.statementNo }}</a></td><td>{{ r.partner }}</td>
                <td class="r">₹{{ r.amount | number: '1.2-2' }}</td><td>{{ r.approval }}</td><td>{{ r.bank }}</td>
                <td class="r">₹{{ r.paid | number: '1.2-2' }}</td><td class="r">₹{{ r.balance | number: '1.2-2' }}</td><td>{{ r.utr || '—' }}</td></tr>
            }</tbody>
          </table></div>
        }
      </section>
    </div>
  `,
  styles: [`
    .bp { display: flex; flex-direction: column; gap: 16px; } .head-acts { display: flex; gap: 10px; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 20px; box-shadow: var(--shadow-clay-sm); }
    .notice { background: #eff5ff; color: #3c5d96; padding: 12px 14px; border-radius: 8px; font: 400 15px/1.5 var(--font-sans); }
    .life { margin: 10px 0 0; } .step { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #edf1f7; color: #526174; font: 600 13px var(--font-sans); }
    .step.ok { background: #e7f6ee; color: var(--success); }
    .h2 { margin: 0 0 10px; font: 600 17px var(--font-sans); } .muted { color: var(--content-muted); margin: 0; } .tw { overflow-x: auto; }
    .t { width: 100%; border-collapse: collapse; } .t th, .t td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); white-space: nowrap; }
    .t th { color: var(--content-muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; } .r { text-align: right !important; }
    .name { font-weight: 600; color: var(--content-fg); }
    .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); cursor: pointer; }
    .pill--main { background: var(--brand-primary, #1f4fd8); border-color: transparent; color: #fff; }
  `]
})
export class BillingPayments {
  private readonly stmts = inject(StatementService);
  private readonly partnersApi = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);

  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  private readonly list = signal<StatementRow[]>([]);
  private readonly partners = signal<BillingPartner[]>([]);
  private readonly utrs = signal<Record<string, string | null>>({});
  protected readonly rows = computed(() => payableRows(this.list(), this.partners(), this.utrs()));

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor Billing' }, { label: 'Payments' }]);
    forkJoin({ partners: this.partnersApi.list().pipe(catchError(() => of([] as BillingPartner[]))), list: this.allStatements() })
      .pipe(switchMap((r) => {
        const paid = r.list.filter((s) => s.status === 'PAID' && s.net > 0).slice(0, 30);
        const refs$ = paid.length ? forkJoin(paid.map((s) => this.stmts.get(s.id).pipe(
          map((d) => [s.id, d.payment?.reference ?? null] as const), catchError(() => of([s.id, null] as const))))) : of([] as (readonly [string, string | null])[]);
        return refs$.pipe(map((refs) => ({ ...r, utrs: Object.fromEntries(refs) })));
      }))
      .subscribe({
        next: (r) => { this.partners.set(r.partners); this.list.set(r.list); this.utrs.set(r.utrs); this.loading.set(false); },
        error: () => { this.loading.set(false); this.notify.error('Could not load the payments.'); }
      });
  }

  /** Every statement, page by page (at most 8 pages of 25). */
  private allStatements(): Observable<StatementRow[]> {
    const pageOf = (page: number) => this.stmts.search({ period: '', status: '', partnerId: '', page });
    return pageOf(0).pipe(switchMap((first: Page<StatementRow>) => {
      const pages = Math.min(first.totalPages ?? 1, 8);
      if (!(pages > 1)) return of(first.content);
      return forkJoin(Array.from({ length: pages - 1 }, (_, i) => pageOf(i + 1)))
        .pipe(map((rest) => [first, ...rest].flatMap((p) => p.content)));
    }));
  }

  /** The bank file for every approved statement whose partner has an approved bank account. */
  protected prepare(): void {
    this.busy.set(true);
    this.stmts.toPay().pipe(switchMap((due) => {
      const ids = due.filter((d) => d.hasBank).map((d) => d.statementId);
      if (!ids.length) return of(null);
      return this.stmts.bankFile(ids);
    })).subscribe({
      next: (b) => {
        this.busy.set(false);
        if (!b) { this.notify.error('No approved statement with a verified bank account is waiting for payment.'); return; }
        saveBlob(b, `partner-payments-${today()}.csv`);
      },
      error: () => { this.busy.set(false); this.notify.error('Could not make the bank file.'); }
    });
  }
}
