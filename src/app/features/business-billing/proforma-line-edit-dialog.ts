import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { InvoiceLine, InvoiceLineBookingEdit, InvoiceLineCharges, InvoiceTax } from '@core/models/customer-invoice.model';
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

/** What the form opens with. {@code values} and {@code error}: what was typed before, and why the server refused it. */
export interface LineEditData {
  line: InvoiceLine; tax?: InvoiceTax | null; returnUrl?: string; values?: LineEditValues; error?: string;
}

/** What the form closes with: the request, and what was typed (to open the form again if the server refuses it). */
export interface LineEditResult { body: InvoiceLineBookingEdit; values: LineEditValues; }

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
 * The GST of a line whose charges before GST go from {@code was} to {@code now}, as the server works it out on saving: the
 * GST it was booked with plus the invoice's GST % of the change; a line booked without GST is taxed whole on the invoice.
 */
export function lineGst(line: InvoiceLine, was: number, now: number, percent: number): number {
  const booked = Number(line.gstAmount ?? 0);
  return money(booked > 0 ? booked + (now - was) * percent / 100 : now * percent / 100);
}

/**
 * QA IS015 (owner: "edit booking from invoice"): the ✎ form of a proforma line. It edits the booking itself —
 * consignee, destination pincode, weight, pieces and every charge column, with the GST following as they are typed — and
 * closes with the request ({@link lineEditBody}), or undefined when cancelled or nothing changed.
 */
@Component({
  selector: 'app-proforma-line-edit-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, DecimalPipe, RouterLink, UiButton, UiInput],
  template: `
    <form class="ple" [formGroup]="form" (ngSubmit)="submit()">
      <div>
        <h2 class="text-h2">Edit booking {{ line.shipmentNumber }}</h2>
        <p class="text-caption">Saving changes the booking itself, then this proforma follows it. A new weight or pincode
          prices the booking again; charges you type here are kept as typed (with the reason). GST is worked out for you.</p>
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
        <dl class="ple__sum">
          <dt>Total before GST @if (total() !== was) { <span class="ple__was">(was ₹{{ was | number: '1.2-2' }})</span> }</dt>
          <dd>₹{{ total() | number: '1.2-2' }}</dd>
          @for (g of gst(); track g.label) { <dt>{{ g.label }}</dt><dd>₹{{ g.amount | number: '1.2-2' }}</dd> }
          @if (gst().length) { <dt class="ple__grand">Total with GST</dt><dd class="ple__grand">₹{{ withGst() | number: '1.2-2' }}</dd> }
        </dl>
        @if (repriced()) {
          <p class="text-caption">You changed the weight, pieces or pincode: on saving, the charges you did not type and the GST are worked out again,
            so the total can differ from this one.</p>
        }
        @if (chargesChanged()) {
          <app-input [control]="c('reason')" label="Reason for changing the charges" [required]="true" [maxLength]="200" />
        }
      } @else {
        <p class="text-caption">This line was billed before charges were kept by column: refresh the proforma to edit its charges.</p>
      }
      @if (error()) { <p class="ple__err">{{ error() }}</p> }
      <div class="ple__actions">
        <a class="ple__full" [routerLink]="['/shipments', line.shipmentId, 'edit']" [queryParams]="{ returnUrl: data.returnUrl }"
           (click)="ref.close()">Open the full booking page</a>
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
    .ple__sum { display:grid; grid-template-columns:1fr auto; gap:4px 16px; margin:0; padding:10px 14px; border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 14px var(--font-sans); } .ple__sum dd { margin:0; text-align:right; } .ple__grand { font-weight:700; }
    .ple__was { color:var(--content-muted); }
    .ple__err { margin:0; color:var(--danger); font:500 13px var(--font-sans); }
    .ple__actions { display:flex; align-items:center; justify-content:flex-end; gap:10px; }
    .ple__full { margin-right:auto; color:var(--brand-700); font:600 14px var(--font-sans); }
    @media (max-width:640px){ .ple__grid { grid-template-columns:1fr 1fr; } .ple__wide { grid-column:span 2; } }
  `]
})
export class ProformaLineEditDialog {
  readonly ref = inject(MatDialogRef<ProformaLineEditDialog, LineEditResult | undefined>);
  readonly data = inject<LineEditData>(MAT_DIALOG_DATA);
  readonly line = this.data.line;
  protected readonly fields = LINE_CHARGE_FIELDS;
  private readonly booked = lineEditValues(this.line);
  private readonly start = this.data.values ?? this.booked;
  protected readonly was = money(LINE_CHARGE_FIELDS.reduce((s, f) => s + Number(this.booked.charges[f.key] ?? 0), 0));

  readonly form = new FormGroup({
    consignee: new FormControl<string>(this.start.consignee, { nonNullable: true }),
    deliveryPincode: new FormControl<string>(this.start.deliveryPincode, { nonNullable: true }),
    weight: new FormControl<number | null>(this.start.weight),
    pieces: new FormControl<number | null>(this.start.pieces),
    reason: new FormControl<string>(this.start.reason, { nonNullable: true }),
    charges: new FormGroup(Object.fromEntries(LINE_CHARGE_FIELDS.map((f) =>
      [f.key, new FormControl<number | null>(this.start.charges[f.key] ?? null)])))
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  protected readonly error = signal<string | null>(this.data.error ?? null);

  protected readonly total = computed(() => {
    const ch = (this.value().charges ?? {}) as Record<string, number | null>;
    return money(LINE_CHARGE_FIELDS.reduce((s, f) => s + Number(ch[f.key] ?? 0), 0));
  });
  /** CGST and SGST at half the rate each, or IGST, as the invoice prints them. */
  protected readonly gst = computed<{ label: string; amount: number }[]>(() => {
    const tax = this.data.tax;
    if (tax?.gstPercent == null) return [];
    const pct = Number(tax.gstPercent);
    const gst = lineGst(this.line, this.was, this.total(), pct);
    if (!tax.intraState) return [{ label: `IGST @ ${pct}%`, amount: gst }];
    return ['CGST', 'SGST'].map((n) => ({ label: `${n} @ ${pct / 2}%`, amount: money(gst / 2) }));
  });
  protected readonly withGst = computed(() => money(this.total() + this.gst().reduce((s, g) => s + g.amount, 0)));
  protected readonly repriced = computed(() => {
    this.value();
    const b = lineEditBody(this.line, this.values());
    return b?.weight != null || b?.pieces != null || b?.deliveryPincode != null;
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
    this.ref.close({ body, values: v });
  }
}
