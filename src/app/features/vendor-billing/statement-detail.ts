import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Observable } from 'rxjs';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { BILLING_CSS } from './billing-styles';
import { COMPONENTS, LEGS, labelOf } from './rate-card.model';
import { today } from './rate-card-list';
import { fixedText, refreshSummary } from './cost-line.model';
import {
  InvoiceCmd, NOTE_STATUS_LABEL, OUTCOME_LABEL, PAYMENT_MODES, PaymentCmd, STATEMENT_STATUS_LABEL, StatementDetail as Detail,
  StatementLine, actionsFor, byLeg, netLabel, paymentProblem, periodLabel
} from './statement.model';
import { StatementService } from './statement.service';
import { openFile } from './partner-portal.model';
import { gstLabel } from './vendor-billing.model';

/**
 * One partner statement: its lines by leg, notes, GST, TDS working and net, and the next step for its state: send,
 * record the partner's acceptance or a disputed line, record their GST invoice, submit for approval, then pay or
 * record the receipt. Approvers who are not admins see it read-only from their inbox.
 */
@Component({
  selector: 'app-statement-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule, RouterLink],
  template: `
    <div class="pg">
      @if (d(); as d) {
        <header class="page__head">
          <div><h1 class="text-h1">{{ d.statement.statementNo }} · {{ d.statement.partnerName }}</h1>
            <p class="text-caption">{{ period(d.statement.period) }} · <span class="st" [attr.data-s]="d.statement.status">{{ statusLabel[d.statement.status] }}</span>
              @if (d.statement.dueDate && d.statement.status === 'APPROVED') { · due {{ d.statement.dueDate | date: 'd MMM y' }} }</p></div>
          @if (admin) {
            <div class="head-acts">
              @if (acts().send) { <button type="button" class="pill pill--main" [disabled]="busy()" (click)="run(service.send(d.statement.id), 'Marked as sent to the partner.')"><mat-icon>send</mat-icon> Mark as sent</button> }
              @if (acts().accept) { <button type="button" class="pill pill--main" [disabled]="busy()" (click)="accept()"><mat-icon>thumb_up</mat-icon> Partner accepted</button> }
              @if (acts().submit) { <button type="button" class="pill pill--main" [disabled]="busy()" (click)="run(service.submit(d.statement.id), 'Sent for approval.')"><mat-icon>task_alt</mat-icon> Submit for approval</button> }
              @if (d.statement.status === 'DRAFT' || d.statement.status === 'SENT') {
                <button type="button" class="pill" [disabled]="busy()" (click)="refreshRates()"
                  title="Price every line again with today's weights and the approved rate card"><mat-icon>sync</mat-icon> Refresh rates</button>
              }
              @if (acts().withdraw) { <button type="button" class="pill pill--warn" [disabled]="busy()" (click)="withdraw()"><mat-icon>delete</mat-icon> Withdraw</button> }
            </div>
          }
        </header>

        @if (admin && acts().submitBlocked) { <p class="warn">{{ acts().submitBlocked }}</p> }
        @if (d.statement.status === 'PENDING_APPROVAL') {
          <p class="sub">Waiting for approval. <a routerLink="/approvals">Open Approvals</a></p>
        }

        <div class="grid">
          <section class="card">
            <h2>Summary</h2>
            <dl class="sum">
              <dt>Work ({{ d.statement.lineCount }} line(s))</dt><dd>₹{{ d.linesTaxable | number: '1.2-2' }}</dd>
              @if (d.sharesTaxable) { <dt>Share of collections</dt><dd>+₹{{ d.sharesTaxable | number: '1.2-2' }}</dd> }
              @if (d.notesTaxable) { <dt>Notes</dt><dd>{{ d.notesTaxable > 0 ? '+' : '−' }}₹{{ abs(d.notesTaxable) | number: '1.2-2' }}</dd> }
              <dt>Taxable</dt><dd><b>₹{{ d.statement.taxable | number: '1.2-2' }}</b></dd>
              @for (g of d.gst; track $index) {
                <dt>{{ gst(g.type, g.rate) }} on ₹{{ g.taxable | number: '1.2-2' }}</dt>
                <dd>₹{{ g.gst | number: '1.2-2' }}@if (g.type === 'RCM') { <span class="sub"> (we pay this to the government)</span> }</dd>
              }
              <dt>Invoice value</dt><dd>₹{{ d.statement.invoiceValue | number: '1.2-2' }}</dd>
              <dt>Less TDS@if (d.tdsSection && d.statement.tdsAmount) {<span> ({{ d.tdsSection }} at {{ d.tdsRate }}%)</span>}</dt><dd>−₹{{ d.statement.tdsAmount | number: '1.2-2' }}</dd>
              @if (d.collections) { <dt>Less collected by the partner</dt><dd>−₹{{ d.collections | number: '1.2-2' }}</dd> }
              @if (d.statement.broughtForward) { <dt>Brought forward from {{ d.broughtFromNo }}</dt><dd>{{ d.statement.broughtForward > 0 ? '+' : '−' }}₹{{ abs(d.statement.broughtForward) | number: '1.2-2' }}</dd> }
              <dt class="big">{{ net(d.statement.net) }}</dt><dd class="big" [class.warn]="d.statement.net < 0">₹{{ abs(d.statement.net) | number: '1.2-2' }}</dd>
            </dl>
            @if (d.tdsWorking) { <p class="sub working">{{ d.tdsWorking }}</p> }
            @if (d.collected) {
              <p class="sub working">Collected by the partner on this work: ₹{{ d.collected | number: '1.2-2' }}. Settled through the
                branch wallet, so not taken off this statement.</p>
            }
            <p class="sub">PAN {{ d.partnerPan || 'not on file' }} · GSTIN {{ d.partnerGstin || 'not on file' }}</p>
          </section>

          <section class="card">
            @if (d.payment; as p) {
              <h2>{{ p.direction === 'PAID' ? 'Paid' : 'Received' }}</h2>
              <dl class="sum">
                <dt>Amount</dt><dd>₹{{ p.amount | number: '1.2-2' }}</dd><dt>On</dt><dd>{{ p.paidOn | date: 'd MMM y' }}</dd>
                <dt>Mode</dt><dd>{{ p.mode }}@if (p.reference) { · {{ p.reference }} }</dd>
                @if (p.bankLabel) { <dt>To</dt><dd>{{ p.bankLabel }}</dd> }
                @if (p.remarks) { <dt>Remarks</dt><dd>{{ p.remarks }}</dd> }
              </dl>
            } @else if (admin && (acts().pay || acts().receive)) {
              <h2>{{ acts().pay ? 'Record the payment' : 'Record the receipt' }}</h2>
              @if (acts().pay && !d.partnerHasBank) { <p class="warn">The partner has no approved bank account; only cash or cheque can be recorded.</p> }
              <div class="form">
                <label class="fld"><span>Amount</span><input class="in" type="number" step="0.01" aria-label="Amount" [value]="pay().amount ?? ''" (input)="setPay({ amount: num($event) })" /></label>
                <label class="fld"><span>Date</span><input class="in" type="date" aria-label="Payment date" [max]="on" [value]="pay().paidOn" (change)="setPay({ paidOn: $any($event.target).value })" /></label>
                <label class="fld"><span>Mode</span><select class="in" aria-label="Mode" [value]="pay().mode" (change)="setPay({ mode: $any($event.target).value })">
                  @for (m of modes; track m) { <option [value]="m">{{ m }}</option> }</select></label>
                <label class="fld"><span>{{ pay().mode === 'CHEQUE' ? 'Cheque number' : 'Reference (UTR)' }}</span>
                  <input class="in" aria-label="Reference" [disabled]="pay().mode === 'CASH'" [value]="pay().reference ?? ''" (input)="setPay({ reference: $any($event.target).value })" /></label>
                <label class="fld wide"><span>Remarks</span><input class="in" aria-label="Remarks" [value]="pay().remarks ?? ''" (input)="setPay({ remarks: $any($event.target).value })" /></label>
              </div>
              <button type="button" class="pill pill--main mt" [disabled]="busy()" (click)="recordPayment()">{{ acts().pay ? 'Record payment' : 'Record receipt' }}</button>
            } @else if (d.invoice || (admin && acts().invoice)) {
              <h2>Partner's GST invoice</h2>
              @if (d.invoice; as inv) {
                <p>{{ inv.invoiceNo }} of {{ inv.invoiceDate | date: 'd MMM y' }} · ₹{{ inv.taxable | number: '1.2-2' }} + GST ₹{{ inv.gst | number: '1.2-2' }}
                  · @if (inv.matched) { <span class="st" data-s="MATCHED">Matches</span> } @else { <span class="st" data-s="INVOICE_RECEIVED">Does not match</span> }
                  @if (inv.byPartner) { <span class="sub"> · sent by the partner</span> }
                  @if (inv.file) { · <button type="button" class="lnk" (click)="invoiceCopy()">Open the copy</button> }</p>
                @if (inv.mismatch.length) { <ul class="bad">@for (m of inv.mismatch; track $index) { <li>{{ m }}</li> }</ul> }
              }
              @if (admin && acts().invoice) {
                <p class="sub">Expected: taxable ₹{{ d.statement.taxable | number: '1.2-2' }}, GST ₹{{ d.statement.forwardGst | number: '1.2-2' }}, GSTIN {{ d.partnerGstin || '(none on file)' }}; within ₹1.</p>
                <div class="form">
                  <label class="fld"><span>Invoice number</span><input class="in" aria-label="Invoice number" [value]="inv().invoiceNo" (input)="setInv({ invoiceNo: $any($event.target).value })" /></label>
                  <label class="fld"><span>Invoice date</span><input class="in" type="date" aria-label="Invoice date" [max]="on" [value]="inv().invoiceDate" (change)="setInv({ invoiceDate: $any($event.target).value })" /></label>
                  <label class="fld"><span>GSTIN on the invoice</span><input class="in" aria-label="GSTIN on the invoice" [value]="inv().gstin ?? ''" (input)="setInv({ gstin: $any($event.target).value })" /></label>
                  <label class="fld"><span>Taxable value</span><input class="in" type="number" step="0.01" aria-label="Taxable value" [value]="inv().taxable ?? ''" (input)="setInv({ taxable: num($event) })" /></label>
                  <label class="fld"><span>GST</span><input class="in" type="number" step="0.01" aria-label="GST" [value]="inv().gst ?? ''" (input)="setInv({ gst: num($event) })" /></label>
                </div>
                <button type="button" class="pill pill--main mt" [disabled]="busy()" (click)="recordInvoice()">{{ d.invoice ? 'Replace the invoice' : 'Record the invoice' }}</button>
              }
            } @else {
              <h2>Next step</h2>
              <p class="sub">{{ nextStep() }}</p>
            }
          </section>
        </div>

        <section class="card">
          <h2>Work on this statement</h2>
          @if (!d.lines.length) { <p class="muted">No lines: only notes or a balance carried in.</p> }
          @for (g of legs(); track g.leg) {
            <h3 class="leg">{{ legName(g.leg) }} · {{ g.lines.length }} line(s) · ₹{{ g.taxable | number: '1.2-2' }}</h3>
            <div class="tw"><table class="t">
              <thead><tr><th>Date</th><th>Work</th><th>Lane</th><th class="num">Billed kg</th><th>GST</th><th class="num">Amount</th>@if (admin && acts().dispute) { <th></th> }</tr></thead>
              <tbody>@for (l of g.lines; track l.id) {
                <tr>
                  <td class="nw">{{ l.eventDate | date: 'd MMM' }}</td>
                  <td><b>{{ l.unitRef }}</b>@if (fixed(l); as fx) { <div class="sub">{{ fx }}</div> } @else if (l.boxes) { <div class="sub">{{ l.boxes }} box(es)</div> }</td>
                  <td>{{ l.laneLabel || '—' }}@if (l.cardVersion) { <div class="sub">card v{{ l.cardVersion }}</div> }</td>
                  <td class="num">{{ l.billedKg == null ? '—' : (l.billedKg | number: '1.0-3') }}</td>
                  <td class="nw">{{ gst(l.gstType, l.gstRate) }}</td>
                  <td class="num">₹{{ l.taxable | number: '1.2-2' }}</td>
                  @if (admin && acts().dispute) { <td><button type="button" class="pill" (click)="startDispute(l)">Disputed</button></td> }
                </tr>
                @if (disputing()?.id === l.id) {
                  <tr><td colspan="7" class="dis">
                    <div class="form">
                      <label class="fld wide"><span>What the partner says</span><textarea class="in" aria-label="What the partner says" [value]="disReason()" (input)="disReason.set($any($event.target).value)"></textarea></label>
                      <label class="fld"><span>Amount the partner claims (optional)</span><input class="in" type="number" step="0.01" aria-label="Amount the partner claims" (input)="disAmount.set(num($event))" /></label>
                      <div class="head-acts"><button type="button" class="pill pill--main" [disabled]="busy()" (click)="dispute()">Take the line off this statement</button>
                        <button type="button" class="pill" (click)="disputing.set(null)">Cancel</button></div>
                    </div>
                    <p class="sub">The line leaves this statement and waits under Notes and disputes. Once it is settled, it is billed on the next statement.</p>
                  </td></tr>
                }
              }</tbody>
            </table></div>
          }
        </section>

        @if (d.shares.length) {
          <section class="card">
            <h2>Share of collections</h2>
            <p class="sub">What the partner collected at delivery, and its share under the rate card. The share is earned on this statement;
              the cash itself is settled through the branch wallet.</p>
            <div class="tw"><table class="t">
              <thead><tr><th>Shipment No.</th><th>Collected</th><th class="num">Amount</th><th class="num">Share</th><th>GST</th><th class="num">Earned</th></tr></thead>
              <tbody>@for (c of d.shares; track $index) {
                <tr><td><b>{{ c.shipmentRef }}</b></td><td>{{ component(c.component) }}</td>
                  <td class="num">₹{{ c.amount | number: '1.2-2' }}</td><td class="num">{{ c.sharePct | number: '1.0-2' }}%</td>
                  <td class="nw">{{ gst(c.gstType, c.gstRate) }}</td><td class="num">₹{{ c.shareAmount | number: '1.2-2' }}</td></tr>
              }</tbody>
            </table></div>
          </section>
        }

        @if (d.notes.length) {
          <section class="card">
            <h2>Notes</h2>
            <table class="t">
              <thead><tr><th>Note</th><th>Reason</th><th>GST</th><th class="num">Amount</th></tr></thead>
              <tbody>@for (n of d.notes; track n.id) {
                <tr><td><b>{{ n.noteNo }}</b><div class="sub">{{ n.type === 'CREDIT' ? 'Credit' : 'Debit' }} · {{ noteStatus[n.status] }}</div></td>
                  <td>{{ n.reason }}</td><td class="nw">{{ gst(n.gstType, n.gstRate) }}</td>
                  <td class="num">{{ n.type === 'CREDIT' ? '+' : '−' }}₹{{ n.amount | number: '1.2-2' }}</td></tr>
              }</tbody>
            </table>
          </section>
        }

        @if (d.disputes.length) {
          <section class="card">
            <h2>Lines disputed from this statement</h2>
            <table class="t">
              <thead><tr><th>Work</th><th>Partner says</th><th class="num">Ours</th><th class="num">Theirs</th><th>Outcome</th></tr></thead>
              <tbody>@for (x of d.disputes; track x.id) {
                <tr><td><b>{{ x.lineRef }}</b>@if (x.byPartner) { <div class="sub">raised by the partner</div> }</td>
                  <td>{{ x.reason }}@if (x.evidence) { <div><button type="button" class="lnk" (click)="evidence(x.id)">Open the attachment</button></div> }</td>
                  <td class="num">{{ x.lineAmount == null ? '—' : '₹' + (x.lineAmount | number: '1.2-2') }}</td>
                  <td class="num">{{ x.partnerAmount == null ? '—' : '₹' + (x.partnerAmount | number: '1.2-2') }}</td>
                  <td>@if (x.status === 'OPEN') { <span class="st" data-s="OPEN">Open</span> @if (admin) { · <a routerLink="/vendor-billing/notes" [queryParams]="{ tab: 'disputes' }">resolve</a> } }
                    @else { {{ x.outcome ? outcome[x.outcome] : '' }}@if (x.noteNo) { · {{ x.noteNo }} }<div class="sub">{{ x.resolution }}</div> }</td></tr>
              }</tbody>
            </table>
          </section>
        }
      } @else if (failed()) {
        <p class="muted">{{ failed() }}</p>
      } @else { <p class="muted">Loading…</p> }
    </div>
  `,
  styles: [BILLING_CSS, `
    .grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; }
    .sum { display: grid; grid-template-columns: 1fr max-content; gap: 6px 16px; margin: 0 0 10px; font: 400 15px var(--font-sans); }
    .sum dt { color: var(--content-muted); } .sum dd { margin: 0; text-align: right; white-space: nowrap; }
    .sum .big { font: 700 18px var(--font-sans); color: var(--content-fg); border-top: 1px solid var(--surface-border); padding-top: 8px; }
    .sum dd.big.warn { color: #8a5300; }
    .working { font-family: var(--font-sans); line-height: 1.5; }
    .leg { margin: 18px 0 6px; font: 600 15px var(--font-sans); } .leg:first-of-type { margin-top: 0; }
    .dis { background: var(--surface-muted); }
    .mt { margin-top: 12px; }
    .lnk { border: 0; background: none; padding: 0; color: var(--brand-primary, #1f4fd8); font: 600 14px var(--font-sans); cursor: pointer; text-decoration: underline; }
    @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
  `]
})
export class StatementDetail {
  protected readonly service = inject(StatementService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;

  protected readonly admin = inject(PermissionService).canAccess({ roles: [AppRole.COMPANY_ADMIN] });
  protected readonly on = today();
  protected readonly statusLabel = STATEMENT_STATUS_LABEL;
  protected readonly noteStatus = NOTE_STATUS_LABEL;
  protected readonly outcome = OUTCOME_LABEL;
  protected readonly modes = PAYMENT_MODES;
  protected readonly period = periodLabel;
  protected readonly net = netLabel;
  protected readonly abs = Math.abs;
  protected readonly gst = gstLabel;
  protected readonly fixed = fixedText;
  protected readonly legName = (l: string) => labelOf(LEGS, l as never) || l;
  protected readonly component = (c: string) => labelOf(COMPONENTS, c as never) || c;

  protected readonly d = signal<Detail | null>(null);
  protected readonly failed = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly disputing = signal<StatementLine | null>(null);
  protected readonly disReason = signal('');
  protected readonly disAmount = signal<number | null>(null);
  protected readonly inv = signal<InvoiceCmd>({ invoiceNo: '', invoiceDate: '', gstin: null, taxable: null, gst: null });
  protected readonly pay = signal<PaymentCmd>({ amount: null, paidOn: today(), mode: 'NEFT', reference: null, remarks: null });

  protected readonly acts = computed(() => actionsFor(this.d()!.statement, !!this.d()!.invoice?.matched));
  protected readonly legs = computed(() => byLeg(this.d()?.lines ?? []));
  protected readonly nextStep = computed(() => {
    const s = this.d()!.statement;
    switch (s.status) {
      case 'DRAFT': return 'Check the lines, then send the statement to the partner.';
      case 'SENT': return 'Record whether the partner accepts it; take any line they dispute off the statement first.';
      case 'ACCEPTED': return 'Submit it for approval.';
      case 'PENDING_APPROVAL': return 'Waiting for the approval chain.';
      case 'CARRIED': return 'This balance was carried into a later statement.';
      default: return 'Nothing more to do.';
    }
  });

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor' }, { label: 'Billing & Statements', route: '/vendor-billing/statements' }, { label: 'Statement' }]);
    this.service.get(this.id).subscribe({
      next: (d) => this.show(d),
      error: (e: HttpErrorResponse) => this.failed.set(e.error?.message ?? 'Could not open the statement.')
    });
  }

