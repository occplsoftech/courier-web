import { ChangeDetectionStrategy, Component, ElementRef, HostListener, computed, effect, inject, signal } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { CreateShipmentRequest, EditLock } from '@core/models/shipment.model';
import { CustomerResponse } from '@core/models/customer.model';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { CustomerService } from '@features/customer/customer.service';
import { MASTER_DEFINITIONS } from '@features/masters/master.config';
import { MasterDataService } from '@features/masters/master-data.service';
import { ZoneTariffService } from '@features/zone-tariff/zone-tariff.service';
import { PincodeAreaRow } from '@core/models/master.model';
import { SettingsService } from '@features/settings/settings.service';
import { BookingChargeService, CustomerChargeSettings } from '@features/charges-master/booking-charge.service';
import { daysFor } from './delivery-days';
import { FreightCalculationService } from './freight-calculation.service';
import { EditLockNote, SHIPMENT_EDIT, contactOk } from './shipment-edit-context';
import { ShipmentService } from './shipment.service';

/** The fields of a Quick Booking, as typed (weight in grams, as the desk is used to). */
export interface QuickBookingFields {
  clientId: string; consignorName: string; fromPincode: string; parcelType: 'DOCUMENT' | 'PARCEL';
  pieces: string; weightGrams: string; awbNumber: string; declaredValue: string;
  consigneeName: string; toPincode: string; consigneeAddress: string; consigneePhone: string;
  /** The service picked from the rated cards (as on Credit Booking); lock it to keep it for the next parcel. */
  serviceTypeId: string;
}
type Field = keyof QuickBookingFields;

/**
 * One line of pieces of the same size (owner, 2026-12-19): how many, the weight of one piece in grams, and its length,
 * breadth and height in cm (optional, all three or none; not for a document). Pieces and total weight are the rows' sums.
 */
export interface QbSizeRow { pcs: string; grams: string; l: string; b: string; h: string; }
type SizeKey = keyof QbSizeRow;
const EMPTY_SIZE: QbSizeRow = { pcs: '', grams: '', l: '', b: '', h: '' };
const SIZE_DIGITS: Record<SizeKey, number> = { pcs: 5, grams: 9, l: 4, b: 4, h: 4 };
/** The divisor when the service type and the client set none (the backend's own default). */
const DEFAULT_DIVISOR = 5000;
/** The most one Quick Booking may weigh, in kg (owner, 2026-12-19). */
const MAX_KG = 1000;

/** A row someone has started: any of its boxes filled. */
const used = (r: QbSizeRow) => !!(r.pcs || r.grams || r.l || r.b || r.h);
const hasSize = (r: QbSizeRow) => Number(r.l) > 0 && Number(r.b) > 0 && Number(r.h) > 0;

/** Total pieces and total grams of the rows. */
export function sizeTotals(rows: QbSizeRow[]): { pieces: number; grams: number } {
  return rows.reduce((t, r) => ({ pieces: t.pieces + (Number(r.pcs) || 0), grams: t.grams + (Number(r.grams) || 0) * (Number(r.pcs) || 0) }),
    { pieces: 0, grams: 0 });
}

/** L×B×H ÷ divisor × pieces over the rows, in kg (the backend's volumetric formula). */
export function sizeVolumetricKg(rows: QbSizeRow[], divisor: number): number {
  return rows.reduce((kg, r) => hasSize(r) ? kg + Number(r.l) * Number(r.b) * Number(r.h) / divisor * (Number(r.pcs) || 0) : kg, 0);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const SIZES_KEY = 'cs.quickBooking.sizes';
type Locks = Partial<Record<Field, boolean>>;

/** One generated AWB, for the session table. */
export interface BookingRow { awb: string; id: string; consignee: string; to: string; pieces: number; kg: number; at: string; service?: string; }

/** One service priced for this parcel: freight + ODA + client charges + GST, rounded, as Credit Booking shows it. */
export interface QbRate {
  id: string; label: string; estimate: number | null; freight?: number; oda?: number; extras?: number; gst?: number;
  days?: number | null; error?: string;
  /** Priced at the company's default rates because this customer has no rate of their own for the service. */
  defaultRate?: boolean;
}

/**
 * A pincode as looked up: its zone (the Zone Tariff zone pricing uses, else the pincode master's), Area and city, and for
 * the destination every Area of the pincode to choose from and whether the chosen one is served.
 */
interface PinInfo {
  state: 'idle' | 'loading' | 'ok' | 'error'; city?: string | null; areaId?: string | null; areaName?: string | null;
  zone?: string | null; region?: string | null; areas?: PincodeAreaRow[]; message?: string;
}

const EMPTY: QuickBookingFields = {
  clientId: '', consignorName: '', fromPincode: '', parcelType: 'PARCEL', pieces: '', weightGrams: '', awbNumber: '',
  declaredValue: '', consigneeName: '', toPincode: '', consigneeAddress: '', consigneePhone: '', serviceTypeId: ''
};
/** The batch: locked from the start, since they rarely change within a run of parcels. */
const BATCH: Field[] = ['clientId', 'consignorName', 'fromPincode', 'parcelType'];
const DIGITS: Partial<Record<Field, number>> = { pieces: 5, weightGrams: 9, declaredValue: 9, fromPincode: 6, toPincode: 6, consigneePhone: 10 };
const PINCODE = /^\d{6}$/;

/** Locks, the values they keep, and this session's AWBs live in this browser tab only: kept across reloads, gone when it closes. */
const SESSION_KEY = 'cs.quickBooking.locked';
const DONE_KEY = 'cs.quickBooking.done';
/** Rows of "Booked this session" shown per page. */
export const LIST_PAGE = 20;

export function readLocked(): { locks: Locks; values: Partial<QuickBookingFields> } {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw === null) return { locks: Object.fromEntries(BATCH.map((k) => [k, true])), values: {} };
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { locks: parsed.locks ?? {}, values: parsed.values ?? {} } : { locks: {}, values: {} };
  } catch {
    return { locks: Object.fromEntries(BATCH.map((k) => [k, true])), values: {} };
  }
}

function writeLocked(locks: Locks, v: QuickBookingFields): void {
  const values: Partial<QuickBookingFields> = {};
  (Object.keys(locks) as Field[]).filter((k) => locks[k]).forEach((k) => { (values as Record<string, string>)[k] = v[k]; });
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ locks, values })); } catch { /* storage unavailable: locks last this visit only */ }
}

function readDone(): BookingRow[] {
  try { return JSON.parse(sessionStorage.getItem(DONE_KEY) ?? '[]') as BookingRow[]; } catch { return []; }
}

/**
 * Quick Booking — the earlier portal's one-screen credit-client booking ("Quick Inscan" there), laid out as a Batch (client, consignor, sender
 * pincode, parcel type: locked for every parcel) and This parcel (pieces, weight, AWB, value, consignee). Every field has a
 * lock; locked fields keep their value for the next parcel. Once the destination and weight are in, every service is priced
 * for the client and shown as a card (as on Credit Booking), the cheapest selected by default; Book Shipment books it To Be Billed on the service picked,
 * then clears the unlocked fields. With {@link SHIPMENT_EDIT} it shows a saved shipment instead and saves the changes to it:
 * no field locks and no session list.
 */
