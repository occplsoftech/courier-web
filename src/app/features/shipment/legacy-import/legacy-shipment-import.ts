import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { LegacyAction, LegacyImportReport, LegacyImportService } from './legacy-import.service';

type Filter = 'ALL' | LegacyAction;

/**
 * Import old shipments: upload the old software's shipment export, see every row checked (what is added, what moves on,
 * what has an error), choose our branch for old branch names that do not match, then import. Imported shipments are
 * live here (scan, DRS, delivery); no money moves. Uploading the same sheet again adds nothing twice.
 */
@Component({
  selector: 'app-legacy-shipment-import',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiCard],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Import Old Shipments</h1>
          <p class="text-caption">Bring shipments from the old software in with their current status, and keep working on them here.</p></div>
        <div class="page__actions"><app-button icon="download" variant="stroked" (pressed)="downloadTemplate()">Download template</app-button></div>
      </header>

      <app-card title="1 · File" subtitle="The old software's shipment export, or the template filled in (.xlsx, sheet with Order ID, Customer Name, Status, Branch …). Up to 5000 rows.">
        <div class="file">
          <input #f type="file" accept=".xlsx" hidden (change)="choose(f.files); f.value = ''" />
          <app-button icon="upload" [disabled]="busy()" (pressed)="f.click()">{{ file() ? 'Choose another file' : 'Choose file' }}</app-button>
          @if (file(); as fl) { <span class="fname">{{ fl.name }}</span> }
        </div>
        <ul class="rules">
          <li>Status: pending for inscan → <b>Booked</b>, pending for outscan → <b>In-scanned</b> (ready for DRS), delivery → <b>Out for delivery</b>, delivered → <b>Delivered</b>.</li>
          <li>The old <b>Order ID</b> becomes the Shipment No. Weight is read in grams. Credit → To Be Billed; cash / UPI → Paid.</li>
          <li>No wallet, payment, commission or invoice for these shipments; the old rate is kept for reference.</li>
          <li>Upload again later: shipments already imported move on to their new status; nothing is added twice.</li>
        </ul>
      </app-card>

      @if (preview(); as p) {
        @if (p.branches.length) {
          <app-card title="2 · Branches" subtitle="Old branch names and the branch they go to here. Choose a branch for every name that did not match.">
            <div class="scroll">
              <table class="branches">
                <thead><tr><th>Old branch</th><th class="num">Shipments</th><th>Our branch</th></tr></thead>
                <tbody>
                  @for (b of p.branches; track b.oldName) {
                    <tr [class.err]="!branchFor(b.oldName)">
                      <td>{{ b.oldName }}</td><td class="num">{{ b.rows }}</td>
                      <td>
                        <select [attr.aria-label]="'Our branch for ' + b.oldName" [value]="branchFor(b.oldName)"
                                (change)="pickBranch(b.oldName, $any($event.target).value)">
                          <option value="">— choose —</option>
                          @for (o of p.ourBranches; track o.id) { <option [value]="o.id">{{ o.name }} ({{ o.code }})</option> }
                        </select>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </app-card>
        }

        <app-card title="3 · Check" [subtitle]="p.rows + ' row(s) in the sheet'">
          <div class="stats">
            <button type="button" class="stat" [class.on]="filter() === 'CREATE'" (click)="setFilter('CREATE')"><b>{{ p.create }}</b> new</button>
            <button type="button" class="stat" [class.on]="filter() === 'UPDATE'" (click)="setFilter('UPDATE')"><b>{{ p.update }}</b> status moves on</button>
            <button type="button" class="stat" [class.on]="filter() === 'UNCHANGED'" (click)="setFilter('UNCHANGED')"><b>{{ p.unchanged }}</b> unchanged</button>
            <button type="button" class="stat stat--err" [class.on]="filter() === 'ERROR'" (click)="setFilter('ERROR')"><b>{{ p.errors }}</b> with errors</button>
            <button type="button" class="stat" [class.on]="filter() === 'ALL'" (click)="setFilter('ALL')">All</button>
          </div>
          @if (statusLine(); as s) { <p class="text-caption">To import: {{ s }}</p> }
          @if (p.unmatchedCustomers.length) {
            <p class="note">{{ p.unmatchedCustomers.length }} customer name(s) are not business customers here; their shipments are imported with the name as
              the consignor only: {{ customerNames() }}</p>
          }
          <div class="scroll">
            <table>
              <thead><tr><th>Row</th><th>Order ID</th><th>Customer</th><th>Consignee</th><th>Destination</th><th>Old status</th><th>Branch</th><th>Result</th></tr></thead>
              <tbody>
                @for (r of shown(); track r.row) {
                  <tr [class.err]="r.action === 'ERROR'">
                    <td>{{ r.row }}</td><td class="awb">{{ r.orderId || '—' }}</td><td class="wrap">{{ r.customer }}</td><td class="wrap">{{ r.consignee }}</td>
                    <td>{{ r.destination }}</td><td>{{ r.oldStatus }}</td><td>{{ r.branch }}</td>
                    <td class="wrap" [class.msg]="r.action === 'ERROR'">{{ result(r.action) }}@if (r.message) { · {{ r.message }} }</td>
                  </tr>
                } @empty { <tr><td colspan="8" class="empty">No rows here.</td></tr> }
              </tbody>
            </table>
          </div>
          @if (hidden() > 0) { <p class="text-caption">Showing the first {{ shown().length }} of {{ filtered().length }}.</p> }
          @if (p.errors > 0) { <p class="warn">Rows with errors are skipped. Fix them in the sheet (or choose their branch above) and upload again — rows already imported are not added twice.</p> }
          <div class="actions">
            <app-button icon="done_all" [loading]="busy()" [disabled]="p.create + p.update === 0" (pressed)="apply()">Import {{ p.create + p.update }} shipment(s)</app-button>
          </div>
        </app-card>
      }

      @if (done(); as d) {
        <app-card title="Imported">
          <p class="okmsg">{{ d.create }} shipment(s) added · {{ d.update }} moved on · {{ d.unchanged }} unchanged · {{ d.errors }} skipped with errors.</p>
          <div class="actions"><app-button variant="stroked" (pressed)="reset()">Import another sheet</app-button></div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .file { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .fname { font:500 16px var(--font-sans); color:var(--content-muted); }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:900px; border-collapse:collapse; font:400 15px var(--font-sans); }
    table.branches { min-width:520px; }
    th, td { padding:9px 12px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; }
    tbody tr:last-child td { border-bottom:0; }
    .num { text-align:right; }
    td.wrap { overflow-wrap:anywhere; }
    td.awb { font-weight:600; white-space:nowrap; }
    tr.err td { background:var(--danger-bg, #fdecee); }
    td.msg { color:var(--danger, #b3123a); }
    td.empty { text-align:center; color:var(--content-muted); }
    select { min-width:240px; padding:8px 10px; border:1px solid var(--surface-border); border-radius:8px; font:400 15px var(--font-sans); background:var(--surface, #fff); color:inherit; }
    .stats { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .stat { border:1px solid var(--surface-border); background:var(--surface, #fff); border-radius:999px; padding:6px 14px; font:400 15px var(--font-sans); cursor:pointer; color:inherit; }
    .stat.on { border-color:var(--primary, #1b5fd1); box-shadow:inset 0 0 0 1px var(--primary, #1b5fd1); }
    .stat--err b { color:var(--danger, #b3123a); }
    .note { margin:0 0 12px; padding:10px 14px; border-radius:10px; background:var(--surface-muted); font:400 15px var(--font-sans); overflow-wrap:anywhere; }
    .warn { margin:14px 0 0; padding:10px 14px; border-radius:10px; background:#fff4e0; color:#8a5300; font:500 15px var(--font-sans); }
    .okmsg { margin:0 0 14px; font:500 17px var(--font-sans); }
    .actions { display:flex; gap:12px; margin-top:16px; flex-wrap:wrap; }
  `]
})
export class LegacyShipmentImport implements OnInit {
  private readonly service = inject(LegacyImportService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  static readonly SHOWN = 300;

  protected readonly file = signal<File | null>(null);
  protected readonly preview = signal<LegacyImportReport | null>(null);
  protected readonly done = signal<LegacyImportReport | null>(null);
  protected readonly busy = signal(false);
  protected readonly filter = signal<Filter>('ALL');
  /** Old branch name → our branch id, chosen on this screen. */
  protected readonly choices = signal<Record<string, string>>({});

  protected readonly filtered = computed(() => {
    const p = this.preview();
    const f = this.filter();
    return !p ? [] : f === 'ALL' ? p.lines : p.lines.filter((l) => l.action === f);
  });
  protected readonly shown = computed(() => this.filtered().slice(0, LegacyShipmentImport.SHOWN));
  protected readonly hidden = computed(() => this.filtered().length - this.shown().length);
  protected readonly statusLine = computed(() => {
    const s = this.preview()?.byStatus ?? {};
    return Object.entries(s).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(' · ');
  });
  protected readonly customerNames = computed(() => {
    const list = this.preview()?.unmatchedCustomers ?? [];
    const head = list.slice(0, 12).map((c) => `${c.name} (${c.rows})`).join(', ');
    return list.length > 12 ? `${head} and ${list.length - 12} more.` : head + '.';
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'OCCPL Operation' }, { label: 'Import Old Shipments' }]);
  }

  protected downloadTemplate(): void {
    this.service.template().subscribe({
      next: (b) => {
        const url = URL.createObjectURL(b);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'old-shipments-template.xlsx';
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.notify.error('The template could not be downloaded.')
    });
  }

  protected choose(files: FileList | null): void {
    const f = files?.[0];
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.xlsx')) { this.notify.error('Choose an Excel (.xlsx) file.'); return; }
    this.file.set(f);
    this.choices.set({});
    this.done.set(null);
    this.check();
  }

  protected branchFor(oldName: string): string {
    const chosen = this.choices()[oldName];
    if (chosen !== undefined) return chosen;
    return this.preview()?.branches.find((b) => b.oldName === oldName)?.branchId ?? '';
  }

  protected pickBranch(oldName: string, id: string): void {
    this.choices.update((c) => ({ ...c, [oldName]: id }));
    this.check();
  }

  protected setFilter(f: Filter): void { this.filter.set(this.filter() === f ? 'ALL' : f); }

  protected result(a: LegacyAction): string {
    return { CREATE: 'New', UPDATE: 'Moves on', UNCHANGED: 'Unchanged', ERROR: 'Error' }[a];
  }

  /** Only the branches actually chosen (an emptied choice falls back to the name match). */
  private chosen(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.choices()).filter(([, v]) => !!v));
  }

  protected check(): void {
    const f = this.file();
    if (!f) return;
    this.busy.set(true);
    this.service.preview(f, this.chosen()).subscribe({
      next: (p) => { this.preview.set(p); this.busy.set(false); },
      error: (e: HttpErrorResponse) => { this.preview.set(null); this.busy.set(false); this.notify.error(e.error?.message ?? 'The file could not be checked.'); }
    });
  }

  protected apply(): void {
    const f = this.file();
    if (!f) return;
    this.busy.set(true);
    this.service.apply(f, this.chosen()).subscribe({
      next: (r) => {
        this.done.set(r);
        this.preview.set(null);
        this.busy.set(false);
        this.notify.success(`${r.create} shipment(s) added, ${r.update} moved on.`);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'The import failed. Nothing was saved.'); }
    });
  }

  protected reset(): void { this.file.set(null); this.preview.set(null); this.done.set(null); this.choices.set({}); this.filter.set('ALL'); }
}
