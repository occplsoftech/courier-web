import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { capabilityRows } from './billing-dashboard';
import { CardSummary, LEG_SHORT, Leg } from './rate-card.model';
import { today } from './rate-card-list';
import { RateCardService } from './rate-card.service';
import { PartnerLink, PartnerUserService } from '../users/partner-user.service';
import { BillingPartner, gstLabel, rolesLabel } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

type RoleFilter = 'ALL' | 'VENDOR' | 'CO_LOADER';

/**
 * Vendor Billing → Partners: one payee per vendor (Pickup-Delivery Partner branch) and/or co-loader, with its tax set-up
 * and bank account. Bills, payments and TDS in later phases are all per partner.
 */
@Component({
  selector: 'app-partner-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink, UiButton, UiPagination],
  template: `
    <div class="pl">
      <header class="page__head">
        <div><h1 class="text-h1">Partner Master</h1>
          <p class="text-caption">Vendors and co-loaders we pay: tax set-up, TDS, credit days and bank account.</p></div>
        <div class="head-acts">
          <a class="pill" routerLink="/vendor-billing/partners/import"><mat-icon>upload_file</mat-icon> Import from Excel</a>
          <app-button icon="add" (pressed)="add()">Add partner</app-button>
        </div>
      </header>

      <section class="card">
        <div class="filters">
          <input class="in" type="search" placeholder="Search name, user, ID, city, contact, mobile, GSTIN" aria-label="Search partners"
                 [value]="q()" (input)="q.set($any($event.target).value)" />
          <select class="in" aria-label="Role" [value]="role()" (change)="role.set($any($event.target).value)">
            <option value="ALL">All roles</option><option value="VENDOR">Vendors</option><option value="CO_LOADER">Co-loaders</option>
          </select>
          <label class="chk"><input type="checkbox" [checked]="showInactive()" (change)="showInactive.set($any($event.target).checked)" /> Show inactive</label>
          @if (reviewCount()) { <span class="badge">{{ reviewCount() }} bank account(s) waiting for approval</span> }
        </div>

        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (!shown().length) {
          <p class="muted">@if (rows().length) { No partner matches. } @else { No partners yet. Add one, or import your vendor list. }</p>
        } @else {
          <table class="t">
            <thead><tr><th>ID</th><th>Partner</th><th>Category</th><th>Services</th><th>City</th><th>Contact</th><th>GST / TDS</th><th>Bank / credit</th><th>Status</th><th></th></tr></thead>
            <tbody>@for (p of pager.rows(); track p.id) {
              <tr [class.off]="p.status !== 'ACTIVE'">
                <td class="nw">{{ p.vendorBranchCode || '—' }}</td>
                <td><a class="name" [routerLink]="['/vendor-billing/partners', p.id]">{{ p.name }}</a>
                  @if (p.vendorBranchName && p.vendorBranchName !== p.name) { <div class="sub">Branch: {{ p.vendorBranchName }}</div> }
                  @if (p.coLoaderName && p.coLoaderName !== p.name) { <div class="sub">Co-loader: {{ p.coLoaderName }}</div> }
                  @for (u of usersOf(p); track u.userId) { <div class="sub">User: <a class="user" [routerLink]="['/users', u.userId]">{{ u.userName }}</a></div> }</td>
                <td>{{ roles(p) }}</td>
                <td>@for (g of services(p); track g) { <span class="leg">{{ legShort[g] }}</span> } @empty { <span class="sub">{{ cards() ? 'No rate card in use' : '—' }}</span> }</td>
                <td>{{ p.city || '—' }}</td>
                <td>@if (p.contactPerson) { <div>{{ p.contactPerson }}</div> }@if (p.mobile) { <div class="nw">{{ p.mobile }}</div> }@if (!p.contactPerson && !p.mobile) { — }</td>
                <td class="nw"><div>{{ gst(p) }}</div><div class="sub">TDS @if (p.tdsExempt) { exempt } @else { {{ p.tdsSection || '194C' }} · {{ p.effectiveTdsRate }}% }</div></td>
                <td>@if (p.pendingBank) { <span class="st st--warn">Awaiting approval</span> }
                  @else if (p.activeBank) { {{ p.activeBank.accountNumber }} } @else { <span class="sub">None</span> }
                  <div class="sub">{{ p.creditDays }} days credit</div></td>
                <td><span class="st" [class.st--off]="p.status !== 'ACTIVE'">{{ p.status === 'ACTIVE' ? 'Active' : 'Inactive' }}</span></td>
                <td class="r"><button type="button" class="ico" [routerLink]="['/vendor-billing/partners', p.id]" [attr.aria-label]="'Edit ' + p.name"><mat-icon>edit</mat-icon></button>
                  <button type="button" class="pill" (click)="toggle(p)">{{ p.status === 'ACTIVE' ? 'Deactivate' : 'Activate' }}</button></td>
              </tr>
            }</tbody>
          </table>
          @if (pager.paged()) { <app-pagination [page]="pager.page()" (pageChange)="pager.go($event)" /> }
        }
      </section>
    </div>
  `,
  styles: [`
    .pl { display: flex; flex-direction: column; gap: 16px; }
    .head-acts { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 20px; box-shadow: var(--shadow-clay-sm); }
    .filters { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
    .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); }
    input.in[type=search] { flex: 1 1 280px; }
    .chk { display: flex; gap: 6px; align-items: center; font: 500 15px var(--font-sans); color: var(--content-muted); }
    .badge { padding: 4px 12px; border-radius: 999px; background: #fff4e0; color: #8a5300; font: 600 14px var(--font-sans); }
    .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); cursor: pointer; text-decoration: none; }
    .pill mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .ico { border: 0; background: none; cursor: pointer; color: var(--content-muted); }
    .t { width: 100%; border-collapse: collapse; } .t th, .t td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); vertical-align: top; }
    .t th { color: var(--content-muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; } .r { text-align: right; white-space: nowrap; }
    .name { font-weight: 600; color: var(--content-fg); } .sub { color: var(--content-muted); font-size: 14px; }
    .user { color: var(--brand-700); }
    .nw { white-space: nowrap; }
    .leg { display: inline-block; margin: 0 4px 4px 0; padding: 2px 8px; border-radius: 999px; background: #eef1f6; color: var(--content-fg); font: 600 12px var(--font-sans); white-space: nowrap; }
    .off td { color: var(--content-muted); }
    .st { padding: 2px 10px; border-radius: 999px; background: var(--success-bg); color: var(--success); font: 600 13px var(--font-sans); white-space: nowrap; }
    .st--off { background: var(--surface-muted); color: var(--content-muted); } .st--warn { background: #fff4e0; color: #8a5300; }
    .muted { color: var(--content-muted); margin: 0; }
    @media (max-width: 1200px) { .t { display: block; overflow-x: auto; } }
  `]
})
export class PartnerList {
  private readonly service = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  protected readonly rows = signal<BillingPartner[]>([]);
  protected readonly loading = signal(true);
  /** Null while loading or when the cards could not be read. */
  protected readonly cards = signal<CardSummary[] | null>(null);
  protected readonly legShort = LEG_SHORT;
  private readonly legsOf = computed(() => new Map(capabilityRows(this.rows(), this.cards() ?? [], today()).map((r) => [r.partner.id, [...r.legs]])));
  /** What the partner's rate card in use prices. */
  protected readonly services = (p: BillingPartner): Leg[] => this.legsOf().get(p.id) ?? [];
  /** Users changed to a vendor or co-loader (Users > Change to vendor / co-loader). */
  private readonly links = signal<PartnerLink[]>([]);
  protected readonly usersOf = (p: BillingPartner): PartnerLink[] => this.links().filter((l) => !!l.userName
    && (l.role === 'VENDOR' ? l.vendorBranchId === p.vendorBranchId : l.coLoaderId === p.coLoaderId));
  protected readonly q = signal('');
  protected readonly role = signal<RoleFilter>('ALL');
  protected readonly showInactive = signal(false);