  private show(d: Detail): void {
    this.d.set(d);
    this.disputing.set(null);
    const i = d.invoice;
    this.inv.set(i ? { invoiceNo: i.invoiceNo, invoiceDate: i.invoiceDate, gstin: i.gstin, taxable: i.taxable, gst: i.gst }
      : { invoiceNo: '', invoiceDate: '', gstin: d.partnerGstin, taxable: null, gst: null });
    this.pay.update((p) => ({ ...p, amount: Math.abs(d.statement.net) || null, mode: d.partnerHasBank ? p.mode : 'CHEQUE' }));
  }

  protected num(e: Event): number | null {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? null : Number(v);
  }
  protected setInv(c: Partial<InvoiceCmd>): void { this.inv.update((v) => ({ ...v, ...c })); }
  protected setPay(c: Partial<PaymentCmd>): void { this.pay.update((v) => ({ ...v, ...c, ...(c.mode === 'CASH' ? { reference: null } : {}) })); }

  protected run(call: Observable<Detail>, done: string): void {
    this.busy.set(true);
    call.subscribe({
      next: (d) => { this.busy.set(false); this.show(d); this.notify.success(done); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'That did not work.'); }
    });
  }

  protected refreshRates(): void {
    if (!confirm('Price every line on this statement again with today\'s box weights and the approved rate card, and update the totals?')) return;
    this.busy.set(true);
    this.service.refreshRates(this.id).subscribe({
      next: (r) => { this.busy.set(false); this.show(r.statement); this.notify.success(refreshSummary(r.result)); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not refresh the rates.'); }
    });
  }

  protected accept(): void {
    if (!confirm('Record that the partner accepted this statement as it stands? Lines cannot be disputed after this.')) return;
    this.run(this.service.accept(this.id), 'Recorded as accepted.');
  }

  protected startDispute(l: StatementLine): void {
    this.disputing.set(this.disputing()?.id === l.id ? null : l);
    this.disReason.set('');
    this.disAmount.set(null);
  }

  protected dispute(): void {
    const l = this.disputing();
    if (!l) return;
    if (!this.disReason().trim()) { this.notify.error('Write down what the partner says is wrong.'); return; }
    this.run(this.service.dispute(this.id, l.id, this.disReason().trim(), this.disAmount()), `${l.unitRef} taken off the statement as disputed.`);
  }

  protected recordInvoice(): void {
    const v = this.inv();
    if (!v.invoiceNo.trim() || !v.invoiceDate || v.taxable == null || v.gst == null) {
      this.notify.error('Enter the invoice number, date, taxable value and GST.');
      return;
    }
    this.busy.set(true);
    this.service.invoice(this.id, { ...v, invoiceNo: v.invoiceNo.trim(), gstin: v.gstin?.trim() || null }).subscribe({
      next: (d) => {
        this.busy.set(false);
        this.show(d);
        if (d.invoice?.matched) this.notify.success('The invoice matches. Submit the statement for approval.');
        else this.notify.error('The invoice does not match the statement; see the differences.');
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not record the invoice.'); }
    });
  }

  protected recordPayment(): void {
    const s = this.d()!.statement;
    const problem = paymentProblem(this.pay(), Math.abs(s.net), this.on);
    if (problem) { this.notify.error(problem); return; }
    const p = { ...this.pay(), reference: this.pay().reference?.trim() || null, remarks: this.pay().remarks?.trim() || null };
    this.run(s.net > 0 ? this.service.pay(this.id, p) : this.service.receive(this.id, p), s.net > 0 ? 'Payment recorded.' : 'Receipt recorded.');
  }

  protected invoiceCopy(): void { openFile(this.service.invoiceFile(this.id), (m) => this.notify.error(m)); }
  protected evidence(disputeId: string): void { openFile(this.service.evidence(disputeId), (m) => this.notify.error(m)); }

  protected withdraw(): void {
    if (!confirm('Withdraw this statement? Its lines and notes go back to wait for the next statement.')) return;
    this.busy.set(true);
    this.service.withdraw(this.id).subscribe({
      next: () => { this.notify.success('Statement withdrawn.'); this.router.navigate(['/vendor-billing/statements']); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not withdraw the statement.'); }
    });
  }
}
