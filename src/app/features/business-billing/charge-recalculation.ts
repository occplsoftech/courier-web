import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import { ChargePart, ChargeRecalculationService, RecalcOutcome, RecalcPreview, RecalcRow, RecalcRun, RecalcRunLine, RecalcScope } from './charge-recalculation.service';

type Show = 'ALL' | 'CHANGES' | 'SKIPPED';

const OUTCOME_LABELS: Record<RecalcOutcome, string> = {
  CHANGES: 'Will change', CHANGED: 'Changed', UNCHANGED: 'No change', SKIPPED: 'Skipped'
};

/** Every charge that appears on any row, in the order the server lists them (Net last). */
export function chargeColumns(rows: { charges?: ChargePart[] | null }[]): { code: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const r of rows) for (const c of r.charges ?? []) if (!seen.has(c.code)) seen.set(c.code, c.label);
  const cols = [...seen].map(([code, label]) => ({ code, label }));
  const tail = ['DISCOUNT', 'GST', 'ROUND_OFF', 'NET'];
  return [...cols.filter((c) => !tail.includes(c.code)), ...tail.flatMap((t) => cols.filter((c) => c.code === t))];
}

/** A row's before/after for each column; blank where the row has no such charge. */
export function chargeCells(charges: ChargePart[] | null | undefined, cols: { code: string }[]): (number | null)[] {
  return cols.flatMap((col) => {
    const c = (charges ?? []).find((x) => x.code === col.code);
    return c ? [c.before, c.after] : [null, null];
  });
}

