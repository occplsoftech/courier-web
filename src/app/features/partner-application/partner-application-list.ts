import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { Page } from '@core/models/page.model';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { apiMessage } from '@features/communication/api-error';
import { PartnerApplicationService } from './partner-application.service';
import {
  FRANCHISE_LABELS, FRANCHISE_TYPES, FranchiseOwnership, FranchiseType, LocationTier, OWNERSHIP_LABELS, TIERS, TIER_LABELS, PartnerApplication, PartnerApplicationKind, PartnerApplicationStatus, KINDS, KIND_TABS,
  STATUSES, STATUS_LABELS, VEHICLE_LABELS, WORK_LABELS, statusTone
} from './partner-application.models';

/** Join with us: applications from the website, a tab per kind, newest first, with a count per status. */
@Component({
  selector: 'app-partner-application-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink, UiButton, UiCard, UiPagination],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">Partner Applications</h1>
          <p class="text-caption">Applications from the website's "Join with us" forms. Open one to contact, shortlist, approve or reject.</p>
        </div>
        <app-button variant="stroked" icon="download" [disabled]="exporting()" (pressed)="download()">{{ exporting() ? 'Preparing…' : 'Download Excel' }}</app-button>
      </header>

      <div class="kinds" role="tablist" aria-label="Applied as">
        @for (k of kinds; track k) {
          <button type="button" role="tab" [attr.data-kind]="k" [class.on]="kind() === k" [attr.aria-selected]="kind() === k" (click)="setKind(k)">
            {{ kindTabs[k] }} @if (fresh()?.[k]) { <span class="new">{{ fresh()![k] }} new</span> }
          </button>
        }
      </div>

      <div class="chips" role="group" aria-label="Status">
        <button type="button" [class.on]="status() === null" (click)="setStatus(null)">
          All <span class="n">{{ total() }}</span>
        </button>
        @for (s of statuses; track s) {
          <button type="button" [class.on]="status() === s" (click)="setStatus(s)">
            {{ statusLabels[s] }} <span class="n">{{ counts()?.[s] ?? 0 }}</span>
          </button>
        }
      </div>

      <app-card>
        <form class="filters" (ngSubmit)="search()">
          <input type="search" name="q" [(ngModel)]="q" placeholder="Reference, name, firm, mobile, PIN or district" aria-label="Search" />
          @if (kind() === 'FRANCHISE') {
          <select name="type" [(ngModel)]="type" (ngModelChange)="search()" aria-label="Franchise type">
            <option [ngValue]="null">All franchise types</option>
            @for (t of types; track t) { <option [ngValue]="t">{{ typeLabels[t] }}</option> }
          </select>
          <select name="ownership" [(ngModel)]="ownership" (ngModelChange)="search()" aria-label="Owned by">
            <option [ngValue]="null">Owned by anyone</option>
            <option ngValue="SELF">Owned by Self</option>
            <option ngValue="OTHER">Owned by Other</option>
          </select>
          <select name="tier" [(ngModel)]="tier" (ngModelChange)="search()" aria-label="Location tier">
            <option [ngValue]="null">All location tiers</option>
            @for (t of tiers; track t) { <option [ngValue]="t">{{ tierLabels[t] }}</option> }
          </select>
          }
          <button type="submit" class="btn">Search</button>
        </form>

        @if (error()) {
          <p class="err" role="alert">{{ error() }}</p>
        } @else if (page() === null) {
          <p class="muted">Loading…</p>
        } @else if (page()!.content.length === 0) {
          <p class="muted">No applications{{ status() || type || ownership || tier || q ? ' match these filters' : ' yet' }}.</p>
        } @else {
          <div class="wrap">
            <table>
              <thead><tr><th>Reference</th><th>Applicant</th>
                @switch (kind()) {
                  @case ('FRANCHISE') { <th>Type</th><th>Owned by</th><th>Location tier</th><th>Office</th> }
                  @case ('RIDER') { <th>Vehicle</th><th>Work</th><th>Home</th> }
                  @case ('BUSINESS_CLIENT') { <th>Ships</th><th>Per day</th><th>Pickup from</th> }
                }
                <th>Mobile</th><th>Status</th><th>Received</th><th></th></tr></thead>
              <tbody>
                @for (a of page()!.content; track a.id) {
                  <tr>
                    <td><a [routerLink]="['/partner-applications', a.id]">{{ a.referenceNo }}</a></td>
                    @if (a.kind === 'BUSINESS_CLIENT') {
                      <td><strong>{{ a.firmName }}</strong><br /><span class="muted">{{ a.ownerName }}</span></td>
                    } @else {
                      <td><strong>{{ a.ownerName }}</strong>@if (a.firmName) { <br /><span class="muted">{{ a.firmName }}</span> }</td>
                    }
                    @switch (a.kind) {
                      @case ('RIDER') {
                        <td>{{ a.vehicleType ? vehicleLabels[a.vehicleType] : '—' }}</td>
                        <td>{{ a.workType ? workLabels[a.workType] : '—' }}</td>
                      }
                      @case ('BUSINESS_CLIENT') {
                        <td>{{ a.goodsType || '—' }}</td>
                        <td>{{ a.shipmentsPerDay ?? '—' }}</td>
                      }
                      @default {
                        <td>{{ a.franchiseType ? typeLabels[a.franchiseType] : '—' }}</td>
                        <td>{{ ownershipLabels[a.ownership] }}</td>
                        <td>{{ a.locationTier ? tierLabels[a.locationTier] : '—' }}</td>
                      }
                    }
                    <td>{{ a.officePincode }}@if (a.officeDistrict) { · {{ a.officeDistrict }} }</td>
                    <td>{{ a.mobile }}</td>
                    <td><span class="badge" [attr.data-tone]="tone(a.status)">{{ statusLabels[a.status] }}</span>@if (a.branchId) { <br /><span class="muted">Branch created</span> }</td>
                    <td>{{ a.createdAt | date: 'd MMM y, h:mm a' }}</td>
                    <td class="end"><a [routerLink]="['/partner-applications', a.id]">Open →</a></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-pagination [page]="page()!" (pageChange)="go($event)" />
        }
      </app-card>
    </div>
  `,
  styles: [`
    .kinds { display:flex; gap:4px; flex-wrap:wrap; border-bottom:1px solid var(--surface-border); }
    .kinds button { border:0; border-bottom:3px solid transparent; background:none; padding:10px 16px; font:700 17px var(--font-sans); color:var(--content-muted); cursor:pointer; }
    .kinds button.on { border-color:var(--brand-700); color:var(--brand-700); }
    .kinds .new { margin-left:6px; padding:2px 8px; border-radius:999px; background:var(--brand-700); color:#fff; font:700 13px var(--font-sans); }
    .chips { display:flex; gap:6px; flex-wrap:wrap; }
    .chips button { border:1px solid var(--surface-border); background:var(--surface); padding:7px 14px; border-radius:999px; font:600 15px var(--font-sans); color:var(--content-muted); cursor:pointer; }
    .chips button.on { background:var(--brand-700); border-color:var(--brand-700); color:#fff; }
    .chips .n { margin-left:4px; font-weight:800; }
    .filters { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:14px; }
    .filters input { flex:1 1 280px; }
    .filters input, .filters select { padding:9px 12px; border:1px solid var(--surface-border); border-radius:10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content); }
    .btn { padding:9px 18px; border:0; border-radius:10px; background:var(--brand-700); color:#fff; font:700 16px var(--font-sans); cursor:pointer; }
    .wrap { overflow-x:auto; }
    table { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    th { text-align:left; font:700 14px var(--font-sans); letter-spacing:.06em; text-transform:uppercase; color:var(--content-muted); padding:10px 14px; background:var(--surface-muted); }
    td { padding:12px 14px; border-top:1px solid var(--surface-border); vertical-align:top; }
    .end { text-align:right; white-space:nowrap; }
    a { color:var(--brand-700); font-weight:600; text-decoration:none; }
    .badge { padding:3px 10px; border-radius:999px; font:700 14px var(--font-sans); white-space:nowrap; background:var(--info-bg); color:var(--info); }
    .badge[data-tone=ok] { background:var(--success-bg); color:var(--success); }
    .badge[data-tone=warn] { background:var(--warning-bg); color:var(--warning); }
    .badge[data-tone=bad] { background:var(--danger-bg, var(--surface-muted)); color:var(--danger); }
    .badge[data-tone=new] { background:var(--brand-700); color:#fff; }
    .muted { color:var(--content-muted); } .err { color:var(--danger); }
  `]
})
export class PartnerApplicationList implements OnInit {
  private readonly service = inject(PartnerApplicationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  protected readonly statuses = STATUSES;
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly types: FranchiseType[] = FRANCHISE_TYPES;
  protected readonly typeLabels = FRANCHISE_LABELS;
  protected readonly ownershipLabels = OWNERSHIP_LABELS;
  protected readonly tiers = TIERS;
  protected readonly tierLabels = TIER_LABELS;
  protected readonly tone = statusTone;
  protected readonly kinds = KINDS;
  protected readonly kindTabs = KIND_TABS;
  protected readonly vehicleLabels = VEHICLE_LABELS;
  protected readonly workLabels = WORK_LABELS;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** The open tab, kept in the address so Back returns to it. */
  readonly kind = signal<PartnerApplicationKind>(KINDS.find((k) => k === this.route.snapshot.queryParamMap.get('kind')) ?? 'FRANCHISE');
  readonly fresh = signal<Record<PartnerApplicationKind, number> | null>(null);

  readonly status = signal<PartnerApplicationStatus | null>(null);
  readonly counts = signal<Record<PartnerApplicationStatus, number> | null>(null);
  readonly total = signal(0);
  readonly page = signal<Page<PartnerApplication> | null>(null);
  readonly error = signal<string | null>(null);
  readonly exporting = signal(false);
  q = '';
  type: FranchiseType | null = null;
  ownership: FranchiseOwnership | null = null;
  tier: LocationTier | null = null;
  private pageNo = 0;

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Administration' }, { label: 'Partner Applications' }]);
    this.service.newByKind().subscribe({ next: (n) => this.fresh.set(n), error: () => this.fresh.set(null) });
    this.loadCounts();
    this.load();
  }

  setKind(k: PartnerApplicationKind): void {
    if (k === this.kind()) return;
    this.kind.set(k);
    this.status.set(null);
    this.type = null;
    this.ownership = null;
    this.tier = null;
    this.router.navigate([], { relativeTo: this.route, queryParams: { kind: k === 'FRANCHISE' ? null : k }, replaceUrl: true });
    this.loadCounts();
    this.search();
  }

  private loadCounts(): void {
    const kind = this.kind();
    this.service.summary(kind).subscribe({
      next: (c) => { if (kind === this.kind()) { this.counts.set(c); this.total.set(Object.values(c).reduce((a, b) => a + b, 0)); } },
      error: () => this.counts.set(null)
    });
  }

  setStatus(s: PartnerApplicationStatus | null): void {
    this.status.set(s);
    this.search();
  }

  search(): void {
    this.pageNo = 0;
    this.load();
  }

  go(p: number): void {
    this.pageNo = p;
    this.load();
  }

  download(): void {
    if (this.exporting()) return;
    this.exporting.set(true);
    this.service.export({ kind: this.kind(), status: this.status(), franchiseType: this.type, ownership: this.ownership, locationTier: this.tier, q: this.q }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `partner-applications-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exporting.set(false);
      },
      error: (e) => {
        this.exporting.set(false);
        this.notify.error(apiMessage(e, 'Could not prepare the Excel file.'));
      }
    });
  }

  private load(): void {
    this.page.set(null);
    this.error.set(null);
    const kind = this.kind();
    this.service.list({ kind: this.kind(), status: this.status(), franchiseType: this.type, ownership: this.ownership, locationTier: this.tier, q: this.q, page: this.pageNo }).subscribe({
      next: (p) => { if (kind === this.kind()) this.page.set(p); },
      error: (e) => this.error.set(apiMessage(e, 'Could not load applications.'))
    });
  }
}
