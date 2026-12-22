import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { Page } from '@core/models/page.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { ShipmentService } from '../shipment/shipment.service';
import { CoLoaderService } from '../manifest/co-loader.service';
import { ManifestService } from '../manifest/manifest.service';
import { AllocationRow, loadAllocationRows } from './billing-allocation';
import { CostFilter, CostLinePage, costSplit, firstOfMonth } from './cost-line.model';
import { CostLineService } from './cost-line.service';
import { CardSummary, LEG_SHORT, Leg } from './rate-card.model';
import { RateCardService } from './rate-card.service';
import { cardBucket, today } from './rate-card-list';
import { StatementRow, ToPay } from './statement.model';
import { StatementService } from './statement.service';
import { BillingPartner, rolesLabel } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

export const DASH_LEGS: Leg[] = ['FIRST_MILE', 'LINEHAUL', 'LAST_MILE', 'RTO', 'REVERSE_PICKUP'];

/** One row of the capability matrix: which legs a partner has a rate card in use for. */
export interface CapabilityRow { partner: BillingPartner; legs: Set<Leg>; hasCard: boolean; }

/**
 * Partners with no card in use are the ones whose work cannot be priced. A card counts when it is approved and has not ended
 * (the same rule as the rate card list's "In use").
 */
export function capabilityRows(partners: BillingPartner[], cards: CardSummary[], on: string): CapabilityRow[] {
  const inUse = cards.filter((c) => cardBucket(c, on) === 'IN_USE' && (!c.validFrom || c.validFrom <= on));
  return partners.filter((p) => p.status === 'ACTIVE').map((p) => {
    const mine = inUse.filter((c) => c.partnerId === p.id);
    const legs = new Set<Leg>();
    mine.forEach((c) => (c.legs ?? []).forEach((l) => legs.add(l)));
    return { partner: p, legs, hasCard: mine.length > 0 };
  });
}

/**
 * Vendor Billing → Overview: where the partner side stands today. Everything is read from the existing lists; nothing here
 * changes data.
 */
