import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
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
  BookingChargeCalc, BookingChargeCode, BookingChargeRate, BookingChargeService, CALC_LABEL, CustomerChargeRate,
  CustomerChargeSettings, NO_SETTINGS, describeRate
} from './booking-charge.service';
import { MasterDataService } from '@features/masters/master-data.service';

const CALCS: BookingChargeCalc[] = ['FIXED', 'PER_KG', 'PER_PIECE', 'PERCENT_OF_FREIGHT'];

/** The automatic settings form: text fields as typed. */
interface SettingsForm {
  fuelPercent: string; fuelOn: string; fovPercent: string; fovValueLimit: string; fovPercentAbove: string; fovMin: string;
  cftSurface: string; cftAir: string; minChargeableWeight: string; slabs: { from: string; to: string; percent: string }[];
}

/** What is being edited: a company charge, or one customer's override of it. */
interface Editing { code: BookingChargeCode; name: string; customer: boolean; calc: BookingChargeCalc; value: string; min: string; active: boolean; }

/**
 * Charges Master: the charges a booking clerk can tick (Handling, Pick up, Delivery, AWB, Green Tax, Reverse Pick Up, COD,
 * Other), set for the company and, where a business customer pays differently, overridden for that customer.
 * Freight, ODA, fuel surcharge and FOV are calculated, not set here.
 */