@Component({
  selector: 'app-quick-booking',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, DecimalPipe, MatIconModule, UiButton, EditLockNote],
  template: `
    <div class="qi" (keydown)="onKey($event)">
      @if (!edit) {
      <header class="page__head qi__head">
        <div>
          <h1 class="text-h1">Quick Booking</h1>
          <p class="text-caption">Set the batch once, then type each parcel and press Enter.</p>
        </div>
        <div class="stats">
          <div class="stat"><strong>{{ done().length }}</strong><span>parcels this session</span></div>
          <div class="stat"><strong>{{ totalKg() | number: '1.0-1' }} kg</strong><span>total weight</span></div>
        </div>
      </header>
      }

      <div class="qi__body">
        <section class="card batch" aria-label="Batch">
          <div class="batch__head"><h2 class="sec">@if (!edit) { <mat-icon>lock</mat-icon>Batch } @else { Client }</h2>@if (!edit) { <span class="text-caption">kept for every parcel</span> }</div>
          <div class="f">
            <label class="f__l" for="qi-clientId">Credit Client <b class="req">*</b></label>
            <div class="row">
              <div class="cb">
                <input class="f__i" id="qi-clientId" data-qi role="combobox" aria-autocomplete="list" aria-controls="qi-client-list"
                       [attr.aria-expanded]="clientListOpen()" placeholder="Type the client's name or code…" autocomplete="off"
                       [value]="clientQuery()" [disabled]="!!lockReason('clientId')" (input)="onClientQuery($event)" (focus)="openClientList($event)" (blur)="closeClientList()"
                       (keydown)="onClientKey($event)" />
                @if (clientListOpen() && clientMatches().length) {
                  <ul class="cb__list" id="qi-client-list" role="listbox">
                    @for (o of clientMatches(); track o.value; let i = $index) {
                      <li role="option" class="cb__opt" [class.cb__opt--hi]="i === clientHi()" [attr.aria-selected]="i === clientHi()"
                          (mousedown)="$event.preventDefault(); chooseClient(o)">{{ o.label }}</li>
                    }
                  </ul>
                }
              </div>
              <ng-container [ngTemplateOutlet]="lockBtn" [ngTemplateOutletContext]="{ k: 'clientId' }" />
            </div>
            <app-edit-lock field="businessCustomerId" />
            @if (clientListOpen() && clientQuery() && !clientMatches().length) { <span class="f__err">No credit client matches “{{ clientQuery() }}”.</span> }
          </div>
          <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'consignorName', label: 'Consignor Name', req: true }" />
          <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'fromPincode', label: 'Sender Pincode', req: true, pin: from() }" />
          <div class="f">
            <span class="f__l">Parcel Type <b class="req">*</b></span>
            <div class="row">
              <div class="seg" role="radiogroup" aria-label="Parcel type">
                @for (t of types; track t.value) {
                  <button type="button" class="seg__opt" role="radio" data-qi [attr.aria-checked]="v().parcelType === t.value"
                          [class.seg__opt--on]="v().parcelType === t.value" (click)="set('parcelType', t.value)">
                    <mat-icon>{{ t.icon }}</mat-icon>{{ t.label }}</button>
                }
              </div>
              <ng-container [ngTemplateOutlet]="lockBtn" [ngTemplateOutletContext]="{ k: 'parcelType' }" />
            </div>
          </div>
          @if (!edit && lockedCount()) { <button type="button" class="unlock" (click)="unlockAll()"><mat-icon>lock_open</mat-icon>Unlock all</button> }
        </section>

        <section class="card" aria-label="This parcel">
          <h2 class="sec">This parcel</h2>
          <div class="grid3">
            <!-- Shipment No first: the number on the parcel is the first thing keyed in. -->
            <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'awbNumber', label: 'Shipment No', hint: edit ? 'Empty keeps the number' : 'Auto if empty', err: awbTaken() ? 'Shipment No already exists. Please use a different Shipment No.' : null }" />
          </div>
          <div class="sz" aria-label="Pieces, weight and size">
            <div class="sz__row sz__head" [class.sz__row--doc]="isDoc()">
              <span>Pcs <b class="req">*</b></span><span>Weight / pc (g) <b class="req">*</b></span>
              @if (!isDoc()) { <span>L (cm)</span><span>B (cm)</span><span>H (cm)</span> }
              <span></span>
            </div>
            @for (r of sizes(); track $index; let i = $index) {
              <div class="sz__row" [class.sz__row--doc]="isDoc()" data-sz-row>
                <input class="f__i f__i--big" data-qi inputmode="numeric" autocomplete="off" [id]="i === 0 ? 'qi-pieces' : null"
                       [value]="r.pcs" (input)="onSize(i, 'pcs', $event)" [attr.aria-label]="'Pieces, row ' + (i + 1)" />
                <input class="f__i f__i--big" data-qi inputmode="numeric" autocomplete="off" [id]="i === 0 ? 'qi-weightGrams' : null"
                       [value]="r.grams" (input)="onSize(i, 'grams', $event)" [attr.aria-label]="'Weight of one piece in grams, row ' + (i + 1)" />
                @if (!isDoc()) {
                  @for (d of dims; track d.k) {
                    <input class="f__i" data-qi inputmode="numeric" autocomplete="off" [value]="r[d.k]" (input)="onSize(i, d.k, $event)"
                           [attr.aria-label]="d.label + ' in cm, row ' + (i + 1)" />
                  }
                }
                @if (sizes().length > 1) {
                  <button type="button" class="sz__rm" tabindex="-1" (click)="removeSize(i)" [attr.aria-label]="'Remove row ' + (i + 1)"><mat-icon>close</mat-icon></button>
                } @else { <span></span> }
              </div>
            }
            <div class="sz__foot">
              <button type="button" class="unlock" data-sz-add (click)="addSize()"><mat-icon>add</mat-icon>Add size</button>
              <span class="sz__sum">{{ sizeSummary() }}</span>
              <ng-container [ngTemplateOutlet]="lockBtn" [ngTemplateOutletContext]="{ k: 'pieces' }" />
            </div>
          </div>
          <div class="grid2">
            <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'consigneeName', label: 'Consignee Name', req: true }" />
            <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'toPincode', label: 'Receiver Pincode', req: true, pin: to() }" />
            @if (to().areas?.length) {
              <div class="f">
                <label class="f__l" for="qi-area">Receiver Area</label>
                <select class="f__i" id="qi-area" data-area-select [value]="to().areaId ?? ''" (change)="selectToArea($any($event.target).value)">
                  @for (a of to().areas!; track a.areaId) {
                    <option [value]="a.areaId" [selected]="a.areaId === to().areaId">{{ a.areaName || a.cityName }}{{ a.primary ? ' (primary)' : '' }}{{ a.serviceable ? '' : ' — not serviceable' }}</option>
                  }
                </select>
              </div>
            }
            <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'consigneeAddress', label: 'Address', req: true, hint: 'Shift+Enter for a new line' }" />
            <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'consigneePhone', label: 'Phone', req: true }" />
            <ng-container [ngTemplateOutlet]="field" [ngTemplateOutletContext]="{ k: 'declaredValue', label: 'Declared Value (₹)', req: true }" />
          </div>
          <div class="f" aria-label="Mode" data-qb-services>
            <span class="f__l">Mode <b class="req">*</b>
              <span class="svc__note">{{ ratesLoading() ? 'Getting the modes…' : rates() ? (showRates ? 'Rates for this client and destination, GST included' : 'Modes available for this client and destination') : '' }}</span></span>
            <div class="row row--top">
              @if (!rates()) {
                <p class="muted svc__wait">{{ ratesLoading() ? 'Getting the modes…' : 'Enter the client, receiver pincode, pieces and weight to see the modes.' }}</p>
              } @else if (availableRates().length) {
                <div class="svc__grid" role="radiogroup" aria-label="Choose a mode">
                  @for (r of availableRates(); track r.id) {
                    <button type="button" class="svc__card" role="radio" data-svc [attr.data-qi]="r.id === serviceStop() ? '' : null"
                            [class.svc__card--on]="v().serviceTypeId === r.id" [attr.aria-checked]="v().serviceTypeId === r.id"
                            (click)="pickService(r.id)" (keydown)="onServiceKey($event, r.id)">
                      @if (r.defaultRate) { <span class="svc__def" data-default-rate title="No rate set up for this customer on this mode — priced at the company's default rate.">Default rate</span> }
                      @if (showRates && r === availableRates()[0] && availableRates().length > 1) { <span class="svc__low">↓ Lowest</span> }
                      <span class="svc__name"><mat-icon>{{ serviceIcon(r.label) }}</mat-icon>{{ r.label }}</span>
                      @if (showRates) {
                        <strong class="svc__price" data-svc-price>₹{{ r.estimate | number: '1.0-0' }}</strong>
                        <small class="svc__sub">@if (r.days != null) { {{ r.days === 0 ? 'Same day' : r.days + (r.days === 1 ? ' day' : ' days') }} · }GST {{ gst() }}% incl.</small>
                      } @else if (r.days != null) {
                        <small class="svc__sub">{{ r.days === 0 ? 'Same day' : r.days + (r.days === 1 ? ' day' : ' days') }}</small>
                      }
                      @if (volumetricLine(r.id); as vl) { <small class="svc__sub" data-svc-vol>{{ vl }}</small> }
                    </button>
                  }
                </div>
              } @else if (!ratesLoading()) {
                <p class="err svc__wait">No mode has a rate for this client and destination. Check the client's rate cards.</p>
              }
              <ng-container [ngTemplateOutlet]="lockBtn" [ngTemplateOutletContext]="{ k: 'serviceTypeId' }" />
            </div>
            @if (unavailableRates().length) {
              <span class="svc__off">No rate here: @for (r of unavailableRates(); track r.id; let last = $last) { <span [title]="r.error ?? ''">{{ r.label }}</span>@if (!last) {, } }</span>
            }
          </div>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <div class="actions">
            <span class="text-caption">Enter → next field · Ctrl+Enter → {{ edit ? 'Save' : 'Generate' }}</span>
            <app-button [icon]="edit ? 'save' : 'bolt'" [loading]="busy() || !!edit?.saving()" (pressed)="generate()">{{ edit ? edit.saveLabel() : 'Book Shipment' }}</app-button>
          </div>
        </section>
      </div>

      @if (!edit) {
      <section class="card">
        <h2 class="sec">Booked this session</h2>
        @if (!done().length) {
          <p class="muted">Each shipment you book is listed here.</p>
        } @else {
          <!-- 20 at a time: scrolling to the bottom of the list shows the next 20. -->
          <div class="tw tw--scroll" data-qb-list (scroll)="onListScroll($event)"><table class="t">
            <thead><tr><th>Shipment No</th><th>Consignee</th><th>To</th><th>Mode</th><th class="n">Pcs</th><th class="n">Weight</th><th>Time</th><th></th></tr></thead>
            <tbody>
              @for (d of shown(); track d.id) {
                <tr><td><a class="mono" [href]="'/shipments/' + d.id">{{ d.awb }}</a></td><td>{{ d.consignee }}</td><td>{{ d.to }}</td><td>{{ d.service ?? '—' }}</td>
                  <td class="n">{{ d.pieces }}</td><td class="n">{{ d.kg | number: '1.0-3' }} kg</td><td>{{ d.at }}</td><td><span class="tag">Booked</span></td></tr>
              }
            </tbody>
          </table></div>
          <p class="pager" data-qb-pager>
            @if (shown().length < done().length) {
              Showing {{ shown().length }} of {{ done().length }} · scroll down for more
              <button type="button" class="pager__more" (click)="showMore()">Show 20 more</button>
            } @else {
              All {{ done().length }} shown
            }
          </p>
        }
      </section>
      }
    </div>

    @if (success(); as s) {
      <div class="ovl" (click)="closeSuccess()">
        <div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="qi-ok" (click)="$event.stopPropagation()">
          <mat-icon class="dlg__ic">check_circle</mat-icon>
          <h2 id="qi-ok" class="dlg__t">Booking Successful</h2>
          <p>Booking completed successfully. Shipment No: <strong class="mono">{{ s }}</strong></p>
          <app-button data-qi-close (pressed)="closeSuccess()">Next parcel</app-button>
        </div>
      </div>
    }

    <ng-template #field let-k="k" let-label="label" let-req="req" let-pin="pin" let-hint="hint" let-suffix="suffix" let-big="big" let-err="err">
      <div class="f">
        <label class="f__l" [attr.for]="'qi-' + k">{{ label }} @if (req) { <b class="req">*</b> }</label>
        <div class="row">
          <div class="f__wrap">
            @if (k === 'consigneeAddress') {
              <textarea class="f__i f__ta" [id]="'qi-' + k" data-qi rows="2" [value]="val(k)" autocomplete="off"
                        [attr.placeholder]="hint ?? null" (input)="onInput(k, $event)"></textarea>
            } @else {
              <input class="f__i" [class.f__i--big]="big" [id]="'qi-' + k" data-qi [value]="val(k)" autocomplete="off" [disabled]="!!lockReason(k)"
                     [attr.inputmode]="isDigits(k) ? 'numeric' : null" [attr.placeholder]="hint ?? null" (input)="onInput(k, $event)" />
            }
            @if (pin?.state === 'loading') { <span class="f__adorn f__adorn--muted">…</span> }
            @else if (pin?.city) { <span class="f__adorn">{{ pin.city }}</span> }
            @if (suffix) { <span class="f__adorn f__adorn--muted">{{ suffix }}</span> }
          </div>
          <ng-container [ngTemplateOutlet]="lockBtn" [ngTemplateOutletContext]="{ k: k }" />
        </div>
        @if (pin && placeLine(pin); as pl) { <span class="f__place">{{ pl }}</span> }
        @if (pin?.state === 'error') { <span class="f__err">{{ pin.message }}</span> }
        @if (err) { <span class="f__err">{{ err }}</span> }
        @if (k === 'awbNumber') { <app-edit-lock field="shipmentNumber" /> }
      </div>
    </ng-template>

    <ng-template #lockBtn let-k="k">
      @if (!edit) {
      <button type="button" class="lock" [class.lock--on]="isLocked(k)" (click)="toggleLock(k)" tabindex="-1"
              [attr.aria-pressed]="isLocked(k)" [attr.title]="isLocked(k) ? 'Locked: kept for the next parcel. Click to unlock.' : 'Lock: keep for the next parcel'"
              [attr.aria-label]="(isLocked(k) ? 'Unlock ' : 'Lock ') + k">
        <mat-icon>{{ isLocked(k) ? 'lock' : 'lock_open' }}</mat-icon>
      </button>
      }
    </ng-template>
  `,
  styles: [`
    :host { display: block; }
    .qi { display: flex; flex-direction: column; gap: 18px; }
    .qi__head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
    .stats { display: flex; gap: 10px; }
    .stat { display: flex; flex-direction: column; align-items: flex-end; padding: 10px 18px; border-radius: 12px; background: var(--surface);
      border: 1px solid var(--surface-border); }
    .stat strong { font: 700 26px var(--font-display); color: var(--brand-700); line-height: 1.1; }
    .stat span { font: 400 14px var(--font-sans); color: var(--content-muted); }
    .qi__body { display: grid; grid-template-columns: 360px minmax(0, 1fr); gap: 18px; align-items: start; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: 14px; padding: 22px; display: flex; flex-direction: column; gap: 14px; }
    .batch { background: linear-gradient(180deg, var(--surface), var(--brand-50)); border-color: var(--brand-200, var(--surface-border)); }
    .batch__head { display: flex; justify-content: space-between; align-items: center; }
    .sec { display: flex; align-items: center; gap: 6px; margin: 0; font: 600 19px var(--font-sans); color: var(--content-fg); }
    .sec mat-icon { color: var(--brand-600); font-size: 20px; width: 20px; height: 20px; }
    .grid3 { display: grid; grid-template-columns: 1fr 1fr 1.4fr; gap: 14px 16px; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 16px; }
    .sz { display: flex; flex-direction: column; gap: 8px; }
    .sz__row { display: grid; grid-template-columns: 1fr 1.3fr 0.8fr 0.8fr 0.8fr 32px; gap: 8px; align-items: center; }
    .sz__row--doc { grid-template-columns: 1fr 1.3fr 32px; }
    .sz__head { font: 500 15px var(--font-sans); color: var(--content-muted); }
    .sz__rm { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: none; color: var(--content-muted); cursor: pointer; }
    .sz__rm:hover { background: var(--surface-2, var(--brand-50)); color: var(--danger); }
    .sz__rm mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .sz__foot { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .sz__sum { flex: 1; font: 400 15px var(--font-sans); color: var(--content-muted); }
    .f { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .f__l { font: 500 15px var(--font-sans); color: var(--content-muted); }
    .req { color: var(--danger); font-weight: 600; }
    .row { display: flex; align-items: center; gap: 8px; }
    .f__wrap { position: relative; display: flex; flex: 1; min-width: 0; }
    .f__i { width: 100%; box-sizing: border-box; border: 1px solid var(--surface-border); border-radius: var(--r-field, 8px); padding: 10px 12px;
      font: 400 17px var(--font-sans); color: var(--content-fg); background: var(--surface); outline: 0; flex: 1; min-width: 0; }
    .f__i--big { font-size: 22px; padding: 8px 12px; }
    .f__ta { resize: vertical; min-height: 64px; line-height: 1.4; font-family: var(--font-sans); }
    .cb { position: relative; flex: 1; min-width: 0; display: flex; }
    .cb__list { position: absolute; z-index: 20; left: 0; right: 0; top: calc(100% + 4px); margin: 0; padding: 4px; list-style: none;
      background: var(--surface); border: 1px solid var(--surface-border); border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.12);
      max-height: 320px; overflow-y: auto; }
    .cb__opt { padding: 9px 12px; border-radius: 8px; cursor: pointer; font: 400 16px var(--font-sans); color: var(--content-fg); }
    .cb__opt--hi { background: var(--brand-50); color: var(--brand-700); }
    .f__i:focus { border-color: var(--brand-600); box-shadow: 0 0 0 3px var(--brand-50); }
    .f__adorn { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); font: 600 16px var(--font-sans); color: var(--brand-700);
      max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
    .f__adorn--muted { color: var(--content-muted); font-weight: 500; font-size: 15px; }
    .f__err { font: 500 14px var(--font-sans); color: var(--danger); }
    .f__place { font: 500 15px var(--font-sans); color: var(--brand-700); }
    .seg { display: flex; gap: 8px; flex-wrap: wrap; flex: 1; }
    .seg__opt { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; cursor: pointer;
      border: 1px solid var(--surface-border); background: var(--surface); font: 500 16px var(--font-sans); color: var(--content-fg); }
    .seg__opt mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .seg__opt--on { border-color: var(--brand-600); background: var(--brand-50); color: var(--brand-700); }
    .lock { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; cursor: pointer;
      border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-muted); }
    .lock mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .lock:hover { border-color: var(--brand-600); color: var(--brand-700); }
    .lock--on, .lock--on:hover { border-color: var(--brand-600); background: var(--brand-600); color: #fff; }
    .unlock { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; cursor: pointer; padding: 0;
      color: var(--brand-700); font: 600 15px var(--font-sans); }
    .unlock mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .row--top { align-items: flex-start; }
    .svc__note { margin-left: 8px; font: 400 13px var(--font-sans); color: var(--content-muted); }
    .svc__wait { flex: 1; margin: 8px 0; }
    .svc__grid { flex: 1; display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
    .svc__card { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px 14px; text-align: left;
      border: 1px solid var(--surface-border); border-radius: 12px; background: var(--surface); cursor: pointer; font: inherit; color: var(--content-fg); }
    .svc__card:hover, .svc__card:focus-visible { border-color: var(--brand-600); outline: 0; box-shadow: 0 0 0 3px var(--brand-50); }
    .svc__card--on { border: 2px solid var(--brand-600); background: var(--brand-50); padding: 11px 13px; }
    .svc__name { display: flex; align-items: center; gap: 6px; font: 600 16px var(--font-sans); }
    .svc__name mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--brand-600); }
    .svc__price { font: 700 22px var(--font-display); color: var(--brand-700); }
    .svc__sub { font: 400 13px var(--font-sans); color: var(--content-muted); }
    .svc__def { align-self: flex-start; padding: 1px 8px; border-radius: 999px; font: 700 12px var(--font-sans); background: #fff6e0; color: #8a5a00; }
    .svc__low { position: absolute; top: 8px; right: 10px; font: 600 12px var(--font-sans); color: var(--success, #15803d); }
    .svc__off { font: 400 13px var(--font-sans); color: var(--content-muted); }
    .actions { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 4px; }
    .err { margin: 0; color: var(--danger); font: 500 16px var(--font-sans); }
    .muted { color: var(--content-muted); font: 400 16px var(--font-sans); margin: 0; }
    .tw { overflow-x: auto; }
    .tw--scroll { max-height: 520px; overflow-y: auto; }
    .tw--scroll thead th { position: sticky; top: 0; z-index: 1; background: var(--surface-muted); }
    .pager { margin: 10px 0 0; color: var(--content-muted); font-size: 14px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .pager__more { border: 0; background: none; color: var(--brand-600); font-weight: 600; cursor: pointer; padding: 0; }
    .t { width: 100%; border-collapse: collapse; font: 400 16px var(--font-sans); }
    .t th { text-align: left; padding: 8px 10px; font: 600 13px var(--font-sans); color: var(--content-muted); text-transform: uppercase; letter-spacing: .04em;
      border-bottom: 1px solid var(--surface-border); white-space: nowrap; }
    .t td { padding: 10px; border-bottom: 1px solid var(--surface-border); }
    .t .n { text-align: right; }
    .mono { font-family: var(--font-mono, ui-monospace, monospace); font-weight: 600; color: var(--brand-700); text-decoration: none; }
    .tag { display: inline-block; padding: 3px 10px; border-radius: 999px; background: var(--success-surface, #e9f7ee); color: var(--success, #15803d);
      font: 600 13px var(--font-sans); }
    .ovl { position: fixed; inset: 0; background: rgba(15, 18, 34, .45); display: grid; place-items: center; z-index: 50; padding: 16px; }
    .dlg { background: var(--surface); border-radius: 16px; padding: 26px; max-width: 420px; width: 100%; text-align: center;
      display: flex; flex-direction: column; align-items: center; gap: 10px; font: 400 17px var(--font-sans); color: var(--content-fg); }
    .dlg p { margin: 0; }
    .dlg__ic { color: var(--success, #15803d); font-size: 44px; width: 44px; height: 44px; }
    .dlg__t { margin: 0; font: 600 21px var(--font-sans); }
    @media (max-width: 1100px) { .qi__body { grid-template-columns: 1fr; } }
    @media (max-width: 700px) { .grid3, .grid2 { grid-template-columns: 1fr; } .card { padding: 16px; } .stats { width: 100%; } .stat { flex: 1; } }
  `]
})
export class QuickBooking {
  /** Set when this screen edits a saved shipment instead of booking. */
  protected readonly edit = inject(SHIPMENT_EDIT, { optional: true });
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly business = inject(BusinessCustomerService);
  private readonly customers = inject(CustomerService);
  private readonly masters = inject(MasterDataService);
  private readonly zoneTariff = inject(ZoneTariffService);
  private readonly freight = inject(FreightCalculationService);
  private readonly shipments = inject(ShipmentService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly settings = inject(SettingsService);
  private readonly branchId = inject(AuthService).user()?.branchId ?? null;
  /** Every Quick Booking is To Be Billed (credit): only the company admin sees its rate; branch-level users
   *  (branch/hub manager, operators) book without it. */
  protected readonly showRates = inject(AuthService).seesCreditAmounts();

  protected readonly types = [
    { value: 'DOCUMENT' as const, label: 'Document', icon: 'description' },
    { value: 'PARCEL' as const, label: 'Parcel', icon: 'inventory_2' }
  ];
  private readonly saved = this.edit ? { locks: {} as Locks, values: this.savedFields() } : readLocked();
  protected readonly v = signal<QuickBookingFields>({ ...EMPTY, ...this.saved.values });
  /** Pieces, weight and size, a row per size; Pieces and Weight (g) above are their sums. Locked with the Pieces lock. */
  protected readonly sizes = signal<QbSizeRow[]>(this.edit ? this.savedSizes() : this.lockedSizes());
  protected readonly dims: { k: SizeKey; label: string }[] = [{ k: 'l', label: 'Length' }, { k: 'b', label: 'Breadth' }, { k: 'h', label: 'Height' }];
  protected readonly isDoc = computed(() => this.v().parcelType === 'DOCUMENT');
  protected readonly locks = signal<Locks>(this.saved.locks);
  protected readonly clients = signal<SelectOption[]>([]);
  /** The client box: what is typed, the open list, and the highlighted match. */
  protected readonly clientQuery = signal('');
  protected readonly clientListOpen = signal(false);
  protected readonly clientHi = signal(0);
  protected readonly clientMatches = computed(() => {
    const q = this.clientQuery().trim().toLowerCase();
    const all = this.clients();
    const picked = all.find((o) => o.value === this.v().clientId);
    // The box shows the picked client's name: list every client then, not just that one.
    return (q && q !== picked?.label.toLowerCase() ? all.filter((o) => o.label.toLowerCase().includes(q)) : all).slice(0, 8);
  });
  private readonly client = signal<CustomerResponse | null>(null);
  protected readonly from = signal<PinInfo>({ state: 'idle' });
  protected readonly to = signal<PinInfo>({ state: 'idle' });
  protected readonly awbTaken = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly success = signal<string | null>(null);
  protected readonly done = signal<BookingRow[]>(readDone());
  /** "Booked this session" pages through the list: the first {@link LIST_PAGE}, then {@link LIST_PAGE} more each time the
   *  list is scrolled to its bottom (or "Show 20 more" is pressed). */
  protected readonly shownCount = signal(LIST_PAGE);
  protected readonly shown = computed(() => this.done().slice(0, this.shownCount()));
  protected showMore(): void {
    if (this.shownCount() < this.done().length) this.shownCount.update((n) => n + LIST_PAGE);
  }
  protected onListScroll(e: Event): void {
    const el = e.target as HTMLElement;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) this.showMore();
  }
  protected readonly lockedCount = computed(() => Object.values(this.locks()).filter(Boolean).length);
  protected readonly totalKg = computed(() => this.done().reduce((s, d) => s + d.kg, 0));