@Component({
  selector: 'app-billing-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, MatIconModule, RouterLink],
  template: `
    <div class="bd">
      <header class="page__head">
        <div><h1 class="text-h1">Dashboard</h1>
          <p class="text-caption">Vendors and co-loaders: who can be paid for which work, what is waiting, and what is due.</p></div>
        <div class="head-acts"><a class="pill pill--main" routerLink="/vendor-billing/partners/new"><mat-icon>add</mat-icon> Add partner</a></div>
      </header>

      <div class="notice"><b>Partner category and service are separate.</b> A partner may be a vendor, a co-loader or both. What it can be paid for comes
        from its rate card in use: pickup, delivery, RTO and reverse pickup on the vendor side, and line-haul transport for a co-loader.</div>

      @if (loading()) { <p class="muted">Loading…</p> } @else {
        <section class="kpis" aria-label="This month">
          <a class="kpi" routerLink="/vendor-billing/partners"><span class="kpi__l">Active partners</span><b>{{ active().length }}</b>
            <span class="sub">{{ vendors() }} vendor · {{ coLoaders() }} co-loader · {{ both() }} both</span></a>
          <a class="kpi" routerLink="/shipments"><span class="kpi__l">Booked shipments</span><b>{{ booked() == null ? '—' : (booked() | number) }}</b>
            <span class="sub">Booked this month</span></a>
          <a class="kpi" routerLink="/vendor-billing/cost-lines"><span class="kpi__l">Vendor-side cost</span><b>₹{{ split().vendorSide | number: '1.2-2' }}</b>
            <span class="sub">Pickup, delivery, RTO and reverse this month · {{ split().vendorLines }} line(s), before GST</span></a>
          <a class="kpi" routerLink="/vendor-billing/cost-lines" [queryParams]="{ leg: 'LINEHAUL' }"><span class="kpi__l">Co-loader cost</span><b>₹{{ split().coLoader | number: '1.2-2' }}</b>
            <span class="sub">Manifest transport this month · {{ split().coLoaderLines }} line(s), before GST</span></a>
        </section>
        <section class="kpis kpis--3">
          <a class="kpi" routerLink="/vendor-billing/rate-cards"><span class="kpi__l">Rate cards in use</span><b>{{ cardCount().IN_USE }}</b>
            <span class="sub">{{ cardCount().DRAFT }} draft · {{ cardCount().PENDING_APPROVAL }} waiting for approval</span></a>
          <a class="kpi" [class.warn]="unpriced() > 0" routerLink="/vendor-billing/cost-lines">
            <span class="kpi__l">Unpriced work</span><b>{{ unpriced() }}</b>
            <span class="sub">{{ unpriced() ? 'No card priced these: add a rate or price them again' : 'Everything handed over is priced' }}</span></a>
          <a class="kpi" routerLink="/vendor-billing/statements"><span class="kpi__l">Due to pay</span><b>₹{{ dueTotal() | number: '1.2-2' }}</b>
            <span class="sub">{{ due().length }} approved statement(s)@if (noBank() > 0) { · {{ noBank() }} without an approved bank account }</span></a>
        </section>

        <section class="card">
          <div class="h2row"><h2 class="h2">Shipments with a partner</h2><a class="link" routerLink="/vendor-billing/allocation">See all</a></div>
          @if (!recent()) { <p class="muted">Loading…</p> }
          @else if (!recent()!.length) { <p class="muted">No shipment is on a manifest with a co-loader or vendor yet.</p> }
          @else {
            <div class="tw"><table class="t ship">
              <thead><tr><th>LR</th><th>Client</th><th>Destination</th><th>Delivery partner</th><th>Manifest</th><th>Co-loader</th></tr></thead>
              <tbody>@for (r of recent(); track $index) {
                <tr><td><b>{{ r.lr }}</b></td><td>{{ r.client }}</td><td>{{ r.destination || '—' }}</td><td>{{ r.deliveryPartner }}</td><td>{{ r.manifest }}</td><td>{{ r.coLoader }}</td></tr>
              }</tbody>
            </table></div>
          }
        </section>

        <section class="grid2">
          <div class="card">
            <h2 class="h2">Statements</h2>
            <ul class="rows">
              <li><span>With the partner (sent)</span><b>{{ stmt().sent }}</b></li>
              <li><span>Waiting for approval</span><b>{{ stmt().pending }}</b></li>
              <li><span>Approved, not paid</span><b>{{ due().length }}</b></li>
              <li><span>Open disputes and notes</span><a routerLink="/vendor-billing/notes">open</a></li>
            </ul>
          </div>
          <div class="card">
            <h2 class="h2">Cost lines by status, this month</h2>
            <ul class="rows">
              @for (t of costTotals(); track t.status) {
                <li><span>{{ t.status }}</span><b>{{ t.lines }} · ₹{{ t.taxable | number: '1.2-2' }}</b></li>
              } @empty { <li><span>No cost lines yet</span></li> }
            </ul>
          </div>
        </section>

        <section class="card">
          <h2 class="h2">Who can be paid for what</h2>
          <p class="sub">A green mark means the partner has a rate card in use that prices that leg. A partner with no card cannot be billed.</p>
          @if (!matrix().length) { <p class="muted">No active partners yet.</p> } @else {
            <div class="tw"><table class="t">
              <thead><tr><th>Partner</th><th>Role</th>@for (l of legs; track l) { <th class="c">{{ legShort[l] }}</th> }</tr></thead>
              <tbody>@for (r of matrix(); track r.partner.id) {
                <tr [class.nocard]="!r.hasCard">
                  <td><a class="name" [routerLink]="['/vendor-billing/partners', r.partner.id]">{{ r.partner.name }}</a>
                    @if (!r.hasCard) { <div class="sub">No rate card in use</div> }</td>
                  <td>{{ role(r.partner) }}</td>
                  @for (l of legs; track l) { <td class="c">@if (r.legs.has(l)) { <span class="on" title="Rate card in use">✓</span> } @else { <span class="off">—</span> }</td> }
                </tr>
              }</tbody>
            </table></div>
          }
        </section>
      }
    </div>
  `,
  styles: [`
    .bd { display: flex; flex-direction: column; gap: 16px; }
    .head-acts { display: flex; gap: 10px; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 20px; box-shadow: var(--shadow-clay-sm); }
    .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
    .kpis--3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .notice { background: #eff5ff; color: #3c5d96; padding: 12px 14px; border-radius: 8px; font: 400 15px/1.5 var(--font-sans); }
    .h2row { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; } .link { font: 600 14px var(--font-sans); color: var(--brand-primary, #1f4fd8); }
    .kpi { display: flex; flex-direction: column; gap: 4px; background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 16px; text-decoration: none; color: var(--content-fg); box-shadow: var(--shadow-clay-sm); }
    .kpi b { font: 700 26px var(--font-sans); } .kpi__l { color: var(--content-muted); font: 600 13px var(--font-sans); text-transform: uppercase; letter-spacing: .04em; }
    .kpi.warn { border-color: #e0a800; background: #fff9e8; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .h2 { margin: 0 0 10px; font: 600 17px var(--font-sans); }
    .rows { list-style: none; margin: 0; padding: 0; } .rows li { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); }
    .sub { color: var(--content-muted); font-size: 14px; } .muted { color: var(--content-muted); margin: 0; }
    .tw { overflow-x: auto; }
    .t { width: 100%; border-collapse: collapse; } .t th, .t td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); }
    .t th { color: var(--content-muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; } .c { text-align: center !important; }
    .name { font-weight: 600; color: var(--content-fg); } .on { color: var(--success); font-weight: 700; } .off { color: var(--content-muted); }
    .nocard td { background: #fff9e8; }
    .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); text-decoration: none; }
    .pill--main { background: var(--brand-primary, #1f4fd8); border-color: transparent; color: #fff; } .pill mat-icon { font-size: 18px; width: 18px; height: 18px; }
    @media (max-width: 900px) { .kpis, .kpis--3 { grid-template-columns: 1fr 1fr; } .grid2 { grid-template-columns: 1fr; } }
  `]
})
export class BillingDashboard {
  private readonly partnersApi = inject(VendorBillingService);
  private readonly cardsApi = inject(RateCardService);
  private readonly costApi = inject(CostLineService);
  private readonly stmtApi = inject(StatementService);

