import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { from, of } from 'rxjs';
import { catchError, map, mergeMap } from 'rxjs/operators';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import {
  BASES, CardSummary, CardView, CopyReport, LEGS, LEG_SHORT, Leg, LineView, clientRoute, labelOf, minimumsText, rateText, statusLabel
} from './rate-card.model';
import { RateCardService } from './rate-card.service';
import { gstLabel } from './vendor-billing.model';

/** Lines of one card shown in the list; the rest are on the card. */
const LINES_SHOWN = 5;

type StatusFilter = 'ALL' | 'IN_USE' | 'DRAFT' | 'PENDING_APPROVAL' | 'OLD';

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Which filter a card falls in: in use (or approved to start later), draft, waiting, or old (ended / retired). */
export function cardBucket(c: CardSummary, on: string): Exclude<StatusFilter, 'ALL'> {
  if (c.status === 'DRAFT' || c.status === 'PENDING_APPROVAL') return c.status;
  if (c.status === 'APPROVED' && (!c.validTo || c.validTo >= on)) return 'IN_USE';
  return 'OLD';
}

/**
 * Vendor Billing → Rate cards: what each vendor and co-loader is paid. One card per partner and role at a time, versioned;
 * a draft is checked and approved by someone else before it prices anything.
 */
@Component({
  selector: 'app-rate-card-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgTemplateOutlet, MatIconModule, RouterLink, UiPagination],
  template: `
    <div class="rl">
      <header class="page__head">
        <div><h1 class="text-h1">Rate &amp; Service Mapping</h1>
          <p class="text-caption">What each vendor and co-loader is paid, by leg and lane. A card prices parcels only after it is approved.</p></div>
        <div class="head-acts">
          <button type="button" class="pill" [disabled]="copying()" (click)="copy()"><mat-icon>content_copy</mat-icon> Copy from PDP rates</button>
          <a class="pill pill--main" routerLink="/vendor-billing/rate-cards/new"><mat-icon>add</mat-icon> New rate card</a>
        </div>
      </header>

      @if (report(); as r) {
        <section class="card rep" aria-live="polite">
          <div class="rep__head"><b>Copied from PDP rates: {{ r.created }} draft card(s) made, {{ r.skipped }} partner(s) skipped.</b>
            <button type="button" class="ico" aria-label="Close" (click)="report.set(null)"><mat-icon>close</mat-icon></button></div>
          <p class="sub">Check each draft and send it for approval. PDP billing keeps using the PDP rates until the switch-over.</p>
          <ul>@for (l of r.partners; track $index) {
            <li><b>{{ l.partner }}</b>:
              @if (l.result === 'CREATED') { draft with {{ l.lines }} line(s) · <a [routerLink]="['/vendor-billing/rate-cards', l.cardId]">open</a> }
              @else { skipped }
              @for (n of l.notes; track $index) { <div class="sub">{{ n }}</div> }</li>
          }</ul>
        </section>
      }

      <section class="card">
        <div class="filters">
          <input class="in" type="search" placeholder="Search partner" aria-label="Search partner" [value]="q()" (input)="q.set($any($event.target).value)" />
          <select class="in" aria-label="Role" [value]="role()" (change)="role.set($any($event.target).value)">
            <option value="ALL">All roles</option><option value="VENDOR">Vendors</option><option value="CO_LOADER">Co-loaders</option>
          </select>
          <select class="in" aria-label="Leg" [value]="leg()" (change)="leg.set($any($event.target).value)">
            <option value="ALL">All legs</option>
            @for (l of legs; track l.value) { <option [value]="l.value">{{ l.label }}</option> }
          </select>
          <select class="in" aria-label="Status" [value]="status()" (change)="status.set($any($event.target).value)">
            <option value="ALL">All cards</option><option value="IN_USE">In use</option><option value="DRAFT">Drafts</option>
            <option value="PENDING_APPROVAL">Waiting for approval</option><option value="OLD">Ended</option>
          </select>
        </div>
        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (!shown().length) {
          <p class="muted">@if (rows().length) { No card matches. } @else { No rate cards yet. Start one, or copy your PDP rates into drafts. }</p>
        } @else {
          <table class="t">
            <thead><tr><th>Partner</th><th>Service</th><th>Client / route</th><th>Billing basis</th><th>Rate</th><th>Minimums / extras</th><th>Validity</th><th>Status</th><th></th></tr></thead>
            @for (c of pager.rows(); track c.id) {
              <tbody [class.off]="cardBucket(c) === 'OLD'">
                @for (l of lines(c); track l.id; let first = $first; let n = $count) {
                  <tr>
                    @if (first) { <td [attr.rowspan]="n + (more(c) ? 1 : 0)"><ng-container [ngTemplateOutlet]="who" [ngTemplateOutletContext]="{ $implicit: c }" /></td> }
                    <td><span class="leg">{{ legShort[l.leg] }}</span></td><td>{{ clientRoute(l) }}</td><td>{{ basis(l) }}</td>
                    <td><b>{{ rateText(l) }}</b></td><td class="sub">{{ extras(c, l) }}</td>
                    @if (first) { <ng-container [ngTemplateOutlet]="end" [ngTemplateOutletContext]="{ $implicit: c, rows: n + (more(c) ? 1 : 0) }" /> }
                  </tr>
                } @empty {
                  <tr><td><ng-container [ngTemplateOutlet]="who" [ngTemplateOutletContext]="{ $implicit: c }" /></td>
                    <td>@for (g of c.legs ?? []; track g) { <span class="leg">{{ legShort[g] }}</span> } @empty { <span class="sub">—</span> }</td>
                    <td class="sub" colspan="4">{{ details().has(c.id) ? 'No rates to show. Open the card.' : 'Loading rates…' }}</td>
                    <ng-container [ngTemplateOutlet]="end" [ngTemplateOutletContext]="{ $implicit: c, rows: 1 }" /></tr>
                }
                @if (more(c); as m) { <tr><td class="sub" colspan="5">and {{ m }} more line(s): <a [routerLink]="['/vendor-billing/rate-cards', c.id]">open the card</a></td></tr> }
              </tbody>
            }
          </table>
          <ng-template #who let-c>
            <a class="name" [routerLink]="['/vendor-billing/rate-cards', c.id]">{{ c.partnerName || 'Partner' }}</a>
            <div class="sub">{{ c.partnerRole === 'VENDOR' ? 'Vendor' : 'Co-loader' }} · v{{ c.cardVersion }}@if (c.source === 'PDP_COPY') { · from PDP }</div>
          </ng-template>
          <ng-template #end let-c let-rows="rows">
            <td [attr.rowspan]="rows">{{ c.validFrom | date: 'd MMM y' }} – @if (c.validTo) { {{ c.validTo | date: 'd MMM y' }} } @else { open }
              <div class="sub">{{ gst(c) }} · per {{ c.billingUnit === 'MANIFEST_LR' ? 'manifest LR' : 'shipment' }}</div></td>
            <td [attr.rowspan]="rows"><span class="st" [attr.data-b]="cardBucket(c)">{{ label(c) }}</span></td>
            <td class="r" [attr.rowspan]="rows"><a class="pill" [routerLink]="['/vendor-billing/rate-cards', c.id]">{{ c.status === 'DRAFT' ? 'Edit' : 'Open' }}</a>
              <a class="pill" routerLink="/vendor-billing/rate-cards/new" [queryParams]="{ from: c.id }" [attr.aria-label]="'Copy the rates of ' + c.partnerName + ' version ' + c.cardVersion">Copy</a>
              @if (c.status === 'DRAFT') { <button type="button" class="pill" [disabled]="deleting()" [attr.aria-label]="'Delete the draft of ' + c.partnerName" (click)="remove(c)">Delete</button> }</td>
          </ng-template>
          @if (pager.paged()) { <app-pagination [page]="pager.page()" (pageChange)="pager.go($event)" /> }
        }
      </section>
    </div>
  `,
  styles: [`
    .rl { display: flex; flex-direction: column; gap: 16px; }
    .head-acts { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 20px; box-shadow: var(--shadow-clay-sm); }
    .filters { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
    .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); }
    input.in[type=search] { flex: 1 1 260px; }
    .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); cursor: pointer; text-decoration: none; }
    .pill--main { background: var(--brand-primary, #1f4fd8); border-color: transparent; color: #fff; }
    .pill mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .ico { border: 0; background: none; cursor: pointer; color: var(--content-muted); }
    .t { width: 100%; border-collapse: collapse; } .t th, .t td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); vertical-align: top; }
    .t th { color: var(--content-muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; } .r { text-align: right; white-space: nowrap; }
    .name { font-weight: 600; color: var(--content-fg); } .sub { color: var(--content-muted); font-size: 14px; }
    .leg { display: inline-block; margin: 0 4px 4px 0; padding: 2px 8px; border-radius: 999px; background: #eef1f6; color: var(--content-fg); font: 600 12px var(--font-sans); white-space: nowrap; }
    .off td { color: var(--content-muted); }
    .st { padding: 2px 10px; border-radius: 999px; background: var(--surface-muted); font: 600 13px var(--font-sans); white-space: nowrap; }
    .st[data-b=IN_USE] { background: var(--success-bg); color: var(--success); } .st[data-b=PENDING_APPROVAL] { background: #fff4e0; color: #8a5300; }
    .st[data-b=DRAFT] { background: #e8eefc; color: #1f3f99; }
    .rep__head { display: flex; justify-content: space-between; gap: 12px; font: 400 16px var(--font-sans); }
    .rep ul { margin: 10px 0 0; padding-left: 20px; font: 400 15px/1.6 var(--font-sans); max-height: 320px; overflow: auto; }
    .muted { color: var(--content-muted); margin: 0; }
    .r .pill { margin: 0 0 4px 4px; }
    @media (max-width: 1200px) { .t { display: block; overflow-x: auto; } }
  `]
})
export class RateCardList {
  private readonly service = inject(RateCardService);
  private readonly notify = inject(NotificationService);

