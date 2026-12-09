import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { ApiService } from '@core/services/api.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';

export interface ShipmentExpense { id: string; amount: number; reason: string; createdAt: string; createdBy: string | null; }
export interface ShipmentExpenseList { items: ShipmentExpense[]; total: number; billed: boolean; }

/** Who adds charges after booking (mirrors the backend's ShipmentExpenseService.WRITERS). */
const WRITERS = ['COMPANY_ADMIN', 'BRANCH_MANAGER', 'BOOKING_OPERATOR'];

/**
 * Additional charges / expenses added to a shipment after booking, each with a reason. They are billed on the
 * customer's invoice with the shipment, as entered (no GST), and lock once the shipment is invoiced.
 */
@Component({
  selector: 'app-shipment-expenses-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule, UiButton, UiCard],
  template: `
    <app-card title="Additional Charges / Expenses"
              subtitle="Added after booking, with a reason. Billed on the customer's invoice as entered (no GST).">
      @if (list(); as l) {
        @if (l.items.length) {
          <table class="ex">
            <thead><tr><th>Reason</th><th>Added</th><th class="n">Amount (₹)</th>@if (editable()) { <th></th> }</tr></thead>
            <tbody>
              @for (e of l.items; track e.id) {
                <tr><td>{{ e.reason }}</td><td class="muted">{{ e.createdAt | date: 'd MMM y, HH:mm' }}</td>
                  <td class="n">{{ e.amount | number: '1.2-2' }}</td>
                  @if (editable()) {
                    <td class="x"><button type="button" class="rm" (click)="remove(e)" [disabled]="busy()" [attr.aria-label]="'Remove ' + e.reason">
                      <mat-icon>delete</mat-icon></button></td>
                  }
                </tr>
              }
            </tbody>
            <tfoot><tr><td colspan="2"><b>Total</b></td><td class="n"><b>{{ l.total | number: '1.2-2' }}</b></td>@if (editable()) { <td></td> }</tr></tfoot>
          </table>
        } @else {
          <p class="muted">No additional charges.</p>
        }
        @if (l.billed) {
          <p class="lock"><mat-icon>lock</mat-icon>This shipment is on an invoice: its charges can no longer change.</p>
        } @else if (editable()) {
          <div class="add">
            <label class="f f--amt"><span>Amount (₹)</span>
              <input type="number" min="0.01" step="0.01" inputmode="decimal" [value]="amount()" (input)="amount.set(val($event))"
                     placeholder="0.00" aria-label="Amount" /></label>
            <label class="f f--why"><span>Reason</span>
              <input maxlength="255" [value]="reason()" (input)="reason.set(val($event))" (keydown.enter)="add()"
                     placeholder="e.g. Loading / unloading, Octroi, Extra handling" aria-label="Reason" /></label>
            <app-button icon="add" [loading]="busy()" [disabled]="!canAdd()" (pressed)="add()">Add charge</app-button>
          </div>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
        }
      } @else {
        <p class="muted">Loading…</p>
      }
    </app-card>
  `,
  styles: [`
    .ex { width:100%; border-collapse:collapse; font:400 15px var(--font-sans); }
    .ex th { text-align:left; font:600 13px var(--font-sans); color:var(--content-muted); padding:6px 8px; border-bottom:1px solid var(--surface-border); }
    .ex td { padding:8px; border-bottom:1px solid var(--surface-border); }
    .ex .n { text-align:right; white-space:nowrap; } .ex .x { width:40px; text-align:right; }
    .ex tfoot td { border-bottom:0; }
    .muted { color:var(--content-muted); }
    .rm { border:0; background:transparent; color:var(--content-muted); cursor:pointer; padding:2px; display:grid; place-items:center; }
    .rm:hover { color:var(--danger, #b3123a); }
    .add { display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap; margin-top:12px; }
    .f { display:flex; flex-direction:column; gap:4px; font:500 13px var(--font-sans); color:var(--content-muted); }
    .f input { height:42px; padding:0 10px; border:1px solid var(--surface-border); border-radius:var(--r-field, 8px); font:400 15px var(--font-sans);
      background:var(--surface); color:var(--content-fg); }
    .f--amt { width:140px; } .f--why { flex:1; min-width:220px; }
    .lock { display:flex; align-items:center; gap:6px; color:var(--content-muted); margin:10px 0 0; font-size:14px; }
    .lock mat-icon { font-size:18px; width:18px; height:18px; }
    .err { color:var(--danger, #b3123a); margin:8px 0 0; }
  `]
})
export class ShipmentExpensesCard implements OnInit {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);

  readonly shipmentId = input.required<string>();
  /** False for a cancelled shipment. */
  readonly active = input(true);

  protected readonly list = signal<ShipmentExpenseList | null>(null);
  protected readonly amount = signal('');
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly writer = this.perms.canAccess({ roles: WRITERS });
  protected readonly editable = computed(() => this.writer && this.active() && !this.list()?.billed);
  protected readonly canAdd = computed(() => Number(this.amount()) > 0 && !!this.reason().trim() && !this.busy());

  ngOnInit(): void { this.load(); }

  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }

  private path(): string { return `/shipments/${this.shipmentId()}/expenses`; }

  load(): void {
    this.api.get<ShipmentExpenseList>(this.path()).subscribe({
      next: (l) => this.list.set(l),
      error: () => this.list.set({ items: [], total: 0, billed: false })
    });
  }

  protected add(): void {
    if (!this.canAdd()) return;
    this.busy.set(true); this.error.set(null);
    this.api.post<ShipmentExpense>(this.path(), { amount: Number(this.amount()), reason: this.reason().trim() }).subscribe({
      next: () => { this.busy.set(false); this.amount.set(''); this.reason.set(''); this.notify.success('Charge added.'); this.load(); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.error.set(e.error?.message ?? 'Could not add the charge.'); }
    });
  }

  protected remove(e: ShipmentExpense): void {
    if (!window.confirm(`Remove "${e.reason}" (₹${e.amount})?`)) return;
    this.busy.set(true);
    this.api.delete<void>(`${this.path()}/${e.id}`).subscribe({
      next: () => { this.busy.set(false); this.notify.success('Charge removed.'); this.load(); },
      error: (err: HttpErrorResponse) => { this.busy.set(false); this.notify.error(err.error?.message ?? 'Could not remove the charge.'); }
    });
  }
}