/** Filled in as the reason for a round-off or ODA run; the user may change it. */
const REASONS: Partial<Record<RecalcScope, string>> = {
  ROUND_OFF: 'Weight rounded up to the next full kg', ODA: 'ODA charge added from the ODA rates'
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
  imports: [ReactiveFormsModule, DatePipe, DecimalPipe, NgTemplateOutlet, RouterLink, UiButton, UiCard, UiInput, UiAutocomplete],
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
        <fieldset class="mode">
          <legend>What to change</legend>
          <label><input type="radio" name="recalc-mode" [checked]="scope() === 'ROUND_OFF'" (change)="setMode('ROUND_OFF')" data-mode-round />
            <span><strong>Weight round-off only</strong> — a booking changes only if its weight was rounded up to the next full kg and nothing else in its price changed.</span></label>
          <label><input type="radio" name="recalc-mode" [checked]="scope() === 'ODA'" (change)="setMode('ODA')" data-mode-oda />
            <span><strong>ODA only</strong> — the ODA charge and its GST from today's ODA rates. Freight, fuel and every other charge stay as booked.</span></label>
          <label><input type="radio" name="recalc-mode" [checked]="scope() === 'ALL'" (change)="setMode('ALL')" data-mode-all />
            <span><strong>Everything</strong> — today's rate card, charges and GST too.</span></label>
        </fieldset>
        <ul class="rules">
          @if (scope() !== 'ODA') {
          <li>Priced as on each booking date: if the rate card starts later than the bookings, set its start date to the date the rate was agreed.</li>
          <li>Freight, ODA, fuel, FOV and the customer's automatic charges are worked out again. Charges typed by hand (Other, Door delivery, Appointment, other ticked charges, an agreed Rate/KG) stay.</li>
          } @else {
          <li>Skipped: a booking whose customer and service have no ODA rates, or whose ODA pincode has no distance yet.</li>
          }
          <li>Not invoiced: changed directly. On a <strong>pending</strong> invoice: that invoice is cancelled and raised again with the same shipments. On an <strong>approved</strong> invoice: not touched — it needs a debit or credit note.</li>
        </ul>
      </app-card>

      @if (preview(); as p) {
        @if (!only()) {
        <div class="sums">
          <div class="sum"><span>Bookings</span><strong>{{ p.shipments }}</strong></div>
          <div class="sum"><span>Will change</span><strong>{{ p.changes }}</strong></div>
          <div class="sum"><span>Skipped</span><strong>{{ p.skipped }}</strong></div>
          <div class="sum"><span>Now</span><strong>₹{{ p.previousTotal | number: '1.2-2' }}</strong></div>
          <div class="sum"><span>After</span><strong>₹{{ p.newTotal | number: '1.2-2' }}</strong></div>
          <div class="sum" [class.sum--up]="p.difference > 0" [class.sum--down]="p.difference < 0"><span>Difference</span>
            <strong>{{ p.difference > 0 ? '+' : '' }}₹{{ p.difference | number: '1.2-2' }}</strong></div>
        </div>
        }

        <app-card title="2. Check each booking">
          @if (only(); as id) {
            <p class="note" data-only>{{ onlyRow() ? 'Showing only shipment ' + onlyRow()!.shipmentNumber + '.'
              : 'The shipment you came from is not a credit booking of this customer, so it cannot be recalculated here.' }}
              <button type="button" class="link" (click)="showEveryBooking()">Show all bookings of {{ p.from | date: 'dd MMM' }} – {{ p.to | date: 'dd MMM yyyy' }}</button></p>
          }
          <div class="bar">
            <div class="tabs">
              @for (s of shows; track s.value) {
                <button type="button" class="tab" [class.tab--on]="show() === s.value" (click)="show.set(s.value)">{{ s.label }}</button>
              }
            </div>
            <app-button variant="stroked" icon="unfold_more" (pressed)="toggleAll(visible())">{{ allOpen(visible()) ? 'Hide all charges' : 'Show all charges' }}</app-button>
            <span class="muted">{{ ticked().size }} ticked · ₹{{ tickedDifference() | number: '1.2-2' }} difference</span>
            <app-button variant="stroked" icon="download" (pressed)="downloadPreview(p)">Download (Excel)</app-button>
          </div>
          @if (!visible().length) { <p class="empty">Nothing to show.</p> }
          @else {
            <div class="tw"><table class="t">
              <thead><tr>
                <th><input type="checkbox" aria-label="Tick all that will change" [checked]="allTicked()" (change)="tickAll($any($event.target).checked)" /></th>
                <th>Shipment</th><th>Booked</th><th>Invoice</th><th class="n">Now</th><th class="n">After</th><th class="n">Difference</th><th>Result</th><th></th>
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
                    <td>@if (r.charges?.length) {
                      <button type="button" class="link" [attr.aria-expanded]="open().has(r.shipmentId)" (click)="toggle(r.shipmentId)">
                        {{ open().has(r.shipmentId) ? 'Hide charges' : 'Charges' }}</button> }</td>
                  </tr>
                  @if (open().has(r.shipmentId) && r.charges?.length) {
                    <tr class="det"><td></td><td colspan="8"><ng-container *ngTemplateOutlet="breakdown; context: { $implicit: r.charges }" /></td></tr>
                  }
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
                    <td class="acts"><app-button variant="stroked" icon="visibility" (pressed)="viewRun(r.id)">View</app-button>
                      <app-button variant="stroked" icon="download" (pressed)="downloadRun(r.id)">Excel</app-button></td>
                  </tr>
                }
              </tbody>
            </table></div>
            @if (runOpen(); as rv) {
              <div class="run">
                <div class="bar"><strong>{{ rv.runAt | date: 'dd MMM yyyy, HH:mm' }} · {{ rv.reason }}</strong>
                  <span class="muted"></span>
                  <app-button variant="stroked" icon="unfold_more" (pressed)="toggleAll(rv.lines ?? [])">{{ allOpen(rv.lines ?? []) ? 'Hide all charges' : 'Show all charges' }}</app-button>
                  <app-button variant="stroked" icon="close" (pressed)="runOpen.set(null)">Close</app-button></div>
                <div class="tw"><table class="t">
                  <thead><tr><th>Shipment</th><th>Booked</th><th class="n">Before</th><th class="n">After</th><th class="n">Difference</th><th>Result</th><th>Invoice</th><th></th></tr></thead>
                  <tbody>
                    @for (l of rv.lines ?? []; track l.shipmentId) {
                      <tr><td><strong>{{ l.shipmentNumber }}</strong></td><td>{{ l.bookingDate | date: 'dd MMM yyyy' }}</td>
                        <td class="n">{{ l.previousAmount == null ? '—' : '₹' + (l.previousAmount | number: '1.2-2') }}</td>
                        <td class="n">{{ l.newAmount == null ? '—' : '₹' + (l.newAmount | number: '1.2-2') }}</td>
                        <td class="n" [class.up]="(l.difference ?? 0) > 0" [class.down]="(l.difference ?? 0) < 0">{{ l.difference == null ? '—' : ((l.difference > 0 ? '+' : '') + (l.difference | number: '1.2-2')) }}</td>
                        <td><span class="pill" [attr.data-o]="l.outcome">{{ label(l.outcome) }}</span>@if (l.message) { <div class="sub">{{ l.message }}</div> }</td>
                        <td>{{ l.invoiceNumber || '—' }}@if (l.newInvoiceNumber) { <div class="sub">→ {{ l.newInvoiceNumber }}</div> }</td>
                        <td>@if (l.charges?.length) { <button type="button" class="link" (click)="toggle(l.shipmentId)">{{ open().has(l.shipmentId) ? 'Hide charges' : 'Charges' }}</button> }</td></tr>
                      @if (open().has(l.shipmentId) && l.charges?.length) {
                        <tr class="det"><td colspan="8"><ng-container *ngTemplateOutlet="breakdown; context: { $implicit: l.charges }" /></td></tr>
                      }
                    }
                  </tbody>
                </table></div>
              </div>
            }
            <p class="muted">New invoices are pending approval: check and approve them in <a routerLink="/business-customer/billing">Billing</a>.</p>
          }
        </app-card>
      }
    </div>

    <ng-template #breakdown let-charges>
      <table class="bd">
        <thead><tr><th>Charge</th><th class="n">Before</th><th class="n">After</th><th class="n">Difference</th></tr></thead>
        <tbody>
          @for (c of charges; track c.code) {
            <tr [class.bd__tot]="c.code === 'NET'" [class.bd__chg]="c.after != null && c.after !== c.before">
              <td>{{ c.label }}</td>
              <td class="n">{{ c.before | number: '1.2-2' }}</td>
              <td class="n">{{ c.after == null ? '—' : (c.after | number: '1.2-2') }}</td>
              <td class="n" [class.up]="diff(c) > 0" [class.down]="diff(c) < 0">{{ c.after == null ? '—' : ((diff(c) > 0 ? '+' : '') + (diff(c) | number: '1.2-2')) }}</td>
            </tr>
          }
        </tbody>
      </table>
    </ng-template>
  `,
  styles: [`
    app-card { display:block; margin-bottom:16px; }
    .pick { display:grid; grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr) auto; gap:16px; align-items:end; }
    .mode { margin:16px 0 0; padding:0; border:0; display:grid; gap:8px; font:400 16px var(--font-sans); }
    .mode legend { font:600 15px var(--font-sans); padding:0; margin-bottom:6px; }
    .mode label { display:flex; gap:10px; align-items:flex-start; cursor:pointer; } .mode input { margin-top:4px; }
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
    .link { background:none; border:0; padding:0; color:var(--brand-600); font:600 14px var(--font-sans); cursor:pointer; white-space:nowrap; }
    .det td { background:var(--surface-muted, #f7f7f9); }
    .bd { border-collapse:collapse; min-width:420px; font:400 15px var(--font-sans); }
    .bd th { text-align:left; font:600 13px var(--font-sans); color:var(--content-muted); padding:4px 12px; border-bottom:1px solid var(--surface-border); }
    .bd td { padding:4px 12px; border-bottom:1px dashed var(--surface-border); } .bd .n { text-align:right; }
    .bd__chg td:first-child { font-weight:600; } .bd__tot td { font-weight:700; border-top:1px solid var(--surface-border); border-bottom:0; }
    .acts { display:flex; gap:8px; } .run { margin-top:16px; }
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
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;

  protected readonly shows: { value: Show; label: string }[] = [
    { value: 'ALL', label: 'All' }, { value: 'CHANGES', label: 'Will change' }, { value: 'SKIPPED', label: 'Skipped' }];

  protected readonly customer = new FormControl<string>('', { nonNullable: true });
  protected readonly from = new FormControl<string>(monthStart(), { nonNullable: true });
  protected readonly to = new FormControl<string>(new Date().toISOString().slice(0, 10), { nonNullable: true });
  protected readonly reason = new FormControl<string>('', { nonNullable: true });

  /** The safer choice first: only what the weight round-off changes. */
  protected readonly scope = signal<RecalcScope>('ROUND_OFF');
  protected readonly customerOpts = signal<SelectOption[]>([]);
  protected readonly customerId = signal('');
  protected readonly preview = signal<RecalcPreview | null>(null);
  protected readonly runs = signal<RecalcRun[]>([]);
  protected readonly ticked = signal<Set<string>>(new Set());
  protected readonly show = signal<Show>('ALL');
  protected readonly previewing = signal(false);
  protected readonly applying = signal(false);
  /** Rows whose charges are open. */
  protected readonly open = signal<Set<string>>(new Set());
  /** The register run being looked at. */
  protected readonly runOpen = signal<RecalcRun | null>(null);

  /** The one shipment the page was opened for (from the shipment page); null = every booking of the period. */
  protected readonly only = signal<string | null>(null);
  protected readonly onlyRow = computed(() => this.preview()?.rows.find((r) => r.shipmentId === this.only()) ?? null);

  protected readonly visible = computed(() => {
    const only = this.only();
    const rows = (this.preview()?.rows ?? []).filter((r) => !only || r.shipmentId === only);
    const s = this.show();
    return s === 'ALL' ? rows : rows.filter((r) => r.outcome === s);
  });
  private readonly changeable = computed(() => (this.preview()?.rows ?? [])
    .filter((r) => r.outcome === 'CHANGES' && (!this.only() || r.shipmentId === this.only())));
  protected readonly allTicked = computed(() => this.changeable().length > 0 && this.changeable().every((r) => this.ticked().has(r.shipmentId)));
  protected readonly tickedDifference = computed(() =>
    this.changeable().filter((r) => this.ticked().has(r.shipmentId)).reduce((a, r) => a + (r.difference ?? 0), 0));
  /** Pending invoices that hold a ticked shipment: those are cancelled and raised again. */
  protected readonly pendingToReplace = computed(() => [...new Set(this.changeable()
    .filter((r) => this.ticked().has(r.shipmentId) && r.invoiceNumber && !r.invoiceApproved).map((r) => r.invoiceNumber as string))]);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Recalculate Charges' }]);
    this.customers.businessCustomers().subscribe((p) => {
      this.customerOpts.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` })));
      this.openFromLink();
    });
    this.customer.valueChanges.subscribe((raw) => {
      const id = this.customerOpts().some((o) => o.value === raw) ? raw : '';
      if (id === this.customerId()) return;
      if (this.customerId()) this.only.set(null);   // another customer picked by hand
      this.customerId.set(id);
      this.preview.set(null);
      this.loadRuns();
    });
    [this.from, this.to].forEach((c) => c.valueChanges.subscribe(() => { this.only.set(null); this.preview.set(null); }));
  }

  /** Opened from an MIS report or a shipment: its customer and dates are filled in and the preview runs at once. */
  private openFromLink(): void {
    const day = (k: string) => { const v = this.query.get(k); return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; };
    const from = day('from'), to = day('to'), customer = this.query.get('customerId');
    if (from) this.from.setValue(from);
    if (to) this.to.setValue(to);
    if (!customer) return;
    if (!this.customerOpts().some((o) => o.value === customer)) {
      this.notify.error('This customer is not an active business customer.');
      return;
    }
    this.only.set(this.query.get('shipmentId'));
    this.customer.setValue(customer);
    this.runPreview();
  }

  protected setMode(scope: RecalcScope): void {
    if (scope === this.scope()) return;
    if (this.reason.value === REASONS[this.scope()]) this.reason.setValue('');
    this.scope.set(scope);
    this.preview.set(null);
  }

  protected showEveryBooking(): void {
    this.only.set(null);
    this.tickAll(true);
  }

  protected label(o: RecalcOutcome): string { return OUTCOME_LABELS[o]; }

  protected diff(c: ChargePart): number { return Math.round(((c.after ?? 0) - c.before) * 100) / 100; }

  protected toggle(id: string): void {
    const next = new Set(this.open());
    if (next.has(id)) next.delete(id); else next.add(id);
    this.open.set(next);
  }

  protected allOpen(rows: { shipmentId: string; charges?: ChargePart[] | null }[]): boolean {
    const withCharges = rows.filter((r) => r.charges?.length);
    return withCharges.length > 0 && withCharges.every((r) => this.open().has(r.shipmentId));
  }

  protected toggleAll(rows: { shipmentId: string; charges?: ChargePart[] | null }[]): void {
    const ids = rows.filter((r) => r.charges?.length).map((r) => r.shipmentId);
    const next = new Set(this.open());
    if (this.allOpen(rows)) ids.forEach((id) => next.delete(id)); else ids.forEach((id) => next.add(id));
    this.open.set(next);
  }

  protected viewRun(id: string): void {
    this.service.run(id).subscribe({
      next: (r) => this.runOpen.set(r),
      error: (e) => this.notify.error(e?.error?.message ?? 'Could not load the recalculation.')
    });
  }

  protected runPreview(): void {
    if (!this.customerId()) return;
    this.previewing.set(true);
    const scope = this.scope();
    this.service.preview(this.customerId(), this.from.value, this.to.value, scope).subscribe({
      next: (p) => {
        this.previewing.set(false);
        if (scope !== this.scope()) return;   // the choice changed while this was loading
        if (scope === 'ROUND_OFF' && !p.roundOffOnly || scope === 'ODA' && !p.odaOnly) {
          this.notify.error('The server cannot do this choice yet. Please try again after it is updated.');
          return;
        }
        const why = REASONS[scope];
        if (why && !this.reason.value.trim()) this.reason.setValue(why);
        this.preview.set(p);
        this.tickAll(true);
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
      title: `Recalculate ${this.ticked().size} booking(s)${{ ROUND_OFF: ' for the weight round-off only', ODA: ' for ODA only', ALL: '' }[this.scope()]}?`,
      message: `Their charges change by ${diff >= 0 ? '+' : ''}₹${diff.toFixed(2)} in total.`
        + (pending.length ? ` Pending invoice(s) ${pending.join(', ')} will be cancelled and raised again.` : '')
        + ' This is recorded in each shipment\'s history and in the register.',
      confirmLabel: 'Recalculate'
    }).subscribe((ok) => {
      if (!ok) return;
      this.applying.set(true);
      this.service.apply({ customerId: p.customerId, from: p.from, to: p.to, shipmentIds: [...this.ticked()], reason: this.reason.value.trim(),
        scope: this.scope() })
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
    const cols = chargeColumns(p.rows);
    const head = ['Shipment', 'Booked', 'Status', 'Invoice', 'Invoice approved', 'Now', 'After', 'Difference', 'Result', 'Message'];
    downloadCsv(`recalculate-charges-preview-${p.from}-to-${p.to}.csv`,
      [...head, ...cols.flatMap((c) => [`${c.label} before`, `${c.label} after`])],
      p.rows.map((r: RecalcRow) => [r.shipmentNumber, r.bookingDate, r.status, r.invoiceNumber, r.invoiceNumber ? (r.invoiceApproved ? 'Yes' : 'No') : '',
        r.previousAmount, r.newAmount, r.difference, this.label(r.outcome), [r.message, ...(r.notes ?? [])].filter(Boolean).join(' '),
        ...chargeCells(r.charges, cols)]),
      [5, 6, 7, ...cols.flatMap((_, i) => [head.length + 2 * i, head.length + 2 * i + 1])]);
  }

  protected downloadRun(id: string): void {
    this.service.run(id).subscribe({
      next: (r) => {
        const lines: RecalcRunLine[] = r.lines ?? [];
        const cols = chargeColumns(lines);
        const head = ['Shipment', 'Booked', 'Before', 'After', 'Difference', 'Result', 'Message', 'Invoice', 'New invoice'];
        downloadCsv(`recalculate-charges-${r.from}-to-${r.to}-${r.runAt.slice(0, 10)}.csv`,
          [...head, ...cols.flatMap((c) => [`${c.label} before`, `${c.label} after`])],
          lines.map((l) => [l.shipmentNumber, l.bookingDate, l.previousAmount, l.newAmount, l.difference, this.label(l.outcome),
            l.message, l.invoiceNumber, l.newInvoiceNumber, ...chargeCells(l.charges, cols)]),
          [2, 3, 4, ...cols.flatMap((_, i) => [head.length + 2 * i, head.length + 2 * i + 1])]);
      },
      error: (e) => this.notify.error(e?.error?.message ?? 'Could not load the recalculation.')
    });
  }

  private loadRuns(): void {
    const id = this.customerId();
    if (!id) { this.runs.set([]); return; }
    this.service.runs(id).subscribe({ next: (r) => this.runs.set(r ?? []), error: () => this.runs.set([]) });
  }
}