@Component({
  selector: 'app-charges-master',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiPagination, ReactiveFormsModule, DecimalPipe, RouterLink, UiButton, UiSelect, StatusBadge],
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

      <div class="auto">
        <div><b>Freight</b>rate card</div><div><b>ODA</b>rate card / pincode</div>
        <div><b>Fuel Surcharge</b>rate card</div><div><b>FOV</b>0.2% of value, min ₹100</div>
      </div>

      @if (tab() === 'customer') {
        <div class="pick">
          <app-select [control]="customerCtl" label="Business customer" [options]="customerOpts()" placeholder="Pick a customer" />
          <label class="f"><span>Service type</span>
            <select class="i" [value]="serviceTypeId() ?? ''" (change)="setServiceType($any($event.target).value)" aria-label="Service type">
              <option value="" [selected]="!serviceTypeId()">All Modes</option>
              @for (o of serviceOpts(); track o.value) { <option [value]="o.value" [selected]="o.value === serviceTypeId()">{{ o.label }}</option> }
            </select></label>
          <label class="f"><span>Package type</span>
            <select class="i" [value]="packageTypeId() ?? ''" (change)="setPackageType($any($event.target).value)" aria-label="Package type">
              <option value="" [selected]="!packageTypeId()">All package types</option>
              @for (o of packageOpts(); track o.value) { <option [value]="o.value" [selected]="o.value === packageTypeId()">{{ o.label }}</option> }
            </select></label>
        </div>
        <p class="hint order">A booking uses the most exact setting: service type with package type, then service type, then package type, then All Modes.</p>
      }

      @if (setForm(); as f) {
        <section class="card edit">
          <h2 class="text-h3">Automatic settings — {{ customerName() }} · {{ scopeName() }}</h2>
          <p class="hint">Leave a field empty to use {{ scoped() ? "this customer's wider setting" : 'the system rule' }}. A parcel lighter than the minimum chargeable weight is charged on the minimum{{ serviceTypeId() ? '; type 0 for no minimum on this service type' : '' }}. Documents have no minimum.</p>
          <div class="grid">
            <label class="f"><span>Fuel surcharge %</span><input class="i" inputmode="decimal" [value]="f.fuelPercent" (input)="setF('fuelPercent', $event)" /></label>
            <label class="f"><span>Fuel on</span>
              <select class="i" [value]="f.fuelOn" (change)="setF('fuelOn', $event)">
                <option value="TOTAL" [selected]="f.fuelOn === 'TOTAL'">Freight + all charges</option>
                <option value="FREIGHT" [selected]="f.fuelOn === 'FREIGHT'">Freight only</option>
              </select></label>
            <label class="f"><span>CFT surface (÷)</span><input class="i" inputmode="numeric" [value]="f.cftSurface" (input)="setF('cftSurface', $event)" placeholder="2700" /></label>
            <label class="f"><span>CFT air (÷)</span><input class="i" inputmode="numeric" [value]="f.cftAir" (input)="setF('cftAir', $event)" placeholder="5000" /></label>
            <label class="f"><span>Minimum chargeable weight (kg)</span><input class="i" inputmode="decimal" [value]="f.minChargeableWeight" (input)="setF('minChargeableWeight', $event)" placeholder="e.g. 10" /></label>
            <label class="f"><span>FOV % up to the limit</span><input class="i" inputmode="decimal" [value]="f.fovPercent" (input)="setF('fovPercent', $event)" placeholder="0.2" /></label>
            <label class="f"><span>FOV value limit ₹</span><input class="i" inputmode="decimal" [value]="f.fovValueLimit" (input)="setF('fovValueLimit', $event)" placeholder="50000" /></label>
            <label class="f"><span>FOV % above the limit</span><input class="i" inputmode="decimal" [value]="f.fovPercentAbove" (input)="setF('fovPercentAbove', $event)" /></label>
            <label class="f"><span>FOV minimum ₹</span><input class="i" inputmode="decimal" [value]="f.fovMin" (input)="setF('fovMin', $event)" placeholder="100" /></label>
          </div>
          <h3 class="sub">COD slabs <small class="mut">· % of the COD amount by range; empty = the COD charge row</small></h3>
          @for (sl of f.slabs; track $index; let i = $index) {
            <div class="slab">
              <input class="i" inputmode="decimal" [value]="sl.from" (input)="setSlab(i, 'from', $event)" aria-label="From ₹" placeholder="From ₹" />
              <input class="i" inputmode="decimal" [value]="sl.to" (input)="setSlab(i, 'to', $event)" aria-label="To ₹" placeholder="To ₹" />
              <input class="i" inputmode="decimal" [value]="sl.percent" (input)="setSlab(i, 'percent', $event)" aria-label="Rate %" placeholder="%" />
              <button class="lnk" (click)="removeSlab(i)" aria-label="Remove slab">Remove</button>
            </div>
          }
          <button class="lnk" (click)="addSlab()">+ Add slab</button>
          <div class="bar">
            <app-button variant="stroked" (pressed)="setForm.set(null)">Cancel</app-button>
            <app-button icon="save" [loading]="saving()" (pressed)="saveSettings()">Save</app-button>
          </div>
        </section>
      }

      @if (editing(); as e) {
        <section class="card edit">
          <h2 class="text-h3">{{ e.name }}{{ e.customer ? ' — ' + customerName() + ' · ' + scopeName() : '' }}</h2>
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

      <section class="card">
        @if (tab() === 'company') {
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
                  <td class="a">@if (canWrite()) { <button class="lnk" (click)="edit(r, false)">Edit</button> }</td>
                </tr>
              }
            </tbody>
          </table>
        @if (companyPager.paged()) { <app-pagination [page]="companyPager.page()" (pageChange)="companyPager.go($event)" /> }
        } @else if (customerCtl.value) {
          <h3 class="cap">Automatic on every booking</h3>
          <table class="t">
            <thead><tr><th>Setting</th><th>{{ scoped() ? 'Without an override here' : 'System' }}</th><th>This customer · {{ scopeName() }}</th><th></th></tr></thead>
            <tbody>
              @for (r of autoRows(); track r.name) {
                <tr><td><strong>{{ r.name }}</strong></td><td class="mut">{{ r.base }}</td>
                  <td>@if (r.own) { <span class="ov">Override</span> {{ r.own }} } @else { <span class="mut">{{ scoped() ? 'not set here' : 'uses default' }}</span> }</td>
                  <td></td></tr>
              }
            </tbody>
          </table>
          @if (canWrite()) {
            <div class="acts"><button class="lnk" (click)="editSettings()">Edit automatic settings</button>
              @if (hasOwnSettings()) { <button class="lnk" (click)="resetSettings()">Reset</button> }</div>
          }
          <h3 class="cap">Clerk ticks on the booking</h3>
          <table class="t">
            <thead><tr><th>Charge</th><th>{{ scoped() ? 'Without an override here' : 'Company default' }}</th><th>This customer · {{ scopeName() }}</th><th></th></tr></thead>
            <tbody>
              @for (r of customerRowsPager.rows(); track r.code) {
                <tr>
                  <td><strong>{{ r.name }}</strong></td>
                  <td class="mut">{{ r.company.active ? describe(r.company) : 'Inactive' }}</td>
                  <td>@if (r.override; as o) { <span class="ov">Override</span> {{ o.active ? describe(o) : 'Not offered' }} }
                      @else { <span class="mut">{{ scoped() ? 'not set here' : 'uses default' }}</span> }</td>
                  <td class="a">@if (canWrite()) {
                    <button class="lnk" (click)="edit(r.override ?? r.company, true)">{{ r.override ? 'Edit' : 'Override' }}</button>
                    @if (r.override) { <button class="lnk" (click)="reset(r)">Reset</button> }
                  }</td>
                </tr>
              }
            </tbody>
          </table>
        @if (customerRowsPager.paged()) { <app-pagination [page]="customerRowsPager.page()" (pageChange)="customerRowsPager.go($event)" /> }
        } @else {
          <p class="empty">Pick a business customer to see or override their charges.</p>
        }
      </section>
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
    .order { margin:-6px 0 16px; }
    .pick { display:grid; grid-template-columns:minmax(0,420px) minmax(0,260px) minmax(0,260px); gap:16px; align-items:end; margin:0 0 16px; }
    .cap { margin:0; padding:12px 14px 8px; font:700 13px var(--font-sans); text-transform:uppercase; letter-spacing:.04em; color:var(--content-muted); }
    .acts { padding:6px 8px 10px; text-align:right; }
    .sub { margin:14px 0 8px; font:600 15px var(--font-sans); }
    .slab { display:grid; grid-template-columns:repeat(3,minmax(0,160px)) auto; gap:8px; margin:0 0 8px; align-items:center; }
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
    .mut { color:var(--content-muted); }
    .ov { display:inline-block; padding:1px 8px; border-radius:999px; background:var(--brand-50); color:var(--brand-700); font:600 13px var(--font-sans); margin-right:4px; }
    .empty { padding:24px; color:var(--content-muted); margin:0; }
    .old { color:var(--content-muted); font:400 14px var(--font-sans); }
    @media (max-width: 760px) { .auto, .grid { grid-template-columns:1fr 1fr; } .pick { grid-template-columns:1fr; } }
  `]
})
export class ChargesMaster implements OnInit {
  /** One page of customerRows() at a time (the whole list stays loaded for search, filters and selection). */
  protected readonly customerRowsPager = clientPager(() => this.customerRows());
  /** One page of company() at a time (the whole list stays loaded for search, filters and selection). */
  protected readonly companyPager = clientPager(() => this.company());
  private readonly service = inject(BookingChargeService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly masters = inject(MasterDataService);

  protected readonly calcs = CALCS;
  protected readonly calcLabel = CALC_LABEL;
  protected readonly describe = describeRate;
  protected readonly tab = signal<'company' | 'customer'>('company');
  protected readonly company = signal<BookingChargeRate[]>([]);
  protected readonly customerRows = signal<CustomerChargeRate[]>([]);
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly customerCtl = new FormControl<string>('', { nonNullable: true });
  protected readonly editing = signal<Editing | null>(null);
  protected readonly serviceOpts = signal<SelectOption[]>([]);
  protected readonly serviceTypeId = signal<string | null>(null);
  protected readonly packageOpts = signal<SelectOption[]>([]);
  protected readonly packageTypeId = signal<string | null>(null);
  protected readonly scoped = computed(() => !!(this.serviceTypeId() || this.packageTypeId()));
  protected readonly scopeName = computed(() => {
    const mode = this.serviceOpts().find((o) => o.value === this.serviceTypeId())?.label ?? 'All Modes';
    const pkg = this.packageOpts().find((o) => o.value === this.packageTypeId())?.label;
    return pkg ? `${mode} · ${pkg}` : mode;
  });
  /** This scope's own settings row, and the effective ones (what applies here). */
  protected readonly ownSettings = signal<CustomerChargeSettings>(NO_SETTINGS);
  protected readonly effectiveSettings = signal<CustomerChargeSettings>(NO_SETTINGS);
  protected readonly setForm = signal<SettingsForm | null>(null);
  protected readonly hasOwnSettings = computed(() => Object.values(this.ownSettings()).some((v) => v != null));
  /** The automatic settings as rows: what applies without this scope's own value, and its own value. */
  protected readonly autoRows = computed(() => {
    const own = this.ownSettings();
    const eff = this.effectiveSettings();
    const inherited = this.scoped() ? (k: keyof CustomerChargeSettings) => own[k] == null ? eff : null : () => null;
    const fuel = (s: CustomerChargeSettings) => s.fuelPercent == null ? null : `${s.fuelPercent}% of ${s.fuelOn === 'FREIGHT' ? 'freight' : 'freight + all charges'}`;
    const fov = (s: CustomerChargeSettings) => s.fovPercent == null ? null : (s.fovValueLimit
      ? `${s.fovPercent}% up to ₹${s.fovValueLimit} · ${s.fovPercentAbove ?? s.fovPercent}% above` : `${s.fovPercent}% of value`)
      + (s.fovMin ? ` · min ₹${s.fovMin}` : '');
    const cft = (s: CustomerChargeSettings) => s.cftSurface == null && s.cftAir == null ? null
      : `Surface ÷${s.cftSurface ?? '—'} · Air ÷${s.cftAir ?? '—'}`;
    const min = (s: CustomerChargeSettings) => s.minChargeableWeight == null ? null : s.minChargeableWeight > 0 ? `${s.minChargeableWeight} kg` : 'no minimum';
    const cod = (s: CustomerChargeSettings) => s.codSlabs?.length ? s.codSlabs.map((x) => `₹${x.from}–${x.to} ${x.percent}%`).join(' · ') : null;
    const base = (k: keyof CustomerChargeSettings, f: (s: CustomerChargeSettings) => string | null, sys: string) =>
      (inherited(k) && f(inherited(k)!)) || sys;
    return [
      { name: 'Fuel Surcharge', own: fuel(own), base: base('fuelPercent', fuel, 'from the rate card') },
      { name: 'FOV', own: fov(own), base: base('fovPercent', fov, '0.2% of value, min ₹100') },
      { name: 'CFT (volumetric)', own: cft(own), base: base('cftSurface', cft, "the service type's divisor") },
      { name: 'Minimum chargeable weight', own: min(own), base: base('minChargeableWeight', min, 'no minimum') },
      { name: 'COD slabs', own: cod(own), base: base('codSlabs', cod, 'the COD charge row') }
    ];
  });
  protected readonly saving = signal(false);
  protected readonly canWrite = computed(() => this.perms.hasRole(AppRole.COMPANY_ADMIN));
  protected readonly customerName = computed(() => {
    this.customerRows();
    return this.customerOpts().find((o) => o.value === this.customerCtl.value)?.label ?? '';
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Charges Master' }]);
    this.loadCompany();
    this.customers.businessCustomers().subscribe((p) =>
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))));
    this.customerCtl.valueChanges.subscribe(() => { this.editing.set(null); this.setForm.set(null); this.loadCustomer(); });
    this.masters.options('service-types').subscribe((o) => this.serviceOpts.set(o.map((x) => ({ value: String(x.value), label: x.label }))));
    this.masters.options('package-types').subscribe((o) => this.packageOpts.set(o.map((x) => ({ value: String(x.value), label: x.label }))));
  }

  protected setTab(t: 'company' | 'customer'): void { this.tab.set(t); this.editing.set(null); this.setForm.set(null); }

  private loadCompany(): void { this.service.company().subscribe((r) => this.company.set(r ?? [])); }
  private loadCustomer(): void {
    const id = this.customerCtl.value;
    if (!id) { this.customerRows.set([]); return; }
    const st = this.serviceTypeId();
    const pt = this.packageTypeId();
    this.service.customer(id, st, pt).subscribe((r) => this.customerRows.set(r ?? []));
    this.service.settings(id, st, pt).subscribe((r) => {
      this.ownSettings.set({ ...NO_SETTINGS, ...(r?.own ?? {}) });
      this.effectiveSettings.set({ ...NO_SETTINGS, ...(r?.effective ?? {}) });
    });
  }
  protected setServiceType(v: string): void {
    this.serviceTypeId.set(v || null); this.editing.set(null); this.setForm.set(null); this.loadCustomer();
  }
  protected setPackageType(v: string): void {
    this.packageTypeId.set(v || null); this.editing.set(null); this.setForm.set(null); this.loadCustomer();
  }

  protected editSettings(): void {
    const o = this.ownSettings();
    const t = (v: number | null) => v == null ? '' : String(v);
    this.editing.set(null);
    this.setForm.set({ fuelPercent: t(o.fuelPercent), fuelOn: o.fuelOn ?? 'TOTAL', fovPercent: t(o.fovPercent),
      fovValueLimit: t(o.fovValueLimit), fovPercentAbove: t(o.fovPercentAbove), fovMin: t(o.fovMin),
      cftSurface: t(o.cftSurface), cftAir: t(o.cftAir), minChargeableWeight: t(o.minChargeableWeight ?? null),
      slabs: (o.codSlabs ?? []).map((x) => ({ from: String(x.from), to: String(x.to), percent: String(x.percent) })) });
  }
  protected setF(key: keyof SettingsForm, e: Event): void {
    const v = (e.target as HTMLInputElement | HTMLSelectElement).value;
    const f = this.setForm(); if (f) this.setForm.set({ ...f, [key]: v });
  }
  protected setSlab(i: number, key: 'from' | 'to' | 'percent', e: Event): void {
    const f = this.setForm(); if (!f) return;
    const slabs = f.slabs.map((x, j) => j === i ? { ...x, [key]: (e.target as HTMLInputElement).value } : x);
    this.setForm.set({ ...f, slabs });
  }
  protected addSlab(): void { const f = this.setForm(); if (f) this.setForm.set({ ...f, slabs: [...f.slabs, { from: '', to: '', percent: '' }] }); }
  protected removeSlab(i: number): void { const f = this.setForm(); if (f) this.setForm.set({ ...f, slabs: f.slabs.filter((_, j) => j !== i) }); }

  /** The form as the API's settings; null when a typed number is not a number. */
  static toSettings(f: SettingsForm): CustomerChargeSettings | null {
    const n = (v: string) => v.trim() === '' ? null : Number(v);
    const nums = [f.fuelPercent, f.fovPercent, f.fovValueLimit, f.fovPercentAbove, f.fovMin, f.cftSurface, f.cftAir, f.minChargeableWeight]
      .concat(f.slabs.flatMap((x) => [x.from, x.to, x.percent])).map(n);
    if (nums.some((v) => v !== null && !Number.isFinite(v))) return null;
    const fuel = n(f.fuelPercent);
    return { fuelPercent: fuel, fuelOn: fuel == null ? null : (f.fuelOn === 'FREIGHT' ? 'FREIGHT' : 'TOTAL'), fovPercent: n(f.fovPercent), fovValueLimit: n(f.fovValueLimit),
      fovPercentAbove: n(f.fovPercentAbove), fovMin: n(f.fovMin), cftSurface: n(f.cftSurface), cftAir: n(f.cftAir), minChargeableWeight: n(f.minChargeableWeight),
      codSlabs: f.slabs.filter((x) => x.from || x.to || x.percent).map((x) => ({ from: Number(x.from), to: Number(x.to), percent: Number(x.percent) })) };
  }
  protected saveSettings(): void {
    const f = this.setForm();
    if (!f) return;
    const body = ChargesMaster.toSettings(f);
    if (!body) { this.notify.error('Enter numbers only.'); return; }
    this.saving.set(true);
    this.service.saveSettings(this.customerCtl.value, body, this.serviceTypeId(), this.packageTypeId()).subscribe({
      next: () => { this.saving.set(false); this.setForm.set(null); this.notify.success('Automatic settings saved.'); this.loadCustomer(); },
      error: (err: HttpErrorResponse) => { this.saving.set(false); this.notify.error(err.error?.message ?? 'Could not save the settings.'); }
    });
  }
  protected resetSettings(): void {
    this.service.resetSettings(this.customerCtl.value, this.serviceTypeId(), this.packageTypeId()).subscribe({
      next: () => { this.notify.success(`Automatic settings: back to ${this.scoped() ? "the customer's wider setting" : 'the system rules'}.`); this.loadCustomer(); },
      error: (err: HttpErrorResponse) => this.notify.error(err.error?.message ?? 'Could not reset the settings.')
    });
  }

  protected edit(r: BookingChargeRate, customer: boolean): void {
    this.editing.set({ code: r.code, name: r.name, customer, calc: r.calc, value: String(r.value ?? 0),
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
    const call = e.customer ? this.service.saveCustomer(this.customerCtl.value, e.code, body, this.serviceTypeId(), this.packageTypeId()) : this.service.saveCompany(e.code, body);
    this.saving.set(true);
    call.subscribe({
      next: () => {
        this.saving.set(false); this.editing.set(null); this.notify.success(`${e.name} saved.`);
        if (e.customer) this.loadCustomer(); else this.loadCompany();
      },
      error: (err: HttpErrorResponse) => { this.saving.set(false); this.notify.error(err.error?.message ?? 'Could not save the charge.'); }
    });
  }

  protected reset(r: CustomerChargeRate): void {
    this.service.resetCustomer(this.customerCtl.value, r.code, this.serviceTypeId(), this.packageTypeId()).subscribe({
      next: () => { this.notify.success(`${r.name}: back to ${this.scoped() ? "the customer's wider setting" : 'the company default'}.`); this.loadCustomer(); },
      error: (err: HttpErrorResponse) => this.notify.error(err.error?.message ?? 'Could not reset the charge.')
    });
  }
}