  private readonly services = signal<SelectOption[]>([]);
  private readonly packageTypes = signal<SelectOption[]>([]);
  private readonly serviceDays = signal<Map<string, number | null>>(new Map());
  /** Service Type id -> its volumetric divisor (null = 5000), and which ones are Air / Air Cargo (the client's air CFT). */
  private readonly divisors = signal<Map<string, number | null>>(new Map());
  private readonly airTypes = signal<Set<string>>(new Set());
  /** The credit client's All Modes settings: its CFT (air / surface) comes before the service type's divisor. */
  private readonly clientSettings = signal<CustomerChargeSettings | null>(null);
  private readonly chargeMaster = inject(BookingChargeService);
  /** The GST rate every booking charges (Settings → Finance), added to the cards' prices as Credit Booking does. */
  protected readonly gst = signal(18);
  /** Every service priced for this parcel (null until the client, destination, pieces and weight are in). */
  protected readonly rates = signal<QbRate[] | null>(null);
  protected readonly ratesLoading = signal(false);
  protected readonly availableRates = computed(() =>
    (this.rates() ?? []).filter((r) => r.estimate != null && r.estimate > 0).sort((a, b) => a.estimate! - b.estimate!));
  protected readonly unavailableRates = computed(() => (this.rates() ?? []).filter((r) => !(r.estimate != null && r.estimate > 0)));
  /** Enter from Declared Value lands on the picked service's card (else the cheapest); arrows move between cards. */
  protected readonly serviceStop = computed(() => {
    const on = this.availableRates().find((r) => r.id === this.v().serviceTypeId);
    return (on ?? this.availableRates()[0])?.id ?? null;
  });
  /** What the rates depend on; a change re-prices every service a moment after typing stops. */
  private readonly rateKey = computed(() => {
    const s = this.v();
    const to = this.to();
    const pkg = this.packageTypeId();
    const edited = this.edit ? [this.edit.branchId(), this.edit.bookingDate()] : [];
    if (!s.clientId || to.state !== 'ok' || !PINCODE.test(s.toPincode) || !(Number(s.pieces) > 0) || !(Number(s.weightGrams) > 0)
      || !this.services().length) return null;
    const dims = this.isDoc() ? [] : this.sizes().map((r) => [r.pcs, r.l, r.b, r.h]);
    const cft = this.clientSettings();
    return JSON.stringify([s.clientId, s.toPincode, to.areaId ?? null, s.pieces, s.weightGrams, s.declaredValue, pkg, this.services().length,
      dims, this.divisors().size, cft?.cftAir ?? null, cft?.cftSurface ?? null, ...edited]);
  });
  private rateTimer: ReturnType<typeof setTimeout> | undefined;
  private rateSeq = 0;
  private tbbModeId: string | null = null;
  private awbTimer: ReturnType<typeof setTimeout> | undefined;
  private seq = { from: 0, to: 0 };