  protected readonly shown = computed(() => {
    const q = this.q().trim().toLowerCase();
    const role = this.role();
    return this.rows().filter((p) =>
      (this.showInactive() || p.status === 'ACTIVE' || this.usersOf(p).length > 0)
      && (role === 'ALL' || p.roles.includes(role))
      && (!q || [p.name, p.vendorBranchCode, p.vendorBranchName, p.coLoaderName, p.contactPerson, p.mobile, p.gstin, p.city, ...this.usersOf(p).map((u) => u.userName)]
        .some((v) => !!v && v.toLowerCase().includes(q))));
  });
  protected readonly pager = clientPager(() => this.shown());
  protected readonly reviewCount = computed(() => this.rows().filter((p) => !!p.pendingBank).length);

  protected readonly roles = (p: BillingPartner) => rolesLabel(p.roles);
  protected readonly gst = (p: BillingPartner) => {
    const parts: string[] = [];
    if (p.roles.includes('VENDOR')) parts.push(gstLabel(p.vendorGstType, p.vendorGstRate));
    if (p.roles.includes('CO_LOADER')) parts.push(gstLabel(p.coLoaderGstType, p.coLoaderGstRate));
    return [...new Set(parts)].join(' / ') || '—';
  };

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor' }, { label: 'Partner Master' }]);
    this.load();
    inject(PartnerUserService).list().pipe(catchError(() => of([]))).subscribe((l) => this.links.set(l ?? []));
    inject(RateCardService).list().pipe(catchError(() => of(null))).subscribe((c) => this.cards.set(c));
  }

  private load(): void {
    this.loading.set(true);
    this.service.list().subscribe({
      next: (r) => { this.rows.set(r); this.loading.set(false); },
      error: () => { this.loading.set(false); this.notify.error('Could not load the partners.'); }
    });
  }

  protected add(): void { this.router.navigate(['/vendor-billing/partners/new']); }

  protected toggle(p: BillingPartner): void {
    const on = p.status !== 'ACTIVE';
    this.service.setActive(p.id, on).subscribe({
      next: (u) => { this.rows.update((all) => all.map((x) => (x.id === u.id ? u : x))); this.notify.success(on ? 'Partner activated.' : 'Partner deactivated.'); },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not change the partner.')
    });
  }
}
