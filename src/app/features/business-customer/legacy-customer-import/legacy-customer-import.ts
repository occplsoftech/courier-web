import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import {
  CustomerImportAction, CustomerImportChoices, CustomerImportReport, LegacyCustomerImportService
} from './legacy-customer-import.service';

type Filter = 'ALL' | 'WARN' | CustomerImportAction;

/**
 * Import old business customers: upload the old software's customer master and / or its Fuel Master charges, see every
 * row checked — new, already here (empty fields filled), skipped, warnings — and every charges row, pick a service type for
 * old modes and a customer for charge names that do not match, then import. The Fuel Master alone sets the charges of the
 * business customers already here. Running it again adds nothing twice.
 */
@Component({
  selector: 'app-legacy-customer-import',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiCard],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Import Old Customers</h1>
          <p class="text-caption">Bring business customers from the old software, with their fuel, FOV, CFT, COD and charges. Import them before old shipments, which link to customers by name. For customers already here, the Fuel Master alone sets their charges.</p></div>
      </header>

      <app-card title="1 · Files" subtitle="The old software's customer master, its Fuel Master charges, or both (.xlsx).">
        <div class="files">
          <div class="file">
            <input #c type="file" accept=".xlsx" hidden (change)="chooseCustomers(c.files); c.value = ''" />
            <app-button icon="upload" [disabled]="busy()" (pressed)="c.click()">{{ customersFile() ? 'Another customer master' : 'Customer master' }}</app-button>
            @if (customersFile(); as fl) { <span class="fname">{{ fl.name }}</span> }
          </div>
          <div class="file">
            <input #g type="file" accept=".xlsx" hidden (change)="chooseCharges(g.files); g.value = ''" />
            <app-button variant="stroked" icon="upload" [disabled]="busy()" (pressed)="g.click()">{{ chargesFile() ? 'Another Fuel Master' : customersFile() ? 'Fuel Master (optional)' : 'Fuel Master only (charges)' }}</app-button>
            @if (chargesFile(); as fl) { <span class="fname">{{ fl.name }}</span> }
          </div>
        </div>
        <ul class="rules">
          <li>Business customers, credit, billed monthly. The old <b>code</b> (OCCPL0190) and <b>name</b> are kept.</li>
          <li>Already here (same code, else GST and name, else name): only empty fields are filled; nothing is overwritten.</li>
          <li>GST optional (PAN from the GST). Placeholder or missing phones are left out; a phone already used goes to the alternate mobile. Login IDs in the e-mail column are not kept. <b>Passwords are never read</b>; no portal logins are made.</li>
          <li>"Wallet Customer" rows are branch cash accounts: skipped (they come with the branch import).</li>
          <li>Fuel Master: for each customer and mode, the row valid today → fuel %, FOV, CFT, COD slabs and charges in the Charges Master (Customer tab).</li>
          <li><b>Fuel Master only</b>: each row goes to the business customer already here with that name (or code); pick one for names that do not match. Their earlier charges for that mode are replaced.</li>
        </ul>
      </app-card>

      @if (preview(); as p) {
        @if (p.unmatchedModes.length || p.unmatchedChargeCustomers.length) {
          <app-card title="2 · Match" subtitle="Old modes with no service type here, and charge rows whose customer name did not match. Choose, or leave them out.">
            @if (p.unmatchedModes.length) {
              <div class="scroll"><table class="small">
                <thead><tr><th>Old mode</th><th class="num">Rows</th><th>Service type here</th></tr></thead>
                <tbody>
                  @for (m of p.unmatchedModes; track m.name) {
                    <tr><td>{{ m.name }}</td><td class="num">{{ m.rows }}</td>
                      <td><select [attr.aria-label]="'Service type for ' + m.name" [value]="choices().modes[m.name] ?? ''" (change)="pickMode(m.name, $any($event.target).value)">
                        <option value="">— leave out —</option>
                        @for (o of p.serviceTypes; track o.id) { <option [value]="o.id" [selected]="choices().modes[m.name] === o.id">{{ o.name }} ({{ o.code }})</option> }
                      </select></td></tr>
                  }
                </tbody>
              </table></div>
            }
            @if (p.unmatchedChargeCustomers.length) {
              <div class="scroll gap"><table class="small">
                <thead><tr><th>Name on the Fuel Master</th><th class="num">Rows</th><th>Customer</th></tr></thead>
                <tbody>
                  @for (m of p.unmatchedChargeCustomers; track m.name) {
                    <tr><td>{{ m.name }}</td><td class="num">{{ m.rows }}</td>
                      <td><select [attr.aria-label]="'Customer for ' + m.name" [value]="choices().customers[m.name] ?? ''" (change)="pickCustomer(m.name, $any($event.target).value)">
                        <option value="">— leave out —</option>
                        @for (o of customerOptions(); track o.code) { <option [value]="o.code" [selected]="choices().customers[m.name] === o.code">{{ o.name }} ({{ o.code }})</option> }
                      </select></td></tr>
                  }
                </tbody>
              </table></div>
            }
          </app-card>
        }

        @if (customersFile()) {
        <app-card title="3 · Check customers" [subtitle]="p.customers + ' row(s) in the customer master'">
          <div class="stats">
            <button type="button" class="stat" [class.on]="filter() === 'CREATE'" (click)="setFilter('CREATE')"><b>{{ p.create }}</b> new</button>
            <button type="button" class="stat" [class.on]="filter() === 'UPDATE'" (click)="setFilter('UPDATE')"><b>{{ p.update }}</b> already here, filled</button>
            <button type="button" class="stat" [class.on]="filter() === 'UNCHANGED'" (click)="setFilter('UNCHANGED')"><b>{{ p.unchanged }}</b> unchanged</button>
            <button type="button" class="stat" [class.on]="filter() === 'SKIPPED'" (click)="setFilter('SKIPPED')"><b>{{ p.skipped }}</b> skipped</button>
            <button type="button" class="stat stat--warn" [class.on]="filter() === 'WARN'" (click)="setFilter('WARN')"><b>{{ p.warnings }}</b> warnings</button>
            <button type="button" class="stat stat--err" [class.on]="filter() === 'ERROR'" (click)="setFilter('ERROR')"><b>{{ p.errors }}</b> errors</button>
            <button type="button" class="stat" [class.on]="filter() === 'ALL'" (click)="setFilter('ALL')">All</button>
          </div>
          <div class="scroll">
            <table>
              <thead><tr><th>Row</th><th>Code</th><th>Customer</th><th>Result</th><th>Warnings</th></tr></thead>
              <tbody>
                @for (r of shown(); track r.row) {
                  <tr [class.err]="r.action === 'ERROR'">
                    <td>{{ r.row }}</td><td class="awb">{{ r.code || '—' }}</td><td class="wrap">{{ r.name }}</td>
                    <td class="wrap" [class.msg]="r.action === 'ERROR'">{{ result(r.action) }}@if (r.message) { · {{ r.message }} }</td>
                    <td class="wrap warns">@for (w of r.warnings; track $index) { <div>{{ w }}</div> }</td>
                  </tr>
                } @empty { <tr><td colspan="5" class="empty">No rows here.</td></tr> }
              </tbody>
            </table>
          </div>
        </app-card>
        }

        @if (p.chargeRows) {
          <app-card title="4 · Check charges" [subtitle]="p.chargeRows + ' Fuel Master row(s): ' + p.chargesApplied + ' to set, ' + p.chargesSkipped + ' left out'">
            <div class="scroll">
              <table>
                <thead><tr><th>Row</th><th>Customer</th><th>Mode</th><th>Result</th></tr></thead>
                <tbody>
                  @for (r of p.chargeLines; track r.row) {
                    <tr [class.dim]="r.action !== 'CREATE'">
                      <td>{{ r.row }}</td><td class="wrap">{{ r.customer }}</td><td>{{ r.mode }}</td>
                      <td class="wrap">{{ r.action === 'CREATE' ? 'Set' : r.action === 'UNCHANGED' ? 'Nothing to set' : 'Left out' }}@if (r.message) { · {{ r.message }} }</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </app-card>
        }

        <div class="actions">
          <app-button icon="done_all" [loading]="busy()" [disabled]="p.create + p.update + p.chargesApplied === 0" (pressed)="apply()">
            @if (customersFile()) { Import {{ p.create }} new, fill {{ p.update }}@if (p.chargeRows) {, set charges for {{ p.chargesApplied }}} }
            @else { Set charges for {{ p.chargesApplied }} customer/mode row(s) }</app-button>
        </div>
      }

      @if (done(); as d) {
        <app-card title="Imported">
          <p class="okmsg">{{ d.create }} customer(s) added · {{ d.update }} filled · {{ d.skipped }} skipped · charges set for {{ d.chargesApplied }} customer/mode row(s).</p>
          <p class="text-caption">Their charges are in Charges Master → Customer. Next: Import Old Shipments.</p>
          <div class="actions"><app-button variant="stroked" (pressed)="reset()">Import other files</app-button></div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .files { display:flex; gap:18px; flex-wrap:wrap; }
    .file { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
    .fname { font:500 16px var(--font-sans); color:var(--content-muted); }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    .gap { margin-top:14px; }
    table { width:100%; min-width:860px; border-collapse:collapse; font:400 15px var(--font-sans); }
    table.small { min-width:520px; }
    th, td { padding:9px 12px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; }
    tbody tr:last-child td { border-bottom:0; }
    .num { text-align:right; }
    td.wrap { overflow-wrap:anywhere; }
    td.awb { font-weight:600; white-space:nowrap; }
    td.warns { color:#8a5300; font-size:14px; }
    tr.err td { background:var(--danger-bg, #fdecee); }
    tr.dim td { color:var(--content-muted); }
    td.msg { color:var(--danger, #b3123a); }
    td.empty { text-align:center; color:var(--content-muted); }
    select { min-width:240px; padding:8px 10px; border:1px solid var(--surface-border); border-radius:8px; font:400 15px var(--font-sans); background:var(--surface, #fff); color:inherit; }
    .stats { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .stat { border:1px solid var(--surface-border); background:var(--surface, #fff); border-radius:999px; padding:6px 14px; font:400 15px var(--font-sans); cursor:pointer; color:inherit; }
    .stat.on { border-color:var(--primary, #1b5fd1); box-shadow:inset 0 0 0 1px var(--primary, #1b5fd1); }
    .stat--err b { color:var(--danger, #b3123a); }
    .stat--warn b { color:#8a5300; }
    .okmsg { margin:0 0 8px; font:500 17px var(--font-sans); }
    .actions { display:flex; gap:12px; margin:16px 0; flex-wrap:wrap; }
  `]
})
export class LegacyCustomerImport implements OnInit {
  private readonly service = inject(LegacyCustomerImportService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  static readonly SHOWN = 400;

  protected readonly customersFile = signal<File | null>(null);
  protected readonly chargesFile = signal<File | null>(null);
  protected readonly preview = signal<CustomerImportReport | null>(null);
  protected readonly done = signal<CustomerImportReport | null>(null);
  protected readonly busy = signal(false);
  protected readonly filter = signal<Filter>('ALL');
  protected readonly choices = signal<CustomerImportChoices>({ customers: {}, modes: {} });

  protected readonly filtered = computed(() => {
    const p = this.preview();
    const f = this.filter();
    if (!p) return [];
    if (f === 'ALL') return p.customerLines;
    if (f === 'WARN') return p.customerLines.filter((l) => l.warnings.length);
    return p.customerLines.filter((l) => l.action === f);
  });
  protected readonly shown = computed(() => this.filtered().slice(0, LegacyCustomerImport.SHOWN));
  /** The customers that will be here — the sheet's (new or already here) and the business customers already here — for
   *  matching an unmatched Fuel Master name. */
  protected readonly customerOptions = computed(() => {
    const p = this.preview();
    const byCode = new Map<string, { code: string; name: string }>();
    for (const l of p?.customerLines ?? []) {
      if (l.code && (l.action === 'CREATE' || l.action === 'UPDATE' || l.action === 'UNCHANGED')) byCode.set(l.code, { code: l.code, name: l.name ?? l.code });
    }
    for (const o of p?.businessCustomers ?? []) if (o.code && !byCode.has(o.code)) byCode.set(o.code, { code: o.code, name: o.name ?? o.code });
    return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name));
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Import Old Customers' }]);
  }

  protected chooseCustomers(files: FileList | null): void {
    const f = this.xlsx(files);
    if (!f) return;
    this.customersFile.set(f);
    this.choices.set({ customers: {}, modes: {} });
    this.done.set(null);
    this.check();
  }

  protected chooseCharges(files: FileList | null): void {
    const f = this.xlsx(files);
    if (!f) return;
    this.chargesFile.set(f);
    this.done.set(null);
    this.check();
  }

  private xlsx(files: FileList | null): File | null {
    const f = files?.[0];
    if (!f) return null;
    if (!f.name.toLowerCase().endsWith('.xlsx')) { this.notify.error('Choose an Excel (.xlsx) file.'); return null; }
    return f;
  }

  protected pickMode(mode: string, id: string): void {
    this.choices.update((c) => ({ ...c, modes: { ...c.modes, [mode]: id } }));
    this.check();
  }

  protected pickCustomer(name: string, code: string): void {
    this.choices.update((c) => ({ ...c, customers: { ...c.customers, [name]: code } }));
    this.check();
  }

  protected setFilter(f: Filter): void { this.filter.set(this.filter() === f ? 'ALL' : f); }

  protected result(a: CustomerImportAction): string {
    return { CREATE: 'New', UPDATE: 'Fill', UNCHANGED: 'Unchanged', SKIPPED: 'Skipped', ERROR: 'Error' }[a];
  }

  /** Only what was actually chosen (an emptied choice = leave out). */
  private chosen(): CustomerImportChoices {
    const keep = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).filter(([, v]) => !!v));
    return { customers: keep(this.choices().customers), modes: keep(this.choices().modes) };
  }

  protected check(): void {
    const f = this.customersFile();
    if (!f && !this.chargesFile()) return;
    this.busy.set(true);
    this.service.preview(f, this.chargesFile(), this.chosen()).subscribe({
      next: (p) => { this.preview.set(p); this.busy.set(false); },
      error: (e: HttpErrorResponse) => { this.preview.set(null); this.busy.set(false); this.notify.error(e.error?.message ?? 'The files could not be checked.'); }
    });
  }

  protected apply(): void {
    const f = this.customersFile();
    if (!f && !this.chargesFile()) return;
    this.busy.set(true);
    this.service.apply(f, this.chargesFile(), this.chosen()).subscribe({
      next: (r) => {
        this.done.set(r);
        this.preview.set(null);
        this.busy.set(false);
        this.notify.success(`${r.create} customer(s) added, ${r.update} filled, charges for ${r.chargesApplied}.`);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'The import failed. Nothing was saved.'); }
    });
  }

  protected reset(): void {
    this.customersFile.set(null); this.chargesFile.set(null); this.preview.set(null); this.done.set(null);
    this.choices.set({ customers: {}, modes: {} }); this.filter.set('ALL');
  }
}