  constructor() {
    this.setSizes(this.sizes());
    if (!this.edit) {
      this.breadcrumb.set([{ label: 'Shipments', route: '/shipments' }, { label: 'Quick Booking' }]);
      effect(() => writeLocked(this.locks(), this.v()));
      effect(() => {
        try {
          if (this.locks().pieces) sessionStorage.setItem(SIZES_KEY, JSON.stringify(this.sizes()));
          else sessionStorage.removeItem(SIZES_KEY);
        } catch { /* this visit only */ }
      });
      effect(() => { try { sessionStorage.setItem(DONE_KEY, JSON.stringify(this.done())); } catch { /* this visit only */ } });
    }
    this.business.businessCustomers().subscribe({
      next: (p) => {
        this.clients.set(p.content.map((c) => ({ value: c.id, label: `${c.displayName} (${c.customerCode})` })));
        this.clientQuery.set(this.clientLabel(this.v().clientId));
      },
      error: () => this.error.set('Could not load the credit clients.')
    });
    this.masters.options('service-types').subscribe((o) => this.services.set(o));
    this.masters.options('package-types').subscribe((o) => this.packageTypes.set(o));
    this.masters.serviceTypeDirectory().subscribe({
      next: (rows) => {
        this.serviceDays.set(new Map(rows.map((r) => [r.id, r.deliveryDays ?? null])));
        this.divisors.set(new Map(rows.map((r) => [r.id, r.volumetricDivisor ?? null])));
        this.airTypes.set(new Set(rows.filter((r) => r.network === 'AIR' || r.network === 'AIR_CARGO').map((r) => r.id)));
      },
      error: () => undefined
    });
    this.settings.get().subscribe({
      next: (d) => {
        const pct = (d as { finance?: { gstPercentage?: number } })?.finance?.gstPercentage;
        if (pct != null) this.gst.set(Number(pct));
      },
      error: () => undefined
    });
    effect(() => {
      const key = this.rateKey();
      clearTimeout(this.rateTimer);
      const seq = ++this.rateSeq;
      if (!key) { setTimeout(() => { if (seq === this.rateSeq) { this.rates.set(null); this.ratesLoading.set(false); } }); return; }
      this.rateTimer = setTimeout(() => this.priceServices(seq), 350);
    });
    this.masters.options('payment-modes').subscribe((o) => {
      const tbb = o.find((x) => /\(TBB\)$/i.test(x.label)) ?? o.find((x) => /credit|to be billed/i.test(x.label));
      this.tbbModeId = tbb ? String(tbb.value) : null;
    });
    const s = this.v();
    if (s.clientId) this.loadClient(s.clientId, false);
    if (s.fromPincode) this.lookup('from', s.fromPincode);
    if (s.toPincode) this.lookup('to', s.toPincode);
    if (!this.edit) setTimeout(() => this.focusFirstOpen());
  }

