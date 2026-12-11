import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Page } from '@core/models/page.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { BILLING_CSS } from './billing-styles';
import { LEGS, labelOf } from './rate-card.model';
import {
  DisputeOutcome, DisputeRow, DisputeStatus, NOTE_STATUS_LABEL, NOTE_TYPE_LABEL, NoteCmd, NoteRow, NoteStatus, OUTCOME_LABEL,
  ResolveCmd
} from './statement.model';
import { StatementService } from './statement.service';
import { BillingPartner, PartnerRole, gstLabel } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

type Tab = 'notes' | 'disputes';

/** Notes in the order of the form: a blank one for raising. */
export function blankNote(): NoteCmd { return { partnerId: '', role: null, type: 'DEBIT', amount: null, reason: '', costLineId: null }; }

/** What is missing before a note can be raised; null when it is ready. */
export function noteProblem(n: NoteCmd, p: BillingPartner | undefined): string | null {
  if (!p) return 'Choose the partner.';
  if (p.roles.length > 1 && !n.role) return 'Choose whether the note is for their vendor or co-loader work.';
  if (n.amount == null || !(n.amount > 0)) return 'Enter an amount above zero (before GST).';
  if (Math.round(n.amount * 100) !== n.amount * 100) return 'Enter the amount in rupees and paise.';
  if (!n.reason.trim()) return 'Give the reason for the note.';
  return null;
}

/** What is missing before a dispute can be closed; null when it is ready. */
export function resolveProblem(r: ResolveCmd): string | null {
  if (!r.resolution.trim()) return 'Write down how it was settled.';
  if (r.outcome === 'NOTE' && (!r.noteType || r.noteAmount == null || !(r.noteAmount > 0))) return 'Choose the note type and enter its amount.';
  return null;
}

/**
 * Vendor Billing → Notes and disputes. A credit note pays a partner more, a debit note pays less; each goes through
 * approval and is billed on the partner's next statement. A line the partner disputes waits here until it is settled:
 * our amount stands (it is billed next month), a note corrects it, or the line is withdrawn.
 */
