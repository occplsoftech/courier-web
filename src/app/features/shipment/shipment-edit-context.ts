import { ChangeDetectionStrategy, Component, InjectionToken, Signal, WritableSignal, computed, inject, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import {
  CreateShipmentRequest, EditLock, ShipmentCharge, ShipmentEditForm, ShipmentFields, ShipmentItemRequest, ShipmentResponse, UpdateShipmentRequest
} from '@core/models/shipment.model';

/** What a booking screen hands over when it saves an edit. */
export interface EditSave {
  /** The same body the screen books with. */
  body: CreateShipmentRequest;
  /** The total the screen shows; left out when it does not work out the whole amount. */
  amount?: number | null;
  /** The charged weight (kg) of an old-software import, as the screen shows it. */
  chargeableWeight?: number | null;
  /** Work that needs the saved shipment, such as uploading the photo picked on the screen. */
  afterSave?: (saved: ShipmentResponse) => void;
}

/**
 * A saved shipment opened on the screen it was booked on. `ShipmentEdit` provides it to the booking screen it shows; on an
 * ordinary booking there is none, and the screen books as always.
 */
export interface ShipmentEditContext {
  readonly shipment: ShipmentResponse;
  readonly form: ShipmentEditForm;
  readonly charge: ShipmentCharge | null;
  /** The saved package type is Document. */
  readonly document: boolean;
  /** The saved package type is Laptop. */
  readonly laptop?: boolean;
  /** Edited above the booking screen: the branch, and for screens without their own field the date and the remarks. */
  readonly branchId: Signal<string>;
  readonly bookingDate: Signal<string>;
  readonly remarks: WritableSignal<string>;
  readonly saving: Signal<boolean>;
  readonly saveLabel: Signal<string>;
  save(edit: EditSave): void;
}

export const SHIPMENT_EDIT = new InjectionToken<ShipmentEditContext>('SHIPMENT_EDIT');

/** Why a field cannot be changed, under that field; nothing when it can, or on an ordinary booking. */
@Component({
  selector: 'app-edit-lock',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `@if (reason(); as r) { <span class="lk" [attr.data-lock]="field()"><mat-icon>lock</mat-icon>{{ r }}</span> }`,
  styles: [`
    .lk { display:inline-flex; align-items:center; gap:4px; font:500 14px var(--font-sans); color:var(--content-muted); }
    .lk mat-icon { flex:none; font-size:16px; width:16px; height:16px; }
  `]
})
export class EditLockNote {
  private readonly edit = inject(SHIPMENT_EDIT, { optional: true });
  readonly field = input.required<EditLock>();
  /** The locks, where the context is not provided (the edit page itself). */
  readonly locks = input<ShipmentEditForm['locks'] | null>(null);
  protected readonly reason = computed(() => (this.locks() ?? this.edit?.form.locks)?.[this.field()] ?? null);
}

/** What Cash and Credit Booking keep inside Remarks, taken apart again; `rest` is everything else. */
export interface BookingRemarks {
  referenceId: string; pickupAltContact: string; deliveryAltContact: string; pickupEmail: string; deliveryEmail: string; rest: string;
}
const REMARK_PARTS: [Exclude<keyof BookingRemarks, 'rest'>, string][] = [
  ['referenceId', 'Ref: '], ['pickupAltContact', 'Alt pickup: '], ['deliveryAltContact', 'Alt delivery: '],
  ['pickupEmail', 'Pickup email: '], ['deliveryEmail', 'Delivery email: ']
];

export function splitRemarks(remarks: string | null | undefined): BookingRemarks {
  const out: BookingRemarks = { referenceId: '', pickupAltContact: '', deliveryAltContact: '', pickupEmail: '', deliveryEmail: '', rest: '' };
  const rest: string[] = [];
  for (const part of (remarks ?? '').split(' · ')) {
    const hit = REMARK_PARTS.find(([key, label]) => part.startsWith(label) && !out[key]);
    if (hit) out[hit[0]] = part.slice(hit[1].length); else if (part.trim()) rest.push(part);
  }
  return { ...out, rest: rest.join(' · ') };
}

export function joinRemarks(r: BookingRemarks): string {
  return [...REMARK_PARTS.map(([key, label]) => r[key].trim() && label + r[key].trim()), r.rest.trim()].filter(Boolean).join(' · ');
}

/** A 10-digit mobile number; on an edit also the one already saved, whatever its form. */
export function contactOk(value: string, saved?: string | null): boolean {
  return /^\d{10}$/.test(value) || (!!saved && value === saved);
}

const same = (a: number | null | undefined, b: number | null | undefined) => Math.abs((a ?? 0) - (b ?? 0)) < 0.005;

/** The parcel rows without the values, for comparing what is priced. */
const parcels = (items: ShipmentItemRequest[] | undefined) => JSON.stringify((items ?? []).map((i) =>
  [i.quantity ?? 1, i.weight, i.lengthCm ?? null, i.widthCm ?? null, i.heightCm ?? null].map((n) => n === null ? null : Number(n))));

/** True when nothing that prices the shipment differs from what is saved. */
export function samePriceInputs(s: ShipmentResponse, f: ShipmentEditForm, b: CreateShipmentRequest, branchId: string, date: string): boolean {
  return b.pickupPincode === s.pickupPincode && b.deliveryPincode === s.deliveryPincode
    && (b.destinationAreaId ?? null) === (s.destinationAreaId ?? null) && b.serviceTypeId === s.serviceTypeId
    && (b.packageTypeId ?? null) === (s.packageTypeId ?? null) && b.paymentModeId === s.paymentModeId
    && (b.businessCustomerId ?? null) === (f.businessCustomerId ?? null) && same(b.declaredValue, s.declaredValue)
    && branchId === s.bookingBranchId && date === s.bookingDate && parcels(b.items) === parcels(s.items);
}

const has = <K extends keyof CreateShipmentRequest>(b: CreateShipmentRequest, key: K) => b[key] !== undefined;

/**
 * The PUT body for a booking screen's own request. A field the screen does not have (undefined in its body) keeps its saved
 * value, so opening and saving a shipment changes only what was changed on the screen.
 */
export function toUpdateRequest(ctx: Pick<ShipmentEditContext, 'shipment' | 'form' | 'branchId' | 'bookingDate'>, b: CreateShipmentRequest,
                                kept?: { amount: number; freight?: number | null; reason: string } | null, chargeableWeight?: number | null): UpdateShipmentRequest {
  const { shipment: s, form: f } = ctx;
  const branchId = ctx.branchId();
  const bookingDate = b.bookingDate || ctx.bookingDate();
  const number = (b.manualShipmentNumber ?? '').trim();
  const typed = f.systemNetAmount != null && !!f.finalAmountReason;
  const fields: ShipmentFields = {
    pickupPincode: b.pickupPincode, deliveryPincode: b.deliveryPincode, destinationAreaId: b.destinationAreaId ?? null,
    senderName: b.senderName, senderAddress: b.senderAddress, senderContact: b.senderContact,
    receiverName: b.receiverName, receiverAddress: b.receiverAddress, receiverContact: b.receiverContact,
    serviceTypeId: b.serviceTypeId, packageTypeId: b.packageTypeId ?? null, paymentModeId: b.paymentModeId,
    shipmentType: b.shipmentType ?? s.shipmentType, bookingDate,
    declaredValue: b.declaredValue ?? null, numberOfPackages: b.numberOfPackages ?? s.numberOfPackages, items: b.items,
    remarks: b.remarks ?? null,
    otherCharges: has(b, 'otherCharges') ? b.otherCharges : f.typedOtherCharges || null,
    odaCharge: b.odaCharge ?? null, freightFactorOverride: b.freightFactorOverride ?? null,
    ratePerKgOverride: has(b, 'ratePerKgOverride') ? b.ratePerKgOverride : b.serviceTypeId === s.serviceTypeId ? f.ratePerKgOverride ?? null : null,
    // Only Shipment Booking has an invoice value (always the declared value); one booked elsewhere has none.
    invoiceValue: has(b, 'invoiceValue') ? b.invoiceValue
      : s.invoiceValue == null ? null : same(b.declaredValue, s.declaredValue) ? s.invoiceValue : b.declaredValue ?? null,
    ewayBill: b.ewayBill ?? null,
    appointmentDelivery: has(b, 'appointmentDelivery') ? b.appointmentDelivery : s.appointmentDelivery || null,
    appointmentDate: has(b, 'appointmentDelivery') ? b.appointmentDate : s.appointmentDate ?? null,
    appointmentTimeSlot: has(b, 'appointmentDelivery') ? b.appointmentTimeSlot : s.appointmentTimeSlot ?? null,
    appointmentDeliveryCharge: has(b, 'appointmentDelivery') ? b.appointmentDeliveryCharge : f.appointmentDeliveryCharge || null,
    insuranceApplicable: has(b, 'insuranceApplicable') ? b.insuranceApplicable : s.insuranceApplicable || null,
    deliveryType: has(b, 'doorDeliveryCharge') ? b.deliveryType : s.deliveryType,
    doorDeliveryCharge: has(b, 'doorDeliveryCharge') ? b.doorDeliveryCharge : f.doorDeliveryCharge || null
  };
  let finalAmount = b.finalAmount ?? null;
  let finalAmountReason = b.finalAmountReason ?? null;
  let freightAmount = b.freightAmount ?? null;
  if (kept) {
    freightAmount = kept.freight ?? null;
    finalAmount = freightAmount === null ? kept.amount : null;
    finalAmountReason = kept.reason || null;
  } else if (!has(b, 'finalAmount') && typed && samePriceInputs(s, f, b, branchId, bookingDate)) {
    finalAmount = f.netAmount ?? null;
    finalAmountReason = f.finalAmountReason ?? null;
  }
  return {
    ...fields, version: s.version,
    form: {
      shipmentNumber: number || null, bookingBranchId: branchId,
      businessCustomerId: b.businessCustomerId || null,
      codAmount: has(b, 'codAmount') ? b.codAmount ?? null : s.codAmount ?? null,
      ucode: has(b, 'ucode') ? b.ucode ?? null : s.ucode ?? null,
      returnPickup: has(b, 'returnPickup') ? !!b.returnPickup : !!s.returnPickup,
      additionalCharges: b.additionalCharges ?? null,
      finalAmount, finalAmountReason, ...(freightAmount === null ? {} : { freightAmount }),
      paymentMethod: b.paymentMethod ?? null, paymentReference: b.paymentReference ?? null,
      crossing: has(b, 'crossing') ? !!b.crossing : null,
      crossingBranchIds: b.crossing ? b.crossingBranchIds ?? null : null, crossingCharge: b.crossing ? b.crossingCharge ?? null : null,
      deliveryBranchId: b.deliveryBranchId ?? null,
      ...(chargeableWeight ? { chargeableWeight } : {})
    }
  };
}

/** Whether saving may change money already invoiced, collected or paid out, so the warnings must be confirmed. */
export function moneyMayChange(ctx: Pick<ShipmentEditContext, 'shipment' | 'form'>, edit: EditSave, body: UpdateShipmentRequest): boolean {
  const { shipment: s, form: f } = ctx;
  const amount = f.priceKept ? body.form?.finalAmount ?? f.netAmount : edit.amount;
  return body.form?.freightAmount != null || amount == null || !same(amount, f.netAmount) || !same(body.form?.codAmount, s.codAmount)
    || (body.form?.businessCustomerId ?? null) !== (f.businessCustomerId ?? null) || body.paymentModeId !== s.paymentModeId;
}