  /** The saved shipment as this screen's fields. */
  private savedFields(): Partial<QuickBookingFields> {
    const { shipment: s, form: f, document } = this.edit!;
    const item = s.items[0];
    return {
      clientId: f.businessCustomerId ?? '', consignorName: s.senderName, fromPincode: s.pickupPincode ?? '', parcelType: document ? 'DOCUMENT' : 'PARCEL',
      pieces: String(item?.quantity ?? s.numberOfPackages), weightGrams: String(Math.round((item?.weight ?? s.actualWeight) * 1000)),
      awbNumber: s.shipmentNumber, declaredValue: s.declaredValue == null ? '' : String(s.declaredValue), consigneeName: s.receiverName,
      toPincode: s.deliveryPincode ?? '', consigneeAddress: s.receiverAddress, consigneePhone: s.receiverContact, serviceTypeId: s.serviceTypeId
    };
  }

  /** The saved shipment's items as size rows: pieces, weight of one piece, and its size. */
  private savedSizes(): QbSizeRow[] {
    const s = this.edit!.shipment;
    const rows = s.items.map((i) => {
      const pcs = i.quantity || 1;
      // Only a full size: an old item with part of one (it never counted for weight) opens with the size empty.
      const full = !!(i.lengthCm && i.widthCm && i.heightCm);
      return { pcs: String(pcs), grams: String(Math.round((i.weight ?? 0) * 1000 / pcs)),
        l: full ? String(i.lengthCm) : '', b: full ? String(i.widthCm) : '', h: full ? String(i.heightCm) : '' };
    });
    return rows.length ? rows : [{ ...EMPTY_SIZE, pcs: String(s.numberOfPackages || ''), grams: s.numberOfPackages ? String(Math.round(s.actualWeight * 1000 / s.numberOfPackages)) : '' }];
  }

  /** Locked size rows kept from the last parcel; a lock from before the rows (Pieces and Weight (g)) becomes one row. */
  private lockedSizes(): QbSizeRow[] {
    if (!this.saved.locks.pieces) return [{ ...EMPTY_SIZE }];
    try {
      const rows = JSON.parse(sessionStorage.getItem(SIZES_KEY) ?? 'null') as QbSizeRow[] | null;
      if (Array.isArray(rows) && rows.length) return rows.map((r) => ({ ...EMPTY_SIZE, ...r }));
    } catch { /* fall through */ }
    const pcs = Number(this.saved.values.pieces) || 0, grams = Number(this.saved.values.weightGrams) || 0;
    return [{ ...EMPTY_SIZE, pcs: pcs ? String(pcs) : '', grams: pcs && grams ? String(Math.round(grams / pcs)) : '' }];
  }

  protected onSize(i: number, k: SizeKey, e: Event): void {
    const el = e.target as HTMLInputElement;
    el.value = el.value.replace(/\D/g, '').slice(0, SIZE_DIGITS[k]);
    this.setSizes(this.sizes().map((r, j) => j === i ? { ...r, [k]: el.value } : r));
  }

  protected addSize(): void {
    this.setSizes([...this.sizes(), { ...EMPTY_SIZE }]);
    setTimeout(() => {
      const rows = this.host.nativeElement.querySelectorAll<HTMLElement>('[data-sz-row]');
      rows[rows.length - 1]?.querySelector<HTMLInputElement>('input')?.focus();
    });
  }

  protected removeSize(i: number): void {
    this.setSizes(this.sizes().filter((_, j) => j !== i));
  }

  /** The rows, and Pieces / Weight (g) as their sums (what validation, the rates and the session list read). */
  private setSizes(rows: QbSizeRow[]): void {
    const list = rows.length ? rows : [{ ...EMPTY_SIZE }];
    this.sizes.set(list);
    const t = sizeTotals(list);
    this.v.update((s) => ({ ...s, pieces: t.pieces ? String(t.pieces) : '', weightGrams: t.grams ? String(Math.round(t.grams)) : '' }));
  }

  /** The volumetric divisor for a service: the client's CFT (air or surface) where set, else the service's own, else 5000. */
  private divisorFor(serviceTypeId: string | null): number {
    const c = this.clientSettings();
    const cft = c && serviceTypeId ? (this.airTypes().has(serviceTypeId) ? c.cftAir : c.cftSurface) : null;
    return cft || (serviceTypeId && this.divisors().get(serviceTypeId)) || DEFAULT_DIVISOR;
  }