  protected readonly rows = signal<CardSummary[]>([]);
  protected readonly loading = signal(true);
  protected readonly copying = signal(false);
  protected readonly report = signal<CopyReport | null>(null);
  protected readonly q = signal('');
  protected readonly role = signal<'ALL' | 'VENDOR' | 'CO_LOADER'>('ALL');
  protected readonly leg = signal<'ALL' | Leg>('ALL');
  protected readonly legs = LEGS;
  protected readonly legShort = LEG_SHORT;
  protected readonly status = signal<StatusFilter>('ALL');
  private readonly on = today();

  protected readonly shown = computed(() => {
    const q = this.q().trim().toLowerCase();
    return this.rows().filter((c) =>
      (this.role() === 'ALL' || c.partnerRole === this.role())
      && (this.leg() === 'ALL' || (c.legs ?? []).includes(this.leg() as Leg))
      && (this.status() === 'ALL' || cardBucket(c, this.on) === this.status())
      && (!q || (c.partnerName ?? '').toLowerCase().includes(q)));
  });
  protected readonly pager = clientPager(() => this.shown());

  /** The cards read in full so far, for their rates; null when one could not be read. */
  protected readonly details = signal<Map<string, CardView | null>>(new Map());
  private readonly asked = new Set<string>();
  protected readonly deleting = signal(false);

