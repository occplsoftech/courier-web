import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ShipmentStatus } from '@core/models/shipment.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { ShipmentStatusBadge } from '../components/shipment-status-badge';
import {
  BulkCorrectionService, CORRECTION_STEPS, CorrectionChange, CorrectionRow, CorrectionStep, fromLocalInput, parseNumbers, toLocalInput
} from './bulk-correction.service';

export const STATUS_OPTIONS: { value: ShipmentStatus; label: string }[] = [
  { value: 'BOOKED', label: 'Booked' },
  { value: 'MANIFEST_CREATED', label: 'Loading sheet created' },
  { value: 'DISPATCHED', label: 'Outscanned (dispatched)' },
  { value: 'IN_SCAN', label: 'Inscanned' },
  { value: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'CANCELLED', label: 'Cancelled' }
];

/** One table line: the server's row, the values being edited, and the last save's answer. */
interface Line {
  row: CorrectionRow;
  status: ShipmentStatus;
  booked: string;
  dates: Record<CorrectionStep, string>;
  result: { ok: boolean; message: string } | null;
}

function lineOf(row: CorrectionRow): Line {
  const dates = {} as Record<CorrectionStep, string>;
  for (const s of CORRECTION_STEPS) dates[s.key] = toLocalInput(row.dates?.[s.key] ?? null);
  return { row, status: row.status, booked: row.bookingDate ?? '', dates, result: null };
}

/** What changed on a line, or null when nothing did. */
export function changeOf(l: Line): CorrectionChange | null {
  const c: CorrectionChange = { shipmentId: l.row.id };
  let any = false;
  if (l.status !== l.row.status) { c.status = l.status; any = true; }
  if (l.booked && l.booked !== (l.row.bookingDate ?? '')) { c.bookingDate = l.booked; any = true; }
  for (const s of CORRECTION_STEPS) {
    const v = l.dates[s.key];
    if (v && v !== toLocalInput(l.row.dates?.[s.key] ?? null)) {
      const iso = fromLocalInput(v);
      if (iso) { (c.dates ??= {})[s.key] = iso; any = true; }
    }
  }
  return any ? c : null;
}

/**
 * Bulk Shipment Correction (company admin): paste shipment numbers, see each one's status and step dates in a table,
 * correct the booked / outscan / inscan / out for delivery / delivered dates and the status, and save with a reason.
 */
