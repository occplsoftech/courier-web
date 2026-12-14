import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { Page } from '@core/models/page.model';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { BILLING_CSS } from './billing-styles';
import {
  COST_STATUS_LABEL, CostFilter, CostLineDetail, CostLineStatus, CostLineView, SOURCE_LABEL, addonsOf, firstOfMonth, fixedText
} from './cost-line.model';
import { PortalLinePage, PortalMe, portalNextStep } from './partner-portal.model';
import { PartnerPortalService } from './partner-portal.service';
import { ADDON_CODES, AddonCode, LEGS, labelOf } from './rate-card.model';
import { today } from './rate-card-list';
import { STATEMENT_STATUS_LABEL, StatementRow, periodLabel } from './statement.model';
import { gstLabel, rolesLabel } from './vendor-billing.model';

/**
 * PDP Management → My Billing: the partner's own side of vendor billing. Their statements (accept, dispute a line, send
 * the GST invoice) and every handover priced for them, with how each amount was worked out. The API shows a partner only
 * its own work, and only statements once they are sent.
 */
@Component({
  selector: 'app-partner-billing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, RouterLink, UiPagination],
  template: `
    <div class="pg">
      @if (me(); as m) {
        <header class="page__head">
          <div><h1 class="text-h1">My Billing</h1>
            <p class="text-caption">{{ m.name }} · {{ roles(m) }}. What we owe you for each pickup, manifest and delivery, and your monthly statements.</p></div>
        </header>

        <section class="tot" aria-label="Waiting for you">
          <div class="tile"><span class="tile__k">To review</span><b>{{ m.toReview }}</b> statement(s) to accept or dispute</div>
          <div class="tile"><span class="tile__k">To invoice</span><b>{{ m.toInvoice }}</b> statement(s) waiting for your GST invoice</div>
        </section>

        <section class="card">
          <h2>Statements</h2>
          @if (!statements()?.content?.length) { <p class="muted">No statements yet. A statement reaches you here once we send it for the month.</p> }
          @else {
            <div class="tw"><table class="t">
              <thead><tr><th>Statement</th><th>Month</th><th>Status</th><th class="num">Taxable</th><th class="num">Net</th><th>Next</th></tr></thead>
              <tbody>@for (s of statements()!.content; track s.id) {
                <tr><td><a [routerLink]="['/partner-billing/statements', s.id]"><b>{{ s.statementNo }}</b></a><div class="sub">{{ s.lineCount }} line(s)</div></td>
                  <td class="nw">{{ period(s.period) }}</td>
                  <td><span class="st" [attr.data-s]="s.status">{{ statusLabel[s.status] }}</span></td>
                  <td class="num">₹{{ s.taxable | number: '1.2-2' }}</td>
                  <td class="num">₹{{ abs(s.net) | number: '1.2-2' }}<div class="sub">{{ s.net < 0 ? 'you owe us' : 'we owe you' }}</div></td>
                  <td class="sub">{{ next(s) }}</td></tr>
              }</tbody>
            </table></div>
            @if (statements()!.totalPages > 1) { <app-pagination [page]="statements()!" (pageChange)="loadStatements($event)" /> }
          }
        </section>

        <section class="card">
          <h2>Work priced for you</h2>
          <div class="filters">
            <input class="in grow" type="search" placeholder="Search Shipment No. or manifest" aria-label="Search Shipment No. or manifest" [value]="filter().q"
              (change)="set({ q: $any($event.target).value })" />
            <select class="in" aria-label="Leg" [value]="filter().leg" (change)="set({ leg: $any($event.target).value })">
              <option value="">All legs</option>
              @for (l of legs; track l.value) { <option [value]="l.value">{{ l.label }}</option> }
            </select>
            <select class="in" aria-label="Status" [value]="filter().status" (change)="set({ status: $any($event.target).value })">
              <option value="">All statuses</option>
              @for (s of statuses; track s) { <option [value]="s">{{ costStatus[s] }}</option> }
            </select>
            <label class="fld"><span>From</span><input class="in" type="date" aria-label="From" [value]="filter().from" (change)="set({ from: $any($event.target).value })" /></label>
            <label class="fld"><span>To</span><input class="in" type="date" aria-label="To" [value]="filter().to" (change)="set({ to: $any($event.target).value })" /></label>
          </div>
          @if (lines(); as p) {
            <p class="sub">@for (t of p.totals; track t.status) { <span class="tl">{{ costStatus[t.status] }}: {{ t.lines }} line(s)@if (t.status !== 'UNPRICED') {, ₹{{ t.taxable | number: '1.2-2' }} + GST ₹{{ t.gst | number: '1.2-2' }}}</span> }</p>
            @if (!p.page.content.length) { <p class="muted">No work priced for you in this period.</p> }
            @else {
              <div class="tw"><table class="t">
                <thead><tr><th>Date</th><th>Work</th><th>Leg</th><th class="num">Billed kg</th><th class="num">Amount</th><th>Status</th></tr></thead>
                <tbody>@for (l of p.page.content; track l.id) {
                  <tr class="row" [class.sel]="openId() === l.id" tabindex="0" (click)="open(l)" (keydown.enter)="open(l)">
                    <td class="nw">{{ l.eventDate | date: 'd MMM y' }}</td>
                    <td><b>{{ l.unitRef }}</b><div class="sub">{{ source[l.source] }}@if (fixed(l); as fx) { · {{ fx }} }</div></td>
                    <td>{{ leg(l) }}</td>
                    <td class="num">{{ l.billedKg == null ? '—' : (l.billedKg | number: '1.0-3') }}</td>
                    <td class="num">@if (l.taxable != null) { ₹{{ l.taxable | number: '1.2-2' }} } @else { — }</td>
                    <td><span class="st" [attr.data-s]="l.status">{{ costStatus[l.status] }}</span>
                      @if (l.status === 'UNPRICED') { <div class="warn">Not priced yet; we are on it.</div> }</td>
                  </tr>
                  @if (openId() === l.id) {
                    <tr class="det"><td colspan="6">
                      @if (detail(); as d) {
                        @if (d.working.length) { <ol class="steps">@for (s of d.working; track $index) { <li>{{ s }}</li> }</ol> }
                        @if (d.line.taxable != null) {
                          <dl class="sum">
                            <dt>Freight</dt><dd>₹{{ d.line.freight | number: '1.2-2' }}</dd>
                            @for (a of addons(d); track $index) { <dt>{{ addonName(a.code) }}</dt><dd>₹{{ a.amount | number: '1.2-2' }}</dd> }
                            <dt>Taxable</dt><dd><b>₹{{ d.line.taxable | number: '1.2-2' }}</b></dd>
                            <dt>GST</dt><dd>{{ gst(d.line) }} · ₹{{ d.line.gstAmount | number: '1.2-2' }}</dd>
                          </dl>
                        }
                      } @else { <p class="muted">Loading…</p> }
                    </td></tr>
                  }
                }</tbody>
              </table></div>
              @if (p.page.totalPages > 1) { <app-pagination [page]="p.page" (pageChange)="set({ page: $event }, false)" /> }
            }
          } @else { <p class="muted">Loading…</p> }
        </section>
      } @else if (failed()) {
        <p class="muted">{{ failed() }}</p>
      } @else { <p class="muted">Loading…</p> }
    </div>
  `,
  styles: [BILLING_CSS, `
    .tot { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .tile { display: flex; flex-direction: column; gap: 2px; background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 14px 16px; font: 400 15px var(--font-sans); }
    .tile__k { color: var(--content-muted); font: 600 13px var(--font-sans); text-transform: uppercase; letter-spacing: .04em; }
    .tile b { font-size: 22px; }
    .grow { flex: 1 1 200px; }
    .tl + .tl::before { content: ' · '; }
    .row.sel { background: var(--surface-muted); }
    .det > td { background: var(--surface-muted); }
    .steps { margin: 0 0 12px; padding-left: 20px; font: 400 14px/1.6 var(--font-sans); }
    .sum { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; font: 400 15px var(--font-sans); } .sum dt { color: var(--content-muted); } .sum dd { margin: 0; }
    .muted { color: var(--content-muted); margin: 0; }
  `]
})
export class PartnerBilling {
  private readonly service = inject(PartnerPortalService);
  private readonly notify = inject(NotificationService);