@Component({
  selector: 'app-note-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule, RouterLink, UiPagination],
  template: `
    <div class="pg">
      <header class="page__head">
        <div><h1 class="text-h1">Notes and Disputes</h1>
          <p class="text-caption">Credit and debit notes change what a partner is paid; disputed lines wait here until they are settled.</p></div>
        <div class="head-acts"><a class="pill" routerLink="/vendor-billing/statements"><mat-icon>description</mat-icon> Statements</a></div>
      </header>

      <nav class="tabs" aria-label="Notes and disputes">
        <button type="button" class="tab" [class.on]="tab() === 'notes'" (click)="go('notes')">Notes</button>
        <button type="button" class="tab" [class.on]="tab() === 'disputes'" (click)="go('disputes')">Disputes@if (openCount()) {<span> ({{ openCount() }})</span>}</button>
      </nav>

      @if (tab() === 'notes') {
        <section class="card">
          <h2>Raise a note</h2>
          <div class="form">
            <label class="fld"><span>Partner</span>
              <select class="in" aria-label="Partner for the note" [value]="draft().partnerId" (change)="setDraft({ partnerId: $any($event.target).value, role: null })">
                <option value="">Choose…</option>
                @for (p of partners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
              </select></label>
            @if (chosen(); as p) {
              @if (p.roles.length > 1) {
                <label class="fld"><span>For their work as</span>
                  <select class="in" aria-label="Role" [value]="draft().role ?? ''" (change)="setDraft({ role: $any($event.target).value || null })">
                    <option value="">Choose…</option><option value="VENDOR">Vendor</option><option value="CO_LOADER">Co-loader</option>
                  </select></label>
              }
            }
            <label class="fld"><span>Type</span>
              <select class="in" aria-label="Note type" [value]="draft().type" (change)="setDraft({ type: $any($event.target).value })">
                <option value="DEBIT">{{ typeLabel.DEBIT }}</option><option value="CREDIT">{{ typeLabel.CREDIT }}</option>
              </select></label>
            <label class="fld"><span>Amount before GST</span>
              <input class="in" type="number" step="0.01" min="0" aria-label="Amount before GST" [value]="draft().amount ?? ''" (input)="setDraft({ amount: num($event) })" /></label>
            <label class="fld wide"><span>Reason</span>
              <textarea class="in" maxlength="500" aria-label="Reason" [value]="draft().reason" (input)="setDraft({ reason: $any($event.target).value })"></textarea></label>
          </div>
          <div class="head-acts mt">
            <button type="button" class="pill pill--main" [disabled]="busy()" (click)="raise()">Send for approval</button>
            <span class="sub">GST follows the partner's settings for that role. Once approved, the note goes on their next statement.</span>
          </div>
        </section>

        <section class="card">
          <div class="filters">
            <label class="fld"><span>Partner</span>
              <select class="in" aria-label="Partner" [value]="nf().partnerId" (change)="setNf({ partnerId: $any($event.target).value })">
                <option value="">All partners</option>
                @for (p of partners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
              </select></label>
            <label class="fld"><span>Status</span>
              <select class="in" aria-label="Status" [value]="nf().status" (change)="setNf({ status: $any($event.target).value })">
                <option value="">All</option>
                @for (s of noteStatuses; track s) { <option [value]="s">{{ noteStatus[s] }}</option> }
              </select></label>
          </div>
          @if (!notes()) { <p class="muted">Loading…</p> }
          @else if (!notes()!.content.length) { <p class="muted">No notes yet.</p> }
          @else {
            <table class="t">
              <thead><tr><th>Note</th><th>Partner</th><th>Reason</th><th>GST</th><th class="num">Amount</th><th>Status</th></tr></thead>
              <tbody>@for (n of notes()!.content; track n.id) {
                <tr><td><b>{{ n.noteNo }}</b><div class="sub">{{ n.createdAt | date: 'd MMM y' }}</div></td>
                  <td>{{ n.partnerName }}<div class="sub">{{ n.role === 'VENDOR' ? 'Vendor' : 'Co-loader' }}</div></td>
                  <td>{{ n.reason }}@if (n.lineRef) { <div class="sub">Line {{ n.lineRef }}</div> }</td>
                  <td class="nw">{{ gst(n.gstType, n.gstRate) }}</td>
                  <td class="num">{{ n.type === 'CREDIT' ? '+' : '−' }}₹{{ n.amount | number: '1.2-2' }}</td>
                  <td><span class="st" [attr.data-s]="n.status">{{ noteStatus[n.status] }}</span>
                    @if (n.statementNo) { <div class="sub">on <a [routerLink]="['/vendor-billing/statements', n.statementId]">{{ n.statementNo }}</a></div> }
                    @else if (n.status === 'APPROVED') { <div class="sub">for the next statement</div> }</td></tr>
              }</tbody>
            </table>
            @if (notes()!.totalPages > 1) { <app-pagination [page]="notes()!" (pageChange)="setNf({ page: $event }, false)" /> }
          }
        </section>
      } @else {
        <section class="card">
          <div class="filters">
            <label class="fld"><span>Status</span>
              <select class="in" aria-label="Dispute status" [value]="dStatus()" (change)="loadDisputes($any($event.target).value)">
                <option value="OPEN">Open</option><option value="RESOLVED">Settled</option><option value="">All</option>
              </select></label>
          </div>
          @if (!disputes()) { <p class="muted">Loading…</p> }
          @else if (!disputes()!.length) { <p class="muted">{{ dStatus() === 'OPEN' ? 'No open disputes.' : 'No disputes.' }}</p> }
          @else {
            <table class="t">
              <thead><tr><th>Work</th><th>Partner</th><th>Partner says</th><th class="num">Ours</th><th class="num">Theirs</th><th>Status</th></tr></thead>
              <tbody>@for (x of disputes()!; track x.id) {
                <tr>
                  <td><b>{{ x.lineRef }}</b><div class="sub">{{ legName(x.leg) }}@if (x.statementNo) { · from <a [routerLink]="['/vendor-billing/statements', x.statementId]">{{ x.statementNo }}</a> }</div></td>
                  <td>{{ x.partnerName }}</td><td>{{ x.reason }}</td>
                  <td class="num">{{ x.lineAmount == null ? '—' : '₹' + (x.lineAmount | number: '1.2-2') }}</td>
                  <td class="num">{{ x.partnerAmount == null ? '—' : '₹' + (x.partnerAmount | number: '1.2-2') }}</td>
                  <td>@if (x.status === 'OPEN') { <button type="button" class="pill" (click)="startResolve(x)">Settle</button> }
                    @else { {{ x.outcome ? outcome[x.outcome] : '' }}@if (x.noteNo) { · {{ x.noteNo }} }<div class="sub">{{ x.resolution }}</div> }</td>
                </tr>
                @if (resolving()?.id === x.id) {
                  <tr><td colspan="6" class="dis">
                    <div class="form">
                      <label class="fld"><span>Outcome</span>
                        <select class="in" aria-label="Outcome" [value]="res().outcome" (change)="setRes({ outcome: $any($event.target).value })">
                          @for (o of outcomes; track o) { <option [value]="o">{{ outcome[o] }}</option> }
                        </select></label>
                      @if (res().outcome === 'NOTE') {
                        <label class="fld"><span>Note</span>
                          <select class="in" aria-label="Note type for the dispute" [value]="res().noteType ?? 'DEBIT'" (change)="setRes({ noteType: $any($event.target).value })">
                            <option value="DEBIT">{{ typeLabel.DEBIT }}</option><option value="CREDIT">{{ typeLabel.CREDIT }}</option>
                          </select></label>
                        <label class="fld"><span>Note amount before GST</span>
                          <input class="in" type="number" step="0.01" aria-label="Note amount" [value]="res().noteAmount ?? ''" (input)="setRes({ noteAmount: num($event) })" /></label>
                      }
                      <label class="fld wide"><span>How it was settled</span>
                        <textarea class="in" aria-label="How it was settled" [value]="res().resolution" (input)="setRes({ resolution: $any($event.target).value })"></textarea></label>
                    </div>
                    <p class="sub">{{ outcomeHelp() }}</p>
                    <div class="head-acts"><button type="button" class="pill pill--main" [disabled]="busy()" (click)="resolve()">Settle the dispute</button>
                      <button type="button" class="pill" (click)="resolving.set(null)">Cancel</button></div>
                  </td></tr>
                }
              }</tbody>
            </table>
          }
        </section>
      }
    </div>
  `,
  styles: [BILLING_CSS, `.mt { margin-top: 12px; } .dis { background: var(--surface-muted); } .dis .sub { margin: 10px 0; }`]
})
export class NoteList {
  private readonly service = inject(StatementService);
  private readonly partnersApi = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  protected readonly typeLabel = NOTE_TYPE_LABEL;
  protected readonly noteStatus = NOTE_STATUS_LABEL;
  protected readonly noteStatuses = Object.keys(NOTE_STATUS_LABEL) as NoteStatus[];
  protected readonly outcome = OUTCOME_LABEL;
  protected readonly outcomes = Object.keys(OUTCOME_LABEL) as DisputeOutcome[];
  protected readonly gst = gstLabel;
  protected readonly legName = (l: string | null) => (l ? labelOf(LEGS, l as never) || l : '');

