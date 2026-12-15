import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { ChargeRecalculationService, RecalcOutcome, RecalcPreview, RecalcRow, RecalcRun } from './charge-recalculation.service';

type Show = 'ALL' | 'CHANGES' | 'SKIPPED';

const OUTCOME_LABELS: Record<RecalcOutcome, string> = {
  CHANGES: 'Will change', CHANGED: 'Changed', UNCHANGED: 'No change', SKIPPED: 'Skipped'
};

function monthStart(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1)).toISOString().slice(0, 10);
}

/**
 * Business Customer → Recalculate charges. Credit bookings made before the customer's rate card or Charges Master
 * was set up are priced again from what is on file now. Preview first; then apply the ticked rows with a reason.
 * A shipment on a pending-approval invoice moves to a new invoice; one on an approved invoice is left alone (it needs
 * a debit or credit note). Every run is kept in the register below. Company admin only.
 */
@Component({
  selector: 'app-charge-recalculation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe, RouterLink, UiButton, UiCard, UiInput, UiAutocomplete],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Recalculate Charges</h1>
          <p class="text-caption">Price a credit customer's bookings again from their current rate card and charges — for bookings made before these were set up.</p></div>
      </header>

      <app-card title="1. Choose the customer and booking period">
        <div class="pick">
          <app-autocomplete [control]="customer" label="Business Customer" [options]="customerOpts()" placeholder="Search business customer…" />
          <app-input [control]="from" label="Booked from" type="date" />
          <app-input [control]="to" label="Booked to" type="date" />
          <app-button icon="calculate" [disabled]="!customerId()" [loading]="previewing()" (pressed)="runPreview()">Preview</app-button>
        </div>
        <ul class="rules">
          <li>Priced as on each booking date: if the rate card starts later than the bookings, set its start date to the date the rate was agreed.</li>
          <li>Freight, ODA, fuel, FOV and the customer's automatic charges are worked out again. Charges typed by hand (Other, Door delivery, Appointment, other ticked charges, an agreed Rate/KG) stay.</li>
          <li>Not invoiced: changed directly. On a <strong>pending</strong> invoice: that invoice is cancelled and raised again with the same shipments. On an <strong>approved</strong> invoice: not touched — it needs a debit or credit note.</li>
        </ul>
      </app-card>

      @if (preview(); as p) {
        <div class="sums">
          <div class="sum"><span>Bookings</span><strong>{{ p.shipments }}</strong></div>
          <div class="sum"><span>Will change</span><strong>{{ p.changes }}</strong></div>
          <div class="sum"><span>Skipped</span><strong>{{ p.skipped }}</strong></div>
          <div class="sum"><span>Now</span><strong>₹{{ p.previousTotal | number: '1.2-2' }}</strong></div>
          <div class="sum"><span>After</span><strong>₹{{ p.newTotal | number: '1.2-2' }}</strong></div>
          <div class="sum" [class.sum--up]="p.difference > 0" [class.sum--down]="p.difference < 0"><span>Difference</span>
            <strong>{{ p.difference > 0 ? '+' : '' }}₹{{ p.difference | number: '1.2-2' }}</strong></div>
        </div>

        <app-card title="2. Check each booking">
          <div class="bar">
            <div class="tabs">
              @for (s of shows; track s.value) {
                <button type="button" class="tab" [class.tab--on]="show() === s.value" (click)="show.set(s.value)">{{ s.label }}</button>
              }
            </div>
            <span class="muted">{{ ticked().size }} ticked · ₹{{ tickedDifference() | number: '1.2-2' }} difference</span>
            <app-button variant="stroked" icon="download" (pressed)="downloadPreview(p)">Download (Excel)</app-button>
          </div>
          @if (!visible().length) { <p class="empty">Nothing to show.</p> }
          @else {
            <div class="tw"><table class="t">
              <thead><tr>
                <th><input type="checkbox" aria-label="Tick all that will change" [checked]="allTicked()" (change)="tickAll($any($event.target).checked)" /></th>
                <th>Shipment</th><th>Booked</th><th>Invoice</th><th class="n">Now</th><th class="n">After</th><th class="n">Difference</th><th>Result</th>
              </tr></thead>
              <tbody>
                @for (r of visible(); track r.shipmentId) {
                  <tr [class.skip]="r.outcome === 'SKIPPED'">
                    <td>@if (r.outcome === 'CHANGES') {
                      <input type="checkbox" [attr.aria-label]="'Tick ' + r.shipmentNumber" [checked]="ticked().has(r.shipmentId)" (change)="tick(r.shipmentId, $any($event.target).checked)" /> }</td>
                    <td><strong>{{ r.shipmentNumber }}</strong><div class="sub">{{ r.status }}</div></td>
                    <td>{{ r.bookingDate | date: 'dd MMM yyyy' }}</td>
                    <td>@if (r.invoiceNumber) { {{ r.invoiceNumber }}<div class="sub">{{ r.invoiceApproved ? 'Approved' : pendingToReplace().includes(r.invoiceNumber) ? 'Pending — will be raised again' : 'Pending approval' }}</div> } @else { <span class="muted">Not invoiced</span> }</td>
                    <td class="n">{{ r.previousAmount == null ? '—' : '₹' + (r.previousAmount | number: '1.2-2') }}</td>
                    <td class="n">{{ r.newAmount == null ? '—' : '₹' + (r.newAmount | number: '1.2-2') }}</td>
                    <td class="n" [class.up]="(r.difference ?? 0) > 0" [class.down]="(r.difference ?? 0) < 0">{{ r.difference == null ? '—' : ((r.difference > 0 ? '+' : '') + (r.difference | number: '1.2-2')) }}</td>
                    <td><span class="pill" [attr.data-o]="r.outcome">{{ label(r.outcome) }}</span>
                      @if (r.message) { <div class="sub">{{ r.message }}</div> }
                      @for (n of r.notes ?? []; track n) { <div class="sub warn">{{ n }}</div> }</td>
                  </tr>
                }
              </tbody>
            </table></div>
          }
        </app-card>

        <app-card title="3. Apply">
          @if (pendingToReplace().length) {
            <p class="note">These pending invoices will be <strong>cancelled and raised again</strong> with the same shipments at the new amounts: {{ pendingToReplace().join(', ') }}.</p>
          }
          <div class="apply">
            <app-input [control]="reason" label="Reason (kept in the register)" placeholder="e.g. Rate card set up late — rate agreed from 01-Dec" />
            <app-button icon="price_change" [disabled]="!ticked().size || reason.value.trim().length < 5" [loading]="applying()" (pressed)="apply()">
              Recalculate {{ ticked().size }} booking(s)</app-button>
          </div>
        </app-card>
      }

      @if (customerId()) {
        <app-card title="Register" subtitle="Earlier recalculations for this customer">
          @if (!runs().length) { <p class="empty">None yet.</p> }
          @else {
            <div class="tw"><table class="t">
              <thead><tr><th>When</th><th>By</th><th>Period</th><th>Reason</th><th class="n">Changed</th><th class="n">Before</th><th class="n">After</th><th class="n">Difference</th><th>Invoices</th><th></th></tr></thead>
              <tbody>
                @for (r of runs(); track r.id) {
                  <tr>
                    <td>{{ r.runAt | date: 'dd MMM yyyy, HH:mm' }}</td><td>{{ r.runBy || '—' }}</td>
                    <td>{{ r.from | date: 'dd MMM' }} – {{ r.to | date: 'dd MMM yyyy' }}</td><td>{{ r.reason }}</td>
                    <td class="n">{{ r.shipmentsChanged }}</td>
                    <td class="n">₹{{ r.previousTotal | number: '1.2-2' }}</td><td class="n">₹{{ r.newTotal | number: '1.2-2' }}</td>
                    <td class="n">{{ r.difference > 0 ? '+' : '' }}{{ r.difference | number: '1.2-2' }}</td>
                    <td>@if (r.cancelledInvoices) { <div class="sub">Cancelled {{ r.cancelledInvoices }}</div> }
                      @if (r.newInvoices) { <div class="sub">Raised {{ r.newInvoices }}</div> }</td>
                    <td><app-button variant="stroked" icon="download" (pressed)="downloadRun(r.id)">Excel</app-button></td>
                  </tr>
                }
              </tbody>
            </table></div>
            <p class="muted">New invoices are pending approval: check and approve them in <a routerLink="/business-customer/billing">Billing</a>.</p>
          }
        </app-card>
      }
    </div>
  `,
  styles: [`
    app-card { display:block; margin-bottom:16px; }
    .pick { display:grid; grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) auto; gap:16px; align-items:end; }
    .rules { margin:12px 0 0; padding-left:20px; font:400 15px var(--font-sans); color:var(--content-muted); display:grid; gap:4px; }
    .sums { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:12px; margin-bottom:16px; }
    .sum { background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-field); padding:12px 14px; display:flex; flex-direction:column; gap:4px; }
    .sum span { font:500 15px var(--font-sans); color:var(--content-muted); } .sum strong { font:700 22px var(--font-sans); }
    .sum--up strong, .up { color:var(--danger); } .sum--down strong, .down { color:var(--success, #15803d); }
    .bar { display:flex; gap:12px; align-items:center; flex-wrap:wrap; margin-bottom:12px; } .bar .muted { margin-left:auto; }
    .tabs { display:flex; gap:6px; }
    .tab { border:1px solid var(--surface-border); background:var(--surface); border-radius:999px; padding:6px 14px; font:500 15px var(--font-sans); cursor:pointer; color:var(--content-fg); }
    .tab--on { background:var(--brand-600); border-color:var(--brand-600); color:#fff; }
    .tw { overflow-x:auto; } .t { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    .t th { text-align:left; font:600 14px var(--font-sans); color:var(--content-muted); text-transform:uppercase; letter-spacing:.04em; padding:8px 10px; border-bottom:1px solid var(--surface-border); }
    .t td { padding:10px; border-bottom:1px solid var(--surface-border); vertical-align:top; } .t .n { text-align:right; white-space:nowrap; }
    .skip td { color:var(--content-muted); }
    .sub { font:400 14px var(--font-sans); color:var(--content-muted); } .warn { color:var(--warning, #b45309); }
    .pill { display:inline-block; border-radius:999px; padding:2px 10px; font:600 13px var(--font-sans); background:var(--surface-muted); }
    .pill[data-o="CHANGES"], .pill[data-o="CHANGED"] { background:#dbeafe; color:#1e40af; }
    .pill[data-o="SKIPPED"] { background:#fef3c7; color:#92400e; }
    .note { margin:0 0 12px; font:400 16px var(--font-sans); }
    .apply { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:16px; align-items:end; }
    .muted { color:var(--content-muted); font:400 15px var(--font-sans); }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:20px; margin:0; }
    @media (max-width:960px){ .pick, .apply { grid-template-columns:1fr; } .sums { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  `]
})
export class ChargeRecalculationPage implements OnInit {
  private readonly service = inject(ChargeRecalculationService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(DialogService);

  protected readonly shows: { value: Show; label: string }[] = [
    { value: 'ALL', label: 'All' }, { value: 'CHANGES', label: 'Will change' }, { value: 'SKIPPED', label: 'Skipped' }];

  protected readonly customer = new FormControl<string>('', { nonNullable: true });
  protected readonly from = new FormControl<string>(monthStart(), { nonNullable: true });
  protected readonly to = new FormControl<string>(new Date().toISOString().slice(0, 10), { nonNullable: true });
  protected readonly reason = new FormControl<string>('', { nonNullable: true });

  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly customerId = signal('');
  protected readonly preview = signal<RecalcPreview | null>(null);
  protected readonly runs = signal<RecalcRun[]>([]);
  protected readonly ticked = signal<Set<string>>(new Set());
  protected readonly show = signal<Show>('ALL');
  protected readonly previewing = signal(false);
  protected readonly applying = signal(false);

  protected readonly visible = computed(() => {
    const rows = this.preview()?.rows ?? [];
    const s = this.show();
    return s === 'ALL' ? rows : rows.filter((r) => r.outcome === s);
  });
  private readonly changeable = computed(() => (this.preview()?.rows ?? []).filter((r) => r.outcome === 'CHANGES'));
  protected readonly allTicked = computed(() => this.changeable().length > 0 && this.changeable().every((r) => this.ticked().has(r.shipmentId)));
  protected readonly tickedDifference = computed(() =>
    this.changeable().filter((r) => this.ticked().has(r.shipmentId)).reduce((a, r) => a + (r.difference ?? 0), 0));
  /** Pending invoices that hold a ticked shipment: those are cancelled and raised again. */
  protected readonly pendingToReplace = computed(() => [...new Set(this.changeable()
    .filter((r) => this.ticked().has(r.shipmentId) && r.invoiceNumber && !r.invoiceApproved).map((r) => r.invoiceNumber as string))]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Recalculate Charges' }]);
    this.customers.businessCustomers().subscribe((p) =>
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))));
    this.customer.valueChanges.subscribe((raw) => {
      const id = this.customerOpts().some((o) => o.value === raw) ? raw : '';
      if (id === this.customerId()) return;
      this.customerId.set(id);
      this.preview.set(null);
      this.loadRuns();
    });
    [this.from, this.to].forEach((c) => c.valueChanges.subscribe(() => this.preview.set(null)));
  }

  protected label(o: RecalcOutcome): string { return OUTCOME_LABELS[o]; }

  protected runPreview(): void {
    if (!this.customerId()) return;
    this.previewing.set(true);
    this.service.preview(this.customerId(), this.from.value, this.to.value).subscribe({
      next: (p) => {
        this.previewing.set(false);
        this.preview.set(p);
        this.ticked.set(new Set(p.rows.filter((r) => r.outcome === 'CHANGES').map((r) => r.shipmentId)));
        this.show.set('ALL');
      },
      error: (e) => { this.previewing.set(false); this.notify.error(e?.error?.message ?? 'Could not work out the preview.'); }
    });
  }

  protected tick(id: string, on: boolean): void {
    const next = new Set(this.ticked());
    if (on) next.add(id); else next.delete(id);
    this.ticked.set(next);
  }

  protected tickAll(on: boolean): void {
    this.ticked.set(on ? new Set(this.changeable().map((r) => r.shipmentId)) : new Set());
  }

  protected apply(): void {
    const p = this.preview();
    if (!p || !this.ticked().size) return;
    const pending = this.pendingToReplace();
    const diff = this.tickedDifference();
    this.dialog.confirm({
      title: `Recalculate ${this.ticked().size} booking(s)?`,
      message: `Their charges change by ${diff >= 0 ? '+' : ''}₹${diff.toFixed(2)} in total.`
        + (pending.length ? ` Pending invoice(s) ${pending.join(', ')} will be cancelled and raised again.` : '')
        + ' This is recorded in each shipment\'s history and in the register.',
      confirmLabel: 'Recalculate'
    }).subscribe((ok) => {
      if (!ok) return;
      this.applying.set(true);
      this.service.apply({ customerId: p.customerId, from: p.from, to: p.to, shipmentIds: [...this.ticked()], reason: this.reason.value.trim() })
        .subscribe({
          next: (run) => {
            this.applying.set(false);
            this.notify.success(`${run.shipmentsChanged} booking(s) recalculated.`
              + (run.newInvoices ? ` New invoice(s) ${run.newInvoices} are waiting for approval.` : ''));
            this.reason.setValue('');
            this.preview.set(null);
            this.loadRuns();
          },
          error: (e) => { this.applying.set(false); this.notify.error(e?.error?.message ?? 'Could not recalculate the charges.'); }
        });
    });
  }

  protected downloadPreview(p: RecalcPreview): void {
    downloadCsv(`recalculate-charges-preview-${p.from}-to-${p.to}.csv`,
      ['Shipment', 'Booked', 'Status', 'Invoice', 'Invoice approved', 'Now', 'After', 'Difference', 'Result', 'Message'],
      p.rows.map((r: RecalcRow) => [r.shipmentNumber, r.bookingDate, r.status, r.invoiceNumber, r.invoiceNumber ? (r.invoiceApproved ? 'Yes' : 'No') : '',
        r.previousAmount, r.newAmount, r.difference, this.label(r.outcome), [r.message, ...(r.notes ?? [])].filter(Boolean).join(' ')]),
      [5, 6, 7]);
  }

  protected downloadRun(id: string): void {
    this.service.run(id).subscribe({
      next: (r) => downloadCsv(`recalculate-charges-${r.from}-to-${r.to}-${r.runAt.slice(0, 10)}.csv`,
        ['Shipment', 'Booked', 'Before', 'After', 'Difference', 'Result', 'Message', 'Invoice', 'New invoice'],
        (r.lines ?? []).map((l) => [l.shipmentNumber, l.bookingDate, l.previousAmount, l.newAmount, l.difference, this.label(l.outcome),
          l.message, l.invoiceNumber, l.newInvoiceNumber]),
        [2, 3, 4]),
      error: (e) => this.notify.error(e?.error?.message ?? 'Could not load the recalculation.')
    });
  }

  private loadRuns(): void {
    const id = this.customerId();
    if (!id) { this.runs.set([]); return; }
    this.service.runs(id).subscribe({ next: (r) => this.runs.set(r ?? []), error: () => this.runs.set([]) });
  }
}
