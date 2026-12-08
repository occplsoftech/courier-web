import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { Customer } from '@core/models/customer.model';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { apiMessage } from '@features/communication/api-error';
import { BranchCustomerAssignment, BusinessCustomerService } from './business-customer.service';

type Show = 'all' | 'ticked' | 'unassigned';

/**
 * Company admin: pick a branch, tick the business customers it may see, save. A branch's users then see only those
 * business customers (lists, booking, reports). A customer can be ticked under several branches; one ticked under none
 * is seen by the company admin only.
 */
@Component({
  selector: 'app-branch-customers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiButton],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">Branch Customers</h1>
          <p class="text-caption">Choose which business customers each branch can see. Branch users see only the customers ticked for their branch; a customer ticked for no branch is visible to the company admin only.</p>
        </div>
      </header>

      <app-card>
        <div class="bc">
          <div class="bc__top">
            <label class="bc__fld">Branch
              <select data-bc-branch [value]="branchId()" (change)="choose($any($event.target).value)" aria-label="Branch">
                <option value="">Select a branch…</option>
                @for (b of branches(); track b.id) { <option [value]="b.id">{{ b.label }} ({{ countFor(b.id) }})</option> }
              </select>
            </label>
            @if (branchId()) {
              <label class="bc__fld bc__fld--grow">Search
                <input data-bc-search type="search" placeholder="Code, name or mobile" [value]="search()" (input)="search.set($any($event.target).value)" />
              </label>
              <label class="bc__fld">Show
                <select data-bc-show [value]="show()" (change)="show.set($any($event.target).value)" aria-label="Show">
                  <option value="all">All business customers</option>
                  <option value="ticked">Ticked for this branch</option>
                  <option value="unassigned">Not in any branch</option>
                </select>
              </label>
            }
          </div>

          @if (loading()) { <p class="hint" role="status">Loading…</p> }
          @if (error()) { <p class="alert" role="alert">{{ error() }}</p> }

          @if (!branchId() && !loading()) {
            <p class="hint" data-bc-pick>Select a branch to choose its business customers.
              @if (unassignedCount()) { <strong>{{ unassignedCount() }}</strong> business customer{{ unassignedCount() === 1 ? ' is' : 's are' }} in no branch (admin only). }
            </p>
          }

          @if (branchId() && !loading()) {
            <div class="bc__bar">
              <span class="hint" data-bc-count><strong>{{ picked().size }}</strong> ticked for {{ branchLabel() }} · {{ rows().length }} shown</span>
              <span class="bc__acts">
                <app-button variant="stroked" icon="done_all" data-bc-all [disabled]="!rows().length" (pressed)="setShown(true)">Tick shown</app-button>
                <app-button variant="stroked" icon="remove_done" data-bc-none [disabled]="!rows().length" (pressed)="setShown(false)">Untick shown</app-button>
                <app-button icon="save" data-bc-save [loading]="saving()" [disabled]="!dirty()" (pressed)="save()">Save</app-button>
              </span>
            </div>
            @if (rows().length) {
              <div class="tw"><table class="t">
                <thead><tr><th class="cb"></th><th>Code</th><th>Customer</th><th>Mobile</th><th>Status</th><th>Other branches</th></tr></thead>
                <tbody>
                  @for (c of rows(); track c.id) {
                    <tr data-bc-row [class.on]="picked().has(c.id)" (click)="toggle(c.id)">
                      <td class="cb"><input type="checkbox" [checked]="picked().has(c.id)" (click)="$event.stopPropagation()" (change)="toggle(c.id)" [attr.aria-label]="'Tick ' + c.displayName" /></td>
                      <td class="mono">{{ c.customerCode }}</td>
                      <td>{{ c.displayName }}</td>
                      <td>{{ c.mobile }}</td>
                      <td>@if (c.status !== 'ACTIVE') { <span class="chip chip--off">{{ c.status }}</span> } @else { Active }</td>
                      <td>
                        @for (o of others(c.id); track o) { <span class="chip">{{ o }}</span> }
                        @empty { <span class="muted">—</span> }
                      </td>
                    </tr>
                  }
                </tbody>
              </table></div>
            } @else {
              <p class="hint" data-bc-empty>No business customers match.</p>
            }
          }
        </div>
      </app-card>
    </div>
  `,
  styles: [`
    .bc { display:flex; flex-direction:column; gap:14px; }
    .bc__top { display:flex; flex-wrap:wrap; gap:12px 16px; align-items:flex-end; }
    .bc__fld { display:flex; flex-direction:column; gap:4px; font:600 15px var(--font-sans); min-width:220px; }
    .bc__fld--grow { flex:1 1 240px; }
    .bc__fld select, .bc__fld input { height:40px; border:1px solid var(--surface-border); border-radius:8px; padding:0 10px; background:var(--surface-card, #fff); color:var(--content-fg); font:400 16px var(--font-sans); }
    .bc__bar { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; }
    .bc__acts { display:flex; gap:8px; flex-wrap:wrap; }
    .tw { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    .t { width:100%; border-collapse:collapse; font:400 15px var(--font-sans); }
    .t th, .t td { padding:9px 12px; text-align:left; border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    .t th { font-weight:600; color:var(--content-muted); background:var(--surface); }
    .t tbody tr { cursor:pointer; }
    .t tbody tr.on { background:color-mix(in srgb, var(--brand, #c2185b) 7%, transparent); }
    .cb { width:36px; }
    .cb input { width:1.05rem; height:1.05rem; }
    .mono { font-family:var(--font-mono, monospace); }
    .chip { display:inline-block; margin:0 4px 2px 0; padding:1px 8px; border-radius:999px; background:#e3f2fd; color:#0d47a1; font:600 13px var(--font-sans); }
    .chip--off { background:#f5f5f5; color:#616161; }
    .muted { color:var(--content-muted); }
    .hint { font:400 15px var(--font-sans); color:var(--content-muted); margin:0; }
    .alert { color:var(--danger, #b3123a); font:500 15px var(--font-sans); margin:0; }
  `]
})
export class BranchCustomers implements OnInit {
  private readonly svc = inject(BusinessCustomerService);
  private readonly masterData = inject(MasterDataService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);

  protected readonly branches = signal<{ id: string; label: string }[]>([]);
  protected readonly customers = signal<Customer[]>([]);
  protected readonly assignments = signal<BranchCustomerAssignment[]>([]);
  protected readonly branchId = signal('');
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly search = signal('');
  protected readonly show = signal<Show>('all');
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly saved = signal<ReadonlySet<string>>(new Set());

  protected readonly dirty = computed(() => {
    const a = this.picked(), b = this.saved();
    return a.size !== b.size || [...a].some((id) => !b.has(id));
  });

  /** Customer id → the branch ids it is assigned to. */
  private readonly byCustomer = computed(() => {
    const m = new Map<string, string[]>();
    for (const a of this.assignments()) m.set(a.customerId, [...(m.get(a.customerId) ?? []), a.branchId]);
    return m;
  });

  protected readonly unassignedCount = computed(() => this.customers().filter((c) => !this.byCustomer().has(c.id)).length);

  protected readonly rows = computed(() => {
    const q = this.search().trim().toLowerCase();
    const show = this.show();
    return this.customers().filter((c) => {
      if (show === 'ticked' && !this.picked().has(c.id)) return false;
      if (show === 'unassigned' && this.byCustomer().has(c.id)) return false;
      return !q || c.customerCode.toLowerCase().includes(q) || c.displayName.toLowerCase().includes(q) || (c.mobile ?? '').includes(q);
    });
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Branch Customers' }]);
    forkJoin({
      branches: this.masterData.branchDirectory(),
      customers: this.svc.allBusinessCustomers(),
      assignments: this.svc.branchAssignments()
    }).subscribe({
      next: ({ branches, customers, assignments }) => {
        this.branches.set(branches.filter((b) => b.branchType !== 'PICKUP_DELIVERY_PARTNER')
          .map((b) => ({ id: b.id, label: `${b.branchName} (${b.branchCode})` }))
          .sort((a, b) => a.label.localeCompare(b.label)));
        this.customers.set(customers);
        this.assignments.set(assignments ?? []);
        this.loading.set(false);
      },
      error: (e: HttpErrorResponse) => { this.loading.set(false); this.error.set(apiMessage(e, 'Branches and customers could not be loaded.')); }
    });
  }

  protected countFor(branchId: string): number { return this.assignments().filter((a) => a.branchId === branchId).length; }
  protected branchLabel(): string { return this.branches().find((b) => b.id === this.branchId())?.label ?? 'this branch'; }

  /** The other branches a customer is assigned to (by name), for the "Other branches" column. */
  protected others(customerId: string): string[] {
    return (this.byCustomer().get(customerId) ?? []).filter((b) => b !== this.branchId())
      .map((b) => this.branches().find((x) => x.id === b)?.label ?? 'Other branch');
  }

  protected choose(id: string): void {
    if (this.dirty() && !confirm('You have unsaved changes for this branch. Discard them?')) return;
    this.branchId.set(id);
    const mine = new Set(this.assignments().filter((a) => a.branchId === id).map((a) => a.customerId));
    this.saved.set(mine);
    this.picked.set(new Set(mine));
  }

  protected toggle(id: string): void {
    const next = new Set(this.picked());
    if (!next.delete(id)) next.add(id);
    this.picked.set(next);
  }

  protected setShown(on: boolean): void {
    const next = new Set(this.picked());
    for (const c of this.rows()) on ? next.add(c.id) : next.delete(c.id);
    this.picked.set(next);
  }

  protected save(): void {
    const branchId = this.branchId();
    if (!branchId) return;
    this.saving.set(true);
    this.svc.saveBranchCustomers(branchId, [...this.picked()]).subscribe({
      next: (r) => {
        this.saving.set(false);
        const ids = new Set(r.customerIds);
        this.assignments.set([...this.assignments().filter((a) => a.branchId !== branchId),
          ...[...ids].map((customerId) => ({ branchId, customerId }))]);
        this.saved.set(ids);
        this.picked.set(new Set(ids));
        this.notify.success(`Saved: ${ids.size} customer${ids.size === 1 ? '' : 's'} for ${this.branchLabel()} (+${r.added} / −${r.removed}).`);
      },
      error: (e: HttpErrorResponse) => { this.saving.set(false); this.notify.error(apiMessage(e, 'The branch customers could not be saved.')); }
    });
  }
}
