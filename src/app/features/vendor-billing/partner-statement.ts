import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { BILLING_CSS } from './billing-styles';
import { fixedText } from './cost-line.model';
import { disputeBody, fileProblem, invoiceBody, openFile, portalActions, portalNextStep } from './partner-portal.model';
import { PartnerPortalService } from './partner-portal.service';
import { LEGS, labelOf } from './rate-card.model';
import { today } from './rate-card-list';
import {
  DisputeRow, InvoiceCmd, OUTCOME_LABEL, STATEMENT_STATUS_LABEL, StatementDetail as Detail, StatementLine, byLeg, periodLabel
} from './statement.model';
import { gstLabel } from './vendor-billing.model';

/**
 * PDP Management → My Billing → a statement, as the partner sees it: the lines by leg and the totals. While it is sent the
 * partner accepts it or disputes a line (with a photo or PDF if they have one); once accepted they send their GST invoice
 * with its copy, which is matched against the statement.
 */
@Component({
  selector: 'app-partner-statement',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, RouterLink],
  template: `
    <div class="pg">
      @if (d(); as d) {
        <header class="page__head">
          <div><h1 class="text-h1">{{ d.statement.statementNo }} · {{ period(d.statement.period) }}</h1>
            <p class="text-caption"><span class="st" [attr.data-s]="d.statement.status">{{ statusLabel[d.statement.status] }}</span>
              @if (d.statement.dueDate && d.statement.status === 'APPROVED') { · due {{ d.statement.dueDate | date: 'd MMM y' }} }
              · <a routerLink="/partner-billing">All my statements</a></p></div>
          @if (acts().review) {
            <div class="head-acts"><button type="button" class="pill pill--main" [disabled]="busy()" (click)="accept()">Accept the statement</button></div>
          }
        </header>
        <p class="sub">{{ nextStep() }}</p>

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
              @if (d.collections) { <dt>Less collected by you</dt><dd>−₹{{ d.collections | number: '1.2-2' }}</dd> }
              @if (d.statement.broughtForward) { <dt>Brought forward from {{ d.broughtFromNo }}</dt><dd>{{ d.statement.broughtForward > 0 ? '+' : '−' }}₹{{ abs(d.statement.broughtForward) | number: '1.2-2' }}</dd> }
              <dt class="big">{{ d.statement.net < 0 ? 'You owe us' : 'We pay you' }}</dt><dd class="big">₹{{ abs(d.statement.net) | number: '1.2-2' }}</dd>
            </dl>
            @if (d.tdsWorking) { <p class="sub">{{ d.tdsWorking }}</p> }
          </section>

          <section class="card">
            @if (d.payment; as p) {
              <h2>{{ p.direction === 'PAID' ? 'Paid to you' : 'Received from you' }}</h2>
              <dl class="sum">
                <dt>Amount</dt><dd>₹{{ p.amount | number: '1.2-2' }}</dd><dt>On</dt><dd>{{ p.paidOn | date: 'd MMM y' }}</dd>
                <dt>Mode</dt><dd>{{ p.mode }}@if (p.reference) { · {{ p.reference }} }</dd>
                @if (p.bankLabel) { <dt>To</dt><dd>{{ p.bankLabel }}</dd> }
              </dl>
            } @else {
              <h2>Your GST invoice</h2>
              @if (d.invoice; as inv) {
                <p>{{ inv.invoiceNo }} of {{ inv.invoiceDate | date: 'd MMM y' }} · ₹{{ inv.taxable | number: '1.2-2' }} + GST ₹{{ inv.gst | number: '1.2-2' }}
                  · @if (inv.matched) { <span class="st" data-s="MATCHED">Matches</span> } @else { <span class="st" data-s="INVOICE_RECEIVED">Does not match</span> }
                  @if (inv.file) { · <button type="button" class="lnk" (click)="invoiceCopy()">Open the copy</button> }</p>
                @if (inv.mismatch.length) { <ul class="bad">@for (m of inv.mismatch; track $index) { <li>{{ m }}</li> }</ul> }
              }
              @if (acts().invoice) {
                <p class="sub">The invoice must show taxable ₹{{ d.statement.taxable | number: '1.2-2' }} and GST ₹{{ d.statement.forwardGst | number: '1.2-2' }}
                  (within ₹1), with your GSTIN {{ d.partnerGstin || '' }}. Attach the invoice as a PDF or a photo, up to 5 MB.</p>
                <div class="form">
                  <label class="fld"><span>Invoice number</span><input class="in" aria-label="Invoice number" [value]="inv().invoiceNo" (input)="setInv({ invoiceNo: $any($event.target).value })" /></label>
                  <label class="fld"><span>Invoice date</span><input class="in" type="date" aria-label="Invoice date" [max]="on" [value]="inv().invoiceDate" (change)="setInv({ invoiceDate: $any($event.target).value })" /></label>
                  <label class="fld"><span>GSTIN on the invoice</span><input class="in" aria-label="GSTIN on the invoice" [value]="inv().gstin ?? ''" (input)="setInv({ gstin: $any($event.target).value })" /></label>
                  <label class="fld"><span>Taxable value</span><input class="in" type="number" step="0.01" aria-label="Taxable value" [value]="inv().taxable ?? ''" (input)="setInv({ taxable: num($event) })" /></label>
                  <label class="fld"><span>GST</span><input class="in" type="number" step="0.01" aria-label="GST" [value]="inv().gst ?? ''" (input)="setInv({ gst: num($event) })" /></label>
                  <label class="fld"><span>Invoice copy (PDF or photo)</span><input class="in in--file" type="file" accept="application/pdf,image/jpeg,image/png" aria-label="Invoice copy" (change)="invFile.set(file($event))" /></label>
                </div>
                <button type="button" class="pill pill--main mt" [disabled]="busy()" (click)="sendInvoice()">{{ d.invoice ? 'Send a corrected invoice' : 'Send the invoice' }}</button>
              } @else if (acts().noInvoiceNeeded) {
                <p class="sub">No GST invoice is needed: there is no GST for you to charge on this statement.</p>
              } @else if (!d.invoice) {
                <p class="sub">You send your GST invoice here once you have accepted the statement.</p>
              }
            }
          </section>
        </div>

        <section class="card">
          <h2>Work on this statement</h2>
          @if (!d.lines.length) { <p class="muted">No lines: only notes or a balance carried in.</p> }
          @for (g of legs(); track g.leg) {
            <h3 class="leg">{{ legName(g.leg) }} · {{ g.lines.length }} line(s) · ₹{{ g.taxable | number: '1.2-2' }}</h3>
            <div class="tw"><table class="t">
              <thead><tr><th>Date</th><th>Work</th><th>Lane</th><th class="num">Billed kg</th><th>GST</th><th class="num">Amount</th>@if (acts().review) { <th></th> }</tr></thead>
              <tbody>@for (l of g.lines; track l.id) {
                <tr>
                  <td class="nw">{{ l.eventDate | date: 'd MMM' }}</td>
                  <td><b>{{ l.unitRef }}</b>@if (fixed(l); as fx) { <div class="sub">{{ fx }}</div> } @else if (l.boxes) { <div class="sub">{{ l.boxes }} box(es)</div> }</td>
                  <td>{{ l.laneLabel || '—' }}</td>
                  <td class="num">{{ l.billedKg == null ? '—' : (l.billedKg | number: '1.0-3') }}</td>
                  <td class="nw">{{ gst(l.gstType, l.gstRate) }}</td>
                  <td class="num">₹{{ l.taxable | number: '1.2-2' }}</td>
                  @if (acts().review) { <td><button type="button" class="pill" (click)="startDispute(l)">This is wrong</button></td> }
                </tr>
                @if (disputing()?.id === l.id) {
                  <tr><td colspan="7" class="dis">
                    <div class="form">
                      <label class="fld wide"><span>What is wrong</span><textarea class="in" aria-label="What is wrong" [value]="disReason()" (input)="disReason.set($any($event.target).value)"></textarea></label>
                      <label class="fld"><span>The right amount (optional)</span><input class="in" type="number" step="0.01" min="0" aria-label="The right amount" (input)="disAmount.set(num($event))" /></label>
                      <label class="fld"><span>Photo or PDF (optional)</span><input class="in in--file" type="file" accept="application/pdf,image/jpeg,image/png" aria-label="Photo or PDF" (change)="disFile.set(file($event))" /></label>
                      <div class="head-acts"><button type="button" class="pill pill--main" [disabled]="busy()" (click)="dispute()">Dispute this line</button>
                        <button type="button" class="pill" (click)="disputing.set(null)">Cancel</button></div>
                    </div>
                    <p class="sub">The line comes off this statement while we look at it. Once it is settled, it is billed on your next statement.</p>
                  </td></tr>
                }
              }</tbody>
            </table></div>
          }
        </section>

        @if (d.disputes.length) {
          <section class="card">
            <h2>Lines you disputed</h2>
            <div class="tw"><table class="t">
              <thead><tr><th>Work</th><th>You said</th><th class="num">Ours</th><th class="num">Yours</th><th>Outcome</th></tr></thead>
              <tbody>@for (x of d.disputes; track x.id) {
                <tr><td><b>{{ x.lineRef }}</b></td>
                  <td>{{ x.reason }}@if (x.evidence) { <div><button type="button" class="lnk" (click)="evidence(x)">Open the attachment</button></div> }</td>
                  <td class="num">{{ x.lineAmount == null ? '—' : '₹' + (x.lineAmount | number: '1.2-2') }}</td>
                  <td class="num">{{ x.partnerAmount == null ? '—' : '₹' + (x.partnerAmount | number: '1.2-2') }}</td>
                  <td>@if (x.status === 'OPEN') { <span class="st" data-s="OPEN">We are looking at it</span> }
                    @else { {{ x.outcome ? outcome[x.outcome] : '' }}@if (x.noteNo) { · {{ x.noteNo }} }<div class="sub">{{ x.resolution }}</div> }</td></tr>
              }</tbody>
            </table></div>
          </section>
        }

        @if (d.notes.length) {
          <section class="card">
            <h2>Notes</h2>
            <div class="tw"><table class="t">
              <thead><tr><th>Note</th><th>Reason</th><th class="num">Amount</th></tr></thead>
              <tbody>@for (n of d.notes; track n.id) {
                <tr><td><b>{{ n.noteNo }}</b><div class="sub">{{ n.type === 'CREDIT' ? 'Credit (we pay more)' : 'Debit (we pay less)' }}</div></td>
                  <td>{{ n.reason }}</td><td class="num">{{ n.type === 'CREDIT' ? '+' : '−' }}₹{{ n.amount | number: '1.2-2' }}</td></tr>
              }</tbody>
            </table></div>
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
    .leg { margin: 18px 0 6px; font: 600 15px var(--font-sans); } .leg:first-of-type { margin-top: 0; }
    .dis { background: var(--surface-muted); }
    .mt { margin-top: 12px; }
    .in--file { padding: 8px 10px; height: auto !important; }
    .lnk { border: 0; background: none; padding: 0; color: var(--brand-primary, #1f4fd8); font: 600 14px var(--font-sans); cursor: pointer; text-decoration: underline; }
    .muted { color: var(--content-muted); margin: 0; }
    @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
  `]
})
export class PartnerStatement {
  private readonly service = inject(PartnerPortalService);
  private readonly notify = inject(NotificationService);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id')!;

