import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { ShipmentActivity, ShipmentActivityKind } from '@core/models/shipment.model';
import { ShipmentService } from './shipment.service';

/** Filter groups: what a clerk looks for ("where did it go", "who got paid", "what was changed"). */
const GROUPS: Record<string, { label: string; kinds: ShipmentActivityKind[] }> = {
  movement: { label: 'Movement & delivery', kinds: ['BOOKING', 'MOVEMENT', 'DELIVERY', 'PICKUP', 'FORWARDING'] },
  money: { label: 'Payments, wallet & billing', kinds: ['PAYMENT', 'WALLET', 'BILLING'] },
  changes: { label: 'Edits, documents & POD', kinds: ['EDIT', 'DOCUMENT', 'POD', 'EWAY_BILL'] },
  contact: { label: 'Messages, tickets & follow-ups', kinds: ['MESSAGE', 'TICKET', 'FOLLOW_UP', 'EXCEPTION'] }
};

const ICONS: Record<ShipmentActivityKind, string> = {
  BOOKING: 'inventory_2', MOVEMENT: 'local_shipping', DELIVERY: 'where_to_vote', EDIT: 'edit', PAYMENT: 'payments',
  WALLET: 'account_balance_wallet', DOCUMENT: 'description', EWAY_BILL: 'receipt_long', POD: 'fact_check', MESSAGE: 'sms',
  EXCEPTION: 'report', TICKET: 'support_agent', FOLLOW_UP: 'event_repeat', BILLING: 'request_quote', PICKUP: 'hail',
  FORWARDING: 'alt_route'
};

/**
 * Activity: everything that happened to the shipment, oldest first — every status step with its branch, manifest / DRS
 * number, vehicle and user, plus edits, payments, wallet entries, e-way bill, documents, POD, hub scans, messages,
 * tickets, follow-ups, pickup and invoice. Each step names the user (employee code, role, branch, mobile; designation and
 * e-mail on hover) and, when recorded, the device and IP it was done from. Staff only: hidden when the server refuses (a customer or a delivery person).
 */
@Component({
  selector: 'app-shipment-activity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, ReactiveFormsModule, MatIconModule, UiCard, UiLoader, UiButton, UiSelect],
  template: `
    @if (!hidden()) {
      <app-card title="Activity" [subtitle]="subtitle()">
        <div class="act__bar">
          <app-select [control]="groupCtl" label="Show" [options]="groupOpts" />
          <app-button variant="stroked" icon="swap_vert" (pressed)="newestFirst.set(!newestFirst())">
            {{ newestFirst() ? 'Newest first' : 'Oldest first' }}</app-button>
          <app-button variant="stroked" icon="download" [disabled]="!shown().length" (pressed)="download()">Excel (CSV)</app-button>
        </div>
        @if (loading()) {
          <app-loader [minHeight]="120" caption="Loading activity…" />
        } @else if (!shown().length) {
          <p class="act__empty">Nothing recorded{{ groupCtl.value ? ' of this kind' : '' }}.</p>
        } @else {
          <ol class="act">
            @for (a of shown(); track $index) {
              <li class="act__row" [attr.data-kind]="a.kind">
                <span class="act__icon"><mat-icon>{{ icon(a.kind) }}</mat-icon></span>
                <div class="act__body">
                  <div class="act__head">
                    <strong class="act__title">{{ a.title }}</strong>
                    <span class="act__time">{{ a.at | date: 'dd MMM yyyy, hh:mm a' }}</span>
                  </div>
                  @if (a.details) { <p class="act__details">{{ a.details }}</p> }
                  <p class="act__meta">
                    @if (a.user) {
                      <span class="act__who" [attr.title]="contact(a)"><mat-icon>person</mat-icon>{{ who(a) }}</span>
                      @if (a.userDetails?.mobile) { <span><mat-icon>call</mat-icon>{{ a.userDetails!.mobile }}</span> }
                    }
                    @if (a.branch) { <span><mat-icon>store</mat-icon>{{ a.branch }}</span> }
                    @if (a.reference) { <span class="act__ref"><mat-icon>tag</mat-icon>{{ a.reference }}</span> }
                    @if (a.vehicle) { <span><mat-icon>directions_car</mat-icon>{{ a.vehicle }}</span> }
                    @if (a.device) { <span><mat-icon>devices</mat-icon>{{ a.device }}</span> }
                  </p>
                </div>
              </li>
            }
          </ol>
        }
      </app-card>
    }
  `,
  styles: [`
    .act__bar { display:flex; gap:12px; align-items:end; flex-wrap:wrap; margin-bottom:12px; }
    .act__bar app-select { min-width:240px; }
    .act__empty { margin:8px 0 0; color:var(--content-muted); font:400 16px var(--font-sans); }
    .act { list-style:none; margin:0; padding:0; max-height:640px; overflow-y:auto; }
    .act__row { display:flex; gap:12px; padding:12px 4px; border-bottom:1px solid var(--surface-border); }
    .act__row:last-child { border-bottom:0; }
    .act__icon { flex:none; width:36px; height:36px; border-radius:50%; display:grid; place-items:center;
      background:var(--surface-muted); color:var(--content-muted); }
    .act__row[data-kind=DELIVERY] .act__icon { background:#e7f5ec; color:#1f8a4c; }
    .act__row[data-kind=PAYMENT] .act__icon, .act__row[data-kind=WALLET] .act__icon { background:#fff4e0; color:#8a5300; }
    .act__row[data-kind=EXCEPTION] .act__icon { background:var(--danger-bg, #fdecee); color:var(--danger, #b3123a); }
    .act__body { flex:1; min-width:0; }
    .act__head { display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; }
    .act__title { font:600 16px var(--font-sans); }
    .act__time { color:var(--content-muted); font:400 14px var(--font-sans); white-space:nowrap; }
    .act__details { margin:4px 0 0; font:400 15px var(--font-sans); overflow-wrap:anywhere; }
    .act__meta { display:flex; flex-wrap:wrap; gap:6px 16px; margin:6px 0 0; color:var(--content-muted); font:400 14px var(--font-sans); }
    .act__meta span { display:inline-flex; align-items:center; gap:4px; }
    .act__meta mat-icon { font-size:16px; width:16px; height:16px; }
    .act__ref { font-weight:600; color:var(--content); }
  `]
})
export class ShipmentActivityCard implements OnInit {
  private readonly service = inject(ShipmentService);

