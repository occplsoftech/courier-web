import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { ShipmentService } from '../shipment/shipment.service';
import {
  COST_STATUS_LABEL, CostFilter, CostLineDetail, CostLinePage, CostLineStatus, CostLineView, RefreshResult, SOURCE_LABEL, addonsOf, fixedText,
  refreshSummary,
  daysBefore, firstOfMonth, pdpDifference
} from './cost-line.model';
import { CostLineService } from './cost-line.service';
import { ADDON_CODES, AddonCode, LEGS, LEG_SHORT, Leg, labelOf } from './rate-card.model';
import { today } from './rate-card-list';
import { BillingPartner, gstLabel } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

/** The kinds of work, one tab each. First-mile pickups keep their own tab so nothing is left out. */
export const ACTIVITY_TABS: { leg: Leg | ''; label: string }[] = [
  { leg: '', label: 'All' }, { leg: 'LAST_MILE', label: 'Delivery / DRS' }, { leg: 'RTO', label: 'RTO' },
  { leg: 'REVERSE_PICKUP', label: 'Reverse Pickup' }, { leg: 'LINEHAUL', label: 'Co-loader Manifest' }, { leg: 'FIRST_MILE', label: 'Pickup' }
];

/** The shipments a line covers, once each: from its boxes. */
export function shipmentsOf(d: CostLineDetail): string[] {
  return [...new Set(d.boxes.map((b) => b.shipmentNumber).filter((n) => !!n))];
}

/**
 * Vendor Billing → Cost Lines: what each partner is owed for each pickup, manifest and delivery, priced from its approved
 * rate card when the handover happens. Unpriced work waits here with its reason; PDP earnings are shown beside it while
 * both run in parallel.
 */
