import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { ImportAction, ImportReport } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

/** Columns of the partner sheet, in order (Name and Role are required). */
export const PARTNER_COLUMNS = [
  'Name', 'Role', 'Vendor Branch Code', 'Co-loader Name', 'Contact Person', 'Mobile', 'Email', 'City', 'Pickup From Office',
  'Credit Days', 'GSTIN', 'Vendor GST Type', 'Vendor GST Rate', 'Co-loader GST Type', 'Co-loader GST Rate', 'PAN',
  'Constitution', 'TDS Section', 'TDS Rate', 'TDS Exempt', 'TDS Exempt Reason', 'Notes'
];

/**
 * Vendor Billing → Partners → Import: the vendor / co-loader list from Excel, checked first. A row adds a partner or
 * updates the one of the same name; rows with problems are skipped. Bank accounts are not imported (each needs approval).
 */
@Component({
  selector: 'app-partner-import',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, UiButton, UiCard],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Import Partners</h1>
          <p class="text-caption">Add or update vendors and co-loaders from an Excel sheet. Nothing is saved until you press Import.</p></div>
        <a class="pill" routerLink="/vendor-billing/partners">Back to partners</a>
      </header>

      <app-card title="1 · File" subtitle="An .xlsx sheet with a header row. Name and Role are required; other columns are optional and may be in any order.">
        <div class="file">
          <input #f type="file" accept=".xlsx" hidden (change)="choose(f.files); f.value = ''" />
          <app-button icon="upload" [disabled]="busy()" (pressed)="f.click()">{{ file() ? 'Choose another file' : 'Choose file' }}</app-button>
          @if (file(); as fl) { <span class="fname">{{ fl.name }}</span> }
        </div>
        <p class="cols"><b>Columns:</b> {{ columns }}</p>
        <ul class="rules">
          <li><b>Role</b> is Vendor, Co-loader or Both. A vendor needs its Pickup-Delivery Partner <b>Vendor Branch Code</b>.</li>
          <li>A co-loader is matched by <b>Co-loader Name</b> (or the partner name); a missing co-loader is created.</li>
          <li>GST type is None, RCM or Forward. Constitution is Individual, HUF, Firm, Company or Other. Yes / No for Pickup From Office and TDS Exempt.</li>
          <li>A row whose name matches an existing partner updates it. Bank accounts are added on the partner's page and approved there.</li>
        </ul>
      </app-card>

      @if (preview(); as p) {
        <app-card title="2 · Check" [subtitle]="p.rows + ' row(s): ' + p.create + ' new, ' + p.update + ' to update, ' + p.errors + ' with problems (skipped)'">
          <div class="scroll"><table>
            <thead><tr><th>Row</th><th>Name</th><th>Role</th><th>Result</th><th>Problems</th></tr></thead>
            <tbody>@for (l of p.lines; track l.row) {
              <tr [class.err]="l.action === 'ERROR'">
                <td>{{ l.row }}</td><td class="code">{{ l.name || '—' }}</td><td>{{ l.role || '—' }}</td>
                <td>{{ result(l.action) }}@if (l.createsCoLoader) { <span class="sub"> · adds the co-loader</span> }</td>
                <td class="wrap msg">@for (m of l.problems; track $index) { <div>{{ m }}</div> }</td>
              </tr>
            }</tbody>
          </table></div>
          <div class="actions">
            <app-button icon="done_all" [loading]="busy()" [disabled]="p.create + p.update === 0" (pressed)="apply()">Import: {{ p.create }} new, {{ p.update }} updated</app-button>
          </div>
        </app-card>
      }

      @if (done(); as d) {
        <app-card title="Imported" [subtitle]="d.create + ' added · ' + d.update + ' updated · ' + d.errors + ' skipped'">
          <p class="text-caption">Next: open each partner to add its bank account, which then waits for approval.</p>
          <div class="actions">
            <a class="pill" routerLink="/vendor-billing/partners">Go to partners</a>
            <app-button variant="stroked" (pressed)="reset()">Import another file</app-button>
          </div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .file { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .fname { font:500 16px var(--font-sans); color:var(--content-muted); }
    .cols { margin:14px 0 0; font:400 14px/1.6 var(--font-sans); color:var(--content-muted); }
    .rules { margin:10px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:760px; border-collapse:collapse; font:400 15px var(--font-sans); }
    th, td { padding:9px 12px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; }
    tbody tr:last-child td { border-bottom:0; }
    td.code { font-weight:600; } td.wrap { overflow-wrap:anywhere; } .sub { color:var(--content-muted); font-size:14px; }
    tr.err td { background:var(--danger-bg, #fdecee); } td.msg { color:var(--danger, #b3123a); }
    .pill { border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg); border-radius:999px; padding:7px 14px; font:600 14px var(--font-sans); text-decoration:none; }
    .actions { display:flex; gap:12px; margin-top:16px; flex-wrap:wrap; align-items:center; }
  `]
})
export class PartnerImport {
  private readonly service = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);

  protected readonly columns = PARTNER_COLUMNS.join(', ');
  protected readonly file = signal<File | null>(null);
  protected readonly preview = signal<ImportReport | null>(null);
  protected readonly done = signal<ImportReport | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor Billing' }, { label: 'Partners', route: '/vendor-billing/partners' }, { label: 'Import' }]);
  }

  protected choose(files: FileList | null): void {
    const f = files?.[0];
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.xlsx')) { this.notify.error('Choose an Excel (.xlsx) file.'); return; }
    this.file.set(f); this.done.set(null);
    this.busy.set(true);
    this.service.previewImport(f).subscribe({
      next: (p) => { this.preview.set(p); this.busy.set(false); },
      error: (e: HttpErrorResponse) => { this.preview.set(null); this.busy.set(false); this.notify.error(e.error?.message ?? 'The file could not be checked.'); }
    });
  }

  protected result(a: ImportAction): string { return { CREATE: 'New', UPDATE: 'Update', ERROR: 'Skipped' }[a]; }

  protected apply(): void {
    const f = this.file();
    if (!f) return;
    this.busy.set(true);
    this.service.applyImport(f).subscribe({
      next: (r) => { this.done.set(r); this.preview.set(null); this.busy.set(false); this.notify.success(`${r.create} partner(s) added, ${r.update} updated.`); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'The import failed. Nothing was saved.'); }
    });
  }

  protected reset(): void { this.file.set(null); this.preview.set(null); this.done.set(null); }
}
