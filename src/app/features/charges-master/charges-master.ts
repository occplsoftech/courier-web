import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { StatusBadge } from '@shared/components/status-badge/status-badge';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import {
  BookingChargeCalc, BookingChargeCode, BookingChargeRate, BookingChargeService, CALC_LABEL
} from './booking-charge.service';
import { CustomerChargeSheet } from './customer-charge-sheet';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { MasterDataService } from '@features/masters/master-data.service';

const CALCS: BookingChargeCalc[] = ['FIXED', 'PER_KG', 'PER_PIECE', 'PERCENT_OF_FREIGHT'];

/** The company charge being edited. */
interface Editing { code: BookingChargeCode; name: string; calc: BookingChargeCalc; value: string; min: string; active: boolean; }

/**
 * Charges Master: the charges a booking clerk can tick (Handling, Pick up, Delivery, AWB, Green Tax, Reverse Pick Up, COD,
 * Other), set for the company and, where a business customer pays differently, overridden for that customer.
 * Freight, ODA, fuel surcharge and FOV are calculated, not set here.
 */
@Component({
  selector: 'app-charges-master',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiPagination, ReactiveFormsModule, DecimalPipe, RouterLink, UiButton, UiSelect, StatusBadge, CustomerChargeSheet],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Charges Master</h1>
          <p class="text-caption">Charges the booking clerk can tick. Freight, ODA, Fuel Surcharge and FOV are calculated automatically; a business customer can have their own fuel, FOV, CFT, minimum weight and COD slabs (Customer tab).</p></div>
        <div class="seg" role="tablist">
          <button role="tab" [class.on]="tab() === 'company'" [attr.aria-selected]="tab() === 'company'" (click)="setTab('company')">Company default</button>
          <button role="tab" [class.on]="tab() === 'customer'" [attr.aria-selected]="tab() === 'customer'" (click)="setTab('customer')">Customer</button>
        </div>
      </header>

      @if (tab() === 'company') {
        <div class="auto">
          <div><b>Freight</b>rate card</div><div><b>ODA</b><a routerLink="/oda-charges">ODA Charges</a>, else the rate card</div>
          <div><b>Fuel Surcharge</b>rate card</div><div><b>FOV</b>0.2% of value, min ₹100</div>
        </div>
      }

      @if (tab() === 'customer') {
        <div class="pick">
          <app-select [control]="customerCtl" label="Business customer" [options]="customerOpts()" placeholder="Pick a customer" />
        </div>
        @if (shownCustomer(); as id) {
          <app-customer-charge-sheet [customerId]="id" [customerName]="customerName()" [company]="company()" [services]="serviceOpts()" [packages]="packageOpts()" />
        } @else {
          <section class="card"><p class="empty">Pick a business customer to see or change their charges.</p></section>
        }
      }

      @if (editing(); as e) {
        <section class="card edit">
          <h2 class="text-h3">{{ e.name }}</h2>
          <div class="grid">
            <label class="f"><span>Calculation</span>
              @if (e.code === 'COD') { <input class="i" readonly value="% of COD amount, or the minimum — whichever is higher" /> }
              @else {
                <select class="i" [value]="e.calc" (change)="patch({ calc: $any($event.target).value })">
                  @for (c of calcs; track c) { <option [value]="c" [selected]="c === e.calc">{{ calcLabel[c] }}</option> }
                </select>
              }
            </label>
            <label class="f"><span>{{ e.calc === 'PERCENT_OF_FREIGHT' || e.code === 'COD' ? 'Percent (%)' : 'Value (₹)' }}</span>
              <input class="i" inputmode="decimal" [value]="e.value" (input)="patch({ value: $any($event.target).value })" /></label>
            <label class="f"><span>Minimum ₹ (optional)</span>
              <input class="i" inputmode="decimal" [value]="e.min" (input)="patch({ min: $any($event.target).value })" /></label>
            <label class="f"><span>Status</span>
              <select class="i" [value]="e.active ? 'A' : 'I'" (change)="patch({ active: $any($event.target).value === 'A' })">
                <option value="A" [selected]="e.active">Active — the clerk can tick it</option>
                <option value="I" [selected]="!e.active">Inactive — not offered</option>
              </select></label>
          </div>
          <p class="hint">GST applies at the booking's GST rate.</p>
          <div class="bar">
            <app-button variant="stroked" (pressed)="editing.set(null)">Cancel</app-button>
            <app-button icon="save" [loading]="saving()" (pressed)="save()">Save</app-button>
          </div>
        </section>
      }

      @if (tab() === 'company') {
        <section class="card">
          <table class="t">
            <thead><tr><th>Charge</th><th>Calculation</th><th class="n">Value</th><th class="n">Minimum</th><th>Status</th><th></th></tr></thead>
            <tbody>
              @for (r of companyPager.rows(); track r.code) {
                <tr>
                  <td><strong>{{ r.name }}</strong></td>
                  <td>{{ calcLabel[r.calc] }}</td>
                  <td class="n">{{ r.calc === 'PERCENT_OF_FREIGHT' || r.calc === 'PERCENT_OF_COD' ? (r.value | number: '1.0-3') + '%' : '₹' + (r.value | number: '1.2-2') }}</td>
                  <td class="n">{{ r.minAmount ? '₹' + (r.minAmount | number: '1.0-2') : '—' }}</td>
                  <td><app-status-badge [value]="r.active ? 'ACTIVE' : 'INACTIVE'" [label]="r.active ? 'Active' : 'Inactive'" /></td>
                  <td class="a">@if (canWrite()) { <button class="lnk" (click)="edit(r)">Edit</button> }</td>
                </tr>
              }
            </tbody>
          </table>
        @if (companyPager.paged()) { <app-pagination [page]="companyPager.page()" (pageChange)="companyPager.go($event)" /> }
        </section>
      }
      <p class="old">Distance / weight-slab charges from the earlier setup: <a routerLink="/charges">open them</a>.</p>
    </div>
  `,
  styles: [`
    .seg { display:inline-flex; border:1px solid var(--surface-border); border-radius:10px; overflow:hidden; }
    .seg button { border:0; background:var(--surface); padding:9px 16px; font:600 15px var(--font-sans); color:var(--content-fg); cursor:pointer; }
    .seg button.on { background:var(--brand-600); color:#fff; }
    .auto { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin:0 0 16px; }
    .auto div { background:var(--surface-muted); border:1px solid var(--surface-border); border-radius:10px; padding:10px 12px; font:400 14px var(--font-sans); color:var(--content-muted); }
    .auto b { display:block; color:var(--content-fg); font:600 15px var(--font-sans); }
    .pick { display:grid; grid-template-columns:minmax(0,420px); margin:0 0 16px; }
    .card { background:var(--surface); border:1px solid var(--surface-border); border-radius:14px; margin:0 0 16px; overflow:auto; }
    .edit { padding:16px 18px; } .edit h2 { margin:0 0 12px; }
    .grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px; }
    .f span { display:block; font:500 14px var(--font-sans); color:var(--content-muted); margin:0 0 4px; }
    .i { width:100%; box-sizing:border-box; border:1px solid var(--surface-border); border-radius:8px; padding:9px 10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content-fg); }
    .hint { margin:10px 0 0; color:var(--content-muted); font:400 14px var(--font-sans); }
    .bar { display:flex; justify-content:flex-end; gap:10px; margin-top:12px; }
    .t { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    .t th { text-align:left; padding:10px 14px; color:var(--content-muted); font:600 13px var(--font-sans); text-transform:uppercase; letter-spacing:.03em; background:var(--surface-muted); }
    .t td { padding:11px 14px; border-top:1px solid var(--surface-border); }
    .n { text-align:right; } .a { text-align:right; white-space:nowrap; }
    .lnk { border:0; background:none; color:var(--brand-600); font:600 15px var(--font-sans); cursor:pointer; padding:2px 6px; }
    .empty { padding:24px; color:var(--content-muted); margin:0; }
    .old { color:var(--content-muted); font:400 14px var(--font-sans); }
    @media (max-width: 760px) { .auto, .grid { grid-template-columns:1fr 1fr; } .pick { grid-template-columns:1fr; } }
  `]
})
export class ChargesMaster implements OnInit {
  /** One page of company() at a time (the whole list stays loaded for search, filters and selection). */
  protected readonly companyPager = clientPager(() => this.company());
  private readonly service = inject(BookingChargeService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly dialogs = inject(DialogService);
  private readonly masters = inject(MasterDataService);

  protected readonly calcs = CALCS;
  protected readonly calcLabel = CALC_LABEL;
  protected readonly tab = signal<'company' | 'customer'>('company');
  protected readonly company = signal<BookingChargeRate[]>([]);
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly customerCtl = new FormControl<string>('', { nonNullable: true });
  protected readonly editing = signal<Editing | null>(null);
  protected readonly serviceOpts = signal<SelectOption[]>([]);
  protected readonly packageOpts = signal<SelectOption[]>([]);
  /** The customer on the sheet; the picker goes back to it when leaving unsaved changes is refused. */
  protected readonly shownCustomer = signal('');
  private readonly sheet = viewChild(CustomerChargeSheet);
  protected readonly saving = signal(false);
  protected readonly canWrite = computed(() => this.perms.hasRole(AppRole.COMPANY_ADMIN));
  protected readonly customerName = computed(() => this.customerOpts().find((o) => o.value === this.shownCustomer())?.label ?? '');

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Charges Master' }]);
    this.loadCompany();
    this.customers.businessCustomers().subscribe((p) =>
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))));
    this.customerCtl.valueChanges.subscribe((id) => {
      if (id === this.shownCustomer()) return;
      this.leaveSheet(() => this.shownCustomer.set(id), () => this.customerCtl.setValue(this.shownCustomer()));
    });
    this.masters.options('service-types').subscribe((o) => this.serviceOpts.set(o.map((x) => ({ value: String(x.value), label: x.label }))));
    this.masters.options('package-types').subscribe((o) => this.packageOpts.set(o.map((x) => ({ value: String(x.value), label: x.label }))));
  }

  protected setTab(t: 'company' | 'customer'): void {
    if (t === this.tab()) return;
    this.leaveSheet(() => { this.tab.set(t); this.editing.set(null); });
  }
  /** Asks first when the sheet has changes that are not saved. */
  private leaveSheet(go: () => void, stay: () => void = () => {}): void {
    const n = this.sheet()?.changeCount() ?? 0;
    if (!n) { go(); return; }
    this.dialogs.confirm({ title: 'Leave without saving?', message: `${n} change${n === 1 ? '' : 's'} to ${this.customerName()} will be lost.`,
      confirmLabel: 'Leave', danger: true }).subscribe((ok) => (ok ? go : stay)());
  }

  private loadCompany(): void { this.service.company().subscribe((r) => this.company.set(r ?? [])); }
  protected edit(r: BookingChargeRate): void {
    this.editing.set({ code: r.code, name: r.name, calc: r.calc, value: String(r.value ?? 0),
      min: r.minAmount ? String(r.minAmount) : '', active: r.active });
  }
  protected patch(p: Partial<Editing>): void { const e = this.editing(); if (e) this.editing.set({ ...e, ...p }); }

  protected save(): void {
    const e = this.editing();
    if (!e) return;
    const value = Number(e.value);
    const min = e.min.trim() === '' ? null : Number(e.min);
    if (!Number.isFinite(value) || value < 0 || (min !== null && (!Number.isFinite(min) || min < 0))) {
      this.notify.error('Enter a value (and minimum) of 0 or more.');
      return;
    }
    const body = { calc: e.code === 'COD' ? 'PERCENT_OF_COD' as const : e.calc, value, minAmount: min, active: e.active };
    this.saving.set(true);
    this.service.saveCompany(e.code, body).subscribe({
      next: () => {
        this.saving.set(false); this.editing.set(null); this.notify.success(`${e.name} saved.`);
        this.loadCompany();
      },
      error: (err: HttpErrorResponse) => { this.saving.set(false); this.notify.error(err.error?.message ?? 'Could not save the charge.'); }
    });
  }
}