@Component({
  selector: 'app-cost-line-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule, RouterLink, UiPagination],
  template: `
    <div class="cl">
      <header class="page__head">
        <div><h1 class="text-h1">DRS / Manifest Activities</h1>
          <p class="text-caption">What each vendor and co-loader is owed for each pickup, manifest and delivery, priced from its approved rate card.</p></div>
        <div class="head-acts">
          <button type="button" class="pill pill--main" [disabled]="busy()" (click)="toggleRefresh()"><mat-icon>sync</mat-icon> Refresh rates</button>
          <button type="button" class="pill" [disabled]="busy()" (click)="priceUnpriced()"><mat-icon>refresh</mat-icon> Price unpriced</button>
          <button type="button" class="pill" [disabled]="busy()" (click)="showBackfill.set(!showBackfill())"><mat-icon>history</mat-icon> Price past work</button>
        </div>
      </header>

      @if (showRefresh()) {
        <section class="card bf" aria-label="Refresh rates">
          <label class="fld"><span>Partner</span>
            <select class="in" aria-label="Refresh partner" [value]="refreshPartner()" (change)="refreshPartner.set($any($event.target).value)">
              <option value="">Every partner</option>
              @for (p of partners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
            </select></label>
          <label class="fld"><span>From</span>
            <input class="in" type="date" aria-label="Refresh from" [min]="minRefresh" [max]="on" [value]="refreshFrom()"
              (change)="refreshFrom.set($any($event.target).value)" /></label>
          <label class="fld"><span>To</span>
            <input class="in" type="date" aria-label="Refresh to" [min]="refreshFrom()" [max]="on" [value]="refreshTo()"
              (change)="refreshTo.set($any($event.target).value)" /></label>
          <button type="button" class="pill pill--main" [disabled]="busy() || !refreshFrom()" (click)="refresh()"><mat-icon>sync</mat-icon> Refresh rates</button>
          <p class="sub">Prices every manifest, DRS delivery, pickup and return in these dates again with today's box weights and the
            approved rate card for each day, and updates draft and sent statements. Work with no cost line yet is priced too.
            Lines on a statement the partner has accepted (or later), disputed lines and lines with a note stay as they are:
            correct those with an adjustment note. Safe to run again. At most 6 months back.</p>
          @if (lastRefresh(); as r) { <p class="sub"><b>Last refresh:</b> {{ summary(r) }}</p> }
        </section>
      }

      @if (showBackfill()) {
        <section class="card bf">
          <label class="fld"><span>Price handovers from</span>
            <input class="in" type="date" aria-label="Price handovers from" [min]="minBackfill" [max]="on" [value]="backfillFrom()"
              (change)="backfillFrom.set($any($event.target).value)" /></label>
          <button type="button" class="pill pill--main" [disabled]="busy() || !backfillFrom()" (click)="backfill()">Price from this day</button>
          <p class="sub">Pickups, co-loader manifests, deliveries and returns to sender from this day are priced with the card in force on each day.
            Work already priced is left as it is, so this is safe to run again. At most 62 days back.</p>
        </section>
      }

      <nav class="tabs" aria-label="Kind of work">
        @for (t of tabs; track t.leg) {
          <button type="button" class="tab" [class.on]="filter().leg === t.leg" [attr.aria-pressed]="filter().leg === t.leg" (click)="set({ leg: t.leg })">{{ t.label }}</button>
        }
      </nav>

      <section class="tot" aria-label="Totals">
        @for (s of statuses; track s) {
          <button type="button" class="tile" [class.on]="filter().status === s" (click)="set({ status: filter().status === s ? '' : s })">
            <span class="tile__k">{{ statusLabel[s] }}</span>
            <b>{{ total(s).lines }}</b> line(s)
            @if (s !== 'UNPRICED') { <span class="sub">₹{{ total(s).taxable | number: '1.2-2' }} + GST ₹{{ total(s).gst | number: '1.2-2' }}</span> }
          </button>
        }
      </section>

      <section class="card">
        <div class="filters">
          <input class="in grow" type="search" placeholder="Search Shipment No., DRS or manifest" aria-label="Search Shipment No., DRS or manifest" [value]="filter().q"
            (change)="set({ q: $any($event.target).value })" />
          <select class="in" aria-label="Partner" [value]="filter().partnerId" (change)="set({ partnerId: $any($event.target).value })">
            <option value="">All partners</option>
            @for (p of partners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
          </select>
          <select class="in" aria-label="Status" [value]="filter().status" (change)="set({ status: $any($event.target).value })">
            <option value="">All statuses</option>
            @for (s of statuses; track s) { <option [value]="s">{{ statusLabel[s] }}</option> }
          </select>
          <label class="fld fld--in"><span>From</span><input class="in" type="date" aria-label="From" [value]="filter().from" (change)="set({ from: $any($event.target).value })" /></label>
          <label class="fld fld--in"><span>To</span><input class="in" type="date" aria-label="To" [value]="filter().to" (change)="set({ to: $any($event.target).value })" /></label>
        </div>

        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (!data()?.page?.content?.length) {
          <p class="muted">No cost lines in this period. Lines are written when a partner picks up, a co-loader manifest is dispatched or a partner delivers.</p>
        } @else {
          <table class="t">
            <thead><tr><th>Date</th><th>LR / Manifest</th><th>Partner</th><th>Route</th><th class="num">Boxes / weight</th><th>Operational status</th><th class="num">Amount</th><th class="num">PDP today</th><th>Billing status</th><th>Evidence</th></tr></thead>
            <tbody>@for (l of data()!.page.content; track l.id) {
              <tr class="row" [class.sel]="openId() === l.id" [class.off]="l.status === 'REVERSED'" tabindex="0" (click)="open(l)" (keydown.enter)="open(l)">
                <td class="nw">{{ l.eventDate | date: 'd MMM y' }}</td>
                <td><b>{{ l.unitRef }}</b>@if (l.unitType === 'MANIFEST') { <div class="sub">One LR</div> }
                  @if (fixed(l); as fx) { <div class="sub">{{ fx }}</div> } @else if (l.basis === 'MONTHLY_FIXED') { <div class="sub">Covered by the monthly charge</div> }</td>
                <td>{{ l.partnerName || l.doneBy || '—' }}<div class="sub">{{ l.role === 'VENDOR' ? 'Vendor' : 'Co-loader' }}</div></td>
                <td>{{ l.laneLabel || '—' }}</td>
                <td class="num">@if (l.boxes != null) { <div>{{ l.boxes }} box(es)</div> }@if (l.billedKg != null) { <div>{{ l.billedKg | number: '1.0-3' }} kg</div> }
                  @if (l.boxes == null && l.billedKg == null) { — }</td>
                <td>{{ source[l.source] }}@if (!filter().leg) { <div class="sub">{{ legShort[l.leg] }}</div> }</td>
                <td class="num">@if (l.taxable != null) { ₹{{ l.taxable | number: '1.2-2' }} } @else { — }</td>
                <td class="num">@if (l.pdpAmount != null) { ₹{{ l.pdpAmount | number: '1.2-2' }}
                  @if (diff(l); as d) { <div class="sub" [class.up]="d > 0">{{ d > 0 ? '+' : '' }}{{ d | number: '1.2-2' }}</div> } } @else { — }</td>
                <td><span class="st" [attr.data-s]="l.status">{{ statusLabel[l.status] }}</span>
                  @if (l.status === 'UNPRICED') { <div class="why">{{ l.reason }}</div> }</td>
                <td>@if (l.unitType === 'SHIPMENT' || l.unitType === 'MANIFEST') {
                  <button type="button" class="lnk" [disabled]="opening()" [attr.aria-label]="'View evidence for ' + l.unitRef"
                    (click)="$event.stopPropagation(); evidence(l)" (keydown.enter)="$event.stopPropagation()">View</button> } @else { — }</td>
              </tr>
              @if (openId() === l.id) {
                <tr class="det"><td colspan="10">
                  @if (detail(); as d) {
                    <div class="det__grid">
                      <div>
                        <h3>How it was worked out</h3>
                        @if (d.line.status === 'PRICED') {
                          <p class="sub">Rate card v{{ d.line.cardVersion }} · {{ d.line.laneLabel || 'lane' }} ·
                            <a [routerLink]="['/vendor-billing/rate-cards', d.line.cardId]">open the card</a></p>
                        } @else if (d.line.status === 'REVERSED') { <p class="why">Reversed: {{ d.line.reason }}</p> }
                        @else { <p class="why">{{ d.line.reason }}</p> }
                        @if (d.working.length) { <ol class="steps">@for (s of d.working; track $index) { <li>{{ s }}</li> }</ol> }
                        @if (d.line.status === 'PRICED') {
                          <dl class="sum">
                            <dt>Freight</dt><dd>₹{{ d.line.freight | number: '1.2-2' }}</dd>
                            @for (a of addons(d); track $index) { <dt>{{ addonName(a.code) }}</dt><dd>₹{{ a.amount | number: '1.2-2' }}</dd> }
                            <dt>Taxable</dt><dd><b>₹{{ d.line.taxable | number: '1.2-2' }}</b></dd>
                            <dt>GST</dt><dd>{{ gst(d.line) }} · ₹{{ d.line.gstAmount | number: '1.2-2' }}</dd>
                            <dt>Payable to partner</dt><dd><b>₹{{ d.line.payable | number: '1.2-2' }}</b></dd>
                            @if (d.line.pdpAmount != null) { <dt>PDP earning (today)</dt><dd>₹{{ d.line.pdpAmount | number: '1.2-2' }} · {{ d.line.pdpStatus }}</dd> }
                          </dl>
                        }
                      </div>
                      @if (d.boxes.length) {
                      <div>
                        <h3>Boxes</h3>
                        <table class="t t--in">
                          <thead><tr><th>Box</th><th class="num">Billed kg</th><th class="num">Share</th></tr></thead>
                          <tbody>@for (b of d.boxes; track b.label) {
                            <tr [class.off]="!b.live"><td>{{ b.label }}</td><td class="num">{{ b.billedKg == null ? '—' : (b.billedKg | number: '1.0-3') }}</td>
                              <td class="num">{{ b.amount == null ? '—' : '₹' + (b.amount | number: '1.2-2') }}</td></tr>
                          }</tbody>
                        </table>
                        <h3>Evidence</h3>
                        <p class="sub">Open a shipment for its delivery proof, photos and scan history.</p>
                        <div class="ev">@for (n of shipmentsIn(d); track n) {
                          <button type="button" class="lnk" [disabled]="opening()" (click)="openShipment(n)">{{ n }}</button>
                        }</div>
                      </div>
                      }
                    </div>
                  } @else { <p class="muted">Loading…</p> }
                </td></tr>
              }
            }</tbody>
          </table>
          @if (data()!.page.totalPages > 1) { <app-pagination [page]="data()!.page" (pageChange)="set({ page: $event }, false)" /> }
        }
      </section>
    </div>
  `,
  styles: [`
    .cl { display: flex; flex-direction: column; gap: 16px; }
    .head-acts { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 20px; box-shadow: var(--shadow-clay-sm); }
    .bf { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; } .bf .sub { flex-basis: 100%; margin: 0; }
    .tot { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
    .tile { text-align: left; display: flex; flex-direction: column; gap: 2px; background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 14px 16px; cursor: pointer; font: 400 15px var(--font-sans); color: var(--content-fg); }
    .tile.on { border-color: var(--brand-primary, #1f4fd8); box-shadow: 0 0 0 1px var(--brand-primary, #1f4fd8); }
    .tile__k { color: var(--content-muted); font: 600 13px var(--font-sans); text-transform: uppercase; letter-spacing: .04em; }
    .tile b { font-size: 22px; }
    .tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--surface-border); flex-wrap: wrap; }
    .tab { border: 0; background: none; padding: 10px 14px; font: 600 15px var(--font-sans); color: var(--content-muted); cursor: pointer; border-bottom: 3px solid transparent; }
    .tab.on { color: var(--content-fg); border-bottom-color: var(--brand-primary, #1f4fd8); }
    .lnk { border: 0; background: none; padding: 0; color: var(--brand-primary, #1f4fd8); font: 600 14px var(--font-sans); cursor: pointer; text-decoration: underline; } .lnk:disabled { opacity: .55; }
    .ev { display: flex; flex-wrap: wrap; gap: 6px 14px; max-height: 160px; overflow: auto; }
    .filters { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 14px; }
    .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); min-width: 0; }
    .grow { flex: 1 1 200px; } .filters select.in { flex: 0 1 190px; }
    .fld { display: flex; flex-direction: column; gap: 4px; font: 600 13px var(--font-sans); color: var(--content-muted); }
    .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); cursor: pointer; text-decoration: none; }
    .pill--main { background: var(--brand-primary, #1f4fd8); border-color: transparent; color: #fff; height: 44px; }
    .pill mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .t { width: 100%; border-collapse: collapse; } .t th, .t td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); vertical-align: top; }
    .t th { color: var(--content-muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
    .num { text-align: right !important; white-space: nowrap; } .nw { white-space: nowrap; }
    .row { cursor: pointer; } .row:hover, .row.sel { background: var(--surface-muted); }
    .off td { color: var(--content-muted); text-decoration: line-through; }
    .sub { color: var(--content-muted); font-size: 14px; } .up { color: #8a5300; }
    .why { color: #8a5300; font-size: 14px; max-width: 360px; }
    .st { padding: 2px 10px; border-radius: 999px; background: var(--surface-muted); font: 600 13px var(--font-sans); white-space: nowrap; }
    .st[data-s=PRICED] { background: var(--success-bg); color: var(--success); } .st[data-s=UNPRICED] { background: #fff4e0; color: #8a5300; } .st[data-s=PROVISIONAL] { background: #e8f0fe; color: #1a4d9c; }
    .det > td { background: var(--surface-muted); }
    .det__grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 24px; }
    .det h3 { margin: 4px 0 8px; font: 600 15px var(--font-sans); }
    .steps { margin: 0 0 12px; padding-left: 20px; font: 400 14px/1.6 var(--font-sans); }
    .sum { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; font: 400 15px var(--font-sans); } .sum dt { color: var(--content-muted); } .sum dd { margin: 0; }
    .t--in td, .t--in th { padding: 6px; font-size: 14px; }
    .muted { color: var(--content-muted); margin: 0; }
    @media (max-width: 900px) { .t { display: block; overflow-x: auto; } .det__grid { grid-template-columns: 1fr; } }
  `]
})
export class CostLineList {
  private readonly service = inject(CostLineService);
  private readonly partnersApi = inject(VendorBillingService);
  private readonly shipments = inject(ShipmentService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);

