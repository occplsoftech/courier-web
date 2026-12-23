import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { NotificationService } from '@core/services/notification.service';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { BusinessCustomerService, CustomerRatesView, RateCopyPreview } from './business-customer.service';

export interface CopyRatesData { customers: SelectOption[]; fromCustomerId?: string | null; toCustomerId?: string | null; }

/** What a customer has, in words: "1 rate card (PUNE, 24 lanes), 3 extra charges". */
export function ratesText(v: CustomerRatesView, withCharges = true): string {
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const parts: string[] = [];
  if (v.cards.length) {
    parts.push(`${n(v.cards.length, 'rate card')} (${v.cards.map((c) => `${c.fromZoneCode ?? c.code}, ${n(c.lanes, 'lane')}`).join('; ')})`);
  }
  if (v.pricingZones) parts.push(n(v.pricingZones, 'pricing zone'));
  if (v.structureRates) parts.push(n(v.structureRates, 'rate structure row'));
  if (withCharges && v.extraCharges) parts.push(n(v.extraCharges, 'extra charge setting'));
  return parts.join(', ') || 'none';
}

/** Copies one business customer's rates to another. Closes with the customer copied to, or null. */
@Component({
  selector: 'app-copy-rates-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, ReactiveFormsModule, UiAutocomplete, UiButton],
  template: `
    <div class="cr">
      <h2 class="text-h2">Copy rates</h2>
      <app-autocomplete [control]="from" label="Copy from" [options]="data.customers" placeholder="Type a name or code" />
      <app-autocomplete [control]="to" label="Copy to" [options]="data.customers" placeholder="Type a name or code" />
      <label class="fld"><span>Rates start from</span>
        <input class="in" type="date" [max]="today" [formControl]="start" /></label>
      <label class="chk"><input type="checkbox" [checked]="charges()" (change)="charges.set($any($event.target).checked)" />
        <span>Also copy extra charges (fuel, FOV, COD, handling and others)</span></label>
      @if (preview(); as p) {
        @if (p.problem) { <p class="warn" role="alert">{{ p.problem }}</p> }
        @else {
          <p class="line">Will copy: {{ text(p.from) }}.</p>
          @if (replaces()) {
            <div class="warn">
              <p>{{ p.to.customerName }} already has: {{ text(p.to) }}. These will stop being used.</p>
              <label class="chk"><input type="checkbox" [checked]="replace()" (change)="replace.set($any($event.target).checked)" />
                <span>Yes, replace them</span></label>
            </div>
          }
        }
      }
      <div class="cr__actions">
        <app-button variant="stroked" (pressed)="ref.close(null)">Cancel</app-button>
        <app-button icon="content_copy" [loading]="busy()" [disabled]="!ready()" (pressed)="copy()">Copy rates</app-button>
      </div>
    </div>
  `,
  styles: [`
    .cr { padding:24px; width:520px; max-width:92vw; display:flex; flex-direction:column; gap:16px; }
    .cr__actions { display:flex; justify-content:flex-end; gap:10px; margin-top:4px; }
    .fld { display:flex; flex-direction:column; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .in { height:44px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 16px var(--font-sans); }
    .chk { display:flex; align-items:flex-start; gap:10px; font:500 16px var(--font-sans); cursor:pointer; }
    .chk input { width:20px; height:20px; margin:2px 0 0; flex:none; }
    .line { margin:0; font:400 16px var(--font-sans); }
    .warn { margin:0; padding:12px 14px; border-radius:10px; background:#fff4e0; color:#8a5300; font:500 16px var(--font-sans); }
    .warn p { margin:0 0 10px; }
  `]
})
export class CopyRatesDialog {
  readonly ref = inject(MatDialogRef<CopyRatesDialog>);
  readonly data = inject<CopyRatesData>(MAT_DIALOG_DATA);
  private readonly service = inject(BusinessCustomerService);
  private readonly notify = inject(NotificationService);

  protected readonly today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  readonly from = new FormControl(this.data.fromCustomerId ?? '', { nonNullable: true });
  readonly to = new FormControl(this.data.toCustomerId ?? '', { nonNullable: true });
  readonly start = new FormControl(this.today, { nonNullable: true });
  readonly charges = signal(true);
  readonly replace = signal(false);
  readonly busy = signal(false);
  readonly preview = signal<RateCopyPreview | null>(null);
  private asked = '';

  protected readonly replaces = computed(() => {
    const t = this.preview()?.to;
    return !!t && (t.cards.length > 0 || t.pricingZones > 0 || t.structureRates > 0 || (this.charges() && t.extraCharges > 0));
  });
  readonly ready = computed(() => !!this.preview() && !this.preview()!.problem && (!this.replaces() || this.replace()));

  constructor() {
    this.from.valueChanges.subscribe(() => this.check());
    this.to.valueChanges.subscribe(() => this.check());
    this.check();
  }

  protected text(v: CustomerRatesView): string { return ratesText(v, this.charges()); }

  /** Text being typed is not a customer yet. */
  private picked(v: string): string { return this.data.customers.some((o) => o.value === v) ? v : ''; }

  private check(): void {
    const from = this.picked(this.from.value), to = this.picked(this.to.value);
    const pair = from && to ? `${from}>${to}` : '';
    if (pair === this.asked) return;
    this.asked = pair;
    this.preview.set(null);
    this.replace.set(false);
    if (!pair) return;
    this.service.copyPreview(to, from).subscribe({
      next: (p) => { if (this.asked === pair) this.preview.set(p); },
      error: (e: HttpErrorResponse) => {
        if (this.asked !== pair) return;
        this.asked = '';
        this.notify.error(e.error?.message ?? 'Could not check the rates.');
      }
    });
  }

  copy(): void {
    if (this.busy() || !this.ready()) return;
    if (!this.start.value) { this.notify.error('Choose the start date.'); return; }
    const p = this.preview()!;
    this.busy.set(true);
    this.service.copyRates(p.to.customerId, {
      fromCustomerId: p.from.customerId, startDate: this.start.value, includeCharges: this.charges(), replace: this.replace()
    }).subscribe({
      next: () => {
        this.busy.set(false);
        this.notify.success(`Rates of ${p.from.customerName} copied to ${p.to.customerName}.`);
        this.ref.close(p.to.customerId);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not copy the rates.'); }
    });
  }
}
