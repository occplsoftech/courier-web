import { atLeastKg, chargeableKg } from '@shared/utils/chargeable-weight';
import { daysFor } from './delivery-days';
import { bookingFromPincode } from '@shared/utils/booking-from-pincode';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, OnInit, WritableSignal, computed, effect, inject, signal, untracked } from '@angular/core';
import { bookingGst } from './booking-gst';
import { DecimalPipe, NgTemplateOutlet, UpperCasePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { MASTER_DEFINITIONS } from '@features/masters/master.config';
import {
  BookingChargeCode, BookingChargeService, ChargeQuoteLine, CustomerChargeSettings, customerCft, customerFov, customerFuel, describeRate, quotedAmount
} from '@features/charges-master/booking-charge.service';
import { ZoneTariffService } from '@features/zone-tariff/zone-tariff.service';
import { PincodeAreaRow } from '@core/models/master.model';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { CarrierOption, CarrierOptions, CreateShipmentRequest, EditLock, ShipmentItem, ShipmentItemRequest, ShipmentResponse } from '@core/models/shipment.model';
import { PACKAGE_KIND_LABELS, PackageKind, packageTypeOf, savedKind } from '@shared/utils/package-kind';
import { EditLockNote, SHIPMENT_EDIT, contactOk, joinRemarks, splitRemarks } from './shipment-edit-context';
import { roundTo } from './round-off';
import { ShipmentPrintService } from './shipment-print.service';
import { ShipmentService } from './shipment.service';
import { CustomerService } from '@features/customer/customer.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { CustomerAddress, CustomerResponse } from '@core/models/customer.model';
import { FreightCalculationService } from './freight-calculation.service';
import { collectionAmountError } from './collection-amount';
import { codCharge, COD_MINIMUM, COD_PERCENT, fovCharge, FOV_MINIMUM, FOV_PERCENT, isCodOption, isFreeOption } from './fov';
import { SettingsService } from '@features/settings/settings.service';
import { MatDialog } from '@angular/material/dialog';
import { CounterPaymentMethod } from '@core/models/shipment.model';
import { CounterPayment } from './components/counter-payment';
import { RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult } from './components/razorpay-qr-dialog';

/** The default when the service type sets no divisor of its own. */
const DEFAULT_VOLUMETRIC_DIVISOR = 5000;

/** One row of "pieces of the same size"; weight is per piece, in grams (as the desk is used to). */
export interface SizeRow {
  length: number | null; width: number | null; height: number | null; weightGrams: number | null; pieces: number;
  /** On an edit: the saved parcel this row came from. */
  saved?: ShipmentItem;
}

/** One service (mode of dispatch) priced for this booking. */
export interface ModeRate {
  serviceTypeId: string; label: string; total: number | null; error?: string;
  freight: number; oda: number; extras: number; gst: number; estimate: number; days: number | null; basis?: string;
  /** This service's own chargeable weight: its volumetric divisor can differ from the others'. */
  chargeable: number;
  /** A Cargo service: priced at 20 kg at least, so a lighter parcel gets the note that 20 kg costs the same. */
  cargo?: boolean;
  /** Priced at the company's default rates: a credit customer with no rate of their own for this service. Never set on a cash booking. */
  defaultRate?: boolean;
  /** Credit only: no rate is set up, but the company allows the booking. It is priced later; {@code total} is 0. */
  pending?: boolean;
}

/** Cargo is charged for at least this much: anything lighter costs the same as this. */
export const CARGO_MIN_KG = 20;

/** The modes to offer: those with charges set up (a price above 0), cheapest first, then those bookable without a rate. */
export function pricedModes(rates: ModeRate[]): ModeRate[] {
  return rates.filter((m) => m.pending || (m.total !== null && m.total > 0))
    .sort((a, b) => Number(!!a.pending) - Number(!!b.pending) || a.estimate - b.estimate);
}

/** The modes left out by {@link pricedModes}, each with why: the server's refusal, or no charges set up. By name. */
export function unavailableModes(rates: ModeRate[]): ModeRate[] {
  return rates.filter((m) => !m.pending && (m.total === null || m.total <= 0))
    .map((m) => ({ ...m, error: m.error || 'No charges set up for this destination and weight.' }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The plain "no service" line when every mode was refused because its network does not deliver to the pincode (pincode
 * master: Document / Surface / Air … serviceable = No); null for any other case (e.g. no charges set up).
 */
export function noServiceMessage(rates: ModeRate[], itemType: PackageKind | null, pincode: string,
                                 city: string | null | undefined): string | null {
  if (!rates.length || !rates.every((m) => m.total === null && /service does not deliver to pincode/i.test(m.error ?? ''))) {
    return null;
  }
  const where = city ? `${pincode} (${city})` : pincode;
  return itemType === 'DOCUMENT'
    ? `No service: documents are not delivered to ${where}. Book it as Non-Document (Parcel), or ask an admin to switch on `
      + 'Document service for this pincode in the pincode master.'
    : `No service: no delivery mode delivers parcels to ${where}.`;
}

/**
 * A pincode as the wizard resolved it: its city, the Area the freight is priced against and its zone (the Zone Tariff
 * zone pricing uses, else the pincode master's own zone). {@code areas}: every Area of the pincode, for the destination's
 * Area list.
 */
interface PincodeInfo {
  state: 'idle' | 'loading' | 'ok' | 'error'; city?: string | null; district?: string | null; areaId?: string | null;
  areaName?: string | null; zone?: string | null; region?: string | null; areas?: PincodeAreaRow[]; message?: string;
  /** A pincode on file that we do not deliver to (a new booking only): why; partner carriers are offered instead of our modes. */
  unserved?: string;
}

/** Per-piece grams × pieces, in kg. */
export function actualKg(rows: SizeRow[]): number {
  return rows.reduce((s, r) => s + ((r.weightGrams ?? 0) * (r.pieces || 0)) / 1000, 0);
}

/** L×W×H / divisor × pieces, in kg (the backend's own volumetric formula). The divisor is
 *  the service type's own (Air and Surface commonly differ), 5000 when it sets none. */
export function volumetricKg(rows: SizeRow[], divisor?: number | null): number {
  const by = divisor || DEFAULT_VOLUMETRIC_DIVISOR;
  return rows.reduce((s, r) => (r.length && r.width && r.height)
    ? s + (r.length * r.width * r.height) / by * (r.pieces || 0) : s, 0);
}

const VIEW_KEY = 'cs.domesticBooking.view';

const STEPS = ['Serviceability Check', 'Package Details', 'Mode of Dispatch', 'Shipment Details', 'Payment'] as const;
const PINCODE = /^\d{6}$/;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Domestic (CASH) Shipment — the five-step booking wizard of the earlier OCCPL portal
 * (Serviceability Check → Package Details → Mode of Dispatch → Shipment Details → Payment,
 * then an invoice preview), on this app's own services: pincode/area lookup, the
 * serviceability check, District Level Freight per service, and POST /shipments.
 * The single-page Shipment Booking (`shipment-create.ts`) stays as it is.
 * With {@link SHIPMENT_EDIT} it shows a saved shipment, and its last button saves the changes to it instead of booking.
 */
/** Charges a credit booking never adds from the client's rates on its own: each has its own rule (Appointment: only when ticked). */
const NOT_AUTOMATIC: readonly BookingChargeCode[] = ['COD', 'TO_PAY', 'INSTALLATION', 'APPOINTMENT'];

@Component({
  selector: 'app-domestic-cash-booking',
  standalone: true,
  host: { '[class.credit]': 'credit' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, NgTemplateOutlet, UpperCasePipe, MatIconModule, UiButton, CounterPayment, EditLockNote],
  template: `
    <div class="page" (keydown)="onKey($event)">
      @if (!edit) {
      <header class="page__head">
        <div>
          <h1 class="text-h1">{{ credit ? (reverse() ? 'Reverse Shipment' : 'Credit Shipment') : 'Domestic (CASH) Shipment' }}</h1>
          <p class="text-caption">{{ reverse() ? 'Pick the credit client who receives it back, then enter who it is collected from. Billed to the client (To Be Billed), nothing collected at the counter.'
            : credit ? 'Pick the credit client, then book: billed to them from their rate card' + (showRates() ? '' : ' (rates are not shown here)') + ', with no payment at the counter.'
            : view() === 'steps' ? 'Book step by step: check the pincodes, enter the packages, pick the mode, fill the addresses, take payment.' : 'Every section on one page; the summary on the right prices it as you go.' }}</p>
        </div>
      </header>
      }

      <div class="viewbar" role="radiogroup" aria-label="Page view" data-nav-skip>
        <button type="button" role="radio" class="viewbar__opt" [class.viewbar__opt--on]="view() === 'steps'" [attr.aria-checked]="view() === 'steps'" [attr.tabindex]="view() === 'steps' ? 0 : -1" (click)="setView('steps')">
          <mat-icon>view_carousel</mat-icon> Step by step
        </button>
        <button type="button" role="radio" class="viewbar__opt" [class.viewbar__opt--on]="view() === 'single'" [attr.aria-checked]="view() === 'single'" [attr.tabindex]="view() === 'single' ? 0 : -1" (click)="setView('single')">
          <mat-icon>view_agenda</mat-icon> Single page
        </button>
      </div>

      @if (!edit && !ownBranchId && bookingBranches().length) {
        <label class="f f--narrow bbranch"><span class="f__l">Booking branch</span>
          <select class="f__i" aria-label="Booking branch" [value]="pickedBranchId() ?? ''" (change)="pickBookingBranch(val($event))">
            @for (b of bookingBranches(); track b.id) { <option [value]="b.id">{{ b.label }}</option> }
          </select>
        </label>
      }

      @if (credit || edit) {
        <section class="card client" [class.client--set]="!!client()">
          <h2 class="sec"><span class="sec__num" [class.sec__num--done]="!!client()">@if (client()) { <mat-icon>check</mat-icon> } @else { <mat-icon>business</mat-icon> }</span>{{ reverse() ? 'Credit Client (Receiver)' : credit ? 'Credit Client' : 'Customer (Optional)' }}
            @if (client(); as cl) { <span class="sec__aside">{{ cl.customerCode }} {{ edit ? '' : '· billed as To Be Billed' }}</span> }</h2>
          <div class="cb">
            <input class="f__i cb__i" role="combobox" aria-label="Credit client" aria-autocomplete="list" [attr.aria-expanded]="clientListOpen()"
                   aria-controls="client-list" [attr.placeholder]="credit ? 'Type the client’s name or code…' : 'None. Type a business customer’s name or code…'" autocomplete="off"
                   [value]="clientQuery()" [disabled]="!!lock('businessCustomerId')" (input)="onClientQuery($event)" (focus)="clientListOpen.set(true)" (blur)="closeClientList()"
                   (keydown)="onClientKey($event)" data-client-input />
            @if (clientListOpen() && clientMatches().length) {
              <ul class="cb__list" id="client-list" role="listbox">
                @for (o of clientMatches(); track o.value; let k = $index) {
                  <li role="option" class="cb__opt" [class.cb__opt--hi]="k === clientHi()" [attr.aria-selected]="k === clientHi()"
                      (mousedown)="$event.preventDefault(); pickClient(o.value + '')">{{ o.label }}</li>
                }
              </ul>
            }
            @if (clientListOpen() && clientQuery() && !clientMatches().length) { <p class="f__err">No business customer matches “{{ clientQuery() }}”.</p> }
          </div>
          <app-edit-lock field="businessCustomerId" />
          @if (client(); as cl) {
            <p class="client__meta">{{ cl.displayName }} · {{ cl.mobile }}@if (cl.billingCity) { · {{ cl.billingCity }} }</p>
            @if (reverse() && returnAddresses().length > 1) {
              <label class="f rev__addr"><span class="f__l">Deliver to (client's address)</span>
                <select class="f__i" aria-label="Client delivery address" [value]="returnAddressId()" (change)="pickReturnAddress(val($event))">
                  @for (a of returnAddresses(); track a.id) { <option [value]="a.id">{{ addressText(a) }}</option> }
                </select>
              </label>
            }
          }
        </section>
      }

      @if (view() === 'steps') {
      <div class="wiz">
        <ol class="steps" aria-label="Booking steps">
          @for (label of steps; track label; let i = $index) {
            <li class="step" [class.step--done]="i < active()" [class.step--active]="i === active()" [attr.aria-current]="i === active() ? 'step' : null">
              <span class="step__dot">
                @if (i < active()) { <mat-icon>check</mat-icon> } @else { {{ i + 1 }} }
              </span>
              <span class="step__label">{{ label }}</span>
            </li>
          }
        </ol>

        <section class="card">
          @switch (active()) {
            @case (0) {
              <h2 class="card__title">What are you shipping?</h2>
              <ng-container [ngTemplateOutlet]="tService" />
            }
            @case (1) {
              <h2 class="card__title">Package Details</h2>
              <ng-container [ngTemplateOutlet]="tPackages" />
            }
            @case (2) {
              <h2 class="card__title">Select Delivery Mode</h2>
              <p class="text-caption">{{ fromInfo().city || fromPincode() }} → {{ toInfo().city || toPincode() }} · chargeable {{ weights().chargeable | number: '1.3-3' }} kg</p>
              <ng-container [ngTemplateOutlet]="tModes" />
            }
            @case (3) {
              @if (chosen(); as m) {
                <div class="chosen">
                  <span>Selected Mode of Shipment: <strong>{{ m.label }}</strong></span>
                  @if (m.pending) { <span><strong>Rate pending</strong></span> } @else if (showRates() && !kept) { <span>Rate: <strong>₹ {{ m.estimate | number: '1.0-0' }}</strong></span> }
                  <span>Time to Deliver: <strong>{{ m.days != null ? m.days + ' days' : 'N/A' }}</strong></span>
                </div>
              }
              <ng-container [ngTemplateOutlet]="tDetails" />
              @if (edit && credit) { <ng-container [ngTemplateOutlet]="tBilling" /> }
            }
            @case (4) {
              <h2 class="card__title">Payment Method</h2>
              <ng-container [ngTemplateOutlet]="tPay" />
            }
          }

          <div class="nav">
            <app-button data-nav-skip variant="text" icon="arrow_back" [disabled]="active() === 0 || busy()" (pressed)="back()">Back</app-button>
            <span class="nav__sp"></span>
            @if (credit && !edit && active() === steps.length - 1) {
              <app-button variant="stroked" icon="print" [loading]="busy()" (pressed)="next(true)" data-book-print>Book &amp; Print</app-button>
            }
            <app-button [loading]="busy() || !!edit?.saving()" (pressed)="next()">{{ active() === steps.length - 1 ? (edit ? edit.saveLabel() : credit ? 'Book' : 'Finish and Preview') : 'Next' }}</app-button>
          </div>
        </section>
      </div>
      } @else {
      <div class="sp">
        <div class="sp__main">
          <section class="card">
            <h2 class="sec"><span class="sec__num" [class.sec__num--done]="!stepError(0)">@if (!stepError(0)) { <mat-icon>check</mat-icon> } @else { 1 }</span>Serviceability</h2>
            <ng-container [ngTemplateOutlet]="tService" />
          </section>
          <section class="card">
            <h2 class="sec" data-sec="packages"><span class="sec__num" [class.sec__num--done]="!stepError(1)">@if (!stepError(1)) { <mat-icon>check</mat-icon> } @else { 2 }</span>Packages
              @if (numPieces()) { <span class="sec__aside">{{ numPieces() }} piece{{ numPieces() === 1 ? '' : 's' }}</span> }</h2>
            @if (itemType()) { <ng-container [ngTemplateOutlet]="tPackages" /> } @else { <p class="muted">Choose Document or Parcel first.</p> }
          </section>
          <section class="card">
            <h2 class="sec"><span class="sec__num" [class.sec__num--done]="!!chosen()">@if (chosen()) { <mat-icon>check</mat-icon> } @else { 3 }</span>Mode of Dispatch</h2>
            @if (ratesBlockedBy(); as reason) {
              <p class="muted" data-rates-reason>Rates show here once this is sorted: <strong>{{ reason }}</strong></p>
            } @else {
              <ng-container [ngTemplateOutlet]="tModes" />
            }
          </section>
          <section class="card">
            <h2 class="sec"><span class="sec__num" [class.sec__num--done]="!stepError(3)">@if (!stepError(3)) { <mat-icon>check</mat-icon> } @else { 4 }</span>Pickup &amp; Delivery</h2>
            <ng-container [ngTemplateOutlet]="tDetails" />
          </section>
        </div>

        <aside class="sp__side">
          <section class="card">
            <h2 class="sec">Booking Summary</h2>
            <div class="sum">
              <div class="sum__row"><span>Route</span><span>{{ fromInfo().city || fromPincode() || '—' }} → {{ toInfo().city || toPincode() || '—' }}</span></div>
              <div class="sum__row"><span>Type</span><span>{{ itemTypeLabel() }}</span></div>
              <div class="sum__row"><span>Chargeable</span><span>{{ weights().chargeable ? (weights().chargeable | number: '1.3-3') + ' kg' : '—' }}</span></div>
              <div class="sum__row"><span>Mode</span><span>{{ chosen() ? chosen()!.label + (chosen()!.days != null ? ' · ' + chosen()!.days + ' days' : '') : '—' }}</span></div>
              @if (free()) {
                <p class="sum__note" data-free-note>Free of cost (FOC): nothing is charged for this shipment.</p>
              } @else if (chosen(); as m) {
                @if (m.pending) { <p class="sum__note" data-rate-pending-note>Rate pending: No rate is set up for this client on this service. It can be booked now; it is priced and invoiced once the rate is set up.</p> }
                @if (showRates() && !kept) {
                @if (edit && amountOn() && !m.pending) {
                  <label class="sum__row sum__row--edit"><span>Freight (₹)</span>
                    <input class="f__i" type="text" inputmode="decimal" autocomplete="off" data-freight [disabled]="!!lock('finalAmount')"
                           [value]="freightText() ?? shownFreight(m).toFixed(2)" (input)="setEditedFreight($event)" /></label>
                } @else {
                  <div class="sum__row"><span>Freight</span><span>{{ m.pending ? 'Rate pending' : '₹' + (shownFreight(m) | number: '1.2-2') }}</span></div>
                }
                @if (odaOf(m)) { <div class="sum__row"><span>ODA</span><span>₹{{ odaOf(m) | number: '1.2-2' }}</span></div> }
                @if (m.extras) { <div class="sum__row"><span>Other Charges</span><span>₹{{ m.extras | number: '1.2-2' }}</span></div> }
                @if (fovApplied()) { <div class="sum__row"><span>FOV</span><span>₹{{ fov() | number: '1.2-2' }}</span></div> }
                @if (codFee()) { <div class="sum__row"><span>COD Charge</span><span>₹{{ codFee() | number: '1.2-2' }}</span></div> }
                @for (x of pickedCharges(); track x.code) { <div class="sum__row"><span>{{ x.name }}</span><span>₹{{ x.amount | number: '1.2-2' }}</span></div> }
                @if (fuel()) { <div class="sum__row"><span>Fuel Surcharge{{ typedFuel() == null ? ' ' + modeSettings()?.fuelPercent + '%' : '' }}</span><span>₹{{ fuel() | number: '1.2-2' }}</span></div> }
                @for (g of gst.lines(shownGst(m)); track g.label) { <div class="sum__row" data-gst-row><span>{{ g.label }}</span><span>₹{{ g.amount | number: '1.2-2' }}</span></div> }
                }
                @if (isCod() && codAmount()) { <div class="sum__row"><span>To collect from the receiver</span><span>₹{{ codAmount() | number: '1.0-0' }}</span></div> }
                @if (cargoNote(m)) { <p class="sum__note">Cargo: you can ship up to {{ cargoMin }} kg for this same amount.</p> }
              }
              @if (showRates() && (!kept || free())) {
                @if (amountEdited()) { <div class="sum__row"><span>System amount</span><span class="sum__was">₹{{ systemAmount() | number: '1.0-0' }}</span></div> }
                <div class="sum__tot"><span>{{ amountEdited() ? 'Final Amount' : 'Total' }}</span><span>{{ chosen()?.pending && !free() ? 'Rate pending' : chosen() ? '₹' + (finalAmount() | number: '1.0-2') : '—' }}</span></div>
              }
              @if (keptCharges(); as k) {
                <!-- A kept price (booked in the portal or the old software) is not re-priced here: show what was saved, read-only. -->
                <div data-kept-breakdown>
                  @for (x of k.lines; track $index) { <div class="sum__row"><span>{{ x.label }}</span><span>₹{{ x.amount | number: '1.2-2' }}</span></div> }
                  <div class="sum__tot"><span>Net Total</span><span>₹{{ k.net | number: '1.0-2' }}</span></div>
                  <small class="muted">Saved charges, kept as booked: not recalculated on this screen.</small>
                </div>
              }
            </div>
          </section>
          @if (edit && credit) {
            <section class="card">
              <h2 class="sec">Billing</h2>
              <ng-container [ngTemplateOutlet]="tBilling" />
            </section>
          } @else if (credit) {
            <section class="card">
              <h2 class="sec">Billing</h2>
              <p class="client__meta">{{ client() ? (reverse() ? 'Reverse shipment to ' + client()!.displayName + '. ' : '') + 'Billed to ' + client()!.displayName + ' (To Be Billed). Nothing is collected at the counter.' : 'Pick the credit client at the top.' }}</p>
            </section>
          } @else {
            <section class="card">
              <h2 class="sec">Payment</h2>
              <ng-container [ngTemplateOutlet]="tPay" />
            </section>
          }
          <div class="acts">
            @if (credit && !edit) {
              <app-button variant="stroked" icon="print" [loading]="busy()" (pressed)="previewAll(true)" data-book-print>Book &amp; Print</app-button>
            }
            <app-button [icon]="edit ? 'save' : 'check'" [loading]="busy() || !!edit?.saving()" (pressed)="previewAll()">{{ edit ? edit.saveLabel() : credit ? 'Book' : 'Preview & Book' }}</app-button>
          </div>
        </aside>
      </div>
      }

      <ng-template #tService>
              <div class="seg-row">
                <div class="seg" role="radiogroup" aria-label="Type">
                  @for (t of itemTypes; track t.value) {
                    @if (t.value !== 'LAPTOP' || hasLaptop()) {
                    <button type="button" class="seg__opt" role="radio" [attr.aria-checked]="itemType() === t.value" [attr.tabindex]="roving(itemType(), t.value, itemTypes[0].value)"
                            [class.seg__opt--on]="itemType() === t.value" (click)="setItemType(t.value)">
                      <mat-icon>{{ t.icon }}</mat-icon> {{ t.label }}
                    </button>
                    }
                  }
                </div>
 @if (!edit || credit) {
                <button type="button" class="seg__opt seg__opt--rev" data-reverse [attr.aria-pressed]="reverse()" [class.seg__opt--on]="reverse()"
                        title="Reverse shipment: the credit (TBB) client receives it; you enter the sender it is collected from"
                        (click)="setReverse(!reverse())">
                  <mat-icon>keyboard_return</mat-icon> Reverse Shipment
                </button>
                }
              </div>
              <div class="grid2">
                <label class="f"><span class="f__l">Shipment No{{ edit ? '' : ' (Optional)' }}</span>
                  <input class="f__i" data-awb [value]="awbNumber()" [disabled]="!!lock('shipmentNumber')" (input)="awbNumber.set(val($event))" [placeholder]="edit ? 'Blank keeps the number' : 'Auto-generated if left blank'" />
                  <app-edit-lock field="shipmentNumber" /></label>
                <label class="f"><span class="f__l">Reference ID</span>
                  <input class="f__i" [value]="referenceId()" (input)="referenceId.set(val($event))" /></label>
                <label class="f"><span class="f__l">Consignor (Sender) Pin code</span>
                  <span class="f__wrap">
                    <input class="f__i" inputmode="numeric" maxlength="6" [value]="fromPincode()" (input)="onPincode('from', $event)" />
                    <span class="f__adorn">{{ adorn(fromInfo()) }}</span>
                  </span>
                  @if (placeLine(fromInfo()); as pl) { <span class="f__place" data-place="from">{{ pl }}</span> }
                  @if (fromInfo().state === 'error') { <span class="f__err">{{ fromInfo().message }}</span> }
                </label>
                <label class="f"><span class="f__l">Consignee (Receiver) Pin code</span>
                  <span class="f__wrap">
                    <input class="f__i" inputmode="numeric" maxlength="6" [value]="toPincode()" (input)="onPincode('to', $event)" />
                    <span class="f__adorn">{{ adorn(toInfo()) }}</span>
                  </span>
                  @if (placeLine(toInfo()); as pl) { <span class="f__place" data-place="to">{{ pl }}</span> }
                  @if (toInfo().state === 'error') { <span class="f__err">{{ toInfo().message }}</span> }
                  @if (toInfo().unserved; as why) { <span class="f__err" data-unserved>{{ why }} Partner carriers are shown under Mode of Dispatch.</span> }
                </label>
                @if (toInfo().areas?.length) {
                  <label class="f"><span class="f__l">Consignee (Receiver) Area</span>
                    <select class="f__i" data-area-select [value]="toInfo().areaId ?? ''" (change)="selectToArea(val($event))">
                      @for (a of toInfo().areas!; track a.areaId) {
                        <option [value]="a.areaId" [selected]="a.areaId === toInfo().areaId">{{ a.areaName || a.cityName }}{{ a.primary ? ' (primary)' : '' }}{{ a.serviceable ? '' : ' — not serviceable' }}</option>
                      }
                    </select>
                  </label>
                }
              </div>
      </ng-template>

      <ng-template #tPackages>
              <label class="f f--narrow"><span class="f__l">Number of Pieces</span>
                <input class="f__i" type="number" min="1" [value]="numPieces() ?? ''" (input)="setNumPieces($event)" /></label>
              @if (itemType() === 'DOCUMENT') {
                <label class="f f--narrow"><span class="f__l">Total Weight (grams)</span>
                  <input class="f__i" type="number" min="1" [value]="docWeightGrams() ?? ''" (input)="docWeightGrams.set(num($event))" /></label>
              } @else {
                <div class="rows">
                  @for (r of rows(); track $index; let i = $index) {
                    <div class="row">
                      <label class="f"><span class="f__l">Length (cm)</span><input class="f__i" type="number" min="0" [value]="r.length ?? ''" (input)="setRow(i, 'length', $event)" /></label>
                      <label class="f"><span class="f__l">Width (cm)</span><input class="f__i" type="number" min="0" [value]="r.width ?? ''" (input)="setRow(i, 'width', $event)" /></label>
                      <label class="f"><span class="f__l">Height (cm)</span><input class="f__i" type="number" min="0" [value]="r.height ?? ''" (input)="setRow(i, 'height', $event)" /></label>
                      <label class="f"><span class="f__l">Weight (grams)</span><input class="f__i" type="number" min="0" [value]="r.weightGrams ?? ''" (input)="setRow(i, 'weightGrams', $event)" /></label>
                      <label class="f"><span class="f__l">Pieces of Same Size</span><input class="f__i" type="number" min="1" [value]="r.pieces || ''" (input)="setRow(i, 'pieces', $event)" (keydown.enter)="fillRemainder(i)" (blur)="fillRemainder(i)" /></label>
                       <button type="button" class="icon-btn" data-nav-skip [disabled]="rows().length === 1" (click)="removeRow(i)" aria-label="Remove this size"><mat-icon>delete</mat-icon></button>
                    </div>
                  }
                </div>
                <app-button data-nav-skip variant="stroked" icon="add" (pressed)="addRow()">Add Package</app-button>
              }
              @if (imported) {
                <label class="f f--narrow"><span class="f__l">Charged Weight (kg)</span>
                  <input class="f__i" type="number" min="0" step="0.001" data-charged-weight [value]="chargedKg() ?? ''" (input)="chargedKg.set(num($event))" /></label>
                <p class="muted" data-charged-note>From the old software. {{ chargedNote() }}
                  After saving a new weight, use Recalculate charges to price it.</p>
              }
              <div class="weights">
                <span>Actual: <strong>{{ weights().actual | number: '1.3-3' }} kg</strong></span>
                @if (itemType() !== 'DOCUMENT') { <span>Volumetric (÷{{ divisorFor(modeId()) }}): <strong>{{ weights().volumetric | number: '1.3-3' }} kg</strong></span> }
                <span>Chargeable: <strong>{{ weights().chargeable | number: '1.3-3' }} kg</strong>@if (minimumRaised()) { (client's minimum) }</span>
              </div>
      </ng-template>

      <ng-template #tModes>
              @if (carrierMode()) {
                <p class="no-service no-service--carrier" data-no-service>{{ toInfo().unserved ?? noService() }}{{ carriers()?.options?.length ? ' A partner carrier can deliver it: same shipment number and tracking for the customer.' : '' }}</p>
                @if (carriersLoading() && !carriers()?.options?.length) {
                  <p class="muted">Asking the partner carriers…</p>
                } @else if (carriers(); as c) {
                  @if (c.blocker) {
                    <p class="no-service" role="alert" data-carrier-blocker>{{ c.blocker }}</p>
                  } @else if (!c.options.length) {
                    <p class="muted" data-no-carrier>No partner carrier can take this booking. An admin connects carriers under Courier Integrations.</p>
                  } @else {
                    <div class="modes" role="radiogroup" aria-label="Partner carrier">
                      @for (o of c.options; track carrierKeyOf(o)) {
                        <button type="button" class="mode" role="radio" [attr.data-carrier]="o.serviceName" [attr.aria-checked]="carrierKey() === carrierKeyOf(o)"
                                [attr.tabindex]="roving(carrierKey(), carrierKeyOf(o), carrierKeyOf(c.options[0]))"
                                [class.mode--on]="carrierKey() === carrierKeyOf(o)" (click)="pickCarrier(o)">
                          <span class="mode__radio"></span>
                          <span class="mode__name">{{ o.serviceName | uppercase }}</span>
                          <span class="mode__def">Partner carrier</span>
                          @if (showRates()) { <span class="mode__meta">Rate: <strong>₹ {{ carrierRate(o).estimate | number: '1.0-0' }}</strong></span> }
                          @if (o.chargeableWeightKg) { <span class="mode__meta mode__meta--cw">Chargeable Weight: {{ o.chargeableWeightKg | number: '1.3-3' }} kg</span> }
                          <span class="mode__meta">Time to Deliver: {{ carrierDays(o) }}</span>
                          @if (o.note) { <span class="mode__note">{{ o.note }}</span> }
                        </button>
                      }
                    </div>
                  }
                  @if (c.unavailable.length) {
                    <details class="unavail" [open]="!c.options.length && !c.blocker">
                      <summary>Carriers that cannot take it ({{ c.unavailable.length }})</summary>
                      <ul>@for (u of c.unavailable; track u.providerName) { <li><strong>{{ u.providerName }}</strong> <span>{{ u.reason }}</span></li> }</ul>
                    </details>
                  }
                } @else {
                  <p class="muted">Fill in the package details to see the partner carriers.</p>
                }
              } @else if (ratesLoading() && !modes().length) {
                <p class="muted">Getting rates for every mode…</p>
              } @else if (!modes().length) {
                @if (noService(); as msg) {
                  <p class="no-service" role="alert" data-no-service>{{ msg }}</p>
                } @else {
                  <p class="muted">{{ noRates() ? 'No delivery mode has charges set up for this destination and weight.' : 'No delivery mode is set up for this company yet.' }}</p>
                }
              } @else {
                <div class="modes" role="radiogroup" aria-label="Delivery mode">
                  @for (m of modes(); track m.serviceTypeId) {
                    <button type="button" class="mode" role="radio" [attr.aria-checked]="modeId() === m.serviceTypeId" [attr.tabindex]="roving(modeId(), m.serviceTypeId, firstModeId())"
                            [class.mode--on]="modeId() === m.serviceTypeId" [disabled]="m.total === null" (click)="modeId.set(m.serviceTypeId)">
                      <span class="mode__radio"></span>
                      <span class="mode__name">{{ m.label | uppercase }}</span>
                      @if (m.defaultRate) { <span class="mode__def" data-default-rate title="No rate set up for this customer on this service — priced at the company's default rate.">Default rate</span> }
                      @if (m.pending) { <span class="mode__def" data-rate-pending title="No rate is set up for this client on this service. It can be booked now; it is priced and invoiced once the rate is set up.">Rate pending</span> }
                      @if (m.total === null) {
                        <span class="mode__err">{{ m.error }}</span>
                      } @else {
                        @if (showRates() && !kept && !m.pending) { <span class="mode__meta">Rate: <strong>₹ {{ m.estimate | number: '1.0-0' }}</strong></span> }
                        <span class="mode__meta mode__meta--cw">Chargeable Weight: {{ (imported ? weightsFor(m.serviceTypeId).chargeable : m.chargeable) | number: '1.3-3' }} kg</span>
                        <span class="mode__meta">Time to Deliver: {{ m.days != null ? m.days + ' day' + (m.days === 1 ? '' : 's') : 'N/A' }}</span>
                        @if (cargoNote(m)) { <span class="mode__note">You can ship up to {{ cargoMin }} kg for this same amount.</span> }
                      }
                    </button>
                  }
                </div>
              }
              @if (!ratesLoading() && unavailable().length) {
                <details class="unavail" [open]="!modes().length">
                  <summary>Not available for this booking ({{ unavailable().length }})</summary>
                  <ul>
                    @for (m of unavailable(); track m.serviceTypeId) {
                      <li><strong>{{ m.label | uppercase }}</strong> <span>{{ m.error }}</span></li>
                    }
                  </ul>
                </details>
              }
      </ng-template>

      <ng-template #tDetails>
              <label class="f"><span class="f__l">Package Description</span>
                <textarea class="f__i f__ta" rows="4" [value]="d()['packageDescription']" (input)="setD('packageDescription', $event)"></textarea></label>
              <label class="f f--narrow"><span class="f__l">Package Value (₹)</span>
                <input class="f__i" inputmode="numeric" [value]="d()['packageValue']" (input)="setDigits('packageValue', $event, 9)" /></label>
              <label class="f f--narrow"><span class="f__l">U Code <small class="muted">(optional)</small></span>
                <input class="f__i" data-ucode maxlength="50" [value]="d()['ucode'] ?? ''" (input)="setD('ucode', $event)" /></label>
              @if (!noFovOda()) {
              <label class="fov" data-fov>
                <input type="checkbox" [checked]="fovApplied()" [disabled]="fovAuto() || !!lock('charges')" (change)="toggleFov($any($event.target).checked)" />
                <span>Risk cover (FOV) @if (fovAuto()) { <small class="muted">· the client's own FOV, added on every booking for them</small> }
                  @else if (showRates()) { <small class="muted">· {{ fovPercent }}% of package value, minimum ₹{{ fovMin }}</small> }</span>
                @if (fovApplied() && showRates() && !kept) { <strong class="fov__amt">FOV ₹{{ fov() | number: '1.2-2' }}</strong> }
              </label>
              }
              @if (!showRates() && !kept && !edit && chosen()) {
                <div class="xc">
                  @if (fovApplied()) {
                  <div class="xc__row">
                    <span class="xc__pick"><strong>FOV amount</strong></span>
                    <span class="xc__how">{{ autoFovNote() }}. Type to change it; clear the box to go back.</span>
                    <input class="xc__amt" data-typed="fov" inputmode="decimal" [disabled]="!!lock('charges')" [value]="typedFov() ?? autoFov()" (input)="setTyped(typedFov, $event)" aria-label="FOV amount" />
                  </div>
                  }
                  <div class="xc__row">
                    <span class="xc__pick"><strong>Fuel Surcharge</strong></span>
                    <span class="xc__how">{{ modeSettings()?.fuelPercent ? modeSettings()!.fuelPercent + '% (client setting) · worked out when booked, or type the amount' : 'No fuel % set for this client · type an amount to add it' }}</span>
                    <input class="xc__amt" data-typed="fuel" inputmode="decimal" [disabled]="!!lock('charges')" [value]="typedFuel() ?? ''" (input)="setTyped(typedFuel, $event)" aria-label="Fuel surcharge" />
                  </div>
                </div>
              }
              <app-edit-lock field="charges" />
              @if (showRates() && !kept && chosen(); as m) {
                <div class="xc" data-typed-charges>
                  <h3 class="party__title">{{ noFovOda() ? 'Fuel' : 'ODA, FOV and Fuel' }} <small class="muted">· filled in for you; change the amount or type one in. Clear a box to go back to the system's.</small></h3>
                  @if (noFovOda()) { <p class="muted" data-no-fov-oda>A document has no FOV and no ODA charge.</p> } @else {
                  <div class="xc__row">
                    <span class="xc__pick"><strong>ODA Charge</strong></span>
                    <span class="xc__how">{{ m.oda ? 'ODA pincode: ₹' + (m.oda | number: '1.0-2') : 'Not an ODA pincode' }}</span>
                    <input class="xc__amt" data-typed="oda" inputmode="decimal" [disabled]="!!lock('charges')" [value]="typedOda() ?? m.oda" (input)="setTyped(typedOda, $event)" aria-label="ODA charge" />
                  </div>
                  }
                  @if (!edit) {
                  @if (!noFovOda()) {
                  <div class="xc__row">
                    <span class="xc__pick"><strong>FOV (risk cover)</strong></span>
                    <span class="xc__how">{{ autoFovNote() }}</span>
                    <input class="xc__amt" data-typed="fov" inputmode="decimal" [disabled]="!!lock('charges')" [value]="typedFov() ?? (fovApplied() ? autoFov() : 0)" (input)="setTyped(typedFov, $event)" aria-label="FOV amount" />
                  </div>
                  }
                  <div class="xc__row">
                    <span class="xc__pick"><strong>Fuel Surcharge</strong></span>
                    <span class="xc__how">{{ modeSettings()?.fuelPercent != null ? modeSettings()!.fuelPercent + '% (client setting): ₹' + (autoFuel() | number: '1.0-2') : 'No fuel % set for this client' }}</span>
                    <input class="xc__amt" data-typed="fuel" inputmode="decimal" [disabled]="!!lock('charges')" [value]="typedFuel() ?? autoFuel()" (input)="setTyped(typedFuel, $event)" aria-label="Fuel surcharge" />
                  </div>
                  }
                </div>
              }
              @if (credit) {
                <label class="fov">
                  <input type="checkbox" data-collect [checked]="isCod()" [disabled]="!!lock('codAmount') || (codMode() && !!lock('paymentModeId'))" (change)="setCreditCod($any($event.target).checked)" />
                  <span>Collect an amount from the receiver <small class="muted">· the booking stays credit; freight is billed to the client</small></span>
                </label>
                @if (isCod()) { <ng-container [ngTemplateOutlet]="tCod" /> }
              }
              @if (chargeLines()?.length && !kept) {
                <div class="xc">
                  <h3 class="party__title">Additional Charges <small class="muted">· {{ chargeSource() }} Tick what applies.</small></h3>
                  @for (l of chargeLines()!; track l.code) {
                    @if (l.code !== 'COD' || isCod()) {
                      <div class="xc__row">
                        <label class="xc__pick"><input type="checkbox" [checked]="chargeOn(l.code)" [disabled]="autoCharge(l.code) || !!lock('charges')" (change)="toggleCharge(l.code, $any($event.target).checked)" />
                          <strong>{{ l.name }}</strong>@if (autoCharge(l.code)) { <span class="xc__tag">client rate · auto</span> }</label>
                        @if (showRates() || chargeOn(l.code)) {
                        <span class="xc__how">@if (l.active === false) { Not set in the Charges Master · type the amount } @else { {{ describeCharge(l) }} }@if (l.customerRate) { <span class="xc__tag">customer</span> }
                          @if (hidesAmount(l)) { · worked out when booked, or type the amount }
                          @if (needsAmount(l)) { <strong class="xc__need">Not added until an amount is typed</strong> }</span>
                        @if (l.code === 'COD' && l.active !== false) { @if (showRates()) { <span class="xc__amt xc__amt--ro">₹{{ l.amount | number: '1.2-2' }}</span> } }
                        @else {
                          <input class="xc__amt" inputmode="decimal" [attr.data-charge]="l.code" [disabled]="!chargeOn(l.code) || !!lock('charges')" [value]="needsAmount(l) || hidesAmount(l) ? '' : chargeAmount(l)"
                                 (input)="setChargeAmount(l.code, $event)" [attr.aria-label]="l.name + ' amount'" />
                        }
                        }
                      </div>
                    }
                  }
                </div>
              }
              <div class="grid2 parties">
                @for (side of sides; track side.key) {
                  <div>
                    <h3 class="party__title">{{ side.title }}</h3>
                    <label class="f"><span class="f__l">Name</span><input class="f__i" [value]="d()[side.key + 'Name']" (input)="setD(side.key + 'Name', $event)" /></label>
                    <label class="f"><span class="f__l">{{ side.title.split(' ')[0] }} Address</span><input class="f__i" [value]="oneLine(d()[side.key + 'Address'])" (input)="setD(side.key + 'Address', $event)" /></label>
                    <div class="grid2">
                      <label class="f"><span class="f__l">Pin code</span><input class="f__i" readonly [value]="side.key === 'pickup' ? fromPincode() : toPincode()" /></label>
                      <label class="f"><span class="f__l">Zone</span><input class="f__i" readonly [value]="(side.key === 'pickup' ? fromInfo() : toInfo()).zone || 'Not set'" /></label>
                      @if (side.key === 'delivery' && toInfo().areas?.length) {
                        <label class="f"><span class="f__l">Delivery Area</span>
                          <select class="f__i" [value]="toInfo().areaId ?? ''" (change)="selectToArea(val($event))">
                            @for (a of toInfo().areas!; track a.areaId) {
                              <option [value]="a.areaId" [selected]="a.areaId === toInfo().areaId">{{ a.areaName || a.cityName }}{{ a.primary ? ' (primary)' : '' }}{{ a.serviceable ? '' : ' — not serviceable' }}</option>
                            }
                          </select>
                        </label>
                      } @else {
                        <label class="f"><span class="f__l">{{ side.title.split(' ')[0] }} Area</span><input class="f__i" readonly [value]="(side.key === 'pickup' ? fromInfo() : toInfo()).areaName ?? ''" /></label>
                      }
                      <label class="f"><span class="f__l">{{ side.title.split(' ')[0] }} City</span><input class="f__i" readonly [value]="(side.key === 'pickup' ? fromInfo() : toInfo()).city ?? ''" /></label>
                      <label class="f"><span class="f__l">District</span><input class="f__i" readonly [value]="(side.key === 'pickup' ? fromInfo() : toInfo()).district ?? ''" /></label>
                    </div>
                    <label class="f"><span class="f__l">{{ side.title.split(' ')[0] }} Contact Number</span><input class="f__i" inputmode="numeric" maxlength="10" [value]="d()[side.key + 'Contact']" (input)="setDigits(side.key + 'Contact', $event, 10)" /></label>
                    <label class="f"><span class="f__l">Alternate {{ side.title.split(' ')[0] }} Contact Number (Optional)</span><input class="f__i" inputmode="numeric" maxlength="10" [value]="d()[side.key + 'AltContact']" (input)="setDigits(side.key + 'AltContact', $event, 10)" /></label>
                    <label class="f"><span class="f__l">{{ side.title.split(' ')[0] }} Email (Optional)</span><input class="f__i" type="email" [value]="d()[side.key + 'Email']" (input)="setD(side.key + 'Email', $event)" /></label>
                  </div>
                }
              </div>
      </ng-template>

      <ng-template #tAmount>
              @if (amountOn() && chosen() && !chosen()!.pending) {
                <div class="amt">
                  <label class="f f--narrow"><span class="f__l">Final Amount (₹)</span>
                    <input class="f__i amt__i" type="text" inputmode="decimal" autocomplete="off" data-final-amount [disabled]="!!lock('finalAmount')"
                           [class.f__i--bad]="!!amountError() && !freightText() && !amountError()!.startsWith('Enter the reason')"
                           [value]="amountText() ?? systemAmount()" (input)="setEditedAmount($event)" /></label>
                  <p class="amt__hint">System amount ₹{{ systemAmount() | number: '1.0-0' }} · allowed ₹{{ amountMin() | number: '1.0-2' }} – ₹{{ amountMax() | number: '1.0-2' }}
                    @if (amountEdited()) { · <button type="button" class="amt__reset" (click)="resetAmount()">Use system amount</button> }</p>
                  @if (amountEdited()) {
                    <label class="f"><span class="f__l">Reason for changing the amount</span>
                      <input class="f__i" maxlength="255" data-amount-reason [class.f__i--bad]="amountError()?.startsWith('Enter the reason')"
                             [value]="amountReason()" (input)="amountReason.set(val($event))" /></label>
                  }
                  <app-edit-lock field="finalAmount" />
                  @if (amountError(); as ae) { <span class="f__err">{{ ae }}</span> }
                </div>
              }
      </ng-template>

      <ng-template #tBilling>
              <label class="f"><span class="f__l">Payment Mode</span>
                <select class="f__i" data-edit-paymode [disabled]="!!lock('paymentModeId')" [value]="paymentModeId() ?? ''" (change)="paymentModeId.set(val($event))">
                  @for (p of paymentOptions(); track p.value) { <option [value]="p.value" [selected]="p.value === paymentModeId()">{{ p.label }}</option> }
                </select>
                <app-edit-lock field="paymentModeId" /></label>
              <ng-container [ngTemplateOutlet]="tAmount" />
      </ng-template>

      <ng-template #tPay>
              <ng-container [ngTemplateOutlet]="tAmount" />
              <div class="pay" role="radiogroup" aria-label="Payment method">
                @for (p of paymentOptions(); track p.value) {
                  <button type="button" class="mode mode--row" role="radio" [attr.aria-checked]="paymentModeId() === p.value" [attr.tabindex]="roving(paymentModeId(), p.value + '', paymentOptions()[0]?.value + '')"
                          [class.mode--on]="paymentModeId() === p.value" [disabled]="!!lock('paymentModeId')" (click)="paymentModeId.set(p.value + '')">
                    <span class="mode__radio"></span><span class="mode__name">{{ p.label }}</span>
                  </button>
                }
              </div>
              <app-edit-lock field="paymentModeId" />
              @if (isCod()) { <ng-container [ngTemplateOutlet]="tCod" /> }
              @if (isPaidMode() && lock('paymentMethod')) {
                <p class="client__meta">Customer paid by {{ payMethodLabel() }}. <app-edit-lock field="paymentMethod" /></p>
              } @else if (isPaidMode() && !kept) {
                <app-counter-payment [amount]="finalAmount()" [upiId]="upiId()" [payeeName]="upiPayee()" [showQr]="false"
                  [note]="'Courier ' + (awbNumber().trim() || 'booking')" [(method)]="payMethod" [(reference)]="payRef" />
                @if (payMethod() === 'UPI_QR' && !edit) {
                  <label class="f f--narrow"><span class="f__l">Paid into (company admin) <b class="req">*</b></span>
                    <select class="f__i" data-upi-admin [value]="upiReceivedBy() ?? ''" (change)="upiReceivedBy.set($any($event.target).value || null)">
                      <option value="">Choose whose QR/UPI</option>
                      @for (a of upiAdmins(); track a.userId) { <option [value]="a.userId">{{ a.name }}</option> }
                    </select></label>
                  <p class="muted">Not debited from the wallet: it stays as your outstanding cash until that admin approves it.</p>
                }
              }
      </ng-template>

      <ng-template #tCod>
              <label class="f f--narrow cod"><span class="f__l">{{ credit ? 'Amount to collect (₹)' : 'COD Collection Amount (₹)' }}</span>
                <input class="f__i" inputmode="numeric" data-cod [value]="codAmount()" [disabled]="!!lock('codAmount')" (input)="setCodAmount($event)" />
                <app-edit-lock field="codAmount" /></label>
              @if (collectError(); as ce) { <p class="f__err" data-collect-error>{{ ce }}</p> }
              <p class="cod__hint">The rider collects this from the consignee for the shipper.@if (showRates() && !kept) { COD charge {{ codRule() }}@if (codFee()) {: <strong>₹{{ codFee() | number: '1.2-2' }}</strong>}}</p>
      </ng-template>

      @if (weightAsk()) {
        <div class="ovl" (click)="answerWeight(false)" (keydown.escape)="answerWeight(false)">
          <div class="inv inv--sm" role="alertdialog" aria-modal="true" aria-labelledby="wt-title" (click)="$event.stopPropagation()">
            <h2 id="wt-title" class="inv__title">Confirm Weight</h2>
            <p class="wt__msg">Are you sure you want to ship actual weight <strong>{{ weights().actual | number: '1.2-2' }} kg</strong>?</p>
            <div class="nav">
              <app-button data-nav-skip variant="text" (pressed)="answerWeight(false)">No</app-button>
              <span class="nav__sp"></span>
              <app-button data-autofocus icon="check" (pressed)="answerWeight(true)">Yes</app-button>
            </div>
          </div>
        </div>
      }

      @if (booked(); as b) {
        <div class="ovl">
          <div class="inv inv--sm" role="alertdialog" aria-modal="true" aria-labelledby="awb-title">
            <h2 id="awb-title" class="inv__title">Air Way Bill Generated</h2>
            <p class="wt__msg">Shipment No: <strong class="awb">{{ b.number }}</strong></p>
            <p class="client__meta">Booked for {{ client()?.displayName }}.</p>
            <div class="nav">
              <app-button data-nav-skip variant="text" (pressed)="finishInscan()">Finish Inscan</app-button>
              <span class="nav__sp"></span>
              <app-button data-autofocus icon="add" (pressed)="continueInscan()">Continue Inscan</app-button>
            </div>
          </div>
        </div>
      }

      @if (previewOpen()) {
        <div class="ovl" (click)="previewOpen.set(false)" (keydown.escape)="previewOpen.set(false)">
          <div class="inv" role="dialog" aria-modal="true" aria-labelledby="inv-title" (click)="$event.stopPropagation()">
            <h2 id="inv-title" class="inv__title">Invoice Preview</h2>
            <div class="inv__grid">
              <div><h4>From</h4><p><strong>{{ d()['pickupName'] }}</strong></p><p>{{ d()['pickupAddress'] }}</p><p>{{ fromInfo().areaName ? fromInfo().areaName + ', ' : '' }}{{ fromInfo().city }} – {{ fromPincode() }}{{ fromInfo().zone ? ' · Zone ' + fromInfo().zone : '' }}</p><p>{{ d()['pickupContact'] }}</p></div>
              <div><h4>To</h4><p><strong>{{ d()['deliveryName'] }}</strong></p><p>{{ d()['deliveryAddress'] }}</p><p>{{ toInfo().areaName ? toInfo().areaName + ', ' : '' }}{{ toInfo().city }} – {{ toPincode() }}{{ toInfo().zone ? ' · Zone ' + toInfo().zone : '' }}</p><p>{{ d()['deliveryContact'] }}</p></div>
            </div>
            <table class="inv__t">
              <tbody>
                <tr><td>Type</td><td>{{ itemTypeLabel() }}</td></tr>
                @if (awbNumber()) { <tr><td>Shipment No</td><td>{{ awbNumber() }}</td></tr> }
                @if (referenceId()) { <tr><td>Reference ID</td><td>{{ referenceId() }}</td></tr> }
                <tr><td>Pieces</td><td>{{ numPieces() }}</td></tr>
                <tr><td>Chargeable Weight</td><td>{{ weights().chargeable | number: '1.3-3' }} kg</td></tr>
                <tr><td>Mode</td><td>{{ chosen()?.label }}</td></tr>
                <tr><td>Description</td><td>{{ d()['packageDescription'] }}</td></tr>
                <tr><td>Package Value</td><td>₹ {{ d()['packageValue'] }}</td></tr>
                @if ((d()['ucode'] ?? '').trim(); as u) { <tr><td>U Code</td><td>{{ u }}</td></tr> }
                <tr><td>Payment</td><td>{{ paymentLabel() }}@if (isPaidMode()) { · {{ payMethodLabel() }}@if (payMethod() === 'UPI_QR' && upiAdminName()) { → {{ upiAdminName() }} } }</td></tr>
                @if (free()) {
                  <tr class="inv__total"><td>Total</td><td>₹ 0</td></tr>
                } @else if (chosen(); as m) {
                  <tr><td>Freight</td><td>₹ {{ shownFreight(m) | number: '1.2-2' }}</td></tr>
                  @if (odaOf(m)) { <tr><td>ODA</td><td>₹ {{ odaOf(m) | number: '1.2-2' }}</td></tr> }
                  @if (m.extras) { <tr><td>Other Charges</td><td>₹ {{ m.extras | number: '1.2-2' }}</td></tr> }
                  @if (fovApplied()) { <tr><td>FOV (risk cover)</td><td>₹ {{ fov() | number: '1.2-2' }}</td></tr> }
                  @if (codFee()) { <tr><td>COD Charge</td><td>₹ {{ codFee() | number: '1.2-2' }}</td></tr> }
                  @for (x of pickedCharges(); track x.code) { <tr><td>{{ x.name }}</td><td>₹ {{ x.amount | number: '1.2-2' }}</td></tr> }
                  @if (fuel()) { <tr><td>Fuel Surcharge{{ typedFuel() == null ? ' ' + modeSettings()?.fuelPercent + '%' : '' }}</td><td>₹ {{ fuel() | number: '1.2-2' }}</td></tr> }
                  @for (g of gst.lines(shownGst(m)); track g.label) { <tr><td>{{ g.label }}</td><td>₹ {{ g.amount | number: '1.2-2' }}</td></tr> }
                  @if (amountEdited()) {
                    <tr><td>System amount</td><td>₹ {{ systemAmount() | number: '1.0-0' }}</td></tr>
                    <tr class="inv__total"><td>Final Amount</td><td>₹ {{ finalAmount() | number: '1.0-2' }}</td></tr>
                    <tr><td>Reason</td><td>{{ amountReason() }}</td></tr>
                  } @else {
                    <tr class="inv__total"><td>Total</td><td>₹ {{ totalOf(m) | number: '1.0-0' }}</td></tr>
                  }
                  @if (isCod() && codAmount()) { <tr><td>To collect from the receiver</td><td>₹ {{ codAmount() | number: '1.0-0' }}</td></tr> }
                }
              </tbody>
            </table>
            <p class="text-caption">{{ amountEdited() ? 'The final amount you typed is what is booked and collected; freight and GST are adjusted to it.' : 'The final amount is worked out again when the shipment is booked.' }}</p>
            <div class="nav">
              <app-button data-nav-skip variant="text" [disabled]="busy()" (pressed)="previewOpen.set(false)">Close</app-button>
              <span class="nav__sp"></span>
              <app-button variant="stroked" icon="print" [loading]="busy()" [disabled]="!!amountError()" (pressed)="confirm(true)" data-book-print>Book &amp; Print</app-button>
              <app-button data-autofocus icon="check" [loading]="busy()" [disabled]="!!amountError()" (pressed)="confirm()">Book</app-button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .client { margin-bottom: 4px; gap: 10px; }
    .acts { display: flex; flex-wrap: wrap; gap: 10px; }
    .client--set { border-color: var(--occpl-color-success); }
    .rev__addr { margin-top: 10px; }
    .client__meta { margin: 0; font: 400 16px var(--font-sans); color: var(--content-muted); }
    .cb { position: relative; max-width: 560px; }
    .cb__list { position: absolute; z-index: 20; left: 0; right: 0; top: calc(100% + 4px); margin: 0; padding: 4px; list-style: none;
      background: var(--surface); border: 1px solid var(--surface-border); border-radius: 10px; box-shadow: var(--occpl-shadow-sm, 0 6px 20px rgba(0,0,0,.12)); max-height: 280px; overflow: auto; }
    .cb__opt { padding: 9px 12px; border-radius: 8px; cursor: pointer; font: 400 17px var(--font-sans); color: var(--content-fg); }
    .cb__opt--hi { background: var(--brand-50); color: var(--brand-700); }
    .awb { font-size: 23px; letter-spacing: .02em; }
    .viewbar { display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--surface); border: 1px solid var(--surface-border); align-self: flex-start; }
    .viewbar__opt { display: inline-flex; align-items: center; gap: 6px; border: 0; background: transparent; cursor: pointer; padding: 8px 16px; border-radius: 999px;
      font: 500 16px var(--font-sans); color: var(--content-muted); }
    .viewbar__opt mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .viewbar__opt--on { background: var(--brand-600); color: #fff; }
    .sp { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 18px; align-items: start; }
    .sp__main { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .sp__side { position: sticky; top: 16px; display: flex; flex-direction: column; gap: 14px; }
    .sp__side app-button { display: block; }
    .sp__side ::ng-deep .app-btn { width: 100%; height: 50px; justify-content: center; }
    .sp .modes { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); }
    .sec { display: flex; align-items: center; gap: 10px; margin: 0; font: 600 19px var(--font-sans); color: var(--content-fg); }
    .sec__num { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font: 600 16px var(--font-sans); background: var(--brand-600); color: #fff; flex-shrink: 0; }
    .sec__num mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .sec__num--done { background: var(--occpl-color-success); }
    .sec__aside { margin-left: auto; font: 400 16px var(--font-sans); color: var(--content-muted); }
    .sum { display: flex; flex-direction: column; }
    .sum__row { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--surface-border); font: 400 16px var(--font-sans); color: var(--content-fg); }
    .sum__row--edit { align-items: center; }
    .sum__row--edit .f__i { width: 140px; text-align: right; }
    .sum__row span:first-child { color: var(--content-muted); }
    .sum__row span:last-child { text-align: right; }
    .sum__tot { display: flex; justify-content: space-between; padding-top: 10px; font: 700 25px var(--font-sans); color: var(--content-fg); }
    .wiz { width: 100%; max-width: 960px; margin: 0 auto; box-sizing: border-box; display: flex; flex-direction: column; gap: 20px; }
    .steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5, 1fr); }
    .step { position: relative; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; }
    .step:not(:first-child)::before { content: ''; position: absolute; top: 15px; right: 50%; width: 100%; height: 2px; background: var(--surface-border); z-index: 0; }
    .step--done:not(:first-child)::before, .step--active:not(:first-child)::before { background: var(--brand-600); }
    .step__dot { position: relative; z-index: 1; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center;
      font: 600 16px var(--font-sans); background: var(--surface); color: var(--content-muted); border: 2px solid var(--surface-border); }
    .step__dot mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .step--active .step__dot, .step--done .step__dot { background: var(--brand-600); border-color: var(--brand-600); color: #fff; }
    .step__label { font: 500 15px var(--font-sans); color: var(--content-muted); }
    .step--active .step__label { color: var(--content-fg); font-weight: 600; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: 12px; padding: 24px; display: flex; flex-direction: column; gap: 14px; }
    .card__title { font: 600 21px var(--font-sans); color: var(--content-fg); margin: 0; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 20px; }
    .f { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .f--narrow { max-width: 280px; }
    /* Credit Shipment: dark field borders, same as Quick Booking. The cash screen keeps the light ones. */
    :host(.credit) { --field-border: 1px solid var(--content-muted); }
    .bbranch { margin: 0 0 16px; }
    .f__l { font: 500 15px var(--font-sans); color: var(--content-muted); }
    .f__wrap { position: relative; display: flex; }
    .f__i { width: 100%; box-sizing: border-box; border: var(--field-border, 1px solid var(--surface-border)); border-radius: var(--r-field, 8px); padding: 10px 12px;
      font: 400 17px var(--font-sans); color: var(--content-fg); background: var(--surface); outline: 0; }
    .f__i:focus { border-color: var(--brand-600); box-shadow: 0 0 0 3px var(--brand-50); }
    .f__i[readonly] { background: var(--surface-muted, var(--brand-50)); color: var(--content-muted); }
    .f__wrap .f__i { padding-right: 160px; }
    .f__adorn { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); font: 600 16px var(--font-sans); color: var(--brand-700);
      max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .f__ta { resize: vertical; }
    .f__err { font: 500 15px var(--font-sans); color: var(--danger); }
    .f__place { font: 500 15px var(--font-sans); color: var(--brand-700); }
    .amt { display: grid; gap: 8px; margin: 0 0 18px; padding: 14px 16px; border: 1px solid var(--surface-border); border-radius: 12px; background: var(--surface); }
    .amt__i { font: 600 20px var(--font-sans); }
    .f__i--bad { border-color: var(--danger, #b3123a) !important; box-shadow: 0 0 0 2px var(--danger-bg, #fdecee); }
    .amt__hint { margin: 0; font: 400 15px var(--font-sans); color: var(--content-muted); }
    .amt__reset { border: 0; background: none; padding: 0; color: var(--brand-700); font: 600 15px var(--font-sans); cursor: pointer; text-decoration: underline; }
    .sum__was { text-decoration: line-through; color: var(--content-muted); }
    .seg { display: inline-flex; gap: 8px; }
    .seg-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .seg__opt { display: inline-flex; align-items: center; gap: 8px; padding: 10px 18px; border-radius: 999px; cursor: pointer;
      border: 1px solid var(--surface-border); background: var(--surface); font: 500 17px var(--font-sans); color: var(--content-fg); }
    .seg__opt mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .seg__opt--on { border-color: var(--brand-600); background: var(--brand-50); color: var(--brand-700); }
    .rows { display: flex; flex-direction: column; gap: 10px; }
    .row { display: grid; grid-template-columns: repeat(5, 1fr) 40px; gap: 10px; align-items: end; }
    .icon-btn { width: 40px; height: 40px; display: grid; place-items: center; border: 0; background: transparent; cursor: pointer; color: var(--content-muted); border-radius: 8px; }
    .icon-btn:hover:not(:disabled) { color: var(--danger); background: var(--danger-bg); }
    .icon-btn:disabled { opacity: .3; cursor: default; }
    .weights { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 12px 14px; border-radius: 8px; background: var(--brand-50); font: 400 16px var(--font-sans); color: var(--content-fg); }
    .modes, .pay { display: flex; flex-direction: column; gap: 10px; }
    .mode { display: grid; grid-template-columns: 22px 1fr; column-gap: 12px; row-gap: 2px; align-items: center; text-align: left; cursor: pointer;
      padding: 14px 16px; border: 1px solid var(--surface-border); border-radius: 10px; background: var(--surface); font: 400 16px var(--font-sans); color: var(--content-fg); }
    .mode:hover:not(:disabled) { border-color: var(--brand-500); }
    .mode:disabled { cursor: default; opacity: .6; }
    .mode--on { border-color: var(--brand-600); background: var(--brand-50); }
    .mode__radio { grid-row: span 5; width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--surface-border); box-sizing: border-box; }
    .mode--row .mode__radio { grid-row: auto; }
    .mode--on .mode__radio { border: 5px solid var(--brand-600); }
    .mode__name { font: 600 17px var(--font-sans); }
    .mode__meta { color: var(--content-muted); }
    .mode__meta strong { color: var(--content-fg); }
    .mode__err { color: var(--danger); }
    .mode__def { grid-column: 2; justify-self: start; padding: 1px 8px; border-radius: 999px; font: 700 13px var(--font-sans); background: #fff6e0; color: #8a5a00; }
    .mode__note { grid-column: 2; }
    .no-service--carrier.no-service { margin: 0 0 12px; background: var(--warning-bg, #fff7e6); color: var(--content-fg); }
    .no-service { margin: 0; padding: 12px 14px; border-radius: 10px; background: var(--danger-bg); color: var(--danger); font: 600 15px var(--font-sans); }
    .unavail { margin-top: 12px; font: 400 15px var(--font-sans); color: var(--content-muted); }
    .unavail summary { cursor: pointer; color: var(--content-fg); }
    .unavail ul { margin: 8px 0 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; }
    .unavail strong { color: var(--content-fg); margin-right: 6px; }
    .fov { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; font: 400 17px var(--font-sans); color: var(--content-fg); cursor: pointer; }
    .fov input { width: 18px; height: 18px; accent-color: var(--brand-600); }
    .fov__amt { color: var(--brand-600); }
    .xc { margin: 14px 0 4px; border: 1px solid var(--surface-border); border-radius: 12px; padding: 4px 14px 8px; }
    .xc__row { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-top: 1px solid var(--surface-border); }
    .xc__row:first-of-type { border-top: 0; }
    .xc__pick { display: flex; align-items: center; gap: 8px; width: 210px; cursor: pointer; font: 400 16px var(--font-sans); }
    .xc__how { flex: 1; color: var(--content-muted); font: 400 14px var(--font-sans); }
    .xc__tag { margin-left: 6px; padding: 1px 6px; border-radius: 5px; background: var(--brand-50); color: var(--brand-700); font: 600 12px var(--font-sans); }
    .xc__amt { width: 110px; text-align: right; border: var(--field-border, 1px solid var(--surface-border)); border-radius: 8px; padding: 7px 9px; font: 400 16px var(--font-sans); background: var(--surface); color: var(--content-fg); }
    .xc__amt:disabled { opacity: .5; }
    .xc__need { color: var(--brand-700); font-weight: 600; }
    .xc__amt--ro { border-color: transparent; }
    @media (max-width: 640px) { .xc__row { flex-wrap: wrap; } .xc__pick { width: auto; } .xc__how { order: 1; flex-basis: 100%; } .xc__amt { margin-left: auto; } }
    .cod { margin-top: 12px; }
    .cod__hint { margin: 6px 0 0; color: var(--content-muted); font: 400 15px var(--font-sans); }
    .mode__note, .sum__note { color: var(--occpl-color-success, #15803d); font: 500 15px var(--font-sans); }
    .sum__note { margin: 8px 0 0; }
    .chosen { display: flex; flex-wrap: wrap; gap: 6px 24px; padding: 12px 14px; border-radius: 8px; background: var(--brand-50); font: 400 17px var(--font-sans); color: var(--content-fg); }
    .party__title { font: 600 18px var(--font-sans); margin: 8px 0 4px; color: var(--content-fg); }
    .parties > div { display: flex; flex-direction: column; gap: 12px; }
    .muted { color: var(--content-muted); font: 400 17px var(--font-sans); }
    .nav { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding-top: 8px; }
    .nav__sp { flex: 1; }
    .ovl { position: fixed; inset: 0; background: rgba(15, 23, 42, .45); display: grid; place-items: center; z-index: 1000; padding: 16px; }
    .inv { background: var(--surface); border-radius: 12px; padding: 24px; width: min(640px, 100%); max-height: 90vh; overflow: auto; display: flex; flex-direction: column; gap: 14px; }
    .inv--sm { width: min(440px, 100%); }
    .wt__msg { margin: 0; font: 400 18px var(--font-sans); color: var(--content-fg); }
    .inv__title { margin: 0; font: 600 23px var(--font-sans); color: var(--content-fg); }
    .inv__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; font: 400 16px var(--font-sans); color: var(--content-fg); }
    .inv__grid h4 { margin: 0 0 4px; font: 600 15px var(--font-sans); color: var(--content-muted); text-transform: uppercase; }
    .inv__grid p { margin: 0; }
    .inv__t { width: 100%; border-collapse: collapse; font: 400 16px var(--font-sans); color: var(--content-fg); }
    .inv__t td { padding: 7px 0; border-bottom: 1px solid var(--surface-border); }
    .inv__t td:last-child { text-align: right; }
    .inv__total td { font: 700 19px var(--font-sans); border-bottom: 0; }
    @media (max-width: 1100px) {
      .sp { grid-template-columns: 1fr; }
      .sp__side { position: static; }
    }
    @media (max-width: 720px) {
      .grid2, .inv__grid { grid-template-columns: 1fr; }
      .row { grid-template-columns: 1fr 1fr; }
      .step__label { display: none; }
      .card { padding: 16px; }
    }
  `]
})
export class DomesticCashBooking implements OnInit {
  /** Set when this screen edits a saved shipment instead of booking. */
  protected readonly edit = inject(SHIPMENT_EDIT, { optional: true });
  /** An edit that leaves the price as it is (booked in the portal or the old software): nothing is priced here. */
  protected readonly kept = !!this.edit?.form.priceKept;
  protected lock(field: EditLock): string | null { return this.edit?.form.locks[field] ?? null; }
  private readonly auth = inject(AuthService);
  /** Prices on screen: always on a cash booking; on Credit Shipment only for a company admin (owner, 2026-11-30) —
   *  branch users book a credit client without seeing the client's rates. */
  protected readonly showRates = computed(() => !this.credit || this.auth.seesCreditAmounts());
  /**
   * The saved charges of a kept-price shipment, for the Booking Summary (read-only): its rows are hidden on this screen because
   * nothing is priced here. Only for someone who may see rates, and not when the server withheld the amounts.
   */
  protected readonly keptCharges = computed(() => {
    const c = this.edit?.charge;
    if (!this.kept || this.free() || !c || c.amountsHidden || !this.showRates()) return null;
    const optional: [string, number | null | undefined][] = [
      ['Fuel Surcharge', c.fuelCharge], ['FOV / Insurance', c.insuranceCharge], ['ODA', c.odaCharge],
      ['Handling', c.handlingCharge],
      ...(c.applicableChargeLines?.length
        ? c.applicableChargeLines.map((l): [string, number] => [l.chargeName, l.amount])
        : [['Applicable Charges', c.applicableCharges] as [string, number]]),
      ['Other Charges', c.otherCharges], ['Door Delivery', c.doorDeliveryCharge], ['Appointment Delivery', c.appointmentDeliveryCharge],
      ['To-Pay Charge', c.toPayCharge], ['COD Charge', c.codCharge],
      ['Discount', c.discountAmount ? -Math.abs(c.discountAmount) : 0]
    ];
    const lines = [{ label: 'Freight', amount: c.freight ?? 0 },
      ...optional.filter(([, a]) => !!a).map(([label, amount]) => ({ label, amount: amount as number })),
      { label: 'GST', amount: c.gstAmount ?? 0 },
      ...(c.roundOff ? [{ label: 'Round Off', amount: c.roundOff }] : [])];
    return { lines, net: c.netAmount ?? this.edit!.form.netAmount ?? 0 };
  });
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly settings = inject(SettingsService);
  private readonly notify = inject(NotificationService);
  private readonly masters = inject(MasterDataService);
  private readonly zoneTariff = inject(ZoneTariffService);
  private readonly shipments = inject(ShipmentService);
  private readonly printer = inject(ShipmentPrintService);
  private readonly freight = inject(FreightCalculationService);
  private readonly router = inject(Router);

  private readonly route = inject(ActivatedRoute);
  private readonly customers = inject(CustomerService);
  private readonly businessCustomers = inject(BusinessCustomerService);
  private readonly chargeMaster = inject(BookingChargeService);
  /** Credit Shipment: same booking, for a business customer picked first, priced from their rate card and billed to them. */
  protected readonly credit = this.edit ? this.edit.form.screen === 'CREDIT' : !!this.route.snapshot.data['credit'];
  protected readonly steps: readonly string[] = this.credit ? STEPS.slice(0, 4) : STEPS;
  protected readonly client = signal<CustomerResponse | null>(null);
  /** Reverse shipment (return pickup): the credit client is the receiver and is billed; the sender is typed in.
   *  Only on the credit page; the cash page's switch opens it there, since a reverse booking is billed To Be Billed. */
  protected readonly reverse = signal(this.credit && (this.edit ? !!this.edit.shipment.returnPickup
    : this.route.snapshot.queryParamMap?.get('reverse') === '1'));
  /** The client's active delivery addresses (default delivery first), for a reverse shipment. */
  protected readonly returnAddresses = signal<CustomerAddress[]>([]);
  protected readonly returnAddressId = signal('');
  private readonly clientOptions = signal<SelectOption[]>([]);
  protected readonly clientQuery = signal('');
  protected readonly clientListOpen = signal(false);
  protected readonly clientHi = signal(0);
  protected readonly clientMatches = computed(() => {
    const q = this.clientQuery().trim().toLowerCase();
    const all = this.clientOptions();
    return (q ? all.filter((o) => o.label.toLowerCase().includes(q)) : all).slice(0, 8);
  });
  protected readonly booked = signal<{ id: string; number: string } | null>(null);
  protected readonly itemTypes = [
    { value: 'DOCUMENT' as const, label: 'Document', icon: 'description' },
    { value: 'PARCEL' as const, label: 'Non-Document (Parcel)', icon: 'inventory_2' },
    { value: 'LAPTOP' as const, label: 'Laptop', icon: 'laptop' }
  ];
  /** Offered when the company has a Laptop package type (Masters), which carries the laptop rates. */
  protected readonly hasLaptop = computed(() => this.itemType() === 'LAPTOP' || packageTypeOf('LAPTOP', this.packageTypeOptions()) !== null);
  protected readonly itemTypeLabel = computed(() => { const t = this.itemType(); return t ? PACKAGE_KIND_LABELS[t] : '—'; });
  protected readonly sides = [
    { key: 'pickup', title: 'Pickup Details' },
    { key: 'delivery', title: 'Delivery Details' }
  ];

  /** The signed-in user's own branch; null for a company admin, who picks the booking branch here. */
  protected readonly ownBranchId = this.auth.user()?.branchId ?? null;
  /** Branches a user without one of their own can book from (A to Z by code), and the one picked. */
  protected readonly bookingBranches = signal<{ id: string; label: string; postalCode: string }[]>([]);
  protected readonly pickedBranchId = signal<string | null>(null);
  /** The branch the shipment is booked from and priced at: the user's own, else the one picked on this page. */
  private get branchId(): string | null { return this.edit ? this.edit.branchId() : this.ownBranchId ?? this.pickedBranchId(); }

  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);
  protected readonly weightAsk = signal(false);

  /** Step-by-step wizard or everything on one page; remembered per browser. An edit opens on one page. */
  protected readonly view = signal<'steps' | 'single'>(this.edit ? 'single' : readView());
  protected readonly active = signal(0);
  protected readonly busy = signal(false);
  protected readonly previewOpen = signal(false);

  // Step 1
  protected readonly itemType = signal<PackageKind | null>('PARCEL');
  protected readonly awbNumber = signal('');
  protected readonly referenceId = signal('');
  protected readonly fromPincode = signal('');
  protected readonly toPincode = signal('');
  protected readonly fromInfo = signal<PincodeInfo>({ state: 'idle' });
  protected readonly toInfo = signal<PincodeInfo>({ state: 'idle' });
  private lookupSeq = { from: 0, to: 0 };

  // Step 2
  protected readonly numPieces = signal<number | null>(null);
  protected readonly docWeightGrams = signal<number | null>(null);
  protected readonly rows = signal<SizeRow[]>([{ length: null, width: null, height: null, weightGrams: null, pieces: 1 }]);
  /** Weights with the chosen mode's volumetric divisor (5000 until a mode is chosen). */
  protected readonly weights = computed(() => this.weightsFor(this.modeId()));

  /** An old-software import: its charged weight came with the old file, so it is shown as saved and can be corrected. */
  protected readonly imported = this.kept && this.edit?.form.bookedVia === 'OLD_SOFTWARE';
  /** The charged weight as saved or typed; blank goes by the parcels. */
  protected readonly chargedKg = signal<number | null>(this.imported ? this.edit!.shipment.chargeableWeight : null);
  /** What the parcels alone come to, where it differs from what is charged. */
  protected readonly chargedNote = computed(() => {
    const w = this.weights();
    const own = chargeableKg(this.itemType() === 'DOCUMENT', w.actual, w.volumetric);
    return own === w.chargeable ? '' : `The packages above come to ${own} kg, but the old software often kept the weight of one package only: check the box sizes and weights before lowering it.`;
  });

  /** The client's minimum weight, not the parcel's own, is what is charged on the chosen mode. */
  protected readonly minimumRaised = computed(() => {
    const w = this.weights();
    return !this.imported && w.chargeable > chargeableKg(this.itemType() === 'DOCUMENT', w.actual, w.volumetric);
  });

  /** Service Type id -> its volumetric divisor (null = 5000). */
  private readonly divisors = signal<Map<string, number | null>>(new Map());
  /** Service Type id -> whether a customer's air CFT applies (Air / Air Cargo networks). */
  private readonly airTypes = signal<Set<string>>(new Set());
  /** The volumetric divisor: the credit client's CFT for that mode (air or surface) where set, else the service type's, else 5000. */
  protected divisorFor(serviceTypeId: string | null): number {
    const s = serviceTypeId ? this.modeClientSettings().get(serviceTypeId) ?? this.clientSettings() : null;
    const cft = s && serviceTypeId ? customerCft(s, this.airTypes().has(serviceTypeId)) : null;
    return cft || (serviceTypeId && this.divisors().get(serviceTypeId)) || DEFAULT_VOLUMETRIC_DIVISOR;
  }

  /** Chargeable weight on one service: whichever is higher, actual or volumetric
   *  (L×W×H ÷ that service's divisor), a parcel's rounded up to the next full kg and at least the credit client's minimum for
   *  that service. A partner carrier is charged on the parcel's own weight. */
  weightsFor(serviceTypeId: string | null): { actual: number; volumetric: number; chargeable: number } {
    const doc = this.itemType() === 'DOCUMENT';
    const actual = doc ? (this.docWeightGrams() ?? 0) / 1000 : actualKg(this.rows());
    const volumetric = doc ? 0 : volumetricKg(this.rows(), this.divisorFor(serviceTypeId));
    if (this.imported) {
      // As the server saves it: the saved weight as it is, a typed one rounded like any other, never below the parcels' own.
      const typed = this.chargedKg();
      const own = chargeableKg(doc, actual, volumetric);
      const chargeable = !typed ? own : typed === this.edit!.shipment.chargeableWeight && typed >= own ? typed : Math.max(own, chargeableKg(doc, typed, 0));
      return { actual: round3(actual), volumetric: round3(volumetric), chargeable };
    }
    return { actual: round3(actual), volumetric: round3(volumetric), chargeable: atLeastKg(doc, chargeableKg(doc, actual, volumetric), this.minimumKg(serviceTypeId)) };
  }
  private minimumKg(serviceTypeId: string | null): number | null {
    // A price kept as booked keeps its weight too: today's minimum does not apply to it.
    if (this.kept) return this.edit!.shipment.minWeightApplied ?? null;
    if (!serviceTypeId || this.carrierKey()) return null;
    return (this.modeClientSettings().get(serviceTypeId) ?? this.clientSettings())?.minChargeableWeight ?? null;
  }

  // Step 3
  private readonly serviceOptions = signal<SelectOption[]>([]);
  private readonly deliveryDays = signal<Map<string, number | null>>(new Map());
  private readonly packageTypeOptions = signal<SelectOption[]>([]);
  /** Settings → Finance → GST %, loaded on start; 0 until then (and if it cannot load), never a guessed 18%. */
  private readonly companyGst = signal(0);
  /** The business customer's GST, as the server books it; the company's rate without a customer. */
  protected readonly gst = bookingGst(() => this.client()?.id, this.companyGst);
  protected readonly gstPercent = this.gst.percent;
  protected readonly modes = signal<ModeRate[]>([]);
  protected readonly ratesLoading = signal(false);
  protected readonly modeId = signal<string | null>(null);
  /** Services exist, but none has charges set up for this destination and weight. */
  protected readonly noRates = signal(false);
  /** Set when no mode delivers to the destination pincode at all: shown instead of the "no charges" line. */
  protected readonly noService = computed(() =>
    noServiceMessage(this.unavailable(), this.itemType(), this.toPincode(), this.toInfo().city));

  /** We do not deliver to this pincode: partner carriers are offered in place of our modes (a new booking only). */
  protected readonly carrierMode = computed(() => !this.edit && (!!this.toInfo().unserved || (!this.modes().length && this.noService() !== null)));
  protected readonly carriers = signal<CarrierOptions | null>(null);
  protected readonly carriersLoading = signal(false);
  /** The carrier service picked. Kept over a new price for it: a quote's id changes every time it is asked. */
  protected readonly carrierKey = signal<string | null>(null);
  private carriersSeq = 0;
  protected carrierKeyOf(o: CarrierOption): string { return `${o.providerCode}|${o.serviceName}`; }
  protected readonly carrier = computed(() =>
    this.carrierMode() ? this.carriers()?.options.find((o) => this.carrierKeyOf(o) === this.carrierKey()) ?? null : null);
  protected carrierDays(o: CarrierOption): string {
    const to = o.etaMaxDays ?? o.etaMinDays;
    if (to == null) return 'N/A';
    return `${o.etaMinDays != null && o.etaMinDays !== to ? `${o.etaMinDays}–` : ''}${to} day${to === 1 ? '' : 's'}`;
  }
  /** Our service a carrier's booking goes under: the one of its transport mode (Air / Surface), else the first. */
  private serviceFor(o: CarrierOption): string | null {
    const all = this.serviceOptions();
    const mode = /air|express/i.test(o.transportMode ?? '') ? /air|express/i : /surface/i;
    const found = all.find((s) => mode.test(s.label) && !/cargo/i.test(s.label)) ?? all[0];
    return found ? String(found.value) : null;
  }
  protected carrierRate(o: CarrierOption): ModeRate {
    const freight = Number(o.freight);
    const gst = Math.round(freight * this.gstPercent()) / 100;
    return { serviceTypeId: this.serviceFor(o) ?? '', label: o.serviceName, total: freight, freight, oda: 0, extras: 0, gst,
      estimate: Math.round(freight + gst), days: o.etaMaxDays ?? o.etaMinDays, chargeable: this.weights().chargeable };
  }
  protected pickCarrier(o: CarrierOption): void {
    this.modeId.set(this.serviceFor(o));
    this.carrierKey.set(this.carrierKeyOf(o));
  }
  /** What the carriers price: anything here changed asks them again. */
  private readonly carrierInputs = computed(() => !this.carrierMode() || this.stepError(0) || this.stepError(1) ? null : JSON.stringify({
    bookingBranchId: this.branchId!, deliveryPincode: this.toPincode(), destinationAreaId: this.toInfo().areaId ?? null,
    packageTypeId: this.packageTypeId(), paymentModeId: this.paymentModeId(),
    codAmount: this.isCod() ? Number(this.codAmount()) || null : null, businessCustomerId: this.client()?.id ?? null,
    declaredValue: Number(this.d()['packageValue']) || null, numberOfPackages: this.numPieces() || 1,
    parcels: this.itemType() === 'DOCUMENT'
      ? [{ weightKg: round3((this.docWeightGrams() ?? 0) / 1000), lengthCm: null, widthCm: null, heightCm: null, pieces: this.numPieces() || 1 }]
      : this.rows().map((r) => ({ weightKg: round3(((r.weightGrams ?? 0) * r.pieces) / 1000), lengthCm: r.length, widthCm: r.width, heightCm: r.height, pieces: r.pieces }))
  }));
  private loadCarriers(inputs: string): void {
    const seq = ++this.carriersSeq;
    this.carriersLoading.set(true);
    this.shipments.carrierQuotes(JSON.parse(inputs)).pipe(catchError((e: HttpErrorResponse) => of<CarrierOptions>({
      blocker: e?.error?.message ?? 'The partner carriers could not be asked. Try again in a moment.', expiresAt: null, options: [], unavailable: [] })))
      .subscribe((r) => {
        if (seq !== this.carriersSeq) return;
        this.carriers.set(r);
        this.carriersLoading.set(false);
        const picked = this.carrier();
        if (picked) this.modeId.set(this.serviceFor(picked)); else this.carrierKey.set(null);
        if (this.awaitModes) { this.awaitModes = false; this.focusModes(); }
      });
  }
  /** The carriers' prices ran out while the form was open: asks again, and says so. */
  private carriersExpired(): boolean {
    const until = this.carrier() ? this.carriers()?.expiresAt : null;
    const inputs = this.carrierInputs();
    if (!until || !inputs || new Date(until).getTime() - Date.now() > 30_000) return false;
    this.loadCarriers(inputs);
    this.notify.error('The partner carrier prices had expired and are being checked again. Look at the amount, then book.');
    return true;
  }
  /** Why the carrier part is not ready; null when it is, or when our own network delivers. */
  private carrierError(): string | null {
    if (!this.carrierMode()) return null;
    if (this.credit && this.reverse()) return 'A reverse shipment (return pickup) cannot be booked for a partner carrier.';
    if (this.carriersLoading()) return 'The partner carriers are being asked — try again in a moment.';
    return this.carriers()?.blocker ?? (this.carrier() ? null : 'Please select a partner carrier.');
  }
  /** The services that got no price for this destination and weight, each with the reason (shown under the modes). */
  protected readonly unavailable = signal<ModeRate[]>([]);
  /** Risk cover (FOV) ticked: 0.2% of the package value, at least ₹100, plus GST on it. */
  protected readonly fovOn = signal(false);
  protected readonly fovPercent = FOV_PERCENT;
  protected readonly fovMin = FOV_MINIMUM;
  /** FOV when ticked: the credit client's own rule (V195) for the chosen mode, else 0.2% of the value, at least ₹100. */
  /** A booking for a business client with their own FOV rule (any payment mode): FOV is always on (the server adds it too). */
  protected readonly fovAuto = computed(() => !!this.client() && !this.kept && this.modeSettings()?.fovPercent != null);
  /** A document has no FOV and no ODA charge (owner, 2026-12-31; the server drops them too). A kept price shows what was charged. */
  protected readonly noFovOda = computed(() => this.itemType() === 'DOCUMENT' && !this.kept);
  /** ODA, FOV and fuel the clerk typed in place of the system's (owner, 2026-12-19); null: the system's. */
  protected readonly typedOda = signal<string | null>(null);
  protected readonly typedFov = signal<string | null>(null);
  protected readonly typedFuel = signal<string | null>(null);
  /** A typed FOV above zero turns FOV on, like ticking it. */
  protected readonly fovApplied = computed(() => !this.noFovOda() && (this.fovOn() || this.fovAuto() || Number(this.typedFov()) > 0));
  /** The system's FOV for the value: the client's own rule, else 0.2%, at least ₹100. */
  protected readonly autoFov = computed(() => {
    const value = Number(this.d()['packageValue']) || 0;
    return customerFov(this.modeSettings(), value) ?? fovCharge(value);
  });
  protected readonly fov = computed(() => {
    if (this.noFovOda()) return 0;
    if (this.typedFov() != null) return Number(this.typedFov()) || 0;
    return this.fovApplied() ? this.autoFov() : 0;
  });
  /** Unticking FOV also drops a typed amount, which would otherwise keep it on. */
  protected toggleFov(on: boolean): void {
    this.fovOn.set(on);
    if (!on) this.typedFov.set(null);
  }
  protected autoFovNote(): string {
    if (this.fovAuto()) return 'Client\'s own FOV rule: ₹' + this.autoFov().toFixed(2);
    return `${this.fovPercent}% of package value, minimum ₹${this.fovMin}: ₹${this.autoFov().toFixed(2)}${this.fovApplied() ? '' : ' (tick Risk cover, or type an amount)'}`;
  }
  /** The ODA on a mode: the typed amount, else the destination's (0 for a pincode that is not ODA). */
  protected odaOf(m: ModeRate): number {
    if (this.noFovOda()) return 0;
    return this.typedOda() != null ? Number(this.typedOda()) || 0 : m.oda;
  }
  /** GST on a mode's freight, ODA and its rate card's other charges, with the typed ODA. */
  protected gstOf(m: ModeRate): number {
    return this.typedOda() == null || this.noFovOda() ? m.gst : Math.round((m.freight + this.odaOf(m) + m.extras) * this.gstPercent()) / 100;
  }
  /** An amount box: digits and one point, up to 2 decimals; empty goes back to the system's amount. */
  protected setTyped(target: WritableSignal<string | null>, e: Event): void {
    const el = e.target as HTMLInputElement;
    const v = el.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/^(\d{0,7})\d*(\.\d{0,2})?.*$/, '$1$2');
    if (el.value !== v) el.value = v;
    target.set(v === '' ? null : v);
  }
  /** Cash on Delivery: the payment mode is COD; the rider collects {@link codAmount}; the shipper pays a COD charge. */
  protected readonly codModeId = computed(() => this.paymentOptions().find((o) => isCodOption(o.label))?.value?.toString() ?? null);
  protected readonly codMode = computed(() => !!this.paymentModeId() && this.paymentModeId() === this.codModeId());
  /** Credit booking: the rider also collects {@link codAmount} for the client. The payment mode stays To Be Billed. */
  private readonly collectOn = signal(false);
  /** The rider collects an amount for the shipper: Cash on Delivery, or a credit booking with an amount to collect. */
  protected readonly isCod = computed(() => this.codMode() || this.credit && this.collectOn());
  protected readonly codAmount = signal('');
  protected readonly codPercent = COD_PERCENT;
  protected readonly codMin = COD_MINIMUM;
  /** COD charge: the Charges Master's COD when ticked (on by default on COD); the old 2% / ₹100 on a server without it. */
  protected readonly codFee = computed(() => {
    if (!this.isCod()) return 0;
    const lines = this.chargeLines();
    if (lines === null) return codCharge(Number(this.codAmount()) || 0);
    const cod = lines.find((l) => l.code === 'COD');
    return cod && this.chargeOn('COD') ? this.chargeAmount(cod) : 0;
  });

  // ---- Charges Master (V192): charges the clerk ticks -------------------------------------
  /** The active charges for this booking with their amounts; null until loaded, or on a server without them. */
  protected readonly chargeLines = signal<ChargeQuoteLine[] | null>(null);
  /** The clerk's ticks and typed amounts, by charge code. */
  private readonly chargePicks = signal<Record<string, { on?: boolean; amount?: number | null }>>({});
  private chargeKey = '';
  private chargeSeq = 0;
  protected readonly describeCharge = describeRate;
  protected readonly chargeSource = computed(() => {
    const c = this.client();
    return (c ? `From the Charges Master (${c.displayName}'s own values where set).` : 'From the Charges Master.')
      + ' One not set there can be ticked and its amount typed.';
  });
  /** The COD rule in words: the Charges Master's (customer's where set), else the old 2%, minimum ₹100. */
  protected readonly codRule = computed(() => {
    const cod = this.chargeLines()?.find((l) => l.code === 'COD');
    return cod ? describeRate(cod).replace(' of COD amount', '') : `${this.codPercent}%, minimum ₹${this.codMin}`;
  });
  /** A booking for a business client (any payment mode): a charge with the client's own rate is always added (the server
   *  adds it too); COD, To-Pay and Installation keep their own rules. */
  protected autoCharge(code: BookingChargeCode): boolean {
    return !!this.client() && !this.kept && !NOT_AUTOMATIC.includes(code)
      && !!this.chargeLines()?.some((l) => l.code === code && l.customerRate);
  }
  protected chargeOn(code: BookingChargeCode): boolean {
    if (this.autoCharge(code)) return true;
    const p = this.chargePicks()[code];
    return p?.on ?? (code === 'COD' ? this.isCod() : false);
  }
  private masterAmount(l: ChargeQuoteLine): number { return quotedAmount(l, Number(this.d()['packageValue']) || 0); }
  /** A charge's amount: typed, else the Charges Master's (0 for one not set there). COD set in the master is never typed. */
  protected chargeAmount(l: ChargeQuoteLine): number {
    if (l.code === 'COD' && l.active !== false) return l.amount;
    const a = this.chargePicks()[l.code]?.amount;
    return a ?? this.masterAmount(l);
  }
  /** Ticked, not set in the Charges Master and no amount typed yet: it is not added to the booking. */
  protected needsAmount(l: ChargeQuoteLine): boolean {
    return l.active === false && this.chargeOn(l.code) && !(this.chargeAmount(l) > 0);
  }
  /** A % of freight would give away the credit client's freight to a user who does not see it; a typed amount is shown. */
  protected hidesAmount(l: ChargeQuoteLine): boolean {
    return !this.showRates() && l.calc === 'PERCENT_OF_FREIGHT' && l.active !== false && this.chargePicks()[l.code]?.amount == null;
  }
  protected toggleCharge(code: BookingChargeCode, on: boolean): void {
    this.chargePicks.update((p) => ({ ...p, [code]: { ...p[code], on } }));
  }
  protected setChargeAmount(code: BookingChargeCode, e: Event): void {
    const el = e.target as HTMLInputElement;
    el.value = el.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 9);
    const v = el.value === '' ? 0 : Number(el.value);
    this.chargeAmountEdits.update((n) => n + 1);
    this.chargePicks.update((p) => ({ ...p, [code]: { ...p[code], amount: Number.isFinite(v) ? v : 0 } }));
  }
  /** The ticked charges other than COD, with their amounts (0 left out). */
  protected readonly pickedCharges = computed(() => (this.chargeLines() ?? [])
    .filter((l) => l.code !== 'COD' && this.chargeOn(l.code))
    .map((l) => ({ code: l.code, name: l.name, amount: Math.round(this.chargeAmount(l) * 100) / 100 }))
    .filter((x) => x.amount > 0));
  protected readonly pickedTotal = computed(() => this.pickedCharges().reduce((s, x) => s + x.amount, 0));
  /** Fetches the Charges Master amounts whenever what they depend on changes. */
  private loadChargeLines(m: ModeRate | null): void {
    if (!m) return;
    const customerId = this.client()?.id ?? null;
    const cod = this.isCod() ? Number(this.codAmount()) || null : null;
    const pieces = this.numPieces() || 1;
    const packageTypeId = this.packageTypeId();
    const key = [m.serviceTypeId, packageTypeId, m.freight, m.chargeable, pieces, cod, customerId, this.reverse()].join('|');
    if (key === this.chargeKey) return;
    this.chargeKey = key;
    const seq = ++this.chargeSeq;
    this.chargeMaster.quote({ customerId, serviceTypeId: m.serviceTypeId, packageTypeId, freight: m.freight, chargeableWeight: m.chargeable, pieces, codAmount: cod,
      returnPickup: this.reverse() }).subscribe({
      next: (q) => {
        if (seq !== this.chargeSeq) return;
        // An older server answered a bare list; the current one {lines, settings}.
        const lines = Array.isArray(q) ? q as unknown as ChargeQuoteLine[] : q?.lines ?? [];
        this.chargeLines.set(this.withSavedCharges(lines));
        this.modeSettings.set(Array.isArray(q) ? null : q?.settings ?? null);
      },
      error: () => { if (seq === this.chargeSeq) { this.chargeLines.set(null); this.modeSettings.set(null); } }
    });
  }
  private savedChargesChecked = false;
  /** On an edit: a ticked charge no longer in the Charges Master is still offered, and one saved at the master's own amount
   *  keeps following it when the weight or pieces change. */
  private withSavedCharges(lines: ChargeQuoteLine[]): ChargeQuoteLine[] {
    if (!this.edit) return lines;
    const saved = this.edit.form.chargeLines;
    if (!this.savedChargesChecked) {
      this.savedChargesChecked = true;
      this.chargePicks.update((p) => {
        const next = { ...p };
        for (const l of lines) {
          if (next[l.code]?.amount != null && Math.abs(next[l.code].amount! - this.masterAmount(l)) < 0.005) next[l.code] = { on: next[l.code].on };
        }
        return next;
      });
    }
    return [...lines, ...saved.filter((x) => x.code !== 'COD' && !lines.some((l) => l.code === x.code)
      // Off a customer's booking that is not a reverse pickup, as the server does.
      && !(this.client() && !this.reverse() && (x.code === 'REVERSE_PICKUP' || x.code === 'REVERSE_PACKING'))).map((x): ChargeQuoteLine => ({
      code: x.code as BookingChargeCode, name: x.code.charAt(0) + x.code.slice(1).toLowerCase().replace(/_/g, ' '), calc: 'FIXED', value: x.amount,
      minAmount: null, amount: x.amount, customerRate: false }))];
  }
  /** What goes to the server: every ticked charge (COD only on COD), or nothing on a server without the master. */
  private additionalCharges(): { code: BookingChargeCode; amount: number | null }[] | undefined {
    const lines = this.chargeLines();
    if (lines === null) return undefined;
    const out: { code: BookingChargeCode; amount: number | null }[] = this.pickedCharges().map((x) => ({ code: x.code, amount: x.amount }));
    // The client's own charge typed as 0 goes as 0: left out, the server would add it at the client's rate.
    for (const l of lines) {
      if (this.autoCharge(l.code) && this.chargePicks()[l.code]?.amount === 0) out.push({ code: l.code, amount: 0 });
    }
    const cod = lines.find((l) => l.code === 'COD');
    // COD not set in the Charges Master goes with the typed amount, and only when one was typed.
    if (this.isCod() && cod && this.chargeOn('COD')) {
      if (cod.active !== false) out.push({ code: 'COD', amount: null });
      else if (this.codFee() > 0) out.push({ code: 'COD', amount: Math.round(this.codFee() * 100) / 100 });
    }
    return out;
  }

  /** GST on what this page adds on top of a mode's rate: FOV, the COD charge and the ticked charges. */
  /** The credit client's effective settings for the chosen mode (fuel, FOV, CFT, COD slabs); null for none. */
  protected readonly modeSettings = signal<CustomerChargeSettings | null>(null);
  /** The credit client's All Modes settings, for the CFT every mode's weight is worked out with. */
  private readonly clientSettings = signal<CustomerChargeSettings | null>(null);
  /** Service Type id -> the client's effective settings on it (its own CFT, else their All Modes one). */
  private readonly modeClientSettings = signal<Map<string, CustomerChargeSettings>>(new Map());
  /** Fuel surcharge on a mode: % of freight, or of freight + ODA + FOV + every other charge + COD (before GST). */
  protected fuelOf(m: ModeRate): number {
    if (this.typedFuel() != null) return Number(this.typedFuel()) || 0;
    const base = m.freight + this.odaOf(m) + m.extras + this.fov() + this.codFee() + this.pickedTotal();
    return customerFuel(this.modeSettings(), m.freight, base);
  }
  protected readonly fuel = computed(() => { const m = this.chosen(); return m ? this.fuelOf(m) : 0; });
  /** The fuel the client's fuel % gives on the chosen mode (0 with none). */
  protected readonly autoFuel = computed(() => {
    const m = this.chosen();
    if (!m) return 0;
    const base = m.freight + this.odaOf(m) + m.extras + this.fov() + this.codFee() + this.pickedTotal();
    return customerFuel(this.modeSettings(), m.freight, base);
  });
  protected readonly fovGst = computed(() => Math.round((this.fov() + this.codFee() + this.pickedTotal() + this.fuel()) * this.gstPercent()) / 100);
  /** What the shipper pays on a mode: its rate plus FOV, the COD charge, the ticked charges and fuel, with their GST. */
  protected totalOf(m: ModeRate): number {
    if (this.kept) return this.edit!.form.netAmount ?? 0;
    return Math.round(this.exactTotalOf(m));
  }
  private exactTotalOf(m: ModeRate): number {
    return m.freight + this.odaOf(m) + m.extras + this.gstOf(m) + this.fov() + this.codFee() + this.pickedTotal() + this.fuelOf(m) + this.fovGst();
  }
  protected setCodAmount(e: Event): void {
    const el = e.target as HTMLInputElement;
    el.value = el.value.replace(/\D/g, '').slice(0, 9);
    this.codAmount.set(el.value);
  }
  /** Credit: an amount to collect, on or off. An older credit booking saved as COD goes back to To Be Billed when it is taken off. */
  protected setCreditCod(on: boolean): void {
    this.collectOn.set(on);
    if (on || !this.codMode()) return;
    const tbb = this.paymentOptions().find((o) => /\(TBB\)$/i.test(o.label)) ?? this.paymentOptions().find((o) => /credit|to be billed/i.test(o.label));
    this.paymentModeId.set(tbb ? String(tbb.value) : null);
  }
  /** An amount to collect that cannot be right: too much, or a mobile number typed in the box. */
  protected collectError(): string | null {
    if (!this.isCod()) return null;
    return collectionAmountError(this.codAmount(), [this.d()['deliveryContact'], this.d()['pickupContact']], this.edit?.shipment.codAmount);
  }
  private codError(): string | null {
    const unreasonable = this.collectError();
    if (unreasonable) return unreasonable;
    return this.isCod() && !this.kept && !(Number(this.codAmount()) > 0) ? (this.credit ? 'Enter the amount to collect from the receiver.' : 'Enter the COD collection amount.') : null;
  }
  protected readonly cargoMin = CARGO_MIN_KG;
  protected cargoNote(m: ModeRate): boolean { return !!m.cargo && m.chargeable < CARGO_MIN_KG; }
  protected readonly firstModeId = computed(() => this.modes().find((m) => m.total !== null)?.serviceTypeId ?? null);
  protected readonly chosen = computed(() => this.carrierMode() ? (this.carrier() ? this.carrierRate(this.carrier()!) : null) : this.modes().find((m) => m.serviceTypeId === this.modeId()) ?? null);

  // Step 4
  protected readonly d = signal<Record<string, string>>({
    packageDescription: '', packageValue: '', ucode: '',
    pickupName: '', pickupAddress: '', pickupContact: '', pickupAltContact: '', pickupEmail: '',
    deliveryName: '', deliveryAddress: '', deliveryContact: '', deliveryAltContact: '', deliveryEmail: ''
  });

  // Step 5
  protected readonly paymentOptions = signal<SelectOption[]>([]);
  protected readonly paymentModeId = signal<string | null>(null);
  protected readonly paymentLabel = computed(() => this.paymentOptions().find((o) => o.value === this.paymentModeId())?.label ?? '—');
  /** Free of cost (FOC): the server charges 0, so no charges are shown and no amount can be typed. */
  protected readonly free = computed(() => isFreeOption(this.paymentLabel()));
  /** A Paid booking (not credit): the customer pays at the counter by Razorpay QR, cash or the company's UPI QR. */
  protected readonly isPaidMode = computed(() => !this.credit && /\(PAID\)$/i.test(this.paymentLabel()));
  protected readonly payMethod = signal<CounterPaymentMethod>('CASH');
  /** QR/UPI (V231): the company admin whose QR/UPI the customer paid into, and who can be picked. */
  protected readonly upiReceivedBy = signal<string | null>(null);
  protected readonly upiAdmins = signal<{ userId: string; name: string }[]>([]);
  protected readonly upiAdminName = computed(() => this.upiAdmins().find((a) => a.userId === this.upiReceivedBy())?.name ?? null);
  protected readonly payRef = signal('');
  protected readonly payMethodLabel = computed(() => ({ RAZORPAY: 'Razorpay', CASH: 'Cash', UPI_QR: 'UPI QR' })[this.payMethod()]);
  /** The company's UPI ID (Settings → Finance) for the QR option. */
  protected readonly upiId = signal<string | null>(null);
  protected readonly upiPayee = signal<string | null>(null);
  /** The system's total for the chosen mode (rate + FOV + COD charge, with GST). */
  protected readonly systemAmount = computed(() => { const m = this.chosen(); return m && !this.free() ? this.totalOf(m) : 0; });
  /** Domestic (CASH) only: the final amount the operator typed instead, and why; null = the system's. */
  protected readonly editedAmount = signal<number | null>(null);
  /** What is typed in the Final Amount box, as typed (null: untouched, the box shows the system amount). Kept apart
   *  from the number so clearing the box leaves it empty instead of snapping back to the system amount. */
  protected readonly amountText = signal<string | null>(null);
  protected readonly amountReason = signal('');
  /** An edit: the freight as typed (null: untouched). While it is set the final amount is worked out from it, not typed. */
  protected readonly freightText = signal<string | null>(null);
  /** The typed freight; null when untouched, NaN when it is not an amount. */
  private readonly typedFreight = computed(() => {
    const t = this.freightText()?.trim().replace(/,/g, '');
    return t === undefined ? null : /^\d+(\.\d{0,2})?$/.test(t) ? Number(t) : NaN;
  });
  /** A freight other than the calculated one, also when the total rounds to the same amount. */
  private readonly freightEdited = computed(() => {
    const v = this.typedFreight();
    return v !== null && (Number.isNaN(v) || Math.abs(v - (this.chosen()?.freight ?? 0)) >= 0.005);
  });
  private readonly roundOffRule = signal<string>('NEAREST_ONE');
  /** How far the final amount may go below / above the system's (Settings → Finance, the server's same limits). */
  protected readonly amountMaxDown = signal(10);
  protected readonly amountMaxUp = signal(50);
  /** Where the final amount can be typed: a cash booking, and an edit by someone who sees the rates. */
  protected readonly amountOn = computed(() => !this.kept && !this.free() && (!this.credit || (!!this.edit && this.showRates())));
  protected readonly amountEdited = computed(() => {
    const v = this.editedAmount();
    return !this.kept && !this.free() && (!this.credit || !!this.edit) && v !== null && (this.freightEdited() || Number.isNaN(v) || Math.abs(v - this.systemAmount()) >= 0.005);
  });
  protected readonly amountMin = computed(() => Math.ceil(this.systemAmount() * (100 - this.amountMaxDown())) / 100);
  protected readonly amountMax = computed(() => Math.floor(this.systemAmount() * (100 + this.amountMaxUp())) / 100);
  /** What the customer pays: the edited final amount, else the system's. */
  protected readonly finalAmount = computed(() => {
    const v = this.editedAmount();
    return this.amountEdited() && v !== null && Number.isFinite(v) ? v : this.systemAmount();
  });

  /** Puts the cursor in the box that is wrong: the reason when only it is missing, else the amount. */
  private focusAmountProblem(): void {
    const e = this.amountError();
    if (!e) return;
    this.focusLater(e.startsWith('Enter the reason') ? '[data-amount-reason]' : this.freightText() !== null ? '[data-freight]' : '[data-final-amount]');
  }
  protected setEditedAmount(e: Event): void {
    const raw = (e.target as HTMLInputElement).value;
    const v = raw.trim().replace(/,/g, '');
    this.freightText.set(null);
    this.amountText.set(raw);
    // Empty or not a number: still "edited" (as 0 / NaN) so the box shows what was typed and saving is refused.
    this.editedAmount.set(v === '' ? 0 : /^\d*\.?\d*$/.test(v) ? Number(v) : NaN);
  }
  /** A typed freight: GST goes up or down with it, and the total is rounded as the server rounds it. */
  protected setEditedFreight(e: Event): void {
    this.freightText.set((e.target as HTMLInputElement).value);
    const m = this.chosen();
    const v = this.typedFreight();
    if (!m || v === null) return;
    const total = this.freightEdited() && !Number.isNaN(v) ? roundTo(this.exactTotalOf(m) + this.withGst(v - m.freight), this.roundOffRule()) : this.totalOf(m);
    this.editedAmount.set(total);
    this.amountText.set(String(total));
  }
  private withGst(change: number): number { return change + Math.round(change * this.gstPercent()) / 100; }
  /** The freight shown: as typed, as saved with an agreed amount, or what a typed final amount leaves for it. */
  protected shownFreight(m: ModeRate): number {
    const v = this.typedFreight();
    if (v !== null) return Number.isNaN(v) ? m.freight : v;
    if (!this.edit || !this.amountEdited()) return m.freight;
    if (this.amountAsSaved() && this.edit.charge?.freight != null) return this.edit.charge.freight;
    return m.freight + Math.round((this.finalAmount() - this.systemAmount()) * 10000 / (100 + this.gstPercent())) / 100;
  }
  protected shownGst(m: ModeRate): number {
    const system = this.gstOf(m) + this.fovGst();
    if (!this.edit || !this.amountEdited()) return system;
    if (this.amountAsSaved() && this.edit.charge?.gstAmount != null) return this.edit.charge.gstAmount;
    return system + Math.round((this.shownFreight(m) - m.freight) * this.gstPercent()) / 100;
  }
  protected resetAmount(): void { this.freightText.set(null); this.editedAmount.set(null); this.amountText.set(null); this.amountReason.set(''); }
  /** An edit: the final amount agreed before, on the same calculated amount. The server keeps it without a new check. */
  private amountAsSaved(): boolean {
    const f = this.edit?.form;
    return !!f && this.freightText() === null && f.systemNetAmount != null && this.editedAmount() === f.netAmount && this.priceInputs() === this.savedPriceInputs
      && this.amountReason().trim() !== '';
  }
  /** What the person editing can change that prices the shipment. */
  private readonly priceInputs = computed(() => {
    if (!this.edit) return '';
    const to = this.toInfo();
    const s = this.edit.shipment;
    // The saved area counts while its pincode is still being looked up; a shipment saved without one gets the primary area.
    const area = this.toPincode() !== s.deliveryPincode ? to.areaId : !s.destinationAreaId ? null : to.state === 'loading' ? s.destinationAreaId : to.areaId ?? s.destinationAreaId;
    const parcels = this.itemType() === 'DOCUMENT' ? this.docWeightGrams() : this.rows().map((r) => [r.length, r.width, r.height, r.weightGrams, r.pieces]);
    return JSON.stringify([this.branchId, this.edit.bookingDate(), this.fromPincode(), this.toPincode(), area,
      this.itemType(), this.numPieces(), parcels, this.modeId(), this.paymentModeId(), this.client()?.id, this.fovOn(), this.isCod(), this.codAmount(),
      this.d()['packageValue'], Object.entries(this.chargePicks()).map(([k, p]) => [k, !!p.on]), this.chargeAmountEdits(),
      this.savedOda === null ? this.typedOda() : this.typedOda() === this.savedOda ? null : this.typedOda() ?? 'system']);
  });
  private readonly chargeAmountEdits = signal(0);
  private savedPriceInputs = '';
  /** An edit: the ODA typed at booking, once the rates show it is not the system's. It is part of the saved price, not a change. */
  private savedOda: string | null = null;
  /** Why the typed final amount cannot be booked, or null. */
  protected amountError(): string | null {
    if (!this.amountEdited() || this.amountAsSaved()) return null;
    const v = this.editedAmount() ?? 0;
    const typed = (this.amountText() ?? String(v)).trim();
    if (Number.isNaN(this.typedFreight())) return 'Enter the freight as an amount, e.g. 850 or 850.50, or press "Use system amount".';
    if (typed === '') return 'Enter the final amount, or press "Use system amount".';
    if (Number.isNaN(v)) return 'The final amount must be a number, e.g. 850 or 850.50.';
    if (!(v > 0)) return 'Enter a final amount above 0.';
    if (/\.\d{3,}$/.test(typed)) return 'The final amount can have at most 2 decimals.';
    if (v < this.amountMin()) return `The final amount can be at most ${this.amountMaxDown()}% below ₹${this.systemAmount()}: at least ₹${this.amountMin()}.`;
    if (v > this.amountMax()) return `The final amount can be at most ${this.amountMaxUp()}% above ₹${this.systemAmount()}: at most ₹${this.amountMax()}.`;
    if (!this.amountReason().trim()) return 'Enter the reason for changing the final amount.';
    return null;
  }
  private readonly dialog = inject(MatDialog);

  constructor() {
    if (this.edit) this.fillFromSaved();
    // A new destination or mode has its own ODA: a typed one goes back to the system's.
    effect(() => { this.toPincode(); this.modeId(); untracked(() => this.typedOda.set(null)); });
    // A business client's settings for this package type, All Modes and per mode (a mode can have its own CFT); none without a client.
    const packageType = computed(() => this.packageTypeId());
    effect((onCleanup) => {
      const id = this.client()?.id ?? null;
      const modeIds = this.serviceOptions().map((o) => String(o.value));
      const packageTypeId = id ? packageType() : null;
      untracked(() => {
        this.clientSettings.set(null);
        this.modeClientSettings.set(new Map());
        if (!id) return;
        const load = (modeId: string | null) => this.chargeMaster.settings(id, modeId, packageTypeId, { silent: true })
          .pipe(map((r) => r?.effective ?? null), catchError(() => of(null)));
        // All together, so the modes are re-priced once. A mode that did not load uses the All Modes settings.
        const sub = forkJoin([load(null), ...modeIds.map(load)]).subscribe(([all, ...own]) => {
          this.clientSettings.set(all);
          this.modeClientSettings.set(new Map(modeIds.flatMap((m, i) => own[i] ? [[m, own[i]!] as const] : [])));
          // Step by step has no automatic re-pricing: modes already priced used the weight without this CFT.
          if (this.view() === 'steps' && !this.edit && this.active() >= 2) this.loadRates();
        });
        onCleanup(() => sub.unsubscribe());
      });
    });
    // Step by step has no automatic re-pricing: modes already priced used the GST % before this one.
    let gstUsed = this.gstPercent();
    effect(() => {
      const pct = this.gstPercent();
      if (pct === gstUsed) return;
      gstUsed = pct;
      untracked(() => { if (this.view() === 'steps' && !this.edit && this.active() >= 2) this.loadRates(); });
    });
    // Charges Master: refresh the clerk's charge amounts for the chosen mode, customer, pieces and COD amount.
    effect(() => {
      const m = this.chosen();
      this.client(); this.isCod(); this.codAmount(); this.numPieces(); packageType();
      untracked(() => this.loadChargeLines(m));
    });
    // A new price (mode, weight, FOV, COD…) clears a final amount typed against the old one.
    // On an edit only a change made here does, not the price arriving for the first time.
    let lastSystem = 0;
    let lastInputs = this.savedPriceInputs;
    effect(() => {
      if (this.edit) {
        const inputs = this.priceInputs();
        if (inputs !== lastInputs) { lastInputs = inputs; untracked(() => this.resetAmount()); }
        return;
      }
      const sys = this.systemAmount();
      if (sys !== lastSystem) { lastSystem = sys; if (this.editedAmount() !== null) { this.editedAmount.set(null); this.amountText.set(null); this.amountReason.set(''); } }
    });
    // Single page: re-price every mode whenever what prices it changes (debounced).
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      if (this.view() !== 'single' && !this.edit) return;
      const ready = !this.stepError(0) && !this.stepError(1) && this.gst.ready();
      const key = this.ratesKeyNow(ready);
      if (!ready || key === this.ratesKey) return;
      clearTimeout(timer);
      timer = setTimeout(() => { this.ratesKey = key; this.loadRates(); }, 400);
    });
    this.destroyRef.onDestroy(() => clearTimeout(timer));
    // Partner carriers: asked again whenever what they price changes (debounced); a price for the old booking is never booked.
    let carrierTimer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      const inputs = this.carrierInputs();
      untracked(() => {
        clearTimeout(carrierTimer);
        this.carriersSeq++;
        if (!inputs) {
          this.carriers.set(null);
          this.carriersLoading.set(false);
          if (!this.carrierMode()) this.carrierKey.set(null);
          return;
        }
        this.carriersLoading.set(true);
        carrierTimer = setTimeout(() => this.loadCarriers(inputs), 600);
      });
    });
    this.destroyRef.onDestroy(() => clearTimeout(carrierTimer));
  }

  /** Fills every field from the saved shipment, without the client's record overwriting the parties. */
  private fillFromSaved(): void {
    const { shipment: s, form: f, charge } = this.edit!;
    const r = splitRemarks(s.remarks);
    const codes = new Set(f.chargeLines.map((l) => l.code));
    this.itemType.set(savedKind(this.edit!));
    this.awbNumber.set(s.shipmentNumber);
    this.referenceId.set(r.referenceId);
    this.fromPincode.set(s.pickupPincode ?? '');
    this.toPincode.set(s.deliveryPincode ?? '');
    this.numPieces.set(savedPieces(s));
    this.docWeightGrams.set(grams(s.actualWeight));
    if (s.items.length) {
      this.rows.set(s.items.map((i) => ({ length: i.lengthCm ?? null, width: i.widthCm ?? null, height: i.heightCm ?? null,
        weightGrams: grams(i.weight / (i.quantity || 1)), pieces: i.quantity || 1, saved: i })));
    } else {
      this.rows.set([{ length: null, width: null, height: null, weightGrams: grams(s.actualWeight / (s.numberOfPackages || 1)), pieces: s.numberOfPackages || 1 }]);
    }
    this.modeId.set(s.serviceTypeId);
    this.fovOn.set(s.insuranceApplicable);
    this.paymentModeId.set(s.paymentModeId);
    this.codAmount.set(s.codAmount ? String(s.codAmount) : '');
    this.collectOn.set(!!s.codAmount);
    this.chargePicks.set({ ...Object.fromEntries(f.chargeLines.filter((l) => l.code !== 'COD').map((l) => [l.code, { on: true, amount: l.amount }])),
      ...(s.codAmount ? { COD: { on: codes.has('COD') || !!charge?.codCharge } } : {}) });
    this.payMethod.set(f.paymentMethod ?? 'CASH');
    this.payRef.set(f.paymentReference ?? '');
    this.d.set({ packageDescription: savedDescription(s.items), packageValue: s.declaredValue ? String(s.declaredValue) : '', ucode: s.ucode ?? '',
      pickupName: s.senderName, pickupAddress: s.senderAddress, pickupContact: s.senderContact, pickupAltContact: r.pickupAltContact, pickupEmail: r.pickupEmail,
      deliveryName: s.receiverName, deliveryAddress: s.receiverAddress, deliveryContact: s.receiverContact, deliveryAltContact: r.deliveryAltContact,
      deliveryEmail: r.deliveryEmail });
    if (f.systemNetAmount != null && f.finalAmountReason && f.netAmount != null) {
      this.editedAmount.set(f.netAmount);
      this.amountText.set(String(f.netAmount));
      this.amountReason.set(f.finalAmountReason);
    }
    if (f.businessCustomerId) {
      // Until its record is in (and for good when it is another branch's client): enough to save it unchanged.
      this.client.set({ id: f.businessCustomerId, displayName: f.businessCustomerName ?? 'Saved client', customerCode: '', mobile: '', addresses: [] } as unknown as CustomerResponse);
      this.clientQuery.set(f.businessCustomerName ?? 'Saved client');
    }
    this.savedPriceInputs = this.priceInputs();
  }

  private ratesKey = '';
  /** What the rates depend on; a change re-prices every mode. */
  private ratesKeyNow(ready = true): string {
    // The package itself, not the chosen mode's weight: picking a mode must not re-price.
    const pkg = this.itemType() === 'DOCUMENT' ? this.docWeightGrams() : JSON.stringify(this.rows());
    return [ready, this.branchId, this.fromPincode(), this.toPincode(), this.toInfo().areaId, pkg, this.itemType(), this.numPieces(),
      this.serviceOptions().length, this.divisors().size, this.client()?.id, this.gstPercent(), this.serviceOptions().map((o) => this.divisorFor(String(o.value))).join(),
      ...(this.edit ? [this.edit.bookingDate()] : [])].join('|');
  }
  private ratesSeq = 0;

  protected setView(v: 'steps' | 'single'): void {
    this.view.set(v);
    if (this.edit) return;
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable: the choice lasts this visit only */ }
  }

  ngOnInit(): void {
    // QR/UPI (V235): the company admins a counter payment can be paid into; Credit bookings never pay at the counter.
    if (!this.credit && !this.edit) {
      this.shipments.upiReceivers().subscribe({ next: (list) => this.upiAdmins.set(list), error: () => this.upiAdmins.set([]) });
    }
    if (this.edit) {
      this.lookup('from', this.fromPincode());
      this.lookup('to', this.toPincode());
      const id = this.client()?.id;
      if (id) {
        this.customers.get(id).subscribe({ next: (c) => { if (this.client()?.id === id) {
          this.client.set(c);
          this.clientQuery.set(`${c.displayName} (${c.customerCode})`);
        } }, error: () => undefined });
      }
    } else {
      this.focusLater();
      this.breadcrumb.set([{ label: 'Shipments', route: '/shipments' }, { label: this.credit ? (this.reverse() ? 'Reverse Shipment' : 'Credit Shipment') : 'Domestic (CASH) Shipment' }]);
    }
    if (this.credit || this.edit) {
      this.businessCustomers.businessCustomers().subscribe({
        next: (p) => this.clientOptions.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` }))),
        error: () => this.notify.error('Could not load the credit clients.')
      });
    }
    this.masters.options('service-types').subscribe((o) => this.serviceOptions.set(o));
    this.masters.options('package-types').subscribe((o) => this.packageTypeOptions.set(o));
    this.masters.serviceTypeDirectory().subscribe((rows) => {
      this.deliveryDays.set(new Map(rows.map((r) => [r.id, r.deliveryDays])));
      this.divisors.set(new Map(rows.map((r) => [r.id, r.volumetricDivisor ?? null])));
      this.airTypes.set(new Set(rows.filter((r) => r.network === 'AIR' || r.network === 'AIR_CARGO').map((r) => r.id)));
    });
    this.masters.options('payment-modes').subscribe((o) => {
      this.paymentOptions.set(o);
      // Cash counter: Paid is the default, as on the earlier portal. Credit: always To Be Billed.
      const paid = this.credit
        ? o.find((opt) => /\(TBB\)$/i.test(opt.label)) ?? o.find((opt) => /credit|to be billed/i.test(opt.label))
        : o.find((opt) => /\(PAID\)$/i.test(opt.label)) ?? o.find((opt) => /cash/i.test(opt.label));
      if (paid && !this.paymentModeId()) this.paymentModeId.set(String(paid.value));
    });
    // GST without a business customer: the company's one rate (Settings → Finance), not the branch's.
    this.settings.get().subscribe({
      next: (d) => {
        const finance = (d as { finance?: { gstPercentage?: number; upiId?: string | null; upiPayeeName?: string | null;
          netAmountMaxDecreasePercent?: number; netAmountMaxIncreasePercent?: number; roundOffRule?: string } })?.finance;
        const gst = finance?.gstPercentage;
        if (gst != null) this.companyGst.set(Number(gst));
        if (finance?.netAmountMaxDecreasePercent != null) this.amountMaxDown.set(Number(finance.netAmountMaxDecreasePercent));
        if (finance?.netAmountMaxIncreasePercent != null) this.amountMaxUp.set(Number(finance.netAmountMaxIncreasePercent));
        if (finance?.roundOffRule) this.roundOffRule.set(finance.roundOffRule);
        this.upiId.set(finance?.upiId || null);
        this.upiPayee.set(finance?.upiPayeeName || null);
      },
      error: () => { /* keep the default; the server's figure is what books */ }
    });
    if (this.edit) return; // its own branch and sender pincode
    this.masters.branchDirectory().subscribe((list) => {
      if (!this.ownBranchId) {
        const active = list.filter((b) => b.status === 'ACTIVE')
          .sort((a, b) => a.branchCode.localeCompare(b.branchCode, undefined, { numeric: true }));
        this.bookingBranches.set(active.map((b) => ({ id: b.id, label: `${b.branchName} (${b.branchCode})`, postalCode: b.postalCode })));
        if (!this.pickedBranchId() && active.length) this.pickedBranchId.set(active[0].id);
      }
      const mine = list.find((b) => b.id === this.branchId);
      if (mine?.postalCode && !this.fromPincode()) this.lookup('from', mine.postalCode);
    });
  }

  /** A company admin changes the booking branch: rates re-price from it (step by step: when the modes step opens). */
  protected pickBookingBranch(id: string): void {
    if (!id || id === this.pickedBranchId()) return;
    const before = this.bookingBranches().find((b) => b.id === this.pickedBranchId());
    this.pickedBranchId.set(id);
    // The sender pincode followed the old branch: move it to the new one's.
    const now = this.bookingBranches().find((b) => b.id === id);
    if (now?.postalCode && (!this.fromPincode() || this.fromPincode() === before?.postalCode)) this.lookup('from', now.postalCode);
    if (this.view() === 'steps' && this.active() >= 2) this.loadRates();
  }

  // ---------- helpers for the template ----------
  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected num(e: Event): number | null {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? null : Number(v);
  }
  protected adorn(i: PincodeInfo): string {
    return i.state === 'loading' ? 'Checking…' : i.state === 'ok' ? (i.city ?? i.district ?? '✓') : '';
  }

  protected setItemType(t: PackageKind): void {
    this.itemType.set(t);
    this.modes.set([]); this.unavailable.set([]);
    this.modeId.set(null);
  }

  protected onPincode(side: 'from' | 'to', e: Event): void {
    const input = e.target as HTMLInputElement;
    input.value = input.value.replace(/\D/g, '').slice(0, 6);
    this.lookup(side, input.value);
  }

  /**
   * Six digits → the pincode's zone, Area and city (shown under the field) and, for the destination, every Area of the
   * pincode to choose from (the primary first) and the chosen Area's serviceability.
   */
  private lookup(side: 'from' | 'to', code: string): void {
    (side === 'from' ? this.fromPincode : this.toPincode).set(code);
    const info = side === 'from' ? this.fromInfo : this.toInfo;
    const seq = ++this.lookupSeq[side];
    if (!PINCODE.test(code)) { info.set({ state: 'idle' }); return; }
    info.set({ state: 'loading' });
    this.masters.list(MASTER_DEFINITIONS['pincodes'], { page: 0, size: 5, search: code }).pipe(
      switchMap((page) => {
        const match = page.content.find((r) => r.code === code);
        if (!match) return of<PincodeInfo>({ state: 'error', message: 'This pincode is not on file.' });
        const masterZone = (match['zone'] as string | null | undefined) || null;
        const zone$ = this.zoneTariff.resolve(code, side === 'from' ? 'FROM' : 'TO').pipe(
          map((r) => r.zone?.code ?? null), catchError(() => of(null as string | null)));
        return forkJoin({ areas: this.masters.pincodeAreas(match.id), region: zone$ }).pipe(
          switchMap(({ areas, region }) => {
            const zone = masterZone ?? region;
            const sorted = [...areas].sort((a, b) => Number(b.primary) - Number(a.primary));
            const area = sorted.find((a) => a.areaId === this.savedAreaId(side, code)) ?? sorted.find((a) => a.primary) ?? sorted[0];
            if (!area) return of<PincodeInfo>({ state: 'error', zone, region, message: 'No area is set up for this pincode.' });
            return this.resolveArea(side, code, area, zone, sorted).pipe(map((r): PincodeInfo => ({ ...r, region })));
          })
        );
      }),
      catchError(() => of<PincodeInfo>({ state: 'error', message: 'Could not check this pincode.' }))
    ).subscribe((r) => { if (seq === this.lookupSeq[side]) info.set(this.keepSavedPlace(side, code, r)); });
  }

  private savedAreaId(side: 'from' | 'to', code: string): string | null {
    const s = this.edit?.shipment;
    return s && side === 'to' && code === s.deliveryPincode ? s.destinationAreaId ?? null : null;
  }

  /** An edit does not stop on a saved pincode that is no longer on file or served: the shipment is already booked there. */
  private keepSavedPlace(side: 'from' | 'to', code: string, r: PincodeInfo): PincodeInfo {
    const s = this.edit?.shipment;
    if (!s || r.state !== 'error' || code !== (side === 'from' ? s.pickupPincode : s.deliveryPincode)) return r;
    if (side === 'to' && r.areaId && s.destinationAreaId && r.areaId !== s.destinationAreaId) return r;
    return { ...r, state: 'ok', city: r.city ?? (side === 'from' ? s.fromCity : s.toCity), areaId: r.areaId ?? this.savedAreaId(side, code), message: undefined };
  }

  /** The chosen Area's city and district and, for the destination, whether delivery reaches it. */
  private resolveArea(side: 'from' | 'to', code: string, area: PincodeAreaRow, zone: string | null,
                      areas: PincodeAreaRow[]): Observable<PincodeInfo> {
    const base = { zone, areas, areaId: area.areaId, areaName: area.areaName };
    const geo = this.masters.pincodeGeo(code, area.areaId).pipe(catchError(() => of(null)));
    if (side === 'from') {
      return geo.pipe(map((g): PincodeInfo => ({ ...base, state: 'ok', city: g?.cityName ?? area.cityName, district: g?.districtName ?? null })));
    }
    return forkJoin({ geo, svc: this.shipments.checkServiceability(code, area.areaId, this.branchId).pipe(catchError(() => of(null))) }).pipe(
      map(({ geo: g, svc }): PincodeInfo => svc && !svc.serviceable
        ? this.edit ? { ...base, state: 'error', city: svc.cityName ?? area.cityName, message: svc.message ?? 'Delivery is not available to this area.' }
          : { ...base, state: 'ok', city: g?.cityName ?? svc.cityName ?? area.cityName, district: g?.districtName ?? null,
            unserved: svc.message ?? 'Delivery is not available to this area.' }
        : { ...base, state: 'ok', city: g?.cityName ?? svc?.cityName ?? area.cityName, district: g?.districtName ?? null })
    );
  }

  /** The destination Area picked from the pincode's list: re-checked, and the rates follow it. */
  protected selectToArea(areaId: string): void {
    const cur = this.toInfo();
    const area = cur.areas?.find((a) => a.areaId === areaId);
    if (!area || area.areaId === cur.areaId) return;
    const seq = ++this.lookupSeq.to;
    this.toInfo.set({ ...cur, unserved: undefined, state: 'loading', areaId: area.areaId, areaName: area.areaName });
    this.resolveArea('to', this.toPincode(), area, cur.zone ?? null, cur.areas ?? [])
      .pipe(map((r): PincodeInfo => ({ ...r, region: cur.region })))
      .subscribe((r) => { if (seq === this.lookupSeq.to) this.toInfo.set(this.keepSavedPlace('to', this.toPincode(), r)); });
  }

  /** "Region PUNE · Zone WEST · Area Kothrud · City Pune": what a pincode resolved to, under its field. Region is the
   *  rate card's first lookup, the pincode master's Zone (NORTH, SOUTH…) the next. */
  protected placeLine(i: PincodeInfo): string {
    if (i.state === 'idle' || i.state === 'loading' || (!i.city && !i.areaName && !i.zone)) return '';
    return [i.region && i.region !== i.zone ? `Region ${i.region}` : null, `Zone ${i.zone || 'not set'}`, i.areaName ? `Area ${i.areaName}` : null, i.city ? `City ${i.city}` : null]
      .filter(Boolean).join(' · ');
  }

  protected setNumPieces(e: Event): void {
    const n = this.num(e);
    this.numPieces.set(n && n > 0 ? Math.floor(n) : null);
    // One size row covering every piece, as the earlier portal started it.
    if (this.itemType() !== 'DOCUMENT' && n && n > 0 && this.rows().length === 1) {
      this.rows.update((rs) => [{ ...rs[0], pieces: Math.floor(n) }]);
    }
  }

  protected setRow(i: number, key: keyof SizeRow, e: Event): void {
    const n = this.num(e);
    this.rows.update((rs) => rs.map((r, j) => j === i ? { ...r, [key]: key === 'pieces' ? (n == null ? 0 : Math.max(1, Math.floor(n))) : n } : r));
  }

  /** Last row's pieces committed (Enter or leaving the box) and fewer than the total covered:
   *  open a row for the rest, so Enter flows straight into it. Not on every keystroke — clearing
   *  the box to retype it must not add a row. */
  protected fillRemainder(i: number): void {
    const total = this.rows().reduce((s, r) => s + r.pieces, 0);
    const wanted = this.numPieces() ?? 0;
    if (i === this.rows().length - 1 && total < wanted) {
      this.rows.update((rs) => [...rs, { length: null, width: null, height: null, weightGrams: null, pieces: wanted - total }]);
    }
  }

  protected addRow(): void {
    this.rows.update((rs) => [...rs, { length: null, width: null, height: null, weightGrams: null, pieces: 1 }]);
  }

  protected removeRow(i: number): void {
    this.rows.update((rs) => rs.length > 1 ? rs.filter((_, j) => j !== i) : rs);
  }

  protected setD(key: string, e: Event): void {
    const v = this.val(e);
    this.d.update((d) => ({ ...d, [key]: v }));
  }

  protected setDigits(key: string, e: Event, max: number): void {
    const input = e.target as HTMLInputElement;
    input.value = input.value.replace(/\D/g, '').slice(0, max);
    this.d.update((d) => ({ ...d, [key]: input.value }));
  }

  // ---------- navigation ----------
  protected back(): void {
    if (this.active() > 0) this.goTo(this.active() - 1);
  }

  /** Moves to a step and puts the cursor in its first field. */
  private goTo(step: number): void {
    this.active.set(step);
    this.focusLater();
  }

  protected answerWeight(ok: boolean): void {
    this.weightAsk.set(false);
    if (ok) { this.goTo(2); this.loadRates(); } else { this.focusLater(); }
  }

  private openPreview(): void {
    this.previewOpen.set(true);
    this.focusLater('[data-autofocus]');
  }

  // ---------- keyboard: Enter works like Tab, arrows move inside a choice group ----------
  /** 0 for the option that takes Tab focus in its group (the chosen one, else the first), -1 for the rest. */
  protected roving(selected: string | null, value: string, first: string | null): number {
    return (selected ?? first) === value ? 0 : -1;
  }

  protected onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    const radio = t.closest<HTMLElement>('[role="radio"]');
    const arrows = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
    if (radio && arrows.includes(e.key)) {
      const group = radio.closest('[role="radiogroup"]');
      const opts = group ? Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')) : [];
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const nextOpt = opts[(opts.indexOf(radio as HTMLButtonElement) + step + opts.length) % opts.length];
      e.preventDefault();
      nextOpt?.click();
      nextOpt?.focus();
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    if (radio) {
      e.preventDefault();
      radio.click();
      const group = radio.closest('[role="radiogroup"]') ?? radio;
      setTimeout(() => this.focusNext(group));
      return;
    }
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) {
      e.preventDefault();
      this.cdr.detectChanges(); // a size row the last keystroke opened must exist before the cursor moves on
      if (this.leavingPackagesForRates(t)) return;
      this.focusNext(t);
    }
    // a focused button keeps its own Enter (Next, Preview & Book, Yes, Confirm)
  }

  /** Single page: Enter on the last package field while the rates are not shown yet — fetch them now
   *  and put the cursor on the delivery modes when they arrive, instead of skipping past that section. */
  private awaitModes = false;
  private leavingPackagesForRates(from: HTMLElement): boolean {
    if (this.view() !== 'single' || this.chosen() || this.stepError(0) || this.stepError(1)) return false;
    const section = this.host.nativeElement.querySelector('[data-sec="packages"]')?.closest('.card');
    if (!section?.contains(from)) return false;
    const next = this.navStops().find((el) => from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (next && section.contains(next)) return false; // still inside Packages
    if ((this.modes().length || this.carriers()?.options.length) && !this.ratesLoading()) { this.focusModes(); return true; }
    this.awaitModes = true;
    if (this.toInfo().unserved) return true; // the carriers are on their way
    this.ratesKey = this.ratesKeyNow(); // the debounced refresh then sees nothing new to fetch
    this.loadRates();
    return true;
  }

  private focusModes(): void {
    setTimeout(() => {
      this.cdr.detectChanges();
      const opt = this.host.nativeElement.querySelector<HTMLElement>('.modes [role="radio"][tabindex="0"]');
      if (opt) { opt.focus(); return; }
      const desc = this.host.nativeElement.querySelector<HTMLElement>('textarea');
      desc?.focus();
    });
  }

  /** Every place the cursor can stop, in page order: editable fields, the chosen option of each group, and the main buttons. */
  private navStops(root: ParentNode = this.host.nativeElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>('input, textarea, button')).filter((el) =>
      !(el as HTMLInputElement).disabled && !(el as HTMLInputElement).readOnly && el.tabIndex !== -1 &&
      !el.closest('[data-nav-skip]') && el.offsetParent !== null);
  }

  private focusNext(from: Element): void {
    const next = this.navStops().find((el) => !from.contains(el) && (from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (!next) return;
    next.focus();
    if (next instanceof HTMLInputElement) { try { next.select(); } catch { /* some input types cannot select */ } }
  }

  /** After the view updates: focus the element matching `selector`, else the first stop in the current step or page. */
  private focusLater(selector?: string): void {
    setTimeout(() => {
      this.cdr.detectChanges();
      const root = this.host.nativeElement;
      const target = selector
        ? root.querySelector<HTMLElement>(`${selector} button`) ?? root.querySelector<HTMLElement>(selector)
        : null;
      if (!target && this.credit && !this.client()) { root.querySelector<HTMLElement>('[data-client-input]')?.focus(); return; }
      const scope = root.querySelector('.wiz .card') ?? root.querySelector('.sp__main') ?? root;
      (target ?? this.navStops(scope)[0])?.focus();
    });
  }

  protected next(print = false): void {
    const error = this.stepError(this.active());
    if (error) { this.notify.error(error); if (error === this.amountError()) this.focusAmountProblem(); return; }
    switch (this.active()) {
      case 0: {
        const awb = this.awbNumber().trim();
        if (!awb) { this.goTo(1); return; }
        this.busy.set(true);
        this.shipments.list({ page: 0, size: 5, search: awb }).pipe(catchError(() => of(null))).subscribe((page) => {
          this.busy.set(false);
          if (page?.content.some((s) => s.id !== this.edit?.shipment.id && s.shipmentNumber?.toUpperCase() === awb.toUpperCase())) {
            this.notify.error('Shipment No already exists. Please use a different Shipment No.');
            return;
          }
          this.goTo(1);
        });
        return;
      }
      case 1:
        if (this.active() === this.steps.length - 1) break;
        this.ratesKey = '';
        this.weightAsk.set(true);
        this.focusLater('[data-autofocus]');
        return;
      default:
        if (this.active() === this.steps.length - 1) { this.finish(print); return; }
        this.goTo(this.active() + 1);
    }
  }

  /** A shipment that keeps its price may have been imported with a pincode (or none) this page would not take. */
  private savedPin(side: 'from' | 'to'): boolean {
    const s = this.edit?.shipment;
    return this.kept && (side === 'from' ? this.fromPincode() === (s!.pickupPincode ?? '') : this.toPincode() === (s!.deliveryPincode ?? ''));
  }
  /** Shipments from elsewhere can lack a value this page asks for: what was empty or zero when opened may stay so. */
  private savedBlank(key: string): boolean {
    const s = this.edit?.shipment;
    return this.kept && !({ packageValue: s!.declaredValue, pickupName: s!.senderName, pickupAddress: s!.senderAddress, pickupContact: s!.senderContact,
      deliveryName: s!.receiverName, deliveryAddress: s!.receiverAddress, deliveryContact: s!.receiverContact } as Record<string, unknown>)[key];
  }

  /** Why the Mode of Dispatch box cannot show rates yet (pincodes, then packages), or null. */
  protected ratesBlockedBy(): string | null {
    return this.stepError(0) ?? this.stepError(1);
  }

  /** Why the given step cannot move on yet, or null. */
  stepError(step: number): string | null {
    switch (step) {
      case 0:
        if (this.credit && !this.client()) return 'Select the credit client first.';
        if (this.edit && this.clientTyped && (this.credit || this.clientQuery().trim())) {
          return this.credit ? 'Pick the credit client from the list.' : 'Pick the customer from the list, or clear the name.';
        }
        if (!this.itemType()) return 'Please select an Item Type.';
        if (!PINCODE.test(this.fromPincode()) && !this.savedPin('from')) return 'Enter the 6-digit consignor (sender) pincode.';
        if (!PINCODE.test(this.toPincode()) && !this.savedPin('to')) return 'Enter the 6-digit consignee (receiver) pincode.';
        if (this.fromInfo().state === 'loading' || this.toInfo().state === 'loading') return 'Still checking the pincodes — try again in a moment.';
        if (this.fromInfo().state === 'error') return this.fromInfo().message ?? 'Pickup pincode is not serviceable.';
        if (this.toInfo().state !== 'ok' && !this.savedPin('to')) return this.toInfo().message ?? 'Pincode is not serviceable.';
        if (!this.branchId) return 'Pick the booking branch at the top of the page.';
        return null;
      case 1: {
        const pieces = this.numPieces();
        if (!pieces) return 'Enter the number of pieces.';
        if (this.itemType() === 'DOCUMENT') return (this.docWeightGrams() ?? 0) > 0 ? null : 'Enter the total weight in grams.';
        if (this.rows().some((r) => !r.weightGrams || r.weightGrams <= 0)) return 'Enter the weight of every package size.';
        const total = this.rows().reduce((s, r) => s + r.pieces, 0);
        return total === pieces ? null : `Pieces of same size add up to ${total}, but Number of Pieces is ${pieces}.`;
      }
      case 2:
        return this.carrierError() ?? (this.chosen() ? null : 'Please select a mode of shipment.');
      case 3: {
        const d = this.d();
        const required: [string, string][] = [['packageDescription', 'Package Description'], ['packageValue', 'Package Value'],
          ['pickupName', 'Pickup Name'], ['pickupAddress', 'Pickup Address'], ['pickupContact', 'Pickup Contact Number'],
          ['deliveryName', 'Delivery Name'], ['deliveryAddress', 'Delivery Address'], ['deliveryContact', 'Delivery Contact Number']];
        const missing = required.find(([k]) => !d[k]?.trim() && !this.savedBlank(k));
        if (missing) return `${missing[1]} is required.`;
        if (!(Number(d['packageValue']) > 0) && !this.savedBlank('packageValue')) return 'Package Value must be more than zero.';
        const phones: [string, string][] = [['pickupContact', 'Pickup Contact Number'], ['pickupAltContact', 'Alternate Pickup Contact Number'],
          ['deliveryContact', 'Delivery Contact Number'], ['deliveryAltContact', 'Alternate Delivery Contact Number']];
        const s = this.edit?.shipment;
        const remarks = splitRemarks(s?.remarks);
        const savedPhone: Record<string, string | undefined> = { pickupContact: s?.senderContact, deliveryContact: s?.receiverContact,
          pickupAltContact: remarks.pickupAltContact, deliveryAltContact: remarks.deliveryAltContact };
        const bad = phones.find(([k]) => d[k] && !contactOk(d[k], savedPhone[k]));
        if (bad) return `${bad[1]} must be exactly 10 digits.`;
        return this.credit ? this.codError() ?? (this.edit ? this.amountError() : null) : null;
      }
      case 4:
        if (this.carrierError()) return this.carrierError();
        if (this.amountError()) return this.amountError();
        if (!this.edit && this.isPaidMode() && this.payMethod() === 'UPI_QR' && !this.upiReceivedBy()) {
          return 'Choose the company admin whose QR/UPI the customer paid into.';
        }
        if (this.paymentModeId()) return this.codError();
        return this.credit ? 'The payment-mode list has no To Be Billed (TBB) mode — add it under Masters.' : 'Please select a payment method.';
      default:
        return null;
    }
  }

  /** The package type the zone tariff prices by: Document, Non Document or Laptop. */
  private packageTypeId(): string | null {
    const kind = this.itemType();
    if (this.edit && kind === savedKind(this.edit) && (this.kept || this.edit.shipment.packageTypeId)) return this.edit.shipment.packageTypeId ?? null;
    return packageTypeOf(kind, this.packageTypeOptions());
  }

  /** Every service priced for this destination and weight (one freight call each). */
  private loadRates(): void {
    const services = this.serviceOptions();
    const areaId = this.toInfo().areaId;
    if (this.kept) { this.modes.set(this.keptModes()); this.unavailable.set([]); return; }
    if (!services.length || !areaId || !this.branchId || this.toInfo().unserved) { this.ratesSeq++; this.ratesLoading.set(false); this.modes.set([]); this.unavailable.set([]); return; }
    this.ratesLoading.set(true);
    const seq = ++this.ratesSeq;
    const calls: Observable<ModeRate>[] = services.map((svc) => {
      const label = svc.label.replace(/\s*\(.*\)$/, '');
      const cargo = /cargo/i.test(svc.label);
      const days = this.deliveryDays().get(String(svc.value)) ?? null;
      const chargeable = this.weightsFor(String(svc.value)).chargeable;
      return this.freight.calculate({
        bookingBranchId: this.branchId!, destinationPincode: this.toPincode(), destinationAreaId: areaId,
        chargeableWeight: chargeable, businessCustomerId: this.client()?.id ?? null,
        declaredValue: Number(this.d()['packageValue']) || null,
        serviceTypeId: String(svc.value), packageTypeId: this.packageTypeId(),
        numberOfPackages: this.numPieces() || 1, bookingDate: this.edit?.bookingDate() ?? null,
        // A credit client's card prices from the sender's pincode, wherever the booking is made.
        originPincode: /^\d{6}$/.test(this.fromPincode()) ? this.fromPincode() : null,
        reversePickup: this.credit && this.reverse()
      }, { silent: true }).pipe(
        map((r): ModeRate => {
          const freight = Number(r.baseFreight ?? 0);
          const oda = Number(r.odaCharge ?? 0);
          const extras = Number(r.customerExtraCharges ?? 0);
          const gst = Math.round((freight + oda + extras) * this.gstPercent()) / 100;
          return { serviceTypeId: String(svc.value), label, total: r.totalFreight, freight, oda, extras, gst,
            estimate: Math.round(freight + oda + extras + gst), days: daysFor(r.tatHours, days), basis: r.weightSlabLabel,
            chargeable, cargo, defaultRate: (r.defaultRate === true && this.credit && !!this.client()) || undefined,
            pending: (r.ratePending === true && this.credit && !!this.client()) || undefined, error: r.ratePendingReason ?? undefined };
        }),
        catchError((e: HttpErrorResponse) => of<ModeRate>({ serviceTypeId: String(svc.value), label, total: null,
          error: e?.error?.message ?? 'No rate for this destination.', freight: 0, oda: 0, extras: 0, gst: 0, estimate: 0, days, chargeable }))
      );
    });
    forkJoin(calls).pipe(map((rates) => this.withSavedPrice(rates))).subscribe((rates) => {
      if (seq !== this.ratesSeq) return; // a newer request is on its way
      this.ratesLoading.set(false);
      // Step by step: the rates arrive after the step opened, so put the cursor on them now.
      if (this.view() === 'steps' && this.active() === 2) this.focusLater();
      if (this.awaitModes) { this.awaitModes = false; this.focusModes(); }
      // Only the modes with charges set up for this destination, cheapest first; the rest are left out.
      this.modes.set(pricedModes(rates));
      this.unavailable.set(unavailableModes(rates));
      this.noRates.set(rates.length > 0 && !this.modes().length);
      if (!this.chosen()) this.modeId.set(null);
    });
  }

  /** Every service at the saved amount: a kept price does not depend on the service. */
  private keptModes(): ModeRate[] {
    const net = this.edit!.form.netAmount ?? 0;
    return this.serviceOptions().map((svc) => ({ serviceTypeId: String(svc.value), label: svc.label.replace(/\s*\(.*\)$/, ''), total: net, freight: net, oda: 0,
      extras: 0, gst: 0, estimate: net, days: this.deliveryDays().get(String(svc.value)) ?? null, chargeable: this.weightsFor(String(svc.value)).chargeable }));
  }

  /** Other Charges typed on the saved shipment on top of its rate card's own, kept on every mode; null until first priced. */
  private typedOther: number | null = null;
  /** On an edit: the saved shipment's typed rate per kg (on its own service) and typed Other Charges are part of the price. */
  private withSavedPrice(rates: ModeRate[]): ModeRate[] {
    if (!this.edit) return rates;
    const { form: f, shipment: s } = this.edit;
    this.typedOther ??= Math.max(0, Math.round((f.typedOtherCharges - (rates.find((r) => r.serviceTypeId === s.serviceTypeId)?.extras ?? 0)) * 100) / 100);
    const own = rates.find((r) => r.serviceTypeId === s.serviceTypeId && r.total !== null);
    if (own && f.odaCharge != null && this.savedOda === null && !this.noFovOda() && !this.lock('charges') && this.priceInputs() === this.savedPriceInputs
      && Math.abs(f.odaCharge - own.oda) >= 0.005) {
      this.savedOda = String(f.odaCharge);
      this.typedOda.set(this.savedOda);
    }
    return rates.map((r) => {
      if (r.total === null) return r;
      const freight = r.serviceTypeId === s.serviceTypeId && f.ratePerKgOverride != null ? Math.round(f.ratePerKgOverride * r.chargeable * 100) / 100 : r.freight;
      const extras = r.extras + this.typedOther!;
      const gst = Math.round((freight + r.oda + extras) * this.gstPercent()) / 100;
      const pending = r.pending && freight <= 0 || undefined;   // an admin's Rate/KG is its price
      return { ...r, freight, extras, gst, estimate: Math.round(freight + r.oda + extras + gst), pending };
    });
  }

  /** The parcels of an edit: each keeps its saved name, value and flags unless the description, value or rows were changed. */
  private editItems(items: ShipmentItemRequest[]): ShipmentItemRequest[] {
    const { shipment: s, document } = this.edit!;
    const doc = this.itemType() === 'DOCUMENT';
    const sameName = this.d()['packageDescription'] === savedDescription(s.items);
    const value = Number(this.d()['packageValue']) || null;
    if (doc && document && sameName && value === (s.declaredValue || null) && this.docWeightGrams() === grams(s.actualWeight)
      && this.numPieces() === savedPieces(s)) {
      return s.items.map(toItemRequest);
    }
    const saved = doc ? [s.items.length === 1 ? s.items[0] : undefined] : this.rows().map((r) => r.saved);
    const sameValues = value === (s.declaredValue || null) && saved.length === s.items.length && saved.every((i) => !!i);
    return items.map((i, n) => {
      const was = saved[n];
      return was ? { ...i, itemName: sameName ? was.itemName : i.itemName, declaredValue: sameValues ? was.declaredValue ?? null : i.declaredValue,
        fragile: was.fragile, dangerousGoods: was.dangerousGoods } : i;
    });
  }

  /** The same body for a saved shipment; what this page does not show stays as saved. */
  buildEdit(): CreateShipmentRequest {
    const body = this.buildRequest();
    const { shipment: s, form: f, remarks, document } = this.edit!;
    const doc = this.itemType() === 'DOCUMENT';
    const d = this.d();
    const saved = splitRemarks(s.remarks);
    const now = { referenceId: this.referenceId(), pickupAltContact: d['pickupAltContact'], deliveryAltContact: d['deliveryAltContact'], pickupEmail: d['pickupEmail'],
      deliveryEmail: d['deliveryEmail'], rest: remarks() };
    return {
      ...body, items: this.editItems(body.items!),
      numberOfPackages: this.numPieces() === savedPieces(s) ? s.numberOfPackages : this.numPieces(),
      remarks: JSON.stringify(now) === JSON.stringify(saved) ? s.remarks ?? null : joinRemarks(now) || null,
      ...(doc === document ? {} : { shipmentType: doc ? 'DOCUMENT' as const : 'NON_DOCUMENT' as const }),
      ...(this.kept ? { otherCharges: undefined, additionalCharges: undefined, paymentMethod: null, paymentReference: null, codAmount: Number(this.codAmount()) || null }
        : { otherCharges: this.chosen()?.extras || null }),
      ...(this.lock('paymentMethod') ? { paymentMethod: f.paymentMethod ?? null, paymentReference: f.paymentReference ?? null } : {})
    };
  }

  /** The POST /shipments body for what the wizard holds. */
  buildRequest(): CreateShipmentRequest {
    const d = this.d();
    const doc = this.itemType() === 'DOCUMENT';
    const value = Number(d['packageValue']) || null;
    const items: ShipmentItemRequest[] = doc
      ? [{ itemName: d['packageDescription'].trim() || 'Document', quantity: this.numPieces() || 1, weight: round3((this.docWeightGrams() ?? 0) / 1000), declaredValue: value }]
      : this.rows().map((r, i) => ({
        itemName: d['packageDescription'].trim() || (this.itemType() === 'LAPTOP' ? 'Laptop' : 'Parcel'), quantity: r.pieces,
        weight: round3(((r.weightGrams ?? 0) * r.pieces) / 1000),
        lengthCm: r.length, widthCm: r.width, heightCm: r.height,
        declaredValue: i === 0 ? value : null
      }));
    const extra = [
      this.referenceId().trim() && `Ref: ${this.referenceId().trim()}`,
      d['pickupAltContact'] && `Alt pickup: ${d['pickupAltContact']}`,
      d['deliveryAltContact'] && `Alt delivery: ${d['deliveryAltContact']}`,
      d['pickupEmail'].trim() && `Pickup email: ${d['pickupEmail'].trim()}`,
      d['deliveryEmail'].trim() && `Delivery email: ${d['deliveryEmail'].trim()}`
    ].filter(Boolean).join(' · ');
    return {
      ...(this.carrier() ? { carrierQuoteId: this.carrier()!.quoteId } : {}),
      bookedVia: this.credit ? 'CREDIT' : 'CASH', bookingBranchId: this.branchId!, manualShipmentNumber: this.awbNumber().trim() || null,
      pickupPincode: this.fromPincode(), deliveryPincode: this.toPincode(), destinationAreaId: this.toInfo().areaId ?? null,
      senderName: d['pickupName'].trim(), senderAddress: d['pickupAddress'].trim(), senderContact: d['pickupContact'],
      receiverName: d['deliveryName'].trim(), receiverAddress: d['deliveryAddress'].trim(), receiverContact: d['deliveryContact'],
      serviceTypeId: this.modeId()!, packageTypeId: this.packageTypeId(), paymentModeId: this.paymentModeId()!,
      declaredValue: value, numberOfPackages: this.numPieces() || 1, items,
      remarks: extra || null, deliveryType: 'DOOR', businessCustomerId: this.client()?.id ?? null,
      insuranceApplicable: this.fovApplied() || null,
      odaCharge: this.typedOda() != null && !this.noFovOda() ? Number(this.typedOda()) || 0 : null,
      fovCharge: !this.edit && this.typedFov() != null && !this.noFovOda() ? Number(this.typedFov()) || 0 : null,
      fuelCharge: !this.edit && this.typedFuel() != null ? Number(this.typedFuel()) || 0 : null,
      codAmount: this.isCod() ? Number(this.codAmount()) || null : null,
      additionalCharges: this.additionalCharges(),
      ucode: (d['ucode'] ?? '').trim() || null,
      returnPickup: this.credit && this.reverse() ? true : null,
      paymentMethod: this.isPaidMode() ? this.payMethod() : null,
      paymentReference: this.isPaidMode() && this.payMethod() === 'UPI_QR' ? this.payRef().trim() || null : null,
      paymentReceivedBy: !this.edit && this.isPaidMode() && this.payMethod() === 'UPI_QR' ? this.upiReceivedBy() : null,
      finalAmount: this.amountEdited() && !this.freightEdited() ? this.editedAmount() : null,
      ...(this.edit && !this.free() && this.freightEdited() ? { freightAmount: this.typedFreight() } : {}),
      finalAmountReason: this.amountEdited() ? this.amountReason().trim() : null
    };
  }

  /** Single page: check every section, then the AWB number, then open the invoice preview. */
  protected previewAll(print = false): void {
    const names = ['Serviceability', 'Packages', 'Mode of Dispatch', 'Pickup & Delivery', this.credit ? 'Billing' : 'Payment'];
    for (let i = 0; i < names.length; i++) {
      const error = this.stepError(i);
      if (error) { this.notify.error(`${names[i]}: ${error}`); if (error === this.amountError()) this.focusAmountProblem(); return; }
    }
    if (this.carriersExpired()) return;
    if (this.ratesLoading()) { this.notify.error('Rates are still updating — try again in a moment.'); return; }
    const awb = this.awbNumber().trim();
    if (!awb) { this.finish(print); return; }
    this.busy.set(true);
    this.shipments.list({ page: 0, size: 5, search: awb }).pipe(catchError(() => of(null))).subscribe((page) => {
      this.busy.set(false);
      if (page?.content.some((s) => s.id !== this.edit?.shipment.id && s.shipmentNumber?.toUpperCase() === awb.toUpperCase())) {
        this.notify.error('Shipment No already exists. Please use a different Shipment No.');
        return;
      }
      this.finish(print);
    });
  }

  /** Cash: the invoice preview, then Confirm. Credit: book straight away, as the earlier portal's Book Shipment did. */
  private finish(print = false): void {
    if (this.credit || this.edit) {
      const error = this.stepError(4);
      if (error) { this.notify.error(error); return; }
      this.confirm(print);
    } else {
      this.openPreview();
    }
  }

  /** A saved address of several lines, for a one-line box (the browser would join the lines without a space). */
  protected oneLine(v: string | undefined): string { return (v ?? '').replace(/\s*\n\s*/g, ' '); }

  // ---------- credit client ----------
  /** A name typed over the saved one and not picked yet: an edit must not save the old customer behind it. */
  private clientTyped = false;

  protected onClientQuery(e: Event): void {
    this.clientQuery.set(this.val(e));
    this.clientTyped = true;
    this.clientHi.set(0);
    this.clientListOpen.set(true);
    // A cash shipment needs no business customer: clearing the name takes the saved one off.
    if (!this.credit && !this.clientQuery().trim()) this.client.set(null);
  }

  protected closeClientList(): void {
    setTimeout(() => this.clientListOpen.set(false), 120);
  }

  /** Arrows move through the matches; Enter picks the highlighted one and the page's Enter then moves on. */
  protected onClientKey(e: KeyboardEvent): void {
    const n = this.clientMatches().length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.clientListOpen.set(true);
      if (n) this.clientHi.set((this.clientHi() + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
    } else if (e.key === 'Enter') {
      const o = this.clientMatches()[this.clientHi()];
      if (this.clientListOpen() && o && o.value !== this.client()?.id) this.pickClient(String(o.value));
      else if (this.credit && !this.client()) { e.preventDefault(); e.stopPropagation(); }
    } else if (e.key === 'Escape') {
      this.clientListOpen.set(false);
    }
  }

  /** Loads the client and fills its side: the sender (name, mobile, default pickup address, billing pincode),
   *  or on a reverse shipment the receiver (default delivery address). */
  protected pickClient(id: string): void {
    const label = this.clientOptions().find((o) => o.value === id)?.label ?? '';
    this.clientQuery.set(label);
    this.clientListOpen.set(false);
    this.customers.get(id).subscribe({
      next: (cust) => {
        this.client.set(cust);
        this.clientTyped = false;
        this.modes.set([]); this.unavailable.set([]);
        // An edit keeps the mode it was booked on, where the new client has a rate for it.
        if (!this.edit) this.modeId.set(null);
        this.fillClientSide(cust);
      },
      error: () => this.notify.error('Could not load that client.')
    });
  }

  /** The cash page opens the credit page in reverse mode; on the credit page it swaps which side the client fills. */
  protected setReverse(on: boolean): void {
    if (!this.credit) {
      if (on) this.router.navigate(['/shipments/credit'], { queryParams: { reverse: 1 } });
      return;
    }
    if (on === this.reverse()) return;
    this.reverse.set(on);
    const cust = this.client();
    if (!cust) return;
    // The side the client filled before becomes the typed-in party: clear it.
    const was = on ? 'pickup' : 'delivery';
    this.d.update((d) => ({ ...d, [was + 'Name']: '', [was + 'Address']: '', [was + 'Contact']: '', [was + 'AltContact']: '', [was + 'Email']: '' }));
    (on ? this.fromPincode : this.toPincode).set('');
    (on ? this.fromInfo : this.toInfo).set({ state: 'idle' });
    this.modes.set([]); this.unavailable.set([]);
    this.modeId.set(null);
    this.ratesKey = '';
    this.fillClientSide(cust);
  }

  protected pickReturnAddress(id: string): void {
    const a = this.returnAddresses().find((x) => x.id === id);
    if (!a) return;
    this.returnAddressId.set(id);
    this.d.update((d) => ({ ...d, deliveryAddress: this.addressText(a) }));
  }

  protected addressText(a: CustomerAddress): string {
    return [a.addressLine1, a.addressLine2, a.landmark].filter(Boolean).join(', ');
  }

  private fillClientSide(cust: CustomerResponse): void {
    const own = cust.fromAddress?.trim() || [cust.billingAddressLine1, cust.billingAddressLine2].filter(Boolean).join(', ');
    const name = cust.companyName || cust.displayName;
    const contact = (cust.mobile ?? '').replace(/\D/g, '').slice(-10);
    if (this.reverse()) {
      const delivery = cust.addresses.filter((a) => a.status === 'ACTIVE' && a.addressUsage !== 'PICKUP')
        .sort((a, b) => Number(b.isDefaultDelivery) - Number(a.isDefaultDelivery));
      this.returnAddresses.set(delivery);
      this.returnAddressId.set(delivery[0]?.id ?? '');
      this.d.update((d) => ({ ...d, deliveryName: name, deliveryAddress: delivery[0] ? this.addressText(delivery[0]) : own,
        deliveryContact: contact, deliveryEmail: cust.email ?? '' }));
      const pin = cust.fromAddress?.trim() ? bookingFromPincode(cust) : cust.billingPincode;
      if (pin && PINCODE.test(pin)) this.lookup('to', pin);
      return;
    }
    this.returnAddresses.set([]);
    this.returnAddressId.set('');
    const pickup = cust.addresses.filter((a) => a.status === 'ACTIVE' && a.addressUsage !== 'DELIVERY');
    const addr = pickup.find((a) => a.isDefaultPickup) ?? pickup[0];
    this.d.update((d) => ({ ...d, pickupName: name, pickupAddress: addr ? this.addressText(addr) : own,
      pickupContact: contact, pickupEmail: cust.email ?? '' }));
    const from = bookingFromPincode(cust);
    if (PINCODE.test(from)) this.lookup('from', from);
  }

  /** Book the next shipment for the same client: clears the shipment, keeps the client and its side. */
  protected continueInscan(): void {
    this.booked.set(null);
    this.awbNumber.set('');
    this.referenceId.set('');
    const rev = this.reverse();
    if (rev) { this.fromPincode.set(''); this.fromInfo.set({ state: 'idle' }); }
    else { this.toPincode.set(''); this.toInfo.set({ state: 'idle' }); }
    this.numPieces.set(null);
    this.docWeightGrams.set(null);
    this.rows.set([{ length: null, width: null, height: null, weightGrams: null, pieces: 1 }]);
    this.modes.set([]); this.unavailable.set([]);
    this.modeId.set(null);
    this.ratesKey = '';
    this.fovOn.set(false);
    this.typedOda.set(null); this.typedFov.set(null); this.typedFuel.set(null);
    this.codAmount.set('');
    if (this.credit && this.isCod()) this.setCreditCod(false);
    // Keeps the client's side (the sender, or the receiver on a reverse shipment) and clears the other party.
    const other = rev ? 'pickup' : 'delivery';
    this.d.update((d) => ({ ...d, packageDescription: '', packageValue: '', ucode: '', [other + 'Name']: '', [other + 'Address']: '',
      [other + 'Contact']: '', [other + 'AltContact']: '', [other + 'Email']: '' }));
    this.active.set(0);
    this.focusLater();
  }

  protected finishInscan(): void {
    const b = this.booked();
    this.booked.set(null);
    if (b) this.router.navigate(['/shipments', b.id]);
  }

  /** Razorpay: the QR for the final amount; once paid the booking carries on by itself (status Paid), printed only then. */
  private collectByRazorpay(booked: ShipmentResponse, print: boolean): void {
    const { id, shipmentNumber } = booked;
    this.dialog.open<RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult>(RazorpayQrDialog,
      { data: { shipmentId: id, shipmentNumber }, disableClose: true, autoFocus: false })
      .afterClosed().subscribe((result) => {
        if (result === 'PAID') {
          this.notify.success(`Payment received. Shipment ${shipmentNumber} is paid.`);
          if (print) this.printer.printBooked(booked);
        } else this.notify.info(`Shipment ${shipmentNumber} booked; the Razorpay payment is pending. Take it later from the shipment (Pay with Razorpay).`);
        this.router.navigate(['/shipments', id]);
      });
  }

  /** Books the shipment; with `print` (Book & Print) its Shipment Copy and DLC 2 are printed too. */
  protected confirm(print = false): void {
    // The last gate before booking: every step again, the final amount included (it may have been changed since).
    for (let i = 0; i < this.steps.length; i++) {
      const error = this.stepError(i);
      if (error) {
        this.notify.error(error);
        this.previewOpen.set(false);
        if (error === this.amountError()) this.focusAmountProblem();
        return;
      }
    }
    if (this.carriersExpired()) { this.previewOpen.set(false); return; }
    if (this.edit) {
      if (!this.edit.saving()) this.edit.save({ body: this.buildEdit(), amount: this.finalAmount(),
        ...(this.imported ? { chargeableWeight: this.weights().chargeable } : {}) });
      return;
    }
    this.busy.set(true);
    this.shipments.create(this.buildRequest()).subscribe({
      next: (s) => {
        this.busy.set(false);
        this.previewOpen.set(false);
        if (this.credit) {
          this.booked.set({ id: s.id, number: s.shipmentNumber });
          if (print) this.printer.printBooked(s);
          this.focusLater('[data-autofocus]');
          return;
        }
        if (this.isPaidMode() && this.payMethod() === 'RAZORPAY') {
          this.collectByRazorpay(s, print);
          return;
        }
        this.notify.success(`Shipment booked. Shipment No: ${s.shipmentNumber}`);
        if (print) this.printer.printBooked(s);
        this.router.navigate(['/shipments', s.id]);
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        const specific: string | null = err.status >= 400 && err.status < 500 ? err.error?.message : null;
        this.notify.error(specific?.startsWith('Insufficient wallet balance')
          ? 'Insufficient wallet balance — recharge your wallet or choose a different payment mode.'
          : specific ?? 'Could not book this shipment.');
      }
    });
  }
}

/** Kilograms in grams, as the page types weight; three decimals so a weight split over pieces adds up again. */
function grams(kg: number): number { return Math.round(kg * 1_000_000) / 1000; }

/** The Package Description of saved parcels: their names, each once. */
function savedDescription(items: ShipmentItem[]): string { return [...new Set(items.map((i) => i.itemName))].join(', '); }

function savedPieces(s: ShipmentResponse): number { return s.items.reduce((n, i) => n + (i.quantity || 1), 0) || s.numberOfPackages || 1; }

function toItemRequest(i: ShipmentItem): ShipmentItemRequest {
  return { itemName: i.itemName, quantity: i.quantity, weight: i.weight, lengthCm: i.lengthCm, widthCm: i.widthCm, heightCm: i.heightCm,
    declaredValue: i.declaredValue, fragile: i.fragile, dangerousGoods: i.dangerousGoods };
}

function readView(): 'steps' | 'single' {
  try { return localStorage.getItem(VIEW_KEY) === 'single' ? 'single' : 'steps'; } catch { return 'steps'; }
}
