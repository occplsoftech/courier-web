import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { BILLING_CSS } from './billing-styles';
import { FixedUse, MarginReport, ReportKind, Scorecard, capText, lastMonth, periodProblem } from './billing-report.model';
import { BillingReportService } from './billing-report.service';
import { today } from './rate-card-list';

/**
 * Vendor Billing → Reports: margin per shipment, lane and customer (what the customer paid less what partners cost us);
 * the partner scorecard (cost, turnaround, returns, damage, disputes); and how much of each monthly fixed deal was used.
 * Each downloads as an Excel file.
 */
@Component({
  selector: 'app-billing-reports',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule, RouterLink],
  template: `
    <div class="pg">
      <header class="page__head">
        <div><h1 class="text-h1">Billing Reports</h1>
          <p class="text-caption">Margin after partner costs, how each partner performs, and how fixed deals are used.</p></div>
        <div class="head-acts">
          <button type="button" class="pill" [disabled]="busy()" (click)="download()"><mat-icon>download</mat-icon> Export to Excel</button>
        </div>
      </header>

      <div class="tabs" role="tablist">
        @for (t of tabs; track t.key) {
          <button type="button" class="tab" role="tab" [class.on]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="show(t.key)">{{ t.label }}</button>
        }
      </div>

      <section class="card">
        <div class="filters">
          <label class="fld"><span>From</span><input class="in" type="date" aria-label="From" [max]="on" [value]="from()" (change)="from.set($any($event.target).value)" /></label>
          <label class="fld"><span>To</span><input class="in" type="date" aria-label="To" [max]="on" [value]="to()" (change)="to.set($any($event.target).value)" /></label>
          <button type="button" class="pill pill--main" [disabled]="busy()" (click)="load()">Show</button>
          <span class="sub">Up to 92 days.</span>
        </div>

        @if (busy()) { <p class="muted">Loading…</p> }
        @else if (tab() === 'margins') {
          @if (margins(); as m) {
            <div class="tot">
              <div class="tile"><span class="tile__k">Shipments</span><b>{{ m.count }}</b>@if (m.withoutCost) { <span class="warn">{{ m.withoutCost }} with no partner cost yet</span> }</div>
              <div class="tile"><span class="tile__k">Revenue</span><b>₹{{ m.revenue | number: '1.0-0' }}</b><span class="sub">before GST</span></div>
              <div class="tile"><span class="tile__k">Partner cost</span><b>₹{{ m.cost | number: '1.0-0' }}</b></div>
              <div class="tile"><span class="tile__k">Margin</span><b [class.neg]="m.margin < 0">{{ m.margin < 0 ? '−' : '' }}₹{{ abs(m.margin) | number: '1.0-0' }}</b><span class="sub">{{ pct(m.marginPct) }}</span></div>
            </div>
            @if (!m.count) { <p class="muted">No shipments booked in this period.</p> }
            @else {
              <div class="two">
                <div><h2>By lane</h2>
                  <div class="tw"><table class="t">
                    <thead><tr><th>Lane</th><th class="num">Shipments</th><th class="num">Revenue</th><th class="num">Margin</th></tr></thead>
                    <tbody>@for (g of m.byLane; track g.key) {
                      <tr><td>{{ g.key }}</td><td class="num">{{ g.shipments }}</td><td class="num">₹{{ g.revenue | number: '1.0-0' }}</td>
                        <td class="num" [class.neg]="g.margin < 0">{{ g.margin < 0 ? '−' : '' }}₹{{ abs(g.margin) | number: '1.0-0' }}<div class="sub">{{ pct(g.marginPct) }}</div></td></tr>
                    }</tbody>
                  </table></div></div>
                <div><h2>By customer</h2>
                  <div class="tw"><table class="t">
                    <thead><tr><th>Customer</th><th class="num">Shipments</th><th class="num">Revenue</th><th class="num">Margin</th></tr></thead>
                    <tbody>@for (g of m.byCustomer; track g.key) {
                      <tr><td>{{ g.key }}</td><td class="num">{{ g.shipments }}</td><td class="num">₹{{ g.revenue | number: '1.0-0' }}</td>
                        <td class="num" [class.neg]="g.margin < 0">{{ g.margin < 0 ? '−' : '' }}₹{{ abs(g.margin) | number: '1.0-0' }}<div class="sub">{{ pct(g.marginPct) }}</div></td></tr>
                    }</tbody>
                  </table></div></div>
              </div>
              <h2 class="mt">Lowest margins first</h2>
              <p class="sub">Partner cost is what was priced for each box (pickup, linehaul, delivery, returns), the partner's share of
                collections, and the month's fixed charge spread evenly over the shipments it covers. Showing {{ m.shipments.length }} of {{ m.count }}; the Excel file has all of them.</p>
              <div class="tw"><table class="t">
                <thead><tr><th>Shipment No.</th><th>Booked</th><th>Customer</th><th>Lane</th><th class="num">Revenue</th><th class="num">Partner work</th><th class="num">Shares</th><th class="num">Fixed</th><th class="num">Margin</th></tr></thead>
                <tbody>@for (s of m.shipments; track s.shipmentId) {
                  <tr><td><a [routerLink]="['/shipments', s.shipmentId]"><b>{{ s.shipmentNo }}</b></a></td><td class="nw">{{ s.bookingDate | date: 'd MMM' }}</td>
                    <td>{{ s.customer }}</td><td>{{ s.lane }}</td><td class="num">₹{{ s.revenue | number: '1.2-2' }}</td>
                    <td class="num">₹{{ s.partnerCost | number: '1.2-2' }}</td><td class="num">₹{{ s.shareCost | number: '1.2-2' }}</td>
                    <td class="num">₹{{ s.fixedCost | number: '1.2-2' }}</td>
                    <td class="num" [class.neg]="s.margin < 0">{{ s.margin < 0 ? '−' : '' }}₹{{ abs(s.margin) | number: '1.2-2' }}<div class="sub">{{ pct(s.marginPct) }}</div></td></tr>
                }</tbody>
              </table></div>
            }
          }
        } @else if (tab() === 'scorecard') {
          @if (scorecard(); as rows) {
            @if (!rows.length) { <p class="muted">No partner work in this period.</p> }
            @else {
              <div class="tw"><table class="t">
                <thead><tr><th>Partner</th><th class="num">Lines</th><th class="num">Cost</th><th class="num">Delivered</th><th class="num">Avg. days to deliver</th>
                  <th class="num">Returned</th><th class="num">Linehaul LRs</th><th class="num">Damaged</th><th class="num">Disputes</th></tr></thead>
                <tbody>@for (r of rows; track r.partnerId) {
                  <tr><td><a [routerLink]="['/vendor-billing/partners', r.partnerId]"><b>{{ r.partner }}</b></a></td>
                    <td class="num">{{ r.lines }}</td><td class="num">₹{{ r.cost | number: '1.0-0' }}</td><td class="num">{{ r.delivered }}</td>
                    <td class="num">{{ r.avgTatDays == null ? '—' : (r.avgTatDays | number: '1.1-1') }}</td>
                    <td class="num">{{ r.returned }}@if (r.rtoPct != null) { <div class="sub">{{ r.rtoPct }}% of delivered and returned</div> }</td>
                    <td class="num">{{ r.linehaulLrs }}</td><td class="num" [class.neg]="r.damaged > 0">{{ r.damaged }}</td>
                    <td class="num">{{ r.disputes }}@if (r.disputes) { <div class="sub">{{ r.disputesUpheld }} upheld</div> }</td></tr>
                }</tbody>
              </table></div>
              <p class="sub mt">Days to deliver: booking to delivery, for shipments the partner delivered. Damaged: shipments the partner handled
                that were reported damaged. Upheld: disputes settled in the partner's favour (a note, or the line withdrawn).</p>
            }
          }
        } @else {
          @if (fixed(); as rows) {
            @if (!rows.length) { <p class="muted">No monthly fixed charges in this period.</p> }
            @else {
              <div class="tw"><table class="t">
                <thead><tr><th>Month</th><th>Partner</th><th>Covers</th><th class="num">Fixed</th><th class="num">Over the cap</th><th class="num">Total</th><th>LRs</th><th class="num">Per LR</th></tr></thead>
                <tbody>@for (f of rows; track f.costLineId) {
                  <tr><td class="nw">{{ f.date | date: 'MMM y' }}</td><td>{{ f.partner }}</td>
                    <td>{{ f.covers }}<div class="sub">{{ f.unitType === 'GROUP' ? 'Group' : 'Customer' }}@if (f.days != null) { · {{ f.days }} day(s) }</div></td>
                    <td class="num">₹{{ f.fixed | number: '1.2-2' }}</td><td class="num">{{ f.overCap ? '₹' + (f.overCap | number: '1.2-2') : '—' }}</td>
                    <td class="num">₹{{ f.taxable | number: '1.2-2' }}</td>
                    <td [class.warn]="(f.capUsedPct ?? 0) < 50">{{ cap(f) }}</td>
                    <td class="num">{{ f.perLr == null ? '—' : '₹' + (f.perLr | number: '1.2-2') }}</td></tr>
                }</tbody>
              </table></div>
              <p class="sub mt">A deal used well under its cap costs more per LR than the per-shipment rate would; consider a smaller fixed charge.</p>
            }
          }
        }
      </section>
    </div>
  `,
  styles: [BILLING_CSS, `
    .tot { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .tile { display: flex; flex-direction: column; gap: 2px; border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 14px 16px; font: 400 15px var(--font-sans); }
    .tile__k { color: var(--content-muted); font: 600 13px var(--font-sans); text-transform: uppercase; letter-spacing: .04em; }
    .tile b { font-size: 22px; }
    .two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }
    .two h2, .mt { margin-top: 16px; }
    .neg { color: #b3261e; }
    .muted { color: var(--content-muted); margin: 0; }
    @media (max-width: 900px) { .two { grid-template-columns: 1fr; } }
  `]
})
export class BillingReports {
  private readonly service = inject(BillingReportService);
  private readonly notify = inject(NotificationService);