  readonly shipmentId = input.required<string>();
  /** For the CSV file name. */
  readonly shipmentNumber = input<string>('');

  protected readonly items = signal<ShipmentActivity[]>([]);
  protected readonly loading = signal(true);
  protected readonly hidden = signal(false);
  protected readonly newestFirst = signal(false);
  protected readonly groupCtl = new FormControl<string>('', { nonNullable: true });
  private readonly group = toSignal(this.groupCtl.valueChanges, { initialValue: '' });
  protected readonly groupOpts: SelectOption[] = [{ value: '', label: 'Everything' },
    ...Object.entries(GROUPS).map(([value, g]) => ({ value, label: g.label }))];

  protected readonly shown = computed(() => {
    const g = GROUPS[this.group()];
    const list = g ? this.items().filter((a) => g.kinds.includes(a.kind)) : this.items();
    return this.newestFirst() ? [...list].reverse() : list;
  });
  protected readonly subtitle = computed(() => this.loading() ? 'Every step of this shipment'
    : `${this.items().length} step(s): who did what, when, where`);

  ngOnInit(): void {
    this.service.activity(this.shipmentId()).subscribe({
      next: (list) => { this.items.set(list ?? []); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loading.set(false); if (e.status === 403) this.hidden.set(true); }
    });
  }

  protected icon(kind: ShipmentActivityKind): string { return ICONS[kind] ?? 'radio_button_checked'; }

  /** "Ravi Patil (EMP012) · Branch manager · BANER BR": the user, their roles and home branch. */
  protected who(a: ShipmentActivity): string {
    const u = a.userDetails;
    if (!u) return a.user ?? '';
    const name = (a.user ?? u.name ?? '') + (u.employeeCode ? ` (${u.employeeCode})` : '');
    return [name, u.roles ?? u.designation, u.branch].filter((x) => !!x).join(' · ');
  }

  /** Hover text: designation and e-mail. */
  protected contact(a: ShipmentActivity): string | null {
    const u = a.userDetails;
    return u ? [u.designation, u.email].filter((x) => !!x).join(' · ') || null : null;
  }

  protected download(): void {
    const cell = (v: string | null | undefined) => `"${(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['When', 'Step', 'Details', 'By', 'Employee code', 'Role', 'User branch', 'Mobile', 'Email', 'Branch',
      'Manifest / DRS / Ref', 'Vehicle', 'Device / IP'].map(cell).join(',')];
    for (const a of this.shown()) {
      const u = a.userDetails;
      rows.push([new Date(a.at).toLocaleString('en-IN'), a.title, a.details, a.user, u?.employeeCode, u?.roles ?? u?.designation,
        u?.branch, u?.mobile, u?.email, a.branch, a.reference, a.vehicle, a.device].map(cell).join(','));
    }
    const url = URL.createObjectURL(new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `activity-${this.shipmentNumber() || this.shipmentId()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}