  protected readonly legs = DASH_LEGS;
  protected readonly legShort = LEG_SHORT;
  protected readonly loading = signal(true);
  private readonly partners = signal<BillingPartner[]>([]);
  private readonly cards = signal<CardSummary[]>([]);
  protected readonly costTotals = signal<CostLinePage['totals']>([]);
  private readonly haulTotals = signal<CostLinePage['totals']>([]);
  protected readonly split = computed(() => costSplit(this.costTotals(), this.haulTotals()));
  /** Null when the count could not be read. */
  protected readonly booked = signal<number | null>(null);
  /** The newest five; null while loading. */
  protected readonly recent = signal<AllocationRow[] | null>(null);
  protected readonly due = signal<ToPay[]>([]);
  protected readonly stmt = signal({ sent: 0, pending: 0 });
  private readonly on = today();

  protected readonly active = computed(() => this.partners().filter((p) => p.status === 'ACTIVE'));
  protected readonly vendors = computed(() => this.active().filter((p) => p.roles.length === 1 && p.roles[0] === 'VENDOR').length);
  protected readonly coLoaders = computed(() => this.active().filter((p) => p.roles.length === 1 && p.roles[0] === 'CO_LOADER').length);
  protected readonly both = computed(() => this.active().filter((p) => p.roles.length > 1).length);
  protected readonly cardCount = computed(() => {
    const n = { IN_USE: 0, DRAFT: 0, PENDING_APPROVAL: 0, OLD: 0 };
    this.cards().forEach((c) => n[cardBucket(c, this.on)]++);
    return n;
  });
  protected readonly unpriced = computed(() => this.costTotals().find((t) => t.status === 'UNPRICED')?.lines ?? 0);
  protected readonly dueTotal = computed(() => this.due().reduce((a, d) => a + (d.net > 0 ? d.net : 0), 0));
  protected readonly noBank = computed(() => this.due().filter((d) => !d.hasBank).length);
  protected readonly matrix = computed(() => capabilityRows(this.partners(), this.cards(), this.on));
  protected readonly role = (p: BillingPartner) => rolesLabel(p.roles);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor' }, { label: 'Dashboard' }]);
    const safe = <T>(o: Observable<T>, v: T): Observable<T> => o.pipe(catchError(() => of(v)));
    const month: CostFilter = { partnerId: '', leg: '', status: '', from: firstOfMonth(this.on), to: this.on, q: '', page: 0 };
    const partners$ = safe(this.partnersApi.list(), [] as BillingPartner[]).pipe(shareReplay(1));
    loadAllocationRows(inject(ManifestService), inject(CoLoaderService), partners$, 5)
      .subscribe((rows) => this.recent.set(rows.slice(0, 5)));
    forkJoin({
      partners: partners$,
      cards: safe(this.cardsApi.list(), [] as CardSummary[]),
      cost: safe<CostLinePage | null>(this.costApi.search(month), null),
      haul: safe<CostLinePage | null>(this.costApi.search({ ...month, leg: 'LINEHAUL' }), null),
      booked: safe<number | null>(inject(ShipmentService).list({ bookingDateFrom: month.from, bookingDateTo: month.to, page: 0, size: 1 })
        .pipe(map((p) => p.totalElements)), null),
      due: safe(this.stmtApi.toPay(), [] as ToPay[]),
      sent: safe<Page<StatementRow> | null>(this.stmtApi.search({ period: '', status: 'SENT', partnerId: '', page: 0 }), null),
      pending: safe<Page<StatementRow> | null>(this.stmtApi.search({ period: '', status: 'PENDING_APPROVAL', partnerId: '', page: 0 }), null)
    }).subscribe((r) => {
      this.partners.set(r.partners);
      this.cards.set(r.cards);
      this.costTotals.set(r.cost?.totals ?? []);
      this.haulTotals.set(r.haul?.totals ?? []);
      this.booked.set(r.booked);
      this.due.set(r.due);
      this.stmt.set({ sent: r.sent?.totalElements ?? 0, pending: r.pending?.totalElements ?? 0 });
      this.loading.set(false);
    });
  }
}