  protected readonly on = today();
  protected readonly minBackfill = daysBefore(this.on, 62);
  protected readonly statuses: CostLineStatus[] = ['PRICED', 'PROVISIONAL', 'UNPRICED', 'REVERSED'];
  protected readonly statusLabel = COST_STATUS_LABEL;
  protected readonly source = SOURCE_LABEL;
  protected readonly fixed = fixedText;
  protected readonly tabs = ACTIVITY_TABS;
  protected readonly legShort = LEG_SHORT;
  protected readonly shipmentsIn = shipmentsOf;
  protected readonly opening = signal(false);

  protected readonly filter = signal<CostFilter>({ partnerId: '', leg: '', status: '', from: firstOfMonth(this.on), to: this.on, q: '', page: 0 });
  protected readonly data = signal<CostLinePage | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly partners = signal<BillingPartner[]>([]);
  protected readonly openId = signal<string | null>(null);
  protected readonly detail = signal<CostLineDetail | null>(null);
  protected readonly showBackfill = signal(false);
  protected readonly backfillFrom = signal(firstOfMonth(this.on));
  protected readonly showRefresh = signal(false);
  protected readonly refreshPartner = signal('');
  protected readonly refreshFrom = signal(firstOfMonth(this.on));
  protected readonly refreshTo = signal(this.on);
  protected readonly lastRefresh = signal<RefreshResult | null>(null);
  protected readonly summary = refreshSummary;
  /** The backend refreshes at most 186 days back. */
  protected readonly minRefresh = daysBefore(this.on, 186);