  protected readonly on = today();
  protected readonly statusLabel = STATEMENT_STATUS_LABEL;
  protected readonly costStatus = COST_STATUS_LABEL;
  protected readonly statuses: CostLineStatus[] = ['PRICED', 'PROVISIONAL', 'UNPRICED', 'REVERSED'];
  protected readonly source = SOURCE_LABEL;
  protected readonly legs = LEGS;
  protected readonly fixed = fixedText;
  protected readonly period = periodLabel;
  protected readonly next = portalNextStep;
  protected readonly abs = Math.abs;
  protected readonly roles = (m: PortalMe) => rolesLabel(m.roles);
  protected readonly leg = (l: CostLineView) => labelOf(LEGS, l.leg);
  protected readonly addons = (d: CostLineDetail) => addonsOf(d.addonsJson);
  protected readonly addonName = (c: string) => labelOf(ADDON_CODES, c as AddonCode) || c;
  protected readonly gst = (l: CostLineView) => gstLabel(l.gstType, l.gstRate);

  protected readonly me = signal<PortalMe | null>(null);
  protected readonly failed = signal<string | null>(null);
  protected readonly statements = signal<Page<StatementRow> | null>(null);
  protected readonly filter = signal<CostFilter>({ partnerId: '', leg: '', status: '', from: firstOfMonth(this.on), to: this.on, q: '', page: 0 });
  protected readonly lines = signal<PortalLinePage | null>(null);
  protected readonly openId = signal<string | null>(null);
  protected readonly detail = signal<CostLineDetail | null>(null);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'PDP Management' }, { label: 'My Billing' }]);
    this.service.me().subscribe({
      next: (m) => { this.me.set(m); this.loadStatements(0); this.load(); },
      error: (e: HttpErrorResponse) => this.failed.set(e.error?.message ?? 'Your branch is not set up as a billing partner yet. Ask the company to link it.')
    });
  }

  protected loadStatements(page: number): void {
    this.service.statements(page).subscribe({
      next: (p) => this.statements.set(p),
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not load your statements.')
    });
  }

  protected set(change: Partial<CostFilter>, resetPage = true): void {
    this.filter.update((f) => ({ ...f, ...change, ...(resetPage ? { page: 0 } : {}) }));
    this.openId.set(null);
    this.load();
  }

  private load(): void {
    const f = this.filter();
    if (f.from && f.to && f.from > f.to) { this.notify.error('The start date is after the end date.'); return; }
    this.service.lines(f).subscribe({
      next: (p) => this.lines.set(p),
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not load your work.')
    });
  }

  protected open(l: CostLineView): void {
    if (this.openId() === l.id) { this.openId.set(null); return; }
    this.openId.set(l.id);
    this.detail.set(null);
    this.service.line(l.id).subscribe({
      next: (d) => { if (this.openId() === l.id) this.detail.set(d); },
      error: () => this.notify.error('Could not open the line.')
    });
  }
}
