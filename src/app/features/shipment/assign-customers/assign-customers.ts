import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Subject, catchError, of, switchMap, tap } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { SelectOption, UiSelect } from '@shared/components/ui-select/ui-select';
import { AssignCustomersService, AssignScope, UnassignedName, suggestCustomer } from './assign-customers.service';

interface Line { row: UnassignedName; customer: FormControl<string | null>; suggestion: SelectOption | null; }

/**
 * Assign Customers (company admin): Import Old Shipments links a customer only when the names are the same, so the other
 * shipments show no customer in the MIS. Here each consigner name is given its customer, for all its shipments at once.
 */
@Component({
  selector: 'app-assign-customers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, UiButton, UiCard, UiSelect],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Assign Customers</h1>
          <p class="text-caption">Shipments imported from the old software that have no customer, by consigner name.</p></div>
      </header>

      <app-card>
        <div class="filters">
          <label>Booked from <input type="date" [value]="scope().from" (change)="setScope({ from: val($event) })" /></label>
          <label>Booked to <input type="date" [value]="scope().to" (change)="setScope({ to: val($event) })" /></label>
          <label>Pay mode
            <select (change)="setScope({ creditOnly: val($event) === 'credit' })">
              <option value="credit" [selected]="scope().creditOnly">To Be Billed only</option>
              <option value="all" [selected]="!scope().creditOnly">All pay modes</option>
            </select></label>
        </div>
        <ul class="rules">
          <li>Only the customer is set. The sender, weight and price stay as they are.</li>
          <li>These shipments stay out of customer invoices: they were billed in the old software.</li>
          <li>If the customer has a portal login, they will see the shipments there.</li>
        </ul>
      </app-card>

      <app-card [title]="lines().length + ' name(s) · ' + total() + ' shipment(s) without a customer'"
                subtitle="Choose a customer for the names you know. Leave the others empty.">
        @if (failed()) {
          <p class="warn" role="alert">The list could not be loaded.</p>
          <app-button variant="stroked" icon="refresh" (pressed)="reload()">Try again</app-button>
        } @else if (loading()) {
          <p class="text-caption">Loading…</p>
        } @else if (!lines().length) {
          <p class="text-caption">Every imported shipment in this period has a customer.</p>
        } @else {
          @if (unusedSuggestions(); as n) {
            <div class="actions top"><app-button variant="stroked" icon="done_all" [disabled]="saving()" (pressed)="useAll()">Fill in {{ n }} suggestion(s)</app-button>
              <span class="text-caption">Suggested by similar names. Check each one before saving.</span></div>
          }
          <div class="scroll">
            <table>
              <thead><tr><th>Consigner</th><th class="num">Shipments</th><th>Booked</th><th class="cust">Customer</th></tr></thead>
              <tbody>
                @for (l of lines(); track l.row.consigner) {
                  <tr [class.dirty]="chosen().has(l.row.consigner)">
                    <td class="name">{{ l.row.consigner }}</td>
                    <td class="num">{{ l.row.shipments }}</td>
                    <td class="days">{{ l.row.firstBooked | date: 'dd-MM-yyyy' }}@if (l.row.lastBooked !== l.row.firstBooked) { <br>to {{ l.row.lastBooked | date: 'dd-MM-yyyy' }} }</td>
                    <td class="cust">
                      <app-select [control]="l.customer" [options]="options()" placeholder="Type customer name" [allowEmpty]="true" emptyLabel="None" />
                      @if (l.suggestion && !chosen().has(l.row.consigner)) {
                        <button type="button" class="sug" [disabled]="saving()" (click)="l.customer.setValue(l.suggestion.value)">Use {{ l.suggestion.label }}</button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="actions">
            <app-button icon="save" [loading]="saving()" [disabled]="!chosen().size" (pressed)="save()">Assign {{ chosenShipments() || '' }} shipment(s)</app-button>
          </div>
        }
      </app-card>
    </div>
  `,
  styles: [`
    .filters { display:flex; gap:16px; flex-wrap:wrap; }
    .filters label { display:grid; gap:6px; font:500 15px var(--font-sans); color:var(--content-fg); }
    .filters input, .filters select { height:42px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field, 8px);
      background:var(--surface); color:var(--content-fg); font:400 16px var(--font-sans); }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .actions { display:flex; align-items:center; gap:12px; margin-top:14px; flex-wrap:wrap; }
    .actions.top { margin:0 0 14px; }
    .warn { margin:0 0 12px; color:var(--danger); font:500 15px var(--font-sans); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:760px; border-collapse:collapse; font:400 15px var(--font-sans); }
    th, td { padding:8px 12px; text-align:left; vertical-align:middle; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; white-space:nowrap; }
    tbody tr:last-child td { border-bottom:0; }
    tr.dirty { background:var(--brand-50); }
    .num { text-align:right; } .days { white-space:nowrap; } .name { font-weight:600; overflow-wrap:anywhere; }
    .cust { width:46%; min-width:320px; }
    .sug { margin-top:4px; padding:4px 0; border:0; background:none; color:var(--brand-600); font:500 14px var(--font-sans); text-align:left; cursor:pointer; }
    .sug:hover { text-decoration:underline; }
  `]
})
export class AssignCustomers implements OnInit {
  private readonly api = inject(AssignCustomersService);
  private readonly customers = inject(BusinessCustomerService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(DialogService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly scope = signal<AssignScope>({ from: '', to: '', creditOnly: true });
  protected readonly lines = signal<Line[]>([]);
  protected readonly options = signal<SelectOption[]>([]);
  private readonly named = signal<{ name: string; option: SelectOption }[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  /** Consigner → the customer chosen for it. */
  protected readonly chosen = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly total = computed(() => this.lines().reduce((n, l) => n + l.row.shipments, 0));
  protected readonly chosenShipments = computed(() => this.lines().filter((l) => this.chosen().has(l.row.consigner)).reduce((n, l) => n + l.row.shipments, 0));
  protected readonly unusedSuggestions = computed(() => this.lines().filter((l) => l.suggestion && !this.chosen().has(l.row.consigner)).length);
  private readonly wanted = new Subject<void>();

  constructor() {
    this.wanted.pipe(
      tap(() => { this.loading.set(true); this.failed.set(false); }),
      switchMap(() => this.api.unassigned(this.scope()).pipe(catchError(() => of(null)))),
      takeUntilDestroyed()
    ).subscribe((rows) => {
      this.loading.set(false);
      this.failed.set(!rows);
      this.chosen.set(new Map());
      this.lines.set((rows ?? []).map((row) => this.lineOf(row)));
    });
  }

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'MIS', route: '/mis/mis' }, { label: 'Assign Customers' }]);
    this.customers.businessCustomers().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => {
        this.named.set(p.content.map((c) => ({ name: c.displayName, option: { value: c.id, label: `${c.displayName} (${c.customerCode})` } })));
        this.options.set(this.named().map((n) => n.option));
        this.lines.update((ls) => ls.map((l) => ({ ...l, suggestion: this.suggest(l.row) })));
      },
      error: () => this.notify.error('Could not load the business customers.')
    });
    this.reload();
  }

  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected reload(): void { this.wanted.next(); }
  protected setScope(s: Partial<AssignScope>): void { this.scope.update((o) => ({ ...o, ...s })); this.reload(); }

  private suggest(row: UnassignedName): SelectOption | null { return suggestCustomer(row.consigner, this.named())?.option ?? null; }

  private lineOf(row: UnassignedName): Line {
    const customer = new FormControl<string | null>(null);
    customer.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => this.chosen.update((m) => {
      const next = new Map(m);
      if (id) next.set(row.consigner, id); else next.delete(row.consigner);
      return next;
    }));
    return { row, customer, suggestion: this.suggest(row) };
  }

  protected useAll(): void {
    for (const l of this.lines()) if (l.suggestion && !l.customer.value) l.customer.setValue(l.suggestion.value);
  }

  protected save(): void {
    const scope = this.scope();
    const assignments = [...this.chosen()].map(([consigner, customerId]) => ({ consigner, customerId }));
    if (!assignments.length || this.saving()) return;
    this.dialog.confirm({
      title: 'Assign customers',
      message: `${this.chosenShipments()} shipment(s) of ${assignments.length} name(s) get the customer you chose. `
        + 'A wrong customer can then be changed only one shipment at a time, on its Edit screen.',
      confirmLabel: 'Assign'
    }).subscribe((ok) => {
      if (!ok) return;
      this.saving.set(true);
      this.api.assign(scope, assignments).subscribe({
        next: (done) => {
          this.saving.set(false);
          this.notify.success(`${done.reduce((n, d) => n + d.shipments, 0)} shipment(s) assigned.`);
          this.reload();
        },
        error: (e) => { this.saving.set(false); this.notify.error(e?.error?.message ?? 'Could not assign the customers.'); }
      });
    });
  }
}