  private readonly totals = computed(() => new Map((this.data()?.totals ?? []).map((t) => [t.status, t])));
  protected readonly total = (s: CostLineStatus) => this.totals().get(s) ?? { status: s, lines: 0, taxable: 0, gst: 0 };
  protected readonly diff = (l: CostLineView) => pdpDifference(l);
  protected readonly addons = (d: CostLineDetail) => addonsOf(d.addonsJson);
  protected readonly addonName = (c: string) => labelOf(ADDON_CODES, c as AddonCode) || c;
  protected readonly gst = (l: CostLineView) => gstLabel(l.gstType, l.gstRate);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor' }, { label: 'DRS / Manifest Activities' }]);
    const leg = inject(ActivatedRoute).snapshot?.queryParamMap?.get('leg');
    if (LEGS.some((l) => l.value === leg)) this.filter.update((f) => ({ ...f, leg: leg as Leg }));
    this.partnersApi.list().subscribe({ next: (p) => this.partners.set([...p].sort((a, b) => a.name.localeCompare(b.name))), error: () => undefined });
    this.load();
  }

  /** Changes filters; any change but paging goes back to the first page. */
  protected set(change: Partial<CostFilter>, resetPage = true): void {
    this.filter.update((f) => ({ ...f, ...change, ...(resetPage ? { page: 0 } : {}) }));
    this.openId.set(null);
    this.load();
  }

  private load(): void {
    const f = this.filter();
    if (f.from && f.to && f.from > f.to) { this.notify.error('The start date is after the end date.'); return; }
    this.loading.set(true);
    this.service.search(f).subscribe({
      next: (r) => { this.data.set(r); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loading.set(false); this.notify.error(e.error?.message ?? 'Could not load the cost lines.'); }
    });
  }

  protected open(l: CostLineView): void {
    if (this.openId() === l.id) { this.openId.set(null); return; }
    this.openId.set(l.id);
    this.detail.set(null);
    this.service.get(l.id).subscribe({
      next: (d) => { if (this.openId() === l.id) this.detail.set(d); },
      error: () => this.notify.error('Could not open the cost line.')
    });
  }

  /** The proof is on the shipment: a line for one shipment opens it, a line for several opens here to pick one. */
  protected evidence(l: CostLineView): void {
    this.opening.set(true);
    this.service.get(l.id).subscribe({
      next: (d) => {
        this.opening.set(false);
        const refs = shipmentsOf(d);
        if (refs.length === 1) { this.openShipment(refs[0]); return; }
        if (!refs.length) { this.notify.error('This line has no shipment on record.'); return; }
        this.openId.set(l.id);
        this.detail.set(d);
      },
      error: () => { this.opening.set(false); this.notify.error('Could not open the evidence.'); }
    });
  }

  protected openShipment(ref: string): void {
    this.opening.set(true);
    this.shipments.getByTrackingNumber(ref).subscribe({
      next: (s) => { this.opening.set(false); this.router.navigate(['/shipments', s.id]); },
      error: () => { this.opening.set(false); this.notify.error(`Could not open shipment ${ref}.`); }
    });
  }

  protected toggleRefresh(): void {
    if (!this.showRefresh()) {
      const f = this.filter();
      this.refreshPartner.set(f.partnerId);
      this.refreshFrom.set(f.from && f.from >= this.minRefresh ? f.from : firstOfMonth(this.on));
      this.refreshTo.set(f.to || this.on);
    }
    this.showRefresh.set(!this.showRefresh());
  }

  protected refresh(): void {
    const from = this.refreshFrom();
    const to = this.refreshTo();
    if (to && from > to) { this.notify.error('The start date is after the end date.'); return; }
    const who = this.partners().find((p) => p.id === this.refreshPartner())?.name ?? 'every partner';
    if (!confirm(`Price ${who}'s work from ${from} to ${to || this.on} again with today's weights and approved rate cards, and update draft statements?`)) return;
    this.busy.set(true);
    this.service.refresh(from, to, this.refreshPartner()).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.lastRefresh.set(r);
        this.notify.success(refreshSummary(r));
        this.set({ partnerId: this.refreshPartner(), from, to: to || this.on });
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not refresh the rates.'); }
    });
  }

  protected priceUnpriced(): void {
    this.busy.set(true);
    this.service.priceUnpriced().subscribe({
      next: (r) => {
        this.busy.set(false);
        this.notify.success(r.priced + r.unpriced === 0 ? 'Nothing was waiting to be priced.'
          : `${r.priced} line(s) priced; ${r.unpriced} still unpriced.`);
        this.load();
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not price the unpriced lines.'); }
    });
  }

  protected backfill(): void {
    const from = this.backfillFrom();
    if (!confirm(`Price every partner pickup, co-loader manifest and delivery from ${from} that has no cost line yet?`)) return;
    this.busy.set(true);
    this.service.backfill(from).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.showBackfill.set(false);
        this.notify.success(`${r.handovers} handover(s) looked at: ${r.priced} line(s) priced, ${r.unpriced} unpriced.`);
        this.set({ from: from < this.filter().from ? from : this.filter().from });
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not price the past work.'); }
    });
  }
}