  /** With a leg chosen, only that leg's lines. */
  private allLines(c: CardSummary): LineView[] {
    const leg = this.leg();
    return (this.details().get(c.id)?.lines ?? []).filter((l) => leg === 'ALL' || l.leg === leg);
  }
  protected readonly lines = (c: CardSummary) => this.allLines(c).slice(0, LINES_SHOWN);
  protected readonly more = (c: CardSummary) => Math.max(0, this.allLines(c).length - LINES_SHOWN);
  protected readonly clientRoute = clientRoute;
  protected readonly rateText = rateText;
  protected readonly basis = (l: LineView) => labelOf(BASES, l.basis);
  protected readonly extras = (c: CardSummary, l: LineView) => minimumsText(l, this.details().get(c.id)?.addons ?? []);

  protected readonly cardBucket = (c: CardSummary) => cardBucket(c, this.on);
  protected readonly label = (c: CardSummary) => statusLabel(c, this.on);
  protected readonly gst = (c: CardSummary) => gstLabel(c.gstType, c.gstRate);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor' }, { label: 'Rate & Service Mapping' }]);
    this.load();
    // The list names only the legs; the rates come from each card, read for the page on screen.
    effect(() => {
      const ids = this.pager.rows().map((c) => c.id);
      untracked(() => this.loadDetails(ids));
    });
  }

  private loadDetails(ids: string[]): void {
    const wanted = ids.filter((id) => !this.asked.has(id));
    wanted.forEach((id) => this.asked.add(id));
    from(wanted).pipe(mergeMap((id) => this.service.getQuiet(id).pipe(map((v) => [id, v] as const), catchError(() => of([id, null] as const))), 4))
      .subscribe(([id, v]) => this.details.update((m) => new Map(m).set(id, v)));
  }

  protected remove(c: CardSummary): void {
    if (!confirm(`Delete the draft card of ${c.partnerName ?? 'this partner'}?`)) return;
    this.deleting.set(true);
    this.service.delete(c.id).subscribe({
      next: () => { this.deleting.set(false); this.notify.success('Draft deleted.'); this.load(); },
      error: (e: HttpErrorResponse) => { this.deleting.set(false); this.notify.error(e.error?.message ?? 'Could not delete the draft.'); }
    });
  }

  private load(): void {
    this.loading.set(true);
    this.service.list().subscribe({
      next: (r) => { this.rows.set(r); this.loading.set(false); },
      error: () => { this.loading.set(false); this.notify.error('Could not load the rate cards.'); }
    });
  }

  protected copy(): void {
    if (!confirm('Make a draft vendor rate card from the current PDP rates of every vendor that has no rate card yet?\n\n'
      + 'Nothing is approved and PDP billing is not changed.')) return;
    this.copying.set(true);
    this.service.copyFromPdp().subscribe({
      next: (r) => { this.copying.set(false); this.report.set(r); this.load(); },
      error: (e: HttpErrorResponse) => { this.copying.set(false); this.notify.error(e.error?.message ?? 'Could not copy the PDP rates.'); }
    });
  }
}