  /** Volumetric weight on a service (0 for a document or without sizes). */
  private volumetricKg(serviceTypeId: string | null): number {
    return this.isDoc() ? 0 : round3(sizeVolumetricKg(this.sizes(), this.divisorFor(serviceTypeId)));
  }

  /** "Total 3 pcs · 1.500 kg": the volumetric weight depends on the service, so it is on each service's card. */
  protected readonly sizeSummary = computed(() => {
    const t = sizeTotals(this.sizes());
    return t.pieces || t.grams ? `Total ${t.pieces} pcs · ${(t.grams / 1000).toFixed(3)} kg` : '';
  });

  /** On a service card, when sizes are entered: "Vol. 14.100 kg (÷5000)", that service's own divisor or the client's CFT. */
  protected volumetricLine(serviceTypeId: string): string | null {
    const vol = this.volumetricKg(serviceTypeId);
    return vol > 0 ? `Vol. ${vol.toFixed(3)} kg (÷${this.divisorFor(serviceTypeId)})` : null;
  }

  /** Why a field cannot be changed on this shipment; null when it can. */
  protected lockReason(k: string): string | null {
    const field = ({ clientId: 'businessCustomerId', awbNumber: 'shipmentNumber' } as Record<string, EditLock>)[k];
    return (field && this.edit?.form.locks[field]) ?? null;
  }

  /** The branch it is booked from and priced at: the shipment's on an edit, else the user's own. */
  private get bookingBranchId(): string | null { return this.edit ? this.edit.branchId() : this.branchId; }

  protected val(k: string): string { return String(this.v()[k as Field] ?? ''); }
  protected isLocked(k: string): boolean { return !!this.locks()[k as Field]; }
  protected isDigits(k: string): boolean { return k in DIGITS; }

  protected set(k: Field, value: string): void {
    this.v.update((s) => ({ ...s, [k]: value }));
  }

  protected onInput(k: Field, e: Event): void {
    const el = e.target as HTMLInputElement;
    const max = DIGITS[k];
    if (max) el.value = el.value.replace(/\D/g, '').slice(0, max);
    this.set(k, el.value);
    if (k === 'fromPincode' || k === 'toPincode') this.lookup(k === 'fromPincode' ? 'from' : 'to', el.value);
    if (k === 'awbNumber') this.checkAwb(el.value.trim());
  }

  private clientLabel(id: string): string {
    const f = this.edit?.form;
    return this.clients().find((o) => o.value === id)?.label ?? (f && id && id === f.businessCustomerId ? f.businessCustomerName ?? 'Saved client' : '');
  }

  protected onClientQuery(e: Event): void {
    const q = (e.target as HTMLInputElement).value;
    this.clientQuery.set(q);
    this.clientHi.set(0);
    this.clientListOpen.set(true);
    // Typing over the picked client un-picks it until a match is chosen.
    if (this.v().clientId && q !== this.clientLabel(this.v().clientId)) this.pickClient('');
  }

  protected openClientList(e: Event): void {
    (e.target as HTMLInputElement).select();
    this.clientListOpen.set(true);
  }

  protected closeClientList(): void {
    setTimeout(() => {
      this.clientListOpen.set(false);
      // Leaving the box without choosing puts back the picked client's name (or clears what was typed).
      this.clientQuery.set(this.clientLabel(this.v().clientId));
    }, 120);
  }

  protected chooseClient(o: SelectOption): void {
    this.clientQuery.set(o.label);
    this.clientListOpen.set(false);
    if (o.value !== this.v().clientId) this.pickClient(String(o.value));
  }