  protected readonly tab = signal<Tab>(inject(ActivatedRoute).snapshot.queryParamMap.get('tab') === 'disputes' ? 'disputes' : 'notes');
  protected readonly partners = signal<BillingPartner[]>([]);
  protected readonly busy = signal(false);
  protected readonly draft = signal<NoteCmd>(blankNote());
  protected readonly nf = signal<{ partnerId: string; status: NoteStatus | ''; page: number }>({ partnerId: '', status: '', page: 0 });
  protected readonly notes = signal<Page<NoteRow> | null>(null);
  protected readonly dStatus = signal<DisputeStatus | ''>('OPEN');
  protected readonly disputes = signal<DisputeRow[] | null>(null);
  protected readonly openCount = signal(0);
  protected readonly resolving = signal<DisputeRow | null>(null);
  protected readonly res = signal<ResolveCmd>({ outcome: 'OURS_STANDS', resolution: '', noteType: null, noteAmount: null });

  protected readonly chosen = computed(() => this.partners().find((p) => p.id === this.draft().partnerId));
  protected readonly outcomeHelp = computed(() => {
    switch (this.res().outcome) {
      case 'OURS_STANDS': return 'The line stays as priced and goes on the partner\'s next statement.';
      case 'NOTE': return 'The line goes on the next statement as priced, with the note (after approval) correcting it.';
      default: return 'The line is reversed and never billed; use this when the work was not the partner\'s.';
    }
  });

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor Billing' }, { label: 'Notes and Disputes' }]);
    this.partnersApi.list().subscribe({ next: (p) => this.partners.set([...p].sort((a, b) => a.name.localeCompare(b.name))), error: () => undefined });
    this.loadNotes();
    this.loadDisputes('OPEN');
  }

  protected go(t: Tab): void {
    this.tab.set(t);
    this.router.navigate([], { queryParams: { tab: t === 'disputes' ? 'disputes' : null }, replaceUrl: true });
  }

  protected num(e: Event): number | null {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? null : Number(v);
  }
  protected setDraft(c: Partial<NoteCmd>): void { this.draft.update((d) => ({ ...d, ...c })); }
  protected setRes(c: Partial<ResolveCmd>): void { this.res.update((r) => ({ ...r, ...c })); }

  protected setNf(c: Partial<{ partnerId: string; status: NoteStatus | ''; page: number }>, resetPage = true): void {
    this.nf.update((f) => ({ ...f, ...c, ...(resetPage ? { page: 0 } : {}) }));
    this.loadNotes();
  }

  private loadNotes(): void {
    this.service.notes(this.nf()).subscribe({
      next: (p) => this.notes.set(p),
      error: (e: HttpErrorResponse) => { this.notes.set(null); this.notify.error(e.error?.message ?? 'Could not load the notes.'); }
    });
  }

  protected loadDisputes(status: DisputeStatus | ''): void {
    this.dStatus.set(status);
    this.disputes.set(null);
    this.service.disputes(status).subscribe({
      next: (r) => { this.disputes.set(r); if (status === 'OPEN') this.openCount.set(r.length); },
      error: (e: HttpErrorResponse) => { this.disputes.set([]); this.notify.error(e.error?.message ?? 'Could not load the disputes.'); }
    });
  }

  protected raise(): void {
    const p = this.chosen();
    const d = this.draft();
    const problem = noteProblem(d, p);
    if (problem) { this.notify.error(problem); return; }
    const role: PartnerRole = d.role ?? p!.roles[0];
    this.busy.set(true);
    this.service.raiseNote({ ...d, role, reason: d.reason.trim() }).subscribe({
      next: (n) => {
        this.busy.set(false);
        this.draft.set(blankNote());
        this.notify.success(`${n.noteNo} sent for approval.`);
        this.loadNotes();
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not raise the note.'); }
    });
  }

  protected startResolve(x: DisputeRow): void {
    this.resolving.set(this.resolving()?.id === x.id ? null : x);
    this.res.set({ outcome: 'OURS_STANDS', resolution: '', noteType: null, noteAmount: null });
  }

  protected resolve(): void {
    const x = this.resolving();
    if (!x) return;
    const r = this.res();
    const cmd: ResolveCmd = r.outcome === 'NOTE' ? { ...r, noteType: r.noteType ?? 'DEBIT' } : { ...r, noteType: null, noteAmount: null };
    const problem = resolveProblem(cmd);
    if (problem) { this.notify.error(problem); return; }
    if (cmd.outcome === 'WITHDRAWN' && !confirm(`Withdraw ${x.lineRef}? It will never be billed.`)) return;
    this.busy.set(true);
    this.service.resolve(x.id, { ...cmd, resolution: cmd.resolution.trim() }).subscribe({
      next: () => {
        this.busy.set(false);
        this.resolving.set(null);
        this.notify.success(`Dispute on ${x.lineRef} settled.`);
        this.loadDisputes(this.dStatus());
        if (this.dStatus() !== 'OPEN') this.service.disputes('OPEN').subscribe({ next: (o) => this.openCount.set(o.length), error: () => undefined });
        if (cmd.outcome === 'NOTE') this.loadNotes();
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not settle the dispute.'); }
    });
  }
}