  protected readonly on = today();
  protected readonly tabs: { key: ReportKind; label: string }[] = [
    { key: 'margins', label: 'Margin' }, { key: 'scorecard', label: 'Partner scorecard' }, { key: 'fixed', label: 'Fixed deals' }
  ];
  protected readonly cap = capText;
  protected readonly abs = Math.abs;
  protected readonly pct = (p: number | null) => p == null ? '—' : `${p}%`;

  protected readonly tab = signal<ReportKind>('margins');
  protected readonly from = signal(lastMonth(this.on).from);
  protected readonly to = signal(lastMonth(this.on).to);
  protected readonly busy = signal(false);
  protected readonly margins = signal<MarginReport | null>(null);
  protected readonly scorecard = signal<Scorecard[] | null>(null);
  protected readonly fixed = signal<FixedUse[] | null>(null);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor Billing' }, { label: 'Billing Reports' }]);
    this.load();
  }

  protected show(t: ReportKind): void { this.tab.set(t); this.load(); }

  protected load(): void {
    const problem = periodProblem(this.from(), this.to());
    if (problem) { this.notify.error(problem); return; }
    const [from, to] = [this.from(), this.to()];
    const failed = (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not load the report.'); };
    this.busy.set(true);
    switch (this.tab()) {
      case 'margins': this.service.margins(from, to).subscribe({ next: (r) => { this.margins.set(r); this.busy.set(false); }, error: failed }); break;
      case 'scorecard': this.service.scorecard(from, to).subscribe({ next: (r) => { this.scorecard.set(r); this.busy.set(false); }, error: failed }); break;
      default: this.service.fixedUse(from, to).subscribe({ next: (r) => { this.fixed.set(r); this.busy.set(false); }, error: failed });
    }
  }

  protected download(): void {
    const problem = periodProblem(this.from(), this.to());
    if (problem) { this.notify.error(problem); return; }
    this.busy.set(true);
    this.service.export(this.tab(), this.from(), this.to()).subscribe({
      next: (b) => {
        this.busy.set(false);
        const url = URL.createObjectURL(b);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${this.tab()}-${this.from()}-to-${this.to()}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => { this.busy.set(false); this.notify.error('Could not make the Excel file.'); }
    });
  }
}
