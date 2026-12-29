import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { catchError, concatMap, from, map, of, toArray } from 'rxjs';
import { NotificationService } from '@core/services/notification.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { BusinessBillingService } from '@features/business-billing/business-billing.service';
import { Billable } from './mis-report.service';

/** What one customer's ticked shipments are billed with. */
export interface BillGroup { customerId: string; customer: string; from: string; to: string; shipmentIds: string[]; }
interface BillResult { group: BillGroup; invoiceId?: string; invoiceNumber?: string; error?: string; }

/** One proforma per customer, for the days from their first to their last ticked booking. */
export function billGroups(rows: Billable[]): BillGroup[] {
  const groups = new Map<string, BillGroup>();
  for (const r of rows) {
    const g = groups.get(r.customerId);
    if (!g) {
      groups.set(r.customerId, { customerId: r.customerId, customer: r.customer || 'Customer', from: r.bookedOn, to: r.bookedOn, shipmentIds: [r.shipmentId] });
      continue;
    }
    if (r.bookedOn < g.from) g.from = r.bookedOn;
    if (r.bookedOn > g.to) g.to = r.bookedOn;
    g.shipmentIds.push(r.shipmentId);
  }
  return [...groups.values()];
}

/** Above the Unbilled Shipments table: select everything the filters leave, and bill the ticked shipments. */
@Component({
  selector: 'app-unbilled-bill-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, RouterLink, UiButton],
  template: `
    <div class="bar">
      <app-button variant="stroked" [disabled]="!billable().length" (pressed)="toggleAll()">{{ allTicked() ? 'Clear selection' : 'Select all ' + billable().length }}</app-button>
      <span data-chosen><b>{{ chosen().length }}</b> selected · ₹{{ amount() | number: '1.2-2' }}</span>
      <app-button icon="receipt_long" [loading]="generating()" [disabled]="!chosen().length" (pressed)="generate()">Generate proforma</app-button>
    </div>
    @if (results().length) {
      <ul data-results>
        @for (r of results(); track r.group.customerId) {
          <li [class.bad]="r.error">{{ r.group.customer }}:
            @if (r.invoiceId) { <a [routerLink]="['/business-customer/billing', r.invoiceId]">{{ r.invoiceNumber }}</a> ({{ r.group.shipmentIds.length }} shipment(s)) }
            @else { {{ r.error }} }</li>
        }
      </ul>
    }
  `,
  styles: [`
    .bar { display:flex; flex-wrap:wrap; gap:10px 20px; align-items:center; font:400 16px var(--font-sans); }
    ul { margin:12px 0 0; padding:12px 16px 12px 32px; border-radius:10px; background:var(--surface-muted); font:400 16px var(--font-sans); }
    a { color:var(--brand-700); font-weight:600; } .bad { color:var(--danger); }
  `]
})
export class UnbilledBillBar {
  private readonly billing = inject(BusinessBillingService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(DialogService);
  private readonly router = inject(Router);

  readonly billable = input.required<Billable[]>();
  readonly ticked = input.required<ReadonlySet<string>>();
  readonly tickedChange = output<ReadonlySet<string>>();
  /** Something was tried: the list has to be read again. */
  readonly billed = output<void>();

  protected readonly generating = signal(false);
  protected readonly results = signal<BillResult[]>([]);
  protected readonly chosen = computed(() => this.billable().filter((b) => this.ticked().has(b.shipmentId)));
  protected readonly amount = computed(() => Math.round(this.chosen().reduce((s, b) => s + (Number(b.amount) || 0), 0) * 100) / 100);
  protected readonly allTicked = computed(() => this.billable().length > 0 && this.chosen().length === this.billable().length);

  protected toggleAll(): void {
    this.tickedChange.emit(new Set(this.allTicked() ? [] : this.billable().map((b) => b.shipmentId)));
  }

  protected generate(): void {
    const groups = billGroups(this.chosen());
    if (!groups.length || this.generating()) return;
    const count = this.chosen().length;
    this.dialog.confirm({
      title: groups.length === 1 ? 'Generate the proforma?' : `Generate ${groups.length} proformas?`,
      message: groups.length === 1 ? `${count} shipment(s) of ${groups[0].customer} go on one proforma.`
        : `${count} shipments of ${groups.length} customers: one proforma for each customer.`,
      confirmLabel: 'Generate'
    }).subscribe((ok) => { if (ok) this.bill(groups); });
  }

  /** One after another: each takes the next proforma number. One failing does not stop the others. */
  private bill(groups: BillGroup[]): void {
    this.generating.set(true);
    this.results.set([]);
    from(groups).pipe(
      concatMap((group) => this.billing.generateFor(group.customerId, group.from, group.to, group.shipmentIds).pipe(
        map((i): BillResult => ({ group, invoiceId: i.id, invoiceNumber: i.invoiceNumber })),
        catchError((e) => of<BillResult>({ group, error: e?.error?.message ?? 'Could not generate the proforma.' })))),
      toArray()
    ).subscribe((results) => {
      this.generating.set(false);
      const made = results.filter((r) => r.invoiceId);
      if (made.length) this.notify.success(made.length === 1 ? `Proforma ${made[0].invoiceNumber} generated. Check it, then Create invoice.`
        : `${made.length} proformas generated.`);
      if (made.length === 1 && results.length === 1) { this.router.navigate(['/business-customer/billing', made[0].invoiceId]); return; }
      if (!made.length) this.notify.error(results[0].error!);
      this.results.set(results);
      this.billed.emit();
    });
  }
}