  protected readonly on = today();
  protected readonly statusLabel = STATEMENT_STATUS_LABEL;
  protected readonly outcome = OUTCOME_LABEL;
  protected readonly period = periodLabel;
  protected readonly fixed = fixedText;
  protected readonly abs = Math.abs;
  protected readonly gst = gstLabel;
  protected readonly legName = (l: string) => labelOf(LEGS, l as never) || l;

  protected readonly d = signal<Detail | null>(null);
  protected readonly failed = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly disputing = signal<StatementLine | null>(null);
  protected readonly disReason = signal('');
  protected readonly disAmount = signal<number | null>(null);
  protected readonly disFile = signal<File | null>(null);
  protected readonly inv = signal<InvoiceCmd>({ invoiceNo: '', invoiceDate: '', gstin: null, taxable: null, gst: null });
  protected readonly invFile = signal<File | null>(null);

  protected readonly acts = computed(() => portalActions(this.d()!.statement));
  protected readonly nextStep = computed(() => portalNextStep(this.d()!.statement));
  protected readonly legs = computed(() => byLeg(this.d()?.lines ?? []));

  constructor() {
    inject(BreadcrumbService).set([{ label: 'PDP Management' }, { label: 'My Billing', route: '/partner-billing' }, { label: 'Statement' }]);
    this.service.statement(this.id).subscribe({
      next: (d) => this.show(d),
      error: (e: HttpErrorResponse) => this.failed.set(e.error?.message ?? 'Could not open the statement.')
    });
  }