  /** Arrows move through the matches; Enter picks the highlighted one, then the page's Enter moves on. */
  protected onClientKey(e: KeyboardEvent): void {
    const n = this.clientMatches().length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.clientListOpen.set(true);
      if (n) this.clientHi.set((this.clientHi() + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      const o = this.clientMatches()[this.clientHi()];
      if (this.clientListOpen() && o) this.chooseClient(o);
      else if (!this.v().clientId) { e.preventDefault(); e.stopPropagation(); }
    } else if (e.key === 'Escape') {
      this.clientListOpen.set(false);
    }
  }

  /** A client fills the consignor name and sender pincode from its record, as on the earlier portal. */
  protected pickClient(id: string): void {
    this.set('clientId', id);
    this.client.set(null);
    this.clientSettings.set(null);
    if (id) this.loadClient(id, true);
  }

  private loadClient(id: string, fill: boolean): void {
    this.chargeMaster.settings(id).subscribe({
      next: (r) => { if (this.v().clientId === id) this.clientSettings.set(r?.effective ?? null); }, error: () => undefined
    });
    this.customers.get(id).subscribe({
      next: (c) => {
        if (this.v().clientId !== id) return;
        this.client.set(c);
        if (!fill) return;
        const pin = c.billingPincode ?? '';
        this.v.update((s) => ({ ...s, consignorName: c.contactPerson || c.displayName || s.consignorName, fromPincode: pin || s.fromPincode }));
        if (pin) this.lookup('from', pin);
      },
      // The saved client can be another branch's: the shipment still shows and saves without its record.
      error: () => { if (id !== this.edit?.form.businessCustomerId) this.error.set('Could not load this client.'); }
    });
  }

  protected toggleLock(k: Field): void { this.locks.update((l) => ({ ...l, [k]: !l[k] })); }
  protected unlockAll(): void { this.locks.set({}); }

  /** The next parcel: unlocked fields are cleared, locked ones keep their value. */
  protected clearForNext(): void {
    const l = this.locks();
    this.v.update((s) => {
      const next = { ...EMPTY };
      (Object.keys(l) as Field[]).filter((k) => l[k]).forEach((k) => { (next as Record<string, string>)[k] = s[k]; });
      return next;
    });
    if (!l.pieces) this.setSizes([{ ...EMPTY_SIZE }]);
    else this.setSizes(this.sizes());
    if (!l.fromPincode) this.from.set({ state: 'idle' });
    if (!l.toPincode) this.to.set({ state: 'idle' });
    this.awbTaken.set(false);
  }

  /** As on the earlier portal: a typed AWB is checked a moment after typing stops. */
  private checkAwb(awb: string): void {
    clearTimeout(this.awbTimer);
    this.awbTaken.set(false);
    if (!awb) return;
    this.awbTimer = setTimeout(() => {
      this.shipments.list({ page: 0, size: 5, search: awb }).subscribe({
        next: (p) => { if (this.v().awbNumber.trim() === awb) this.awbTaken.set(p.content.some((s) => s.id !== this.edit?.shipment.id && s.shipmentNumber?.toUpperCase() === awb.toUpperCase())); },
        error: () => undefined
      });
    }, 1200);
  }

  /** Six digits → zone, Area and city (shown under the field); for the receiver, every Area to choose from and serviceability. */
  private lookup(side: 'from' | 'to', code: string): void {
    const info = side === 'from' ? this.from : this.to;
    const seq = ++this.seq[side];
    if (!PINCODE.test(code)) { info.set({ state: 'idle' }); return; }
    info.set({ state: 'loading' });
    this.masters.list(MASTER_DEFINITIONS['pincodes'], { page: 0, size: 5, search: code }).pipe(
      switchMap((page): Observable<PinInfo> => {
        const match = page.content.find((r) => r['code'] === code);
        if (!match) return of({ state: 'error', message: 'This pincode is not on file.' });
        const masterZone = (match['zone'] as string | null | undefined) || null;
        const zone$ = this.zoneTariff.resolve(code, side === 'from' ? 'FROM' : 'TO').pipe(
          map((r) => r.zone?.code ?? null), catchError(() => of(null as string | null)));
        return forkJoin({ areas: this.masters.pincodeAreas(String(match['id'])), region: zone$ }).pipe(switchMap(({ areas, region }): Observable<PinInfo> => {
          const zone = masterZone ?? region;
          const sorted = [...areas].sort((a, b) => Number(b.primary) - Number(a.primary));
          const area = sorted.find((a) => a.areaId === this.savedAreaId(side, code)) ?? sorted.find((a) => a.primary) ?? sorted[0];
          if (!area) return of({ state: 'error', zone, region, message: 'No area is set up for this pincode.' });
          return this.resolveArea(side, code, area, zone, sorted).pipe(map((r): PinInfo => ({ ...r, region })));
        }));
      }),
      catchError(() => of<PinInfo>({ state: 'error', message: 'Could not check this pincode.' }))
    ).subscribe((r) => { if (seq === this.seq[side]) info.set(this.keepSavedPlace(side, code, r)); });
  }

  private savedAreaId(side: 'from' | 'to', code: string): string | null {
    const s = this.edit?.shipment;
    return s && side === 'to' && code === s.deliveryPincode ? s.destinationAreaId ?? null : null;
  }

  /** An edit does not stop on a saved pincode that is no longer on file or served: the shipment is already booked there. */
  private keepSavedPlace(side: 'from' | 'to', code: string, r: PinInfo): PinInfo {
    const s = this.edit?.shipment;
    if (!s || r.state !== 'error' || code !== (side === 'from' ? s.pickupPincode : s.deliveryPincode)) return r;
    if (side === 'to' && r.areaId && r.areaId !== s.destinationAreaId) return r;
    return { ...r, state: 'ok', city: r.city ?? (side === 'from' ? s.fromCity : s.toCity), areaId: r.areaId ?? this.savedAreaId(side, code), message: undefined };
  }

  private resolveArea(side: 'from' | 'to', code: string, area: PincodeAreaRow, zone: string | null, areas: PincodeAreaRow[]): Observable<PinInfo> {
    const base = { zone, areas, areaId: area.areaId, areaName: area.areaName };
    if (side === 'from') {
      return of({ ...base, state: 'ok', city: area.cityName });
    }
    return this.shipments.checkServiceability(code, area.areaId, this.bookingBranchId).pipe(
      catchError(() => of(null)),
      map((svc): PinInfo => svc && !svc.serviceable
        ? { ...base, state: 'error', city: svc.cityName ?? area.cityName, message: svc.message ?? 'Currently Delivery service is not available in this area.' }
        : { ...base, state: 'ok', city: svc?.cityName ?? area.cityName }));
  }

  /** The receiver Area picked from the pincode's list: re-checked, and the rate follows it. */
  protected selectToArea(areaId: string): void {
    const cur = this.to();
    const area = cur.areas?.find((a) => a.areaId === areaId);
    if (!area || area.areaId === cur.areaId) return;
    const seq = ++this.seq.to;
    this.to.set({ ...cur, state: 'loading', areaId: area.areaId, areaName: area.areaName });
    this.resolveArea('to', this.v().toPincode, area, cur.zone ?? null, cur.areas ?? [])
      .pipe(map((r): PinInfo => ({ ...r, region: cur.region })))
      .subscribe((r) => { if (seq === this.seq.to) this.to.set(this.keepSavedPlace('to', this.v().toPincode, r)); });
  }

  /** "Zone PUNE · Area Kothrud · City Pune" under a pincode field. */
  protected placeLine(i: PinInfo): string {
    if (i.state === 'idle' || i.state === 'loading' || (!i.city && !i.areaName && !i.zone)) return '';
    return [i.region && i.region !== i.zone ? `Region ${i.region}` : null, `Zone ${i.zone || 'not set'}`, i.areaName ? `Area ${i.areaName}` : null, i.city ? `City ${i.city}` : null]
      .filter(Boolean).join(' · ');
  }

  /** What is still missing, in the order the form is filled; null when the parcel can be booked. */
  missing(): string | null {
    const s = this.v();
    if (!s.clientId) return 'Select the credit client.';
    if (!s.consignorName.trim()) return 'Consignor Name is required.';
    if (this.from().state !== 'ok') return this.from().message ?? 'Enter a valid Sender Pincode.';
    if (this.awbTaken()) return 'Shipment No already exists. Please use a different Shipment No.';
    const rows = this.sizes().filter(used);
    if (!rows.length) return 'No of Pieces is required.';
    if (rows.some((r) => !(Number(r.pcs) > 0))) return 'Pieces is required on every size row.';
    if (rows.some((r) => !(Number(r.grams) > 0))) return 'Weight is required on every size row.';
    // Weight is typed in grams: 20163000 for 20163 g once booked a 20-tonne parcel (owner, 2026-12-19).
    const kg = sizeTotals(rows).grams / 1000;
    if (kg > MAX_KG) return `Weight ${kg.toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg looks wrong: one Quick Booking can be at most ${MAX_KG.toLocaleString('en-IN')} kg. Weight / pc is in grams.`;
    if (!this.isDoc() && rows.some((r) => (r.l || r.b || r.h) && !hasSize(r))) return 'Enter L, B and H on a size row, or leave all three empty.';
    if (!s.consigneeName.trim()) return 'Consignee Name is required.';
    if (this.to().state !== 'ok') return this.to().message ?? 'Enter a valid Receiver Pincode.';
    if (!s.consigneeAddress.trim()) return 'Consignee Address is required.';
    if (!contactOk(s.consigneePhone, this.edit?.shipment.receiverContact)) return 'Consignee Phone Number must be 10 digits.';
    if (!(Number(s.declaredValue) > 0)) return 'Declared Value is required.';
    if (this.ratesLoading() || (this.rateKey() && !this.rates())) return 'Getting the rates… try again in a moment.';
    if (!this.availableRates().length) return 'No mode has a rate for this client and destination.';
    if (!s.serviceTypeId) return 'Choose a mode.';
    const picked = (this.rates() ?? []).find((r) => r.id === s.serviceTypeId);
    if (!picked || !(picked.estimate != null && picked.estimate > 0)) {
      return `${picked?.label ?? 'The chosen mode'} has no rate for this destination. Choose another mode.`;
    }
    return null;
  }

  private packageTypeId(): string | null {
    const doc = this.v().parcelType === 'DOCUMENT';
    if (this.edit?.shipment.packageTypeId && doc === this.edit.document) return this.edit.shipment.packageTypeId;
    const opt = this.packageTypes().find((o) => doc ? /^\s*doc/i.test(o.label) && !/non/i.test(o.label) : /non[\s-]?doc/i.test(o.label));
    return opt ? String(opt.value) : null;
  }

  /** The POST /shipments body, To Be Billed to the client, on {@code serviceTypeId}. */
  buildRequest(serviceTypeId: string): CreateShipmentRequest {
    const s = this.v();
    const c = this.client();
    const value = Number(s.declaredValue);
    const senderAddress = [c?.billingAddressLine1, c?.billingAddressLine2, c?.billingCity].filter((x) => !!x?.trim()).join(', ')
      || `${this.from().city ?? ''} ${s.fromPincode}`.trim();
    return {
      bookedVia: 'QUICK', bookingBranchId: this.bookingBranchId!, manualShipmentNumber: s.awbNumber.trim() || null,
      pickupPincode: s.fromPincode, deliveryPincode: s.toPincode, destinationAreaId: this.to().areaId ?? null,
      senderName: s.consignorName.trim(), senderAddress, senderContact: (c?.mobile ?? '').replace(/\D/g, '').slice(-10),
      receiverName: s.consigneeName.trim(), receiverAddress: s.consigneeAddress.trim(), receiverContact: s.consigneePhone,
      serviceTypeId, packageTypeId: this.packageTypeId(), paymentModeId: this.tbbModeId!,
      declaredValue: value, numberOfPackages: Number(s.pieces),
      items: this.items(value),
      remarks: 'Quick Booking', deliveryType: 'DOOR', businessCustomerId: s.clientId
    } as CreateShipmentRequest;
  }

  /** An item per size row: its pieces, their total weight and (for a parcel) the size; the declared value on the first. */
  private items(value: number): NonNullable<CreateShipmentRequest['items']> {
    const doc = this.isDoc();
    return this.sizes().filter((r) => Number(r.pcs) > 0).map((r, i) => ({
      itemName: doc ? 'Document' : 'Parcel', quantity: Number(r.pcs), weight: round3(Number(r.grams) * Number(r.pcs) / 1000),
      ...(doc || !hasSize(r) ? {} : { lengthCm: Number(r.l), widthCm: Number(r.b), heightCm: Number(r.h) }),
      declaredValue: i === 0 ? value : null
    }));
  }

  /** The same body for a saved shipment: what this screen does not show (the sender's address and mobile, the payment mode,
   *  the items' names and fragile / dangerous flags) stays as saved, unless another client is picked. */
  buildEdit(): CreateShipmentRequest {
    const { shipment: s, form: f, remarks, document } = this.edit!;
    const body = this.buildRequest(this.v().serviceTypeId);
    const sameClient = this.v().clientId === f.businessCustomerId;
    const doc = this.v().parcelType === 'DOCUMENT';
    const extras = (this.rates() ?? []).find((r) => r.id === this.v().serviceTypeId)?.extras;
    return {
      ...body, remarks: remarks().trim() || null, paymentModeId: s.paymentModeId,
      ...(sameClient ? { senderAddress: s.senderAddress, senderContact: s.senderContact } : {}),
      ...(doc === document ? {} : { shipmentType: doc ? 'DOCUMENT' as const : 'NON_DOCUMENT' as const }),
      ...(extras == null ? {} : { otherCharges: extras || null }),
      items: body.items!.map((it, i) => {
        const saved = s.items[i];
        return saved ? { ...it, itemName: doc === document ? saved.itemName : it.itemName, fragile: saved.fragile, dangerousGoods: saved.dangerousGoods } : it;
      })
    };
  }

  /** Other Charges typed on the saved shipment on top of its rate card's own, kept on every service; null until first priced. */
  private typedOther: number | null = null;

  /** Saved shipment: its typed rate per kg and typed Other Charges belong in the price too. */
  private withSaved(rates: QbRate[]): QbRate[] {
    if (!this.edit) return rates;
    const { form: f, shipment: s } = this.edit;
    this.typedOther ??= Math.max(0, Math.round((f.typedOtherCharges - (rates.find((r) => r.id === s.serviceTypeId)?.extras ?? 0)) * 100) / 100);
    return rates.map((r) => {
      if (r.estimate == null) return r;
      const freight = r.id === s.serviceTypeId && f.ratePerKgOverride != null ? Math.round(f.ratePerKgOverride * this.chargeableKg(r.id) * 100) / 100 : r.freight!;
      const extras = r.extras! + this.typedOther!;
      const gst = Math.round((freight + r.oda! + extras) * this.gst()) / 100;
      return { ...r, freight, extras, gst, estimate: Math.round(freight + r.oda! + extras + gst) };
    });
  }

  /** Chargeable weight on a service: actual or volumetric (that service's divisor), whichever is higher; on an edit of
   *  an unchanged parcel on its own service, the saved chargeable weight. */
  private chargeableKg(serviceTypeId: string | null = this.v().serviceTypeId): number {
    const kg = Math.round(Number(this.v().weightGrams)) / 1000;
    const s = this.edit?.shipment;
    if (s && serviceTypeId === s.serviceTypeId && JSON.stringify(this.sizes()) === JSON.stringify(this.savedSizes())) return s.chargeableWeight;
    return round3(Math.max(kg, this.volumetricKg(serviceTypeId)));
  }

  /** Prices every service for this parcel, one freight call each; a service without a rate says why. */
  private priceServices(seq: number): void {
    const s = this.v();
    if (!this.bookingBranchId) return;
    this.ratesLoading.set(true);
    const calls = this.services().map((svc) => this.freight.calculate({
      bookingBranchId: this.bookingBranchId!, destinationPincode: s.toPincode, destinationAreaId: this.to().areaId ?? null,
      chargeableWeight: this.chargeableKg(String(svc.value)), businessCustomerId: s.clientId, declaredValue: Number(s.declaredValue) || null,
      serviceTypeId: String(svc.value), packageTypeId: this.packageTypeId(), numberOfPackages: Number(s.pieces), bookingDate: this.edit?.bookingDate() ?? null
    }, { silent: true }).pipe(
      map((d): QbRate => {
        const freight = Number(d.baseFreight ?? 0), oda = Number(d.odaCharge ?? 0), extras = Number(d.customerExtraCharges ?? 0);
        const gst = Math.round((freight + oda + extras) * this.gst()) / 100;
        const total = Number(d.totalFreight ?? 0);
        return { id: String(svc.value), label: svc.label.replace(/\s*\(.*\)$/, ''), estimate: total > 0 ? Math.round(freight + oda + extras + gst) : null,
          freight, oda, extras, gst, defaultRate: d.defaultRate === true || undefined, days: daysFor(d.tatHours, this.serviceDays().get(String(svc.value)) ?? null),
          error: total > 0 ? undefined : 'No rate for this destination and weight.' };
      }),
      catchError((e: HttpErrorResponse) => of<QbRate>({ id: String(svc.value), label: svc.label.replace(/\s*\(.*\)$/, ''), estimate: null,
        error: e?.error?.message ?? 'No rate for this destination.' }))));
    (calls.length ? forkJoin(calls) : of([] as QbRate[])).subscribe((rates) => {
      if (seq !== this.rateSeq) return;
      this.rates.set(this.withSaved(rates));
      this.ratesLoading.set(false);
      // The first card (the cheapest) is selected by default; a picked service with a rate here stays. A locked service
      // with no rate here stays too, so missing() says why instead of switching it silently.
      const id = this.v().serviceTypeId;
      const has = this.availableRates().some((r) => r.id === id);
      if (!has && !(id && (this.edit || this.isLocked('serviceTypeId')))) this.set('serviceTypeId', this.availableRates()[0]?.id ?? '');
    });
  }

  protected pickService(id: string): void {
    this.set('serviceTypeId', id);
    if (this.error()?.includes('mode')) this.error.set(null);
  }

  /** On a service card: Enter picks it and books; arrows move to the next or previous card. */
  protected onServiceKey(e: KeyboardEvent, id: string): void {
    const cards = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[data-svc]'));
    const i = cards.indexOf(e.currentTarget as HTMLElement);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      cards[(i + step + cards.length) % cards.length]?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      this.pickService(id);
      this.generate();
    }
  }