@Component({
  selector: 'app-bulk-correction',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, UiButton, UiCard, ShipmentStatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Bulk Shipment Correction</h1>
          <p class="text-caption">Paste shipment numbers, then correct their dates and status in one go.</p></div>
      </header>

      <app-card title="1 · Shipment numbers" subtitle="One per line, or separated by commas or spaces. Shipment or tracking numbers, up to 200.">
        <textarea class="paste" rows="5" [value]="text()" (input)="text.set(val($event))" placeholder="748727&#10;748728"></textarea>
        <div class="actions">
          <app-button icon="search" [loading]="loading()" [disabled]="!count()" (pressed)="load()">Track {{ count() || '' }} shipment(s)</app-button>
        </div>
        @if (notFound().length) { <p class="warn" role="alert">Not found: {{ notFound().join(', ') }}</p> }
      </app-card>

      @if (lines().length) {
        <app-card title="2 · Correct" subtitle="Change a date or the status; changed cells are highlighted. Times are your computer's local time.">
          <div class="scroll">
            <table>
              <thead><tr><th>Shipment No.</th><th>Consignee</th><th>Status</th><th>Booked</th>
                @for (s of steps; track s.key) { <th>{{ s.label }}</th> }
                <th>Result</th></tr></thead>
              <tbody>
                @for (l of lines(); track l.row.id; let i = $index) {
                  <tr [class.dirty]="dirty(l)">
                    <td class="awb"><a [routerLink]="['/shipments', l.row.id]" target="_blank">{{ l.row.shipmentNumber }}</a></td>
                    <td class="wrap">{{ l.row.receiverName || '—' }}@if (l.row.toCity) { <br><small>{{ l.row.toCity }}</small> }</td>
                    <td>
                      <app-shipment-status-badge [status]="l.row.status" />
                      <select [class.chg]="l.status !== l.row.status" [value]="l.status" (change)="setStatus(i, $event)" aria-label="New status">
                        @for (o of statuses; track o.value) { <option [value]="o.value">{{ o.label }}</option> }
                        @if (!known(l.row.status)) { <option [value]="l.row.status">{{ l.row.status }}</option> }
                      </select>
                    </td>
                    <td><input type="date" [class.chg]="l.booked !== (l.row.bookingDate ?? '')" [value]="l.booked" (input)="setBooked(i, $event)" aria-label="Booked date" /></td>
                    @for (s of steps; track s.key) {
                      <td><input type="datetime-local" [class.chg]="changed(l, s.key)" [value]="l.dates[s.key]" (input)="setDate(i, s.key, $event)" [attr.aria-label]="s.label + ' date'" /></td>
                    }
                    <td class="wrap">@if (l.result; as r) { <span [class.ok]="r.ok" [class.bad]="!r.ok">{{ r.message }}</span> }</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <ul class="rules">
            <li>A new date is added to the shipment's tracking as a corrected entry; the old entry is kept for the record but no longer shown.</li>
            <li>A date can be set only for a step the shipment has reached. Change the status first, or in the same save.</li>
            <li>A status change works like Manual Status Override: it must be turned on in Settings, and a jump like Booked → Delivered posts no commission, wallet or POD entry. Delivered, cancelled and returned shipments cannot change status.</li>
          </ul>
          <label class="reason">Reason (kept in the history and audit log)
            <input maxlength="300" [value]="reason()" (input)="reason.set(val($event))" placeholder="e.g. Updated late from the branch's register" />
          </label>
          <div class="actions">
            <app-button icon="save" [loading]="saving()" [disabled]="!pending() || !reason().trim()" (pressed)="save()">Save {{ pending() }} shipment(s)</app-button>
            @if (pending() && !reason().trim()) { <span class="text-caption">Enter a reason to save.</span> }
          </div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .paste { width:100%; box-sizing:border-box; padding:10px 12px; border:1px solid var(--surface-border); border-radius:var(--r-field, 8px);
      background:var(--surface); color:var(--content-fg); font:400 16px var(--font-mono, monospace); resize:vertical; }
    .actions { display:flex; align-items:center; gap:12px; margin-top:14px; flex-wrap:wrap; }
    .warn { margin:12px 0 0; color:var(--danger); font:500 15px var(--font-sans); overflow-wrap:anywhere; }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:1250px; border-collapse:collapse; font:400 15px var(--font-sans); }
    th, td { padding:8px 10px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; white-space:nowrap; }
    tbody tr:last-child td { border-bottom:0; }
    tr.dirty { background:var(--brand-50); }
    td.wrap { overflow-wrap:anywhere; max-width:200px; }
    td.awb { font-weight:600; white-space:nowrap; }
    td.awb a { color:var(--brand-600); }
    select, input[type=date], input[type=datetime-local] { height:36px; padding:0 8px; margin-top:4px; border:1px solid var(--surface-border);
      border-radius:6px; background:var(--surface); color:var(--content-fg); font:400 14px var(--font-sans); }
    .chg { border-color:var(--brand-600); box-shadow:inset 0 0 0 1px var(--brand-600); }
    .ok { color:var(--success, #1a7f37); } .bad { color:var(--danger); }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .reason { display:grid; gap:6px; margin-top:14px; max-width:640px; font:500 15px var(--font-sans); color:var(--content-fg); }
    .reason input { height:42px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field, 8px);
      background:var(--surface); color:var(--content-fg); font:400 16px var(--font-sans); }
  `]
})
export class BulkCorrection implements OnInit {
  private readonly api = inject(BulkCorrectionService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  protected readonly steps = CORRECTION_STEPS;
  protected readonly statuses = STATUS_OPTIONS;
  protected readonly text = signal('');
  protected readonly reason = signal('');
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly lines = signal<Line[]>([]);
  protected readonly notFound = signal<string[]>([]);
  protected readonly count = computed(() => parseNumbers(this.text()).length);
  protected readonly pending = computed(() => this.lines().filter((l) => changeOf(l)).length);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Shipments' }, { label: 'Bulk Shipment Correction' }]);
  }

  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected known(s: ShipmentStatus): boolean { return STATUS_OPTIONS.some((o) => o.value === s); }
  protected dirty(l: Line): boolean { return !!changeOf(l); }
  protected changed(l: Line, step: CorrectionStep): boolean {
    return !!l.dates[step] && l.dates[step] !== toLocalInput(l.row.dates?.[step] ?? null);
  }

  protected load(): void {
    const numbers = parseNumbers(this.text());
    if (!numbers.length) return;
    if (numbers.length > 200) { this.notify.error('At most 200 shipments at a time.'); return; }
    this.loading.set(true);
    this.api.lookup(numbers).subscribe({
      next: (r) => { this.loading.set(false); this.lines.set(r.rows.map(lineOf)); this.notFound.set(r.notFound); },
      error: (e) => { this.loading.set(false); this.notify.error(e?.error?.message ?? 'Could not find the shipments.'); }
    });
  }

  private edit(i: number, f: (l: Line) => Line): void {
    this.lines.update((ls) => ls.map((l, j) => (j === i ? f(l) : l)));
  }
  protected setStatus(i: number, e: Event): void { const v = this.val(e) as ShipmentStatus; this.edit(i, (l) => ({ ...l, status: v })); }
  protected setBooked(i: number, e: Event): void { const v = this.val(e); this.edit(i, (l) => ({ ...l, booked: v })); }
  protected setDate(i: number, step: CorrectionStep, e: Event): void {
    const v = this.val(e);
    this.edit(i, (l) => ({ ...l, dates: { ...l.dates, [step]: v } }));
  }

  protected save(): void {
    const rows = this.lines().map(changeOf).filter((c): c is CorrectionChange => !!c);
    const reason = this.reason().trim();
    if (!rows.length || !reason) return;
    this.saving.set(true);
    this.api.save(reason, rows).subscribe({
      next: (outcomes) => {
        this.saving.set(false);
        const byId = new Map(outcomes.map((o) => [o.shipmentId, o]));
        this.lines.update((ls) => ls.map((l) => {
          const o = byId.get(l.row.id);
          if (!o) return l;
          return o.ok && o.row ? { ...lineOf(o.row), result: { ok: true, message: o.message } } : { ...l, result: { ok: o.ok, message: o.message } };
        }));
        const ok = outcomes.filter((o) => o.ok).length;
        if (ok === outcomes.length) this.notify.success(`${ok} shipment(s) saved.`);
        else this.notify.error(`${ok} of ${outcomes.length} saved; see the Result column for the rest.`);
      },
      error: (e) => { this.saving.set(false); this.notify.error(e?.error?.message ?? 'Could not save.'); }
    });
  }
}
