import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { InvoiceLine, InvoiceLineBookingEdit, InvoiceLineCharges } from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';

/** The charge columns the form edits, in the invoice's order. */
export const LINE_CHARGE_FIELDS: { key: keyof InvoiceLineCharges; label: string }[] = [
  { key: 'freight', label: 'Freight' }, { key: 'docket', label: 'Docket' }, { key: 'mathadi', label: 'Mathadi' },
  { key: 'packing', label: 'Packing' }, { key: 'fuel', label: 'Fuel surcharge' }, { key: 'fov', label: 'FOV' },
  { key: 'oda', label: 'ODA' }, { key: 'other', label: 'Other' }
];

/** What the form holds: the booking summary and each charge column. */
export interface LineEditValues {
  consignee: string; deliveryPincode: string; weight: number | null; pieces: number | null;
  charges: { [K in keyof InvoiceLineCharges]?: number | null }; reason: string;
}

const money = (n: unknown): number => Math.round(Number(n ?? 0) * 100) / 100;

/** The line as the form opens with it. */
export function lineEditValues(line: InvoiceLine): LineEditValues {
  const charges: LineEditValues['charges'] = {};
  for (const f of LINE_CHARGE_FIELDS) charges[f.key] = line.charges ? money(line.charges[f.key]) : null;
  return {
    consignee: line.consignee ?? '', deliveryPincode: line.destinationPincode ?? '', weight: Number(line.actualWeight),
    pieces: Number(line.quantity), charges, reason: ''
  };
}

/**
 * The request for what changed only: a field left as it was is not sent, so the server keeps it as booked (and a
 * weight change still re-prices the charges nobody touched). Null when nothing changed.
 */
export function lineEditBody(line: InvoiceLine, v: LineEditValues): InvoiceLineBookingEdit | null {
  const was = lineEditValues(line);
  const body: InvoiceLineBookingEdit = {};
  const consignee = v.consignee.trim();
  if (consignee && consignee !== was.consignee.trim()) body.consignee = consignee;
  const pin = v.deliveryPincode.trim();
  if (pin && pin !== was.deliveryPincode.trim()) body.deliveryPincode = pin;
  if (v.weight != null && Number(v.weight) !== Number(was.weight)) body.weight = Number(v.weight);
  if (v.pieces != null && Number(v.pieces) !== Number(was.pieces)) body.pieces = Number(v.pieces);
  if (line.charges) {
    const charges: NonNullable<InvoiceLineBookingEdit['charges']> = {};
    for (const f of LINE_CHARGE_FIELDS) {
      const now = v.charges[f.key];
      if (now != null && money(now) !== was.charges[f.key]) charges[f.key] = money(now);
    }
    if (Object.keys(charges).length) { body.charges = charges; body.reason = v.reason.trim() || null; }
  }
  return Object.keys(body).length ? body : null;
}

/**
 * QA IS015 (owner: "edit booking from invoice"): the ✎ form of a proforma line. It edits the booking itself —
 * consignee, destination pincode, weight, pieces and the line's charge columns — and closes with the request
 * ({@link lineEditBody}), or undefined when cancelled or nothing changed.
 */