  protected serviceIcon(label: string): string {
    const s = label.toUpperCase();
    if (s.includes('AIR')) return 'flight';
    if (s.includes('PREMIUM') || s.includes('PRM') || s.includes('EXPRESS')) return 'bolt';
    if (s.includes('CARGO')) return 'inventory_2';
    return 'local_shipping';
  }

  /** Books the parcel To Be Billed to the client, on the service picked from the cards. */
  protected generate(): void {
    if (this.busy()) return;
    const miss = this.missing();
    if (miss) { this.error.set(miss); return; }
    if (this.edit) { this.saveEdit(); return; }
    if (!this.branchId) { this.error.set('Your user has no booking branch.'); return; }
    if (!this.tbbModeId) { this.error.set('The payment-mode list has no To Be Billed (TBB) mode — add it under Masters.'); return; }
    if (!this.client()?.mobile) { this.error.set('This client has no mobile number on file — add it to the client first.'); return; }
    this.error.set(null);
    this.busy.set(true);
    const s = this.v();
    const kg = Math.round(Number(s.weightGrams)) / 1000;
    const service = this.availableRates().find((r) => r.id === s.serviceTypeId)?.label;
    this.shipments.create(this.buildRequest(s.serviceTypeId)).subscribe({
      next: (created) => {
        this.busy.set(false);
        const awb = created.shipmentNumber;
        this.done.update((d) => [{ awb, id: created.id, consignee: s.consigneeName.trim(), to: `${this.to().city ?? ''} ${s.toPincode}`.trim(),
          pieces: Number(s.pieces), kg, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), service }, ...d]);
        this.success.set(awb);
        setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('[data-qi-close] button')?.focus());
      },
      error: (e: HttpErrorResponse | Error) => {
        this.busy.set(false);
        this.error.set(e instanceof HttpErrorResponse ? (e.error?.message ?? 'There was an error performing the quick booking.') : e.message);
      }
    });
  }

  private saveEdit(): void {
    if (this.edit!.saving()) return;
    if (this.v().clientId !== this.edit!.form.businessCustomerId && !this.client()?.mobile) {
      this.error.set('This client has no mobile number on file — add it to the client first.');
      return;
    }
    this.error.set(null);
    this.edit!.save({ body: this.buildEdit() });
  }

  /** Enter or Escape on the success message goes straight to the next parcel. */
  @HostListener('document:keydown', ['$event'])
  protected onDocKey(e: KeyboardEvent): void {
    if (!this.success() || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    e.preventDefault();
    this.closeSuccess();
  }

  protected closeSuccess(): void {
    this.success.set(null);
    this.clearForNext();
    setTimeout(() => this.focusFirstOpen());
  }

  /** Keyboard only: Enter moves to the next field, Ctrl+Enter generates. */
  protected onKey(e: KeyboardEvent): void {
    if (e.key !== 'Enter' || this.success()) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'BUTTON' && !t.hasAttribute('data-qi')) return;
    if (t.tagName === 'TEXTAREA' && e.shiftKey) return; // a new line in the address
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { this.generate(); return; }
    const stops = this.stops();
    const i = stops.indexOf(t);
    const next = stops[i + 1];
    if (next) next.focus(); else this.generate();
  }

  private stops(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[data-qi]')).filter((el) => !(el as HTMLInputElement).disabled);
  }

  /** The cursor starts on the first field that is not locked (or empty). */
  private focusFirstOpen(): void {
    const order: Field[] = ['clientId', 'consignorName', 'fromPincode', 'parcelType', 'awbNumber', 'pieces', 'weightGrams',
      'consigneeName', 'toPincode', 'consigneeAddress', 'consigneePhone', 'declaredValue'];
    const k = order.find((f) => !this.locks()[f] || !this.v()[f]) ?? 'pieces';
    const el = this.host.nativeElement.querySelector<HTMLElement>(k === 'parcelType' ? '.seg__opt--on' : `#qi-${k}`);
    el?.focus();
  }
}
