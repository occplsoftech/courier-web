import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { clientPager } from '@shared/utils/client-pager';
import { blobErrorMessage, saveBlob } from '@shared/utils/blob-download.util';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { OdaCard, OdaChargeService, OdaCheck, OdaImport, OdaMode, OdaTable } from './oda-charge.service';
import { OdaGrid, addDistance, addWeight, emptyGrid, gridOf, removeDistance, removeWeight, slabLabel, tableOf, validRate } from './oda-table';

/** INHERIT: no rates of its own here, so what is set one level up applies. */
type Choice = OdaMode | 'INHERIT';

/**
 * ODA charges: a distance x weight table for the company, and for each business customer the company's rate, the same plus
 * or minus a percentage, their own table or none; each for all services or one. Excel does many customers at once.
 */
@Component({
  selector: 'app-oda-charges',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, RouterLink, UiButton, UiLoader, UiPagination, UiSelect],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">ODA Charges</h1>
          <p class="text-caption">Added to new parcel bookings to ODA pincodes, by the pincode's distance and the chargeable weight. Documents are not charged. GST is added on top.</p></div>
        <div class="page__actions">
          <app-button variant="stroked" icon="description" [disabled]="downloading()" (pressed)="download(true)">Download template</app-button>
          <app-button variant="stroked" icon="download" [loading]="downloading()" (pressed)="download()">Download current rates</app-button>
          <app-button variant="stroked" icon="upload" [loading]="uploading()" (pressed)="file.click()">Upload Excel</app-button>
          <input #file type="file" accept=".xlsx,.xls" hidden aria-label="ODA charges Excel file" (change)="choose(file.files?.[0]); file.value = ''" />
        </div>
      </header>

      @if (upload(); as u) {
        <section class="card pad" [class.card--bad]="u.result.errors.length" role="status">
          <h2 class="text-h3">{{ u.file.name }}</h2>
          @if (u.result.errors.length) {
            <p>Nothing was saved. Correct these and upload again:</p>
            <ul>@for (e of u.result.errors; track $index) { <li>{{ e }}</li> }</ul>
          } @else if (!u.result.companyCards && !u.result.customerCards) {
            <p>Nothing to save: the file says what is already set.</p>
          } @else {
            <p>Ready to save: {{ u.result.companyCards }} company rate(s) and {{ u.result.customerCards }} rate(s) of {{ u.result.customers }} customer(s). They replace what those have now; everything else stays.</p>
          }
          <div class="acts">
            <app-button variant="stroked" (pressed)="upload.set(null)">{{ canApply(u.result) ? 'Cancel' : 'Close' }}</app-button>
            @if (canApply(u.result)) { <app-button icon="save" [loading]="uploading()" (pressed)="applyUpload()">Save these rates</app-button> }
          </div>
        </section>
      }

      @if (loading()) {
        <app-loader [minHeight]="240" caption="Loading ODA charges…" />
      } @else if (loadError()) {
        <p class="empty">{{ loadError() }} <button class="lnk" (click)="load()">Try again</button></p>
      } @else {
        <div class="pick">
          <app-select [control]="customerCtl" label="Rates for" [options]="customerOpts()" [allowEmpty]="true" emptyLabel="Company (all customers)" placeholder="Company (all customers)" />
          <app-select [control]="serviceCtl" label="Service" [options]="serviceOpts()" [allowEmpty]="true" emptyLabel="All services" placeholder="All services" />
        </div>

        <section class="card pad">
          @if (choices().length > 1) {
            <div class="choices" role="radiogroup" aria-label="How ODA is charged">
              @for (c of choices(); track c.value) {
                <label class="choice" [class.choice--on]="choice() === c.value">
                  <input type="radio" name="oda-choice" [value]="c.value" [checked]="choice() === c.value" (change)="pickChoice(c.value)" />
                  <span>{{ c.label }}</span>
                </label>
              }
            </div>
          }
          @if (choice() === 'INHERIT' || choice() === 'COMPANY' || choice() === 'NONE') { <p class="hint">{{ choiceHint() }}</p> }

          @if (choice() === 'PERCENT') {
            <label class="f"><span>Percent on the company's rate</span>
              <input class="i i--short" inputmode="decimal" placeholder="-20" [value]="percent()" (input)="percent.set($any($event.target).value); dirty.set(true)" /></label>
            <p class="hint">-20 is 20% less than the company's rate, 10 is 10% more.</p>
          }

          @if (choice() === 'TABLE') {
            <p class="hint">Type <b>300</b> for ₹300 per shipment, <b>7/kg</b> for each kg, <b>7/kg min 500</b> for a minimum, <b>0</b> for no charge.
              @if (companyTable(); as t) { <button class="lnk" (click)="copyCompany(t)">Copy from company</button> }</p>
            <div class="scroll">
              <table class="slabs" aria-label="ODA rates">
                <thead><tr><th>Distance / weight</th>
                  @for (w of grid().cells[0]; track $index; let i = $index) {
                    <th>
                      @if (i < grid().weights.length) {
                        <span class="end">Up to <input inputmode="numeric" [value]="grid().weights[i]" (input)="setEnd('weights', i, $event)" [attr.aria-label]="'Weight slab ' + (i + 1) + ' up to kg'" /> kg
                          @if (grid().weights.length > 1) { <button class="x" (click)="removeW(i)" [attr.aria-label]="'Remove ' + label(grid().weights, i, 'kg')">×</button> }</span>
                      } @else { {{ label(grid().weights, i, 'kg') }} }
                    </th>
                  }
                  <th><button class="lnk" (click)="addW()">+ Weight</button></th></tr></thead>
                <tbody>
                  @for (row of grid().cells; track $index; let d = $index) {
                    <tr><th scope="row">
                      @if (d < grid().distances.length) {
                        <span class="end">Up to <input inputmode="numeric" [value]="grid().distances[d]" (input)="setEnd('distances', d, $event)" [attr.aria-label]="'Distance slab ' + (d + 1) + ' up to km'" /> km
                          @if (grid().distances.length > 1) { <button class="x" (click)="removeD(d)" [attr.aria-label]="'Remove ' + label(grid().distances, d, 'km')">×</button> }</span>
                      } @else { {{ label(grid().distances, d, 'km') }} }
                    </th>
                      @for (cell of row; track $index; let w = $index) {
                        <td><input type="text" [value]="cell" [class.bad]="cell.trim() && !valid(cell)" (input)="setCell(d, w, $event)"
                                   [attr.aria-label]="label(grid().distances, d, 'km') + ', ' + label(grid().weights, w, 'kg')" /></td>
                      }
                      <td></td></tr>
                  }
                </tbody>
              </table>
            </div>
            <button class="lnk" (click)="addD()">+ Distance</button>
          }

          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <div class="acts">
            @if (dirty()) { <span class="hint">Not saved yet</span> <app-button variant="stroked" (pressed)="show()">Undo</app-button> }
            <app-button icon="save" [loading]="saving()" [disabled]="!dirty()" (pressed)="save()">Save</app-button>
          </div>
        </section>

        <section class="card pad">
          <h2 class="text-h3">Check a booking</h2>
          <p class="hint">With the saved rates of {{ ownerName() }}, {{ serviceName() }}.</p>
          <div class="check">
            <label class="f"><span>Pincode</span><input class="i" inputmode="numeric" maxlength="6" [value]="pin()" (input)="pin.set($any($event.target).value)" (keydown.enter)="check()" /></label>
            <label class="f"><span>Weight (kg)</span><input class="i" inputmode="decimal" [value]="kg()" (input)="kg.set($any($event.target).value)" (keydown.enter)="check()" /></label>
            <app-button variant="stroked" [loading]="checking()" [disabled]="!canCheck()" (pressed)="check()">Check</app-button>
          </div>
          @if (result(); as r) {
            <p class="res" role="status">
              @if (!r.configured) { No ODA rates are set here, so only an ODA charge on the customer's rate card would apply. }
              @else if (!r.oda) { This pincode is not ODA for {{ serviceName() }}, so there is no ODA charge. }
              @else { <b>₹{{ r.amount | number: '1.2-2' }}</b> before GST. {{ r.note }} }
            </p>
          }
          <p class="hint">ODA pincodes without a distance get no ODA charge. <a routerLink="/zone-tariff/pincode-sheet" [queryParams]="{ missingDistance: 1 }">See and fill them</a>.</p>
        </section>

        <section class="card">
          <div class="pad row"><h2 class="text-h3">Customers with their own ODA rates ({{ ownRates().length }})</h2>
            @if (customerId() && hasOwn()) { <app-button variant="stroked" icon="content_copy" (pressed)="copying.set(!copying())">Copy to other customers</app-button> }</div>
          @if (copying() && customerId() && hasOwn()) {
            <div class="pad copy">
              <app-select [control]="copyCtl" [multiple]="true" [label]="'Copy ' + ownerName() + '’s saved ODA rates to'" [options]="otherCustomers()" placeholder="Choose customers" />
              <app-button icon="content_copy" [loading]="saving()" (pressed)="copy()">Copy</app-button>
            </div>
          }
          @if (ownRates().length) {
            <table class="t">
              <thead><tr><th>Customer</th><th>Service</th><th>ODA</th><th></th></tr></thead>
              <tbody>
                @for (c of pager.rows(); track (c.customerId ?? '') + (c.serviceTypeId ?? '')) {
                  <tr><td><strong>{{ c.customerName }}</strong> <span class="mut">{{ c.customerCode }}</span></td><td>{{ c.serviceTypeName ?? 'All services' }}</td><td>{{ describe(c) }}</td>
                    <td class="a"><button class="lnk" (click)="open(c)">Open</button></td></tr>
                }
              </tbody>
            </table>
            @if (pager.paged()) { <app-pagination [page]="pager.page()" (pageChange)="pager.go($event)" /> }
          } @else { <p class="empty">Every customer pays the company's ODA rates.</p> }
        </section>
      }
    </div>
  `,
  styles: [`
    .pick { display:grid; grid-template-columns:minmax(0,420px) minmax(0,260px); gap:16px; margin:0 0 16px; }
    .card { background:var(--surface); border:1px solid var(--surface-border); border-radius:14px; margin:0 0 16px; overflow:auto; font:400 16px var(--font-sans); }
    .card--bad { border-color:var(--danger); }
    .pad { padding:16px 18px; } .pad h2 { margin:0 0 6px; }
    .row { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; } .row h2 { margin:0; }
    .choices { display:flex; flex-wrap:wrap; gap:10px; margin:0 0 12px; }
    .choice { display:inline-flex; align-items:center; gap:8px; padding:9px 14px; border:1px solid var(--surface-border); border-radius:10px; cursor:pointer; font:500 15px var(--font-sans); }
    .choice--on { border-color:var(--brand-600); background:var(--brand-50); }
    .choice input { accent-color:var(--brand-600); }
    .hint { margin:0 0 12px; color:var(--content-muted); font:400 14px var(--font-sans); } .hint b { color:var(--content-fg); }
    .acts .hint { margin:0; }
    .f span { display:block; font:500 14px var(--font-sans); color:var(--content-muted); margin:0 0 4px; }
    .i { width:100%; box-sizing:border-box; border:1px solid var(--surface-border); border-radius:8px; padding:9px 10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content-fg); }
    .i--short { max-width:160px; }
    .scroll { overflow:auto; margin:0 0 8px; }
    .slabs { border-collapse:collapse; }
    .slabs th { text-align:left; padding:8px; background:var(--surface-muted); font:600 14px var(--font-sans); white-space:nowrap; border:1px solid var(--surface-border); }
    .slabs td { padding:4px; border:1px solid var(--surface-border); }
    .slabs td input { width:140px; box-sizing:border-box; padding:8px; border:1px solid transparent; border-radius:6px; background:var(--surface); color:var(--content-fg); font:400 15px var(--font-sans); }
    .slabs td input:focus, .end input:focus { outline:0; border-color:var(--brand-500); box-shadow:0 0 0 3px var(--brand-100); }
    .slabs td input.bad { border-color:var(--danger); }
    .end { display:inline-flex; align-items:center; gap:5px; }
    .end input { width:62px; padding:5px 6px; border:1px solid var(--surface-border); border-radius:6px; font:400 15px var(--font-sans); background:var(--surface); color:var(--content-fg); }
    .x { border:0; background:none; color:var(--content-muted); font-size:18px; line-height:1; cursor:pointer; padding:2px 4px; }
    .lnk { border:0; background:none; color:var(--brand-600); font:600 15px var(--font-sans); cursor:pointer; padding:2px 6px; }
    .acts { display:flex; justify-content:flex-end; align-items:center; gap:10px; margin-top:12px; }
    .err { color:var(--danger); font:500 15px var(--font-sans); margin:10px 0 0; }
    .check { display:grid; grid-template-columns:minmax(0,180px) minmax(0,160px) auto; gap:12px; align-items:end; justify-content:start; margin:0 0 12px; }
    .copy { display:grid; grid-template-columns:minmax(0,460px) auto; gap:12px; align-items:end; justify-content:start; padding-top:0; }
    .res { font:400 16px var(--font-sans); margin:0 0 10px; }
    .t { width:100%; border-collapse:collapse; }
    .t th { text-align:left; padding:10px 14px; color:var(--content-muted); font:600 13px var(--font-sans); text-transform:uppercase; background:var(--surface-muted); }
    .t td { padding:11px 14px; border-top:1px solid var(--surface-border); } .a { text-align:right; }
    .mut { color:var(--content-muted); } .empty { padding:16px 18px; margin:0; color:var(--content-muted); }
    @media (max-width: 760px) { .pick, .check, .copy { grid-template-columns:1fr; } }
  `]
})
export class OdaCharges implements OnInit {
  private readonly service = inject(OdaChargeService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(DialogService);

  protected readonly valid = validRate;
  protected readonly label = slabLabel;
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly downloading = signal(false);
  protected readonly uploading = signal(false);
  protected readonly cards = signal<OdaCard[]>([]);
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly serviceOpts = signal<SelectOption[]>([]);
  protected readonly customerCtl = new FormControl<string | null>(null);
  protected readonly serviceCtl = new FormControl<string | null>(null);
  protected readonly copyCtl = new FormControl<string[]>([], { nonNullable: true });
  protected readonly customerId = signal<string | null>(null);
  protected readonly serviceId = signal<string | null>(null);

  protected readonly choice = signal<Choice>('TABLE');
  protected readonly percent = signal('');
  protected readonly grid = signal<OdaGrid>(emptyGrid());
  protected readonly dirty = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly copying = signal(false);
  protected readonly upload = signal<{ file: File; result: OdaImport } | null>(null);

  protected readonly pin = signal('');
  protected readonly kg = signal('');
  protected readonly checking = signal(false);
  protected readonly result = signal<OdaCheck | null>(null);
  protected readonly canCheck = computed(() => /^[1-9]\d{5}$/.test(this.pin().trim()) && Number(this.kg()) > 0);

  protected readonly ownRates = computed(() => this.cards().filter((c) => c.customerId));
  protected readonly pager = clientPager(() => this.ownRates());
  protected readonly hasOwn = computed(() => this.cards().some((c) => c.customerId === this.customerId()));
  protected readonly otherCustomers = computed(() => this.customerOpts().filter((o) => o.value !== this.customerId()));
  protected readonly ownerName = computed(() => this.customerOpts().find((o) => o.value === this.customerId())?.label ?? 'the company');
  protected readonly serviceName = computed(() => this.serviceOpts().find((o) => o.value === this.serviceId())?.label ?? 'all services');
  /** The company's table that applies to this service; offered to a customer, and to a company service without its own. */
  protected readonly companyTable = computed<OdaTable | null>(() => {
    const own = (service: string | null) => this.cards().find((c) => !c.customerId && c.serviceTypeId === service)?.table ?? null;
    if (this.customerId()) return own(this.serviceId()) ?? own(null);
    return this.serviceId() ? own(null) : null;
  });
  protected readonly choices = computed<{ value: Choice; label: string }[]>(() => {
    const table = { value: 'TABLE' as Choice, label: 'Own table' };
    if (!this.customerId()) return this.serviceId() ? [{ value: 'INHERIT', label: 'Same as All services' }, table] : [table];
    const rest: { value: Choice; label: string }[] = [{ value: 'PERCENT', label: 'Company rate + or − %' }, table, { value: 'NONE', label: 'No ODA' }];
    return this.serviceId() ? [{ value: 'INHERIT', label: "Same as this customer's All services" }, { value: 'COMPANY', label: 'Same as company' }, ...rest]
      : [{ value: 'INHERIT', label: 'Same as company' }, ...rest];
  });
  protected readonly choiceHint = computed(() => this.choice() === 'NONE' ? 'This customer is never charged ODA here.'
    : this.choice() === 'COMPANY' || (this.customerId() && !this.serviceId()) ? "The company's ODA rates apply." : 'What is set for All services applies.');

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'ODA Charges' }]);
    this.customers.businessCustomers().subscribe((p) =>
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))));
    this.masters.options('service-types').subscribe((o) => this.serviceOpts.set(o.map((x) => ({ value: String(x.value), label: x.label }))));
    this.customerCtl.valueChanges.subscribe(() => this.scopeChanged());
    this.serviceCtl.valueChanges.subscribe(() => this.scopeChanged());
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.service.list().subscribe({
      next: (c) => { this.cards.set(c ?? []); this.loading.set(false); this.show(); },
      error: (e: HttpErrorResponse) => { this.loadError.set(e.error?.message ?? 'Could not load the ODA charges.'); this.loading.set(false); }
    });
  }

  /** A changed table is not thrown away without asking. */
  private scopeChanged(): void {
    const customer = this.customerCtl.value || null, service = this.serviceCtl.value || null;
    if (customer === this.customerId() && service === this.serviceId()) return;
    if (!this.dirty()) { this.moveTo(customer, service); return; }
    this.dialog.confirm({ title: 'Leave without saving?', message: 'The ODA rates you changed here are not saved.', confirmLabel: 'Leave' }).subscribe((yes) => {
      if (yes) this.moveTo(customer, service);
      else { this.customerCtl.setValue(this.customerId(), { emitEvent: false }); this.serviceCtl.setValue(this.serviceId(), { emitEvent: false }); }
    });
  }
  private moveTo(customer: string | null, service: string | null): void {
    this.customerId.set(customer);
    this.serviceId.set(service);
    this.result.set(null);
    this.copying.set(false);
    this.copyCtl.setValue([]);
    this.show();
  }
  protected open(c: OdaCard): void {
    this.customerCtl.setValue(c.customerId, { emitEvent: false });
    this.serviceCtl.setValue(c.serviceTypeId, { emitEvent: false });
    this.scopeChanged();
    globalThis.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  private card(): OdaCard | undefined {
    return this.cards().find((c) => c.customerId === this.customerId() && c.serviceTypeId === this.serviceId());
  }
  /** The saved rates of this customer and service. */
  protected show(): void {
    const c = this.card();
    this.choice.set(c?.mode ?? this.choices()[0].value);
    this.percent.set(c?.percent == null ? '' : String(c.percent));
    this.grid.set(c?.table ? gridOf(c.table) : emptyGrid());
    this.dirty.set(false);
    this.error.set(null);
  }

  protected pickChoice(c: Choice): void { this.choice.set(c); this.touched(); }
  private touched(): void { this.dirty.set(true); this.error.set(null); }
  private change(f: (g: OdaGrid) => OdaGrid): void { this.grid.update(f); this.touched(); }
  protected addD(): void { this.change(addDistance); }
  protected addW(): void { this.change(addWeight); }
  protected removeD(i: number): void { this.change((g) => removeDistance(g, i)); }
  protected removeW(i: number): void { this.change((g) => removeWeight(g, i)); }
  protected copyCompany(t: OdaTable): void { this.change(() => gridOf(t)); }
  protected setEnd(key: 'distances' | 'weights', i: number, e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this.change((g) => ({ ...g, [key]: g[key].map((x, k) => (k === i ? v : x)) }));
  }
  protected setCell(d: number, w: number, e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this.change((g) => ({ ...g, cells: g.cells.map((r, k) => (k === d ? r.map((c, j) => (j === w ? v : c)) : r)) }));
  }

  protected save(): void {
    const choice = this.choice();
    const scope = { customerId: this.customerId(), serviceTypeId: this.serviceId() };
    let table: OdaTable | null = null;
    let percent: number | null = null;
    if (choice === 'TABLE') {
      const t = tableOf(this.grid());
      if (typeof t === 'string') { this.error.set(t); return; }
      table = t;
    } else if (choice === 'PERCENT') {
      const text = this.percent().replace(/[%+\s]/g, '').replace('−', '-');
      percent = Number(text);
      if (!text || !Number.isFinite(percent) || percent === 0) { this.error.set('Enter the percentage, such as -20 or 10.'); return; }
    }
    this.saving.set(true);
    const call = choice === 'INHERIT' ? this.service.remove(scope.customerId, scope.serviceTypeId) : this.service.save({ ...scope, mode: choice, percent, table });
    (call as import('rxjs').Observable<unknown>).subscribe({
      next: () => { this.saving.set(false); this.dirty.set(false); this.result.set(null); this.notify.success('ODA charges saved.'); this.load(); },
      error: (e: HttpErrorResponse) => { this.saving.set(false); this.error.set(e.error?.message ?? 'Could not save.'); }
    });
  }

  protected copy(): void {
    const to = this.copyCtl.value ?? [];
    if (!to.length) { this.notify.error('Choose the customers to copy to.'); return; }
    this.dialog.confirm({ title: `Copy to ${to.length} customer(s)?`, message: 'Any ODA rates they have now are replaced.', confirmLabel: 'Copy' }).subscribe((yes) => {
      if (!yes) return;
      this.saving.set(true);
      this.service.copy(this.customerId()!, to).subscribe({
        next: (n) => { this.saving.set(false); this.copying.set(false); this.copyCtl.setValue([]); this.notify.success(`Copied to ${n} customer(s).`); this.load(); },
        error: (e: HttpErrorResponse) => { this.saving.set(false); this.notify.error(e.error?.message ?? 'Could not copy.'); }
      });
    });
  }

  protected check(): void {
    if (!this.canCheck() || this.checking()) return;
    this.checking.set(true);
    this.result.set(null);
    this.service.check({ customerId: this.customerId(), serviceTypeId: this.serviceId(), pincode: this.pin().trim(), weightKg: Number(this.kg()) }).subscribe({
      next: (r) => { this.result.set(r); this.checking.set(false); },
      error: (e: HttpErrorResponse) => { this.checking.set(false); this.notify.error(e.error?.message ?? 'Could not check.'); }
    });
  }

  protected download(template = false): void {
    this.downloading.set(true);
    this.service.excel(template).subscribe({
      next: (b) => { saveBlob(b, template ? 'oda-charges-template.xlsx' : 'oda-charges.xlsx'); this.downloading.set(false); },
      error: async (e) => { this.downloading.set(false); this.notify.error(await blobErrorMessage(e, 'Could not download the Excel.')); }
    });
  }

  protected choose(file: File | undefined): void { if (file) this.send(file, false); }
  protected canApply(r: OdaImport): boolean { return !r.errors.length && r.companyCards + r.customerCards > 0; }
  protected applyUpload(): void { const u = this.upload(); if (u) this.send(u.file, true); }
  private send(file: File, apply: boolean): void {
    this.uploading.set(true);
    this.service.upload(file, apply).subscribe({
      next: (result) => {
        this.uploading.set(false);
        if (result.saved) { this.upload.set(null); this.notify.success('ODA charges saved from the Excel.'); this.load(); }
        else this.upload.set({ file, result });
      },
      error: (e: HttpErrorResponse) => { this.uploading.set(false); this.notify.error(e.error?.message ?? 'Could not read the Excel.'); }
    });
  }

  protected describe(c: OdaCard): string {
    switch (c.mode) {
      case 'PERCENT': return `Company rate ${c.percent! > 0 ? '+' : '−'} ${Math.abs(c.percent!)}%`;
      case 'COMPANY': return 'Same as company';
      case 'NONE': return 'No ODA';
      default: return `Own table (${c.table?.distances.length ?? 0} distance × ${c.table?.weights.length ?? 0} weight slabs)`;
    }
  }
}