@Component({
  selector: 'app-proforma-line-edit-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, DecimalPipe, UiButton, UiInput],
  template: `
    <form class="ple" [formGroup]="form" (ngSubmit)="submit()">
      <div>
        <h2 class="text-h2">Edit booking {{ line.shipmentNumber }}</h2>
        <p class="text-caption">Saving changes the booking itself, then this proforma follows it. A new weight or pincode
          prices the booking again; charges you type here are kept as typed (with the reason).</p>
      </div>
      <div class="ple__grid">
        <app-input class="ple__wide" [control]="c('consignee')" label="Consignee" [maxLength]="255" />
        <app-input [control]="c('deliveryPincode')" label="Destination pincode" [maxLength]="6" />
        <app-input [control]="c('weight')" label="Weight (kg)" type="number" [min]="0.001" [step]="0.001" />
        <app-input [control]="c('pieces')" label="Pieces" type="number" [min]="1" [step]="1" />
      </div>
      @if (line.charges) {
        <h3 class="ple__h">Charges (before GST)</h3>
        <div class="ple__grid">
          @for (f of fields; track f.key) {
            <app-input [control]="charge(f.key)" [label]="f.label" type="number" [min]="0" [step]="0.01" />
          }
        </div>
        <p class="ple__total">Total before GST: <strong>₹{{ total() | number: '1.2-2' }}</strong>
          @if (total() !== was) { <span class="ple__was">(was ₹{{ was | number: '1.2-2' }})</span> }</p>
        @if (chargesChanged()) {
          <app-input [control]="c('reason')" label="Reason for changing the charges" [required]="true" [maxLength]="200" />
        }
      } @else {
        <p class="text-caption">This line was billed before charges were kept by column: refresh the proforma to edit its charges.</p>
      }
      @if (error()) { <p class="ple__err">{{ error() }}</p> }
      <div class="ple__actions">
        <app-button variant="stroked" type="button" (pressed)="ref.close()">Cancel</app-button>
        <app-button type="submit" icon="save">Save booking</app-button>
      </div>
    </form>
  `,
  styles: [`
    .ple { padding:24px; width:620px; max-width:94vw; display:flex; flex-direction:column; gap:14px; }
    .ple__grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px 12px; align-items:end; }
    .ple__wide { grid-column:span 4; }
    .ple__h { margin:4px 0 0; font:600 14px var(--font-sans); }
    .ple__total { margin:0; font:400 14px var(--font-sans); } .ple__was { color:var(--content-muted); }
    .ple__err { margin:0; color:var(--danger); font:500 13px var(--font-sans); }
    .ple__actions { display:flex; justify-content:flex-end; gap:10px; }
    @media (max-width:640px){ .ple__grid { grid-template-columns:1fr 1fr; } .ple__wide { grid-column:span 2; } }
  `]
})
export class ProformaLineEditDialog {
  readonly ref = inject(MatDialogRef<ProformaLineEditDialog, InvoiceLineBookingEdit | undefined>);
  readonly line = inject<InvoiceLine>(MAT_DIALOG_DATA);
  protected readonly fields = LINE_CHARGE_FIELDS;
  private readonly start = lineEditValues(this.line);
  protected readonly was = money(LINE_CHARGE_FIELDS.reduce((s, f) => s + Number(this.start.charges[f.key] ?? 0), 0));

  readonly form = new FormGroup({
    consignee: new FormControl<string>(this.start.consignee, { nonNullable: true }),
    deliveryPincode: new FormControl<string>(this.start.deliveryPincode, { nonNullable: true }),
    weight: new FormControl<number | null>(this.start.weight),
    pieces: new FormControl<number | null>(this.start.pieces),
    reason: new FormControl<string>('', { nonNullable: true }),
    charges: new FormGroup(Object.fromEntries(LINE_CHARGE_FIELDS.map((f) =>
      [f.key, new FormControl<number | null>(this.start.charges[f.key] ?? null)])))
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  protected readonly error = signal<string | null>(null);

  protected readonly total = computed(() => {
    const ch = (this.value().charges ?? {}) as Record<string, number | null>;
    return money(LINE_CHARGE_FIELDS.reduce((s, f) => s + Number(ch[f.key] ?? 0), 0));
  });
  protected readonly chargesChanged = computed(() => {
    this.value();
    return !!lineEditBody(this.line, this.values())?.charges;
  });

  protected c(name: 'consignee' | 'deliveryPincode' | 'weight' | 'pieces' | 'reason'): FormControl {
    return this.form.get(name) as FormControl;
  }
  protected charge(key: keyof InvoiceLineCharges): FormControl {
    return this.form.get(['charges', key]) as FormControl;
  }

  private values(): LineEditValues {
    const v = this.form.getRawValue();
    return {
      consignee: v.consignee, deliveryPincode: v.deliveryPincode, weight: v.weight == null ? null : Number(v.weight),
      pieces: v.pieces == null ? null : Number(v.pieces), reason: v.reason,
      charges: v.charges as LineEditValues['charges']
    };
  }

  submit(): void {
    const v = this.values();
    const pin = v.deliveryPincode.trim();
    if (pin && !/^\d{6}$/.test(pin)) { this.error.set('The destination pincode must be 6 digits.'); return; }
    if (v.weight != null && !(v.weight > 0)) { this.error.set('The weight must be above 0.'); return; }
    if (v.pieces != null && (!Number.isInteger(v.pieces) || v.pieces < 1)) { this.error.set('Pieces must be a whole number, at least 1.'); return; }
    if (LINE_CHARGE_FIELDS.some((f) => Number(v.charges[f.key] ?? 0) < 0)) { this.error.set('A charge cannot be below 0.'); return; }
    const body = lineEditBody(this.line, v);
    if (!body) { this.ref.close(); return; }
    if (body.charges && !body.reason) { this.error.set('Enter the reason for changing the charges.'); return; }
    this.ref.close(body);
  }
}
