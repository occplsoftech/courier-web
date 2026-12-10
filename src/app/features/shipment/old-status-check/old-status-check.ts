import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { ShipmentStatusBadge } from '../components/shipment-status-badge';
import { CheckedRow, OldStatusCheckService, StatusReport } from './old-status-check.service';

type Filter = 'ALL' | 'FOUND' | CheckedRow['outcome'];

/**
 * Old Software Status Check: upload the old software's shipment export, see which shipments are here, which are not and whose
 * status differs, then move ours on where the old software is ahead. Nothing is saved before Apply; no shipment is added.
 */
@Component({
  selector: 'app-old-status-check',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, UiButton, UiCard, ShipmentStatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Old Software Status Check</h1>
          <p class="text-caption">Compare the old software's shipments with ours and bring our statuses up to date.</p></div>
      </header>

      <app-card title="1 · File" subtitle="The old software's shipment export (.xlsx) with the columns Order ID and Status. Up to 5000 rows.">
        <div class="file">
          <input #f type="file" accept=".xlsx" hidden (change)="choose(f.files); f.value = ''" />
          <app-button icon="upload" [disabled]="busy()" (pressed)="f.click()">{{ file() ? 'Choose another file' : 'Choose file' }}</app-button>
          @if (file(); as fl) { <span class="fname">{{ fl.name }}</span> }
        </div>
        <div class="format" aria-label="File format">
          <div class="format__head">
            <b>File format</b>
            <app-button variant="stroked" icon="download" (pressed)="sample()">Download sample file</app-button>
          </div>
          <p class="text-caption">First sheet, headings in row 1, one shipment per row from row 2. Other columns are ignored, in any order.</p>
          <table class="fmt">
            <thead><tr><th>Column</th><th>Required</th><th>What to put</th><th>Example</th></tr></thead>
            <tbody>
              <tr><td><b>Order ID</b></td><td>Yes</td><td>Shipment number, tracking number or the old software's Order ID</td><td>OCCPL00131</td></tr>
              <tr><td><b>Status</b></td><td>Yes</td><td>The old software's status, one of the words below</td><td>Delivered</td></tr>
            </tbody>
          </table>
          <table class="fmt">
            <thead><tr><th>Status in the sheet</th><th>Means here</th></tr></thead>
            <tbody>
              @for (s of statusWords; track s[1]) { <tr><td>{{ s[0] }}</td><td>{{ s[1] }}</td></tr> }
            </tbody>
          </table>
        </div>
        <ul class="rules">
          <li>Choosing a file only checks it. Statuses change when you press <b>Apply</b>.</li>
          <li>A status only moves forward: Booked, In-scanned, Out for delivery (DRS), Delivered. Other differences go to <b>Needs review</b> and are not changed.</li>
          <li>Shipments that are not found are listed, not added. No wallet or commission entry is made, and customers get no message.</li>
        </ul>
      </app-card>

      @if (report(); as p) {
        <app-card [title]="p.applied ? '2 · Result' : '2 · Check'" [subtitle]="p.rows + ' row(s) in the sheet'">
          @if (p.applied) { <p class="okmsg" role="status">{{ p.changed }} status(es) changed.</p> }
          <div class="stats">
            @for (g of groups(); track g.key) {
              <button type="button" class="stat" [class.on]="filter() === g.key" [attr.aria-pressed]="filter() === g.key"
                      (click)="filter.set(g.key)"><b>{{ g.count }}</b> {{ g.label }}</button>
            }
          </div>
          <div class="scroll">
            <table>
              <thead><tr><th>Row</th><th>Order ID</th><th>Customer</th><th>Consignee</th><th>Old software</th>
                <th>{{ p.applied ? 'Ours before' : 'Ours now' }}</th><th>Result</th></tr></thead>
              <tbody>
                @for (r of shown(); track r.row) {
                  <tr>
                    <td>{{ r.row }}</td>
                    <td class="awb">@if (r.shipmentId) { <a [routerLink]="['/shipments', r.shipmentId]" target="_blank">{{ r.orderId }}</a> } @else { {{ r.orderId || '—' }} }</td>
                    <td class="wrap">{{ r.customer || '—' }}</td><td class="wrap">{{ r.consignee || '—' }}</td>
                    <td>@if (r.sheetStatus) { <app-shipment-status-badge [status]="r.sheetStatus" /> } @else { {{ r.oldStatus || '—' }} }</td>
                    <td>@if (r.ourStatus) { <app-shipment-status-badge [status]="r.ourStatus" /> } @else { — }</td>
                    <td class="wrap"><b>{{ result(r) }}</b>@if (r.message) { · {{ r.message }} }</td>
                  </tr>
                } @empty { <tr><td colspan="7" class="empty">No rows here.</td></tr> }
              </tbody>
            </table>
          </div>
          @if (filtered().length > shown().length) {
            <p class="text-caption">Showing the first {{ shown().length }} of {{ filtered().length }}. The download has them all.</p>
          }
          <div class="actions">
            @if (!p.applied) {
              <app-button icon="done_all" [loading]="busy()" [disabled]="p.changed === 0" (pressed)="apply()">Apply {{ p.changed }} status change(s)</app-button>
            }
            <app-button variant="stroked" icon="download" [disabled]="!filtered().length" (pressed)="download()">Download this list (CSV)</app-button>
          </div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .file { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .fname { font:500 16px var(--font-sans); color:var(--content-muted); }
    .format { margin-top:16px; padding:14px; border:1px solid var(--surface-border); border-radius:10px; }
    .format__head { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; font:600 17px var(--font-sans); }
    .format .text-caption { margin:8px 0 10px; }
    table.fmt { min-width:0; margin-top:10px; border:1px solid var(--surface-border); border-radius:8px; border-collapse:separate; border-spacing:0; overflow:hidden; }
    table.fmt tbody tr:last-child td { border-bottom:0; }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:900px; border-collapse:collapse; font:400 15px var(--font-sans); }
    th, td { padding:9px 12px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; }
    tbody tr:last-child td { border-bottom:0; }
    td.wrap { overflow-wrap:anywhere; }
    td.awb { font-weight:600; white-space:nowrap; }
    td.awb a { color:var(--brand-600); }
    td.empty { text-align:center; color:var(--content-muted); }
    .stats { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .stat { border:1px solid var(--surface-border); background:var(--surface, #fff); border-radius:999px; padding:6px 14px; font:400 15px var(--font-sans); cursor:pointer; color:inherit; }
    .stat.on { border-color:var(--primary, #1b5fd1); box-shadow:inset 0 0 0 1px var(--primary, #1b5fd1); }
    .okmsg { margin:0 0 14px; font:500 17px var(--font-sans); }
    .actions { display:flex; gap:12px; margin-top:16px; flex-wrap:wrap; }
  `]
})
export class OldStatusCheck implements OnInit {
  private readonly service = inject(OldStatusCheckService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  static readonly SHOWN = 300;

  protected readonly file = signal<File | null>(null);
  protected readonly report = signal<StatusReport | null>(null);
  protected readonly busy = signal(false);
  protected readonly filter = signal<Filter>('ALL');
  /** The status words the check understands (LegacyShipmentImportService.status on the server). */
  protected readonly statusWords: readonly (readonly [string, string])[] = [
    ['Pending for inscan, Pending inscan, Booked', 'Booked'],
    ['Pending for outscan, Pending outscan, Inscan, In scan', 'In-scanned'],
    ['Delivery, Out for delivery, Outscan, Out scan', 'Out for delivery (DRS)'],
    ['Delivered', 'Delivered'],
    ['Cancel, Cancelled, Canceled', 'Cancelled (one booked here is listed for review instead)'],
    ['Anything else', 'Listed for review, not changed']
  ];

  protected readonly groups = computed<{ key: Filter; label: string; count: number }[]>(() => {
    const p = this.report();
    return !p ? [] : [
      { key: 'ALL', label: 'all', count: p.rows },
      { key: 'FOUND', label: 'found here', count: p.found },
      { key: 'CHANGED', label: p.applied ? 'status changed' : 'status to change', count: p.changed },
      { key: 'SAME', label: 'same status', count: p.same },
      { key: 'REVIEW', label: 'needs review', count: p.review },
      { key: 'NOT_FOUND', label: 'not found', count: p.notFound },
      { key: 'ERROR', label: 'with errors', count: p.errors }
    ];
  });
  protected readonly filtered = computed(() => {
    const lines = this.report()?.lines ?? [];
    const f = this.filter();
    if (f === 'ALL') return lines;
    return lines.filter((l) => f === 'FOUND' ? !!l.shipmentId : l.outcome === f);
  });
  protected readonly shown = computed(() => this.filtered().slice(0, OldStatusCheck.SHOWN));

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'OCCPL Operation' }, { label: 'Old Software Status Check' }]);
  }

  protected sample(): void {
    this.service.template().subscribe({
      next: (b) => {
        const url = URL.createObjectURL(b);
        const a = document.createElement('a');
        a.href = url; a.download = 'old-status-check-sample.xlsx';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: () => this.notify.error('The sample file could not be downloaded.')
    });
  }

  protected choose(files: FileList | null): void {
    const f = files?.[0];
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.xlsx')) { this.notify.error('Choose an Excel (.xlsx) file.'); return; }
    this.file.set(f);
    this.report.set(null);
    this.filter.set('ALL');
    this.busy.set(true);
    this.service.preview(f).subscribe({
      next: (r) => { this.report.set(r); this.busy.set(false); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'The file could not be checked.'); }
    });
  }

  protected apply(): void {
    const f = this.file();
    if (!f || this.busy()) return;
    this.busy.set(true);
    this.service.apply(f).subscribe({
      next: (r) => {
        this.report.set(r);
        this.filter.set('CHANGED');
        this.busy.set(false);
        this.notify.success(`${r.changed} status(es) changed.`);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'The statuses could not be changed. Nothing was saved.'); }
    });
  }

  protected result(r: CheckedRow): string {
    const changed = this.report()?.applied ? 'Status changed' : 'Will change';
    return { CHANGED: changed, SAME: 'Same status', REVIEW: 'Needs review', NOT_FOUND: 'Not found', ERROR: 'Error' }[r.outcome];
  }

  protected download(): void {
    downloadCsv(`old-status-check-${this.filter().toLowerCase()}.csv`,
      ['Row', 'Order ID', 'Our Shipment No.', 'Customer', 'Consignee', 'Old Software Status', this.report()?.applied ? 'Our Status Before' : 'Our Status', 'Result', 'Note'],
      this.filtered().map((r) => [r.row, r.orderId, r.shipmentNumber, r.customer, r.consignee, r.oldStatus, r.ourStatus, this.result(r), r.message]),
      null);
  }
}