  private show(d: Detail): void {
    this.d.set(d);
    this.disputing.set(null);
    this.invFile.set(null);
    const i = d.invoice;
    this.inv.set(i ? { invoiceNo: i.invoiceNo, invoiceDate: i.invoiceDate, gstin: i.gstin, taxable: i.taxable, gst: i.gst }
      : { invoiceNo: '', invoiceDate: '', gstin: d.partnerGstin, taxable: d.statement.taxable, gst: d.statement.forwardGst });
  }

  protected num(e: Event): number | null {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? null : Number(v);
  }
  protected file(e: Event): File | null { return (e.target as HTMLInputElement).files?.[0] ?? null; }
  protected setInv(c: Partial<InvoiceCmd>): void { this.inv.update((v) => ({ ...v, ...c })); }

  private run(call: Observable<Detail>, done: string): void {
    this.busy.set(true);
    call.subscribe({
      next: (d) => { this.busy.set(false); this.show(d); this.notify.success(done); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'That did not work.'); }
    });
  }

  protected accept(): void {
    if (!confirm('Accept this statement as it stands? Lines cannot be disputed after this.')) return;
    this.run(this.service.accept(this.id), 'Statement accepted.');
  }

  protected startDispute(l: StatementLine): void {
    this.disputing.set(this.disputing()?.id === l.id ? null : l);
    this.disReason.set('');
    this.disAmount.set(null);
    this.disFile.set(null);
  }

  protected dispute(): void {
    const l = this.disputing();
    if (!l) return;
    if (!this.disReason().trim()) { this.notify.error('Write down what is wrong with the line.'); return; }
    const amount = this.disAmount();
    if (amount != null && (Number.isNaN(amount) || amount < 0)) { this.notify.error('The right amount cannot be negative.'); return; }
    const problem = fileProblem(this.disFile());
    if (problem) { this.notify.error(problem); return; }
    this.run(this.service.dispute(this.id, l.id, disputeBody(this.disReason(), amount, this.disFile())),
      `${l.unitRef} disputed. We will look at it and let you know.`);
  }

  protected sendInvoice(): void {
    const v = this.inv();
    if (!v.invoiceNo.trim() || !v.invoiceDate || v.taxable == null || v.gst == null) {
      this.notify.error('Enter the invoice number, date, taxable value and GST.');
      return;
    }
    const problem = fileProblem(this.invFile(), true);
    if (problem) { this.notify.error(problem); return; }
    this.busy.set(true);
    this.service.invoice(this.id, invoiceBody(v, this.invFile()!)).subscribe({
      next: (d) => {
        this.busy.set(false);
        this.show(d);
        if (d.invoice?.matched) this.notify.success('Your invoice matches the statement. It goes for approval next.');
        else this.notify.error('Your invoice does not match the statement; see the differences.');
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not send the invoice.'); }
    });
  }

  protected invoiceCopy(): void { openFile(this.service.invoiceFile(this.id), (m) => this.notify.error(m)); }
  protected evidence(x: DisputeRow): void { openFile(this.service.evidence(x.id), (m) => this.notify.error(m)); }
}
