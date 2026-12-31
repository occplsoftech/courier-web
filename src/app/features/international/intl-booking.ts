import { chargeableKg } from '@shared/utils/chargeable-weight';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { Customer } from '@core/models/customer.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { CustomerService } from '@features/customer/customer.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import {
  IntlBillType, IntlBookRequest, IntlCourier, IntlDirection, IntlKycType, IntlPayBy, IntlProduct, IntlShipment,
  InternationalService, chargeTotals, lineWeights
} from './international.service';
import { INTL_COUNTRIES } from './intl-countries';
import { printIntlReceipt } from './intl-print';
import { indianMobile, isEmail, isIntlPhone, isPincode, isZip, kycProblem } from './intl-validation';

/** One editable box row: every field as typed. Weights are typed in grams, as in Quick Booking; the server gets kg. */
export interface BoxRow { boxes: string; weightGrams: string; lengthCm: string; widthCm: string; heightCm: string; chargeableGrams: string; }

const emptyRow = (): BoxRow => ({ boxes: '1', weightGrams: '', lengthCm: '', widthCm: '', heightCm: '', chargeableGrams: '' });
const CHARGE_KEYS = ['freight', 'destination', 'ess', 'transport', 'clearance', 'other'] as const;
const GST_KEYS = ['cgst', 'sgst', 'igst'] as const;
type ChargeKey = typeof CHARGE_KEYS[number] | typeof GST_KEYS[number];
const CHARGE_LABELS: Record<ChargeKey, string> = {
  freight: 'Freight', destination: 'Destination charge', ess: 'ESS', transport: 'Transport charge', clearance: 'Clearance charge',
  other: 'Other charge', cgst: 'CGST', sgst: 'SGST', igst: 'IGST'
};
const KYC_TYPES: { value: IntlKycType; label: string }[] = [
  { value: 'AADHAAR', label: 'Aadhaar' }, { value: 'PAN', label: 'PAN' }, { value: 'GSTIN', label: 'GSTIN' },
  { value: 'PASSPORT', label: 'Passport' }, { value: 'IEC', label: 'IEC' }
];
const PAY_CASH_BILL: { value: IntlPayBy; label: string }[] = [
  { value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }, { value: 'CARD', label: 'Card' }, { value: 'BANK_TRANSFER', label: 'Bank transfer' }
];

const num = (s: string) => { const t = (s ?? '').toString().trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
/** Typed grams as kg, the unit the server stores; null when nothing is typed. */
const gramsToKg = (s: string) => { const g = num(s); return g === null ? null : g / 1000; };
const kgToGrams = (kg: unknown) => Number(kg) ? String(Math.round(Number(kg) * 1000)) : '';

/** Today's date in India, yyyy-MM-dd. */
function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * International Booking (owner, 2026-12-10), laid out as the old software's international form: shipment, consigner
 * (India), consignee (abroad), box rows and the charges panel. The courier's airway number is the shipment number.
 * Charges and GST are typed; the fuel % comes from the courier master; the server adds everything up again.
 * A cash bill paid in cash adds to the booking user's petty cash.
 * With an id in the route it corrects that booking instead, while it is still Booked: number and branch stay.
 */
@Component({
  selector: 'app-intl-booking',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink, UiButton],
  template: `
    <div class="ib">
      <header class="ib__head">
        <div><h1 class="text-h1">{{ editId ? 'Edit International Booking' : 'International Booking' }}</h1>
          @if (editId) { <p class="text-caption" data-edit-caption>{{ original()?.awbNo }} · the shipment number and branch cannot be changed.</p> }
          @else { <p class="text-caption">Export / import through a courier. The courier's airway number is the shipment number.</p> }</div>
        <a class="pill" routerLink="/shipments/international"><mat-icon>list</mat-icon> International Shipments</a>
      </header>

      @if (editId && !original()) { <p class="hint" data-edit-loading>{{ loadError() || 'Loading…' }}</p> }
      @if (editBlocked(); as m) { <p class="warn" data-edit-blocked role="alert"><mat-icon>lock</mat-icon> {{ m }}</p> }
      @if (original()?.invoiceNumber; as inv) {
        <p class="warn" data-edit-invoice role="note"><mat-icon>info</mat-icon> This shipment is on invoice {{ inv }}.
          @if (isAdmin) { Changing the customer or the amount does not change the invoice: correct it by hand. }
          @else { Only the company admin can change the customer, the bill type or the amount. }</p>
      }

      @if (!couriers().length && loaded()) {
        <p class="warn" data-no-couriers><mat-icon>info</mat-icon> No international couriers yet.
          @if (isAdmin) { <a routerLink="/masters/international-couriers">Add them in Masters → International Couriers.</a> }
          @else { Ask a company admin to add them. }</p>
      }

      @if (!editId || original()) {
      <div class="ib__grid">
        <div class="ib__main">
          <section class="card" aria-label="Shipment">
            <h2 class="sec"><mat-icon>flight_takeoff</mat-icon> Shipment</h2>
            <div class="g g4">
              <div class="f"><span class="f__l">Type</span>
                <div class="seg" role="group" aria-label="Export or import">
                  @for (d of directions; track d) { <button type="button" [class.on]="direction() === d" (click)="direction.set(d)" [attr.data-dir]="d">{{ d === 'EXPORT' ? 'Export' : 'Import' }}</button> }
                </div></div>
              <label class="f"><span class="f__l">Booking date</span>
                <input class="in" type="date" [max]="today" [value]="bookingDate()" (input)="bookingDate.set(v($event))" /></label>
              <div class="f"><span class="f__l">Bill type</span>
                <div class="seg" role="group" aria-label="Bill type">
                  @for (b of billTypes; track b) { <button type="button" [class.on]="billType() === b" (click)="setBill(b)" [attr.data-bill]="b">{{ b === 'CASH' ? 'Cash' : 'Credit' }}</button> }
                </div></div>
              @if (companyWide) {
                <label class="f"><span class="f__l">Branch <b class="req">*</b></span>
                  <select class="in" id="ib-branch" data-field="branch" (blur)="touch('branch')" [class.bad]="!!err('branch')" [attr.aria-invalid]="!!err('branch')" [value]="branchId()" [disabled]="!!editId" (change)="branchId.set(v($event))">
                    <option value="">Choose…</option>
                    @for (b of branchOptions(); track b.value) { <option [value]="b.value" [selected]="b.value === branchId()">{{ b.label }}</option> }
                  </select>@if (err('branch'); as m) { <small class="err" data-err="branch" role="alert">{{ m }}</small> }</label>
              }
              <label class="f"><span class="f__l">Courier <b class="req">*</b></span>
                <select class="in" id="ib-courier" data-field="courier" (blur)="touch('courier')" [class.bad]="!!err('courier')" [attr.aria-invalid]="!!err('courier')" [value]="courierId()" (change)="courierId.set(v($event))">
                  <option value="">Choose…</option>
                  @for (c of couriers(); track c.id) { <option [value]="c.id" [selected]="c.id === courierId()">{{ c.name }}</option> }
                </select>@if (err('courier'); as m) { <small class="err" data-err="courier" role="alert">{{ m }}</small> }</label>
              <label class="f"><span class="f__l">Shipment No. <b class="req">*</b></span>
                <input class="in mono" id="ib-awb" maxlength="40" data-field="awb" (blur)="touch('awb')" [class.bad]="!!err('awb')" [attr.aria-invalid]="!!err('awb')" [value]="awbNo()" [readonly]="!!editId" (input)="awbNo.set(v($event).toUpperCase())" placeholder="Courier's airway number" />@if (err('awb'); as m) { <small class="err" data-err="awb" role="alert">{{ m }}</small> }</label>
              <label class="f"><span class="f__l">Product</span>
                <select class="in" [value]="product()" (change)="product.set($any(v($event)))">
                  <option value="NON_DOCUMENT">Non-document</option><option value="DOCUMENT" [selected]="product() === 'DOCUMENT'">Document</option>
                </select></label>
              <label class="f"><span class="f__l">Forwarder</span>
                <input class="in" readonly [value]="courier()?.forwarder || '—'" aria-readonly="true" /></label>
              <label class="f"><span class="f__l">Forward No</span>
                <input class="in" maxlength="60" [value]="forwardNo()" (input)="forwardNo.set(v($event))" /></label>
              <label class="f span2"><span class="f__l">Content description <b class="req">*</b></span>
                <input class="in" maxlength="500" data-field="description" (blur)="touch('description')" [class.bad]="!!err('description')" [attr.aria-invalid]="!!err('description')" [value]="description()" (input)="description.set(v($event))" placeholder="What is inside" />@if (err('description'); as m) { <small class="err" data-err="description" role="alert">{{ m }}</small> }</label>
              <label class="f"><span class="f__l">Declared value (₹ INR) @if (product() === 'NON_DOCUMENT') { <b class="req">*</b> }</span>
                <input class="in" type="number" min="0" step="0.01" inputmode="decimal" data-field="declaredValue" (blur)="touch('declaredValue')" [class.bad]="!!err('declaredValue')" [attr.aria-invalid]="!!err('declaredValue')" [value]="declaredValue()" (input)="declaredValue.set(v($event))" placeholder="Value of the contents" />@if (err('declaredValue'); as m) { <small class="err" data-err="declaredValue" role="alert">{{ m }}</small> }</label>
            </div>
          </section>

          <div class="two">
            <section class="card" aria-label="Consigner">
              <h2 class="sec"><mat-icon>person</mat-icon> Consigner (India)</h2>
              <div class="g g2">
                <div class="f span2 cust"><span class="f__l">Customer @if (billType() === 'CREDIT') { <b class="req">*</b> } @else { (optional) }</span>
                  @if (customer(); as c) {
                    <div class="chip" data-customer>{{ c.displayName }} · {{ c.customerCode }}
                      <button type="button" class="ico" (click)="clearCustomer()" aria-label="Clear customer"><mat-icon>close</mat-icon></button></div>
                  } @else {
                    <input class="in" id="ib-cust" data-field="customer" [class.bad]="!!err('customer')" [value]="custQuery()" (input)="searchCustomer(v($event))" placeholder="Search customer by name / mobile / code" autocomplete="off" />
                    @if (custResults().length) {
                      <ul class="drop">@for (c of custResults(); track c.id) {
                        <li><button type="button" (click)="pickCustomer(c)">{{ c.displayName }} <small>{{ c.mobile }} · {{ c.customerCode }}</small></button></li>
                      }</ul>
                    }
                  }
                  @if (err('customer'); as m) { <small class="err" data-err="customer" role="alert">{{ m }}</small> }
                </div>
                <label class="f"><span class="f__l">Name <b class="req">*</b></span><input class="in" maxlength="150" data-field="cnName" (blur)="touch('cnName')" [class.bad]="!!err('cnName')" [attr.aria-invalid]="!!err('cnName')" [value]="cnName()" (input)="cnName.set(v($event))" />@if (err('cnName'); as m) { <small class="err" data-err="cnName" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">Contact <b class="req">*</b></span><input class="in" maxlength="20" inputmode="tel" data-field="cnContact" (blur)="touch('cnContact')" [class.bad]="!!err('cnContact')" [attr.aria-invalid]="!!err('cnContact')" [value]="cnContact()" (input)="cnContact.set(v($event))" placeholder="10-digit mobile" />@if (err('cnContact'); as m) { <small class="err" data-err="cnContact" role="alert">{{ m }}</small> }</label>
                <label class="f span2"><span class="f__l">Address <b class="req">*</b></span><input class="in" maxlength="500" data-field="cnAddress" (blur)="touch('cnAddress')" [class.bad]="!!err('cnAddress')" [attr.aria-invalid]="!!err('cnAddress')" [value]="cnAddress()" (input)="cnAddress.set(v($event))" />@if (err('cnAddress'); as m) { <small class="err" data-err="cnAddress" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">Pincode <b class="req">*</b></span><input class="in" maxlength="6" inputmode="numeric" data-field="cnPincode" (blur)="touch('cnPincode')" [class.bad]="!!err('cnPincode')" [attr.aria-invalid]="!!err('cnPincode')" [value]="cnPincode()" (input)="onPincode(v($event))" />@if (err('cnPincode'); as m) { <small class="err" data-err="cnPincode" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">City <b class="req">*</b></span><input class="in" maxlength="100" data-field="cnCity" (blur)="touch('cnCity')" [class.bad]="!!err('cnCity')" [attr.aria-invalid]="!!err('cnCity')" [value]="cnCity()" (input)="cnCity.set(v($event))" />@if (err('cnCity'); as m) { <small class="err" data-err="cnCity" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">State</span><input class="in" maxlength="100" [value]="cnState()" (input)="cnState.set(v($event))" /></label>
                <div class="f span2"><span class="f__l">KYC</span>
                  <div class="kyc">
                    <select class="in" [value]="kycType()" (change)="kycType.set($any(v($event)))" aria-label="KYC type">
                      <option value="">None</option>
                      @for (k of kycTypes; track k.value) { <option [value]="k.value" [selected]="k.value === kycType()">{{ k.label }}</option> }
                    </select>
                    <input class="in" maxlength="40" data-field="kycNumber" (blur)="touch('kycNumber')" [class.bad]="!!err('kycNumber')" [attr.aria-invalid]="!!err('kycNumber')" [value]="kycNumber()" (input)="kycNumber.set(v($event))" aria-label="KYC number" placeholder="Number" [disabled]="!kycType()" />
                  </div>@if (err('kycNumber'); as m) { <small class="err" data-err="kycNumber" role="alert">{{ m }}</small> }</div>
              </div>
            </section>

            <section class="card" aria-label="Consignee">
              <h2 class="sec"><mat-icon>public</mat-icon> Consignee (abroad)</h2>
              <div class="g g2">
                <label class="f"><span class="f__l">Name <b class="req">*</b></span><input class="in" maxlength="150" data-field="ceName" (blur)="touch('ceName')" [class.bad]="!!err('ceName')" [attr.aria-invalid]="!!err('ceName')" [value]="ceName()" (input)="ceName.set(v($event))" />@if (err('ceName'); as m) { <small class="err" data-err="ceName" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">Company</span><input class="in" maxlength="150" [value]="ceCompany()" (input)="ceCompany.set(v($event))" /></label>
                <label class="f span2"><span class="f__l">Country <b class="req">*</b></span>
                  <select class="in" id="ib-country" data-field="country" (blur)="touch('country')" [class.bad]="!!err('country')" [attr.aria-invalid]="!!err('country')" [value]="country()" (change)="country.set(v($event))">
                    <option value="">Choose…</option>
                    @for (c of countries; track c.code) { <option [value]="c.code" [selected]="c.code === country()">{{ c.name }}</option> }
                  </select>@if (err('country'); as m) { <small class="err" data-err="country" role="alert">{{ m }}</small> }</label>
                <label class="f span2"><span class="f__l">Address <b class="req">*</b></span><input class="in" maxlength="500" data-field="ceAddress" (blur)="touch('ceAddress')" [class.bad]="!!err('ceAddress')" [attr.aria-invalid]="!!err('ceAddress')" [value]="ceAddress()" (input)="ceAddress.set(v($event))" />@if (err('ceAddress'); as m) { <small class="err" data-err="ceAddress" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">City <b class="req">*</b></span><input class="in" maxlength="100" data-field="ceCity" (blur)="touch('ceCity')" [class.bad]="!!err('ceCity')" [attr.aria-invalid]="!!err('ceCity')" [value]="ceCity()" (input)="ceCity.set(v($event))" />@if (err('ceCity'); as m) { <small class="err" data-err="ceCity" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">Zip code @if (countryInfo()?.postcode !== false) { <b class="req">*</b> }</span><input class="in" maxlength="12" data-field="ceZip" (blur)="touch('ceZip')" [class.bad]="!!err('ceZip')" [attr.aria-invalid]="!!err('ceZip')" [value]="ceZip()" (input)="ceZip.set(v($event))" />@if (err('ceZip'); as m) { <small class="err" data-err="ceZip" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">Contact <b class="req">*</b></span>
                  <div class="dial"><span>{{ countryInfo()?.dial || '+' }}</span>
                    <input class="in" maxlength="20" inputmode="tel" data-field="ceContact" (blur)="touch('ceContact')" [class.bad]="!!err('ceContact')" [attr.aria-invalid]="!!err('ceContact')" [value]="ceContact()" (input)="ceContact.set(v($event))" /></div>@if (err('ceContact'); as m) { <small class="err" data-err="ceContact" role="alert">{{ m }}</small> }</label>
                <label class="f"><span class="f__l">Email</span><input class="in" type="email" maxlength="150" data-field="ceEmail" (blur)="touch('ceEmail')" [class.bad]="!!err('ceEmail')" [attr.aria-invalid]="!!err('ceEmail')" [value]="ceEmail()" (input)="ceEmail.set(v($event))" />@if (err('ceEmail'); as m) { <small class="err" data-err="ceEmail" role="alert">{{ m }}</small> }</label>
              </div>
            </section>
          </div>

          <section class="card" aria-label="Boxes">
            <div class="sec__row"><h2 class="sec"><mat-icon>inventory_2</mat-icon> Boxes</h2>
              <button type="button" class="pill" (click)="addRow()" data-add-row><mat-icon>add</mat-icon> Add row</button></div>
            <div class="scroll"><table class="t">
              <thead><tr><th>#</th><th>Boxes</th><th>Weight / box (g)</th><th class="n">Actual (kg)</th><th>L × W × H (cm)</th><th>Chargeable (g)</th><th></th></tr></thead>
              <tbody>
                @for (r of rows(); track $index; let i = $index) {
                  <tr [attr.data-row]="i">
                    <td>{{ i + 1 }}</td>
                    <td><input class="in sm" type="number" min="1" step="1" [attr.data-field]="'row' + i" [class.bad]="!!err('row' + i)" [value]="r.boxes" (input)="setRow(i, 'boxes', v($event))" aria-label="Boxes" /></td>
                    <td><input class="in sm" inputmode="numeric" autocomplete="off" [value]="r.weightGrams" (input)="setGrams(i, 'weightGrams', $event)" aria-label="Weight per box in grams" />
                      @if (kg(r.weightGrams); as k) { <small class="kg" data-box-kg>{{ k }} kg</small> }</td>
                    <td class="n">{{ weights()[i].actual }}</td>
                    <td class="lwh">
                      <input class="in xs" type="number" min="0" [value]="r.lengthCm" (input)="setRow(i, 'lengthCm', v($event))" aria-label="Length" placeholder="L" />
                      <input class="in xs" type="number" min="0" [value]="r.widthCm" (input)="setRow(i, 'widthCm', v($event))" aria-label="Width" placeholder="W" />
                      <input class="in xs" type="number" min="0" [value]="r.heightCm" (input)="setRow(i, 'heightCm', v($event))" aria-label="Height" placeholder="H" /></td>
                    <td><input class="in sm" inputmode="numeric" autocomplete="off" [value]="r.chargeableGrams" (input)="setGrams(i, 'chargeableGrams', $event)"
                               [placeholder]="grams(weights()[i].chargeable)" aria-label="Chargeable weight in grams" />
                      @if (weights()[i].chargeable; as k) { <small class="kg" data-row-chargeable>{{ k }} kg</small> }</td>
                    <td><button type="button" class="ico" (click)="removeRow(i)" [disabled]="rows().length === 1" aria-label="Remove row"><mat-icon>delete</mat-icon></button></td>
                  </tr>
                }
              </tbody>
              <tfoot><tr><td></td><td><b data-total-boxes>{{ totalBoxes() }}</b></td><td></td><td class="n"><b>{{ totalActual() }}</b></td><td></td>
                <td><b data-total-chargeable>{{ totalChargeable() }}</b> kg</td><td></td></tr></tfoot>
            </table></div>
            @for (r of rows(); track $index; let i = $index) { @if (err('row' + i); as m) { <small class="err" [attr.data-err]="'row' + i" role="alert">{{ m }}</small> } }
            <p class="hint">Chargeable = the larger of actual and volumetric (L × W × H ÷ 5000 per box), or a higher weight you type. Type weights in grams (1 kg = 1000). A non-document total is rounded up to the next full kg.</p>
          </section>
        </div>

        <aside class="card charges" aria-label="Charges">
          <h2 class="sec"><mat-icon>receipt_long</mat-icon> Charges</h2>
          @for (k of chargeKeys; track k) {
            <label class="cr"><span>{{ labels[k] }}</span>
              <input class="in num" type="number" min="0" step="0.01" inputmode="decimal" [value]="charges()[k]" (input)="setCharge(k, v($event))" [attr.data-charge]="k"
              [attr.data-field]="k === 'freight' ? 'charges' : null" [class.bad]="!!err('charge-' + k) || (k === 'freight' && !!err('charges'))" /></label>
            @if (err('charge-' + k); as m) { <small class="err" role="alert">{{ m }}</small> }
          }
          @if (err('charges'); as m) { <small class="err" data-err="charges" role="alert">{{ m }}</small> }
          <div class="tot"><span>Total</span><b data-total>{{ inr(totals().total) }}</b></div>
          <div class="tot"><span>Fuel {{ fuelPercent() }}% <small>{{ bookedCourier() ? '(as booked)' : '(courier master)' }}</small></span><b data-fuel>{{ inr(totals().fuel) }}</b></div>
          <div class="tot"><span>Sub total</span><b data-sub>{{ inr(totals().subTotal) }}</b></div>
          @for (k of gstKeys; track k) {
            <label class="cr"><span>{{ labels[k] }}</span>
              <input class="in num" type="number" min="0" step="0.01" inputmode="decimal" [value]="charges()[k]" (input)="setCharge(k, v($event))" [attr.data-charge]="k"
              [class.bad]="!!err('charge-' + k)" /></label>
            @if (err('charge-' + k); as m) { <small class="err" role="alert">{{ m }}</small> }
          }
          <div class="grand"><span>Grand total</span><b data-grand>{{ inr(totals().grandTotal) }}</b></div>
          <label class="cr"><span>Pay by</span>
            @if (billType() === 'CREDIT') { <input class="in" readonly value="Credit" /> }
            @else {
              <select class="in" [value]="payBy()" (change)="payBy.set($any(v($event)))" id="ib-payby">
                @for (p of payOptions; track p.value) { <option [value]="p.value" [selected]="p.value === payBy()">{{ p.label }}</option> }
              </select>
            }</label>
          @if (payBy() !== 'CASH' && billType() === 'CASH') {
            <label class="cr"><span>Ref no</span><input class="in" maxlength="60" [value]="refNo()" (input)="refNo.set(v($event))" placeholder="UTR / txn id" /></label>
          }
          @if (billType() === 'CASH' && payBy() === 'CASH') { <p class="hint" data-petty>Cash received adds to your petty cash.</p> }
          @if (submitted() && invalidCount()) {
            <p class="errsum" data-error-summary role="alert"><mat-icon>error</mat-icon> Fix {{ invalidCount() }} {{ invalidCount() === 1 ? 'field' : 'fields' }} marked in red to {{ editId ? 'save' : 'book' }}.</p>
          }
          <div class="acts">
            <app-button icon="print" variant="stroked" [loading]="busy()" [disabled]="submitted() && invalidCount() > 0 || !!editBlocked()" (pressed)="submit(true)" data-book-print>{{ editId ? 'Save' : 'Book' }} &amp; print</app-button>
            <app-button icon="check" [loading]="busy()" [disabled]="submitted() && invalidCount() > 0 || !!editBlocked()" (pressed)="submit(false)" data-book>{{ editId ? 'Save' : 'Book' }}</app-button>
          </div>
        </aside>
      </div>
      }
    </div>
  `,
  styles: [`
    .ib { display:flex; flex-direction:column; gap:16px; }
    .ib__head { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; } .ib__head h1 { margin:0; }
    .ib__grid { display:grid; grid-template-columns:minmax(0,1fr) 340px; gap:16px; align-items:start; }
    .ib__main { display:flex; flex-direction:column; gap:16px; min-width:0; }
    .two { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
    .card { background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-card); padding:18px; box-shadow:var(--shadow-clay-sm); min-width:0; }
    .charges { position:sticky; top:12px; display:flex; flex-direction:column; gap:8px; }
    .sec { display:flex; align-items:center; gap:8px; font:600 17px var(--font-sans); margin:0 0 12px; } .sec mat-icon { color:var(--content-muted); }
    .sec__row { display:flex; justify-content:space-between; align-items:center; } .sec__row .sec { margin-bottom:8px; }
    .g { display:grid; gap:12px; } .g4 { grid-template-columns:repeat(4, minmax(0,1fr)); } .g2 { grid-template-columns:repeat(2, minmax(0,1fr)); }
    .span2 { grid-column:span 2; } .span3 { grid-column:span 3; }
    .f { display:flex; flex-direction:column; gap:6px; min-width:0; } .f__l { font:500 14px var(--font-sans); color:var(--content-muted); } .req { color:var(--danger); }
    .in { height:42px; padding:0 10px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg);
      font:400 15px var(--font-sans); min-width:0; width:100%; box-sizing:border-box; }
    .in[readonly] { background:var(--surface-muted); } .mono { font-family:var(--font-mono, monospace); letter-spacing:.04em; }
    .in.sm { width:100px; } .in.xs { width:64px; } .lwh .in + .in { margin-left:4px; }
    .seg { display:flex; border:1px solid var(--surface-border); border-radius:var(--r-pill); padding:3px; background:var(--surface); }
    .seg button { flex:1; border:0; background:none; padding:7px 10px; border-radius:var(--r-pill); font:600 14px var(--font-sans); color:var(--content-muted); cursor:pointer; }
    .seg button.on { background:var(--content-fg); color:var(--surface); }
    .kyc { display:grid; grid-template-columns:140px 1fr; gap:6px; } .dial { display:flex; align-items:center; gap:6px; } .dial span { font:600 14px var(--font-sans); color:var(--content-muted); }
    .cust { position:relative; } .drop { position:absolute; top:100%; left:0; right:0; z-index:5; list-style:none; margin:4px 0 0; padding:4px;
      background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-field); box-shadow:var(--shadow-clay-sm); }
    .drop button { width:100%; text-align:left; border:0; background:none; padding:8px; cursor:pointer; font:500 14px var(--font-sans); color:var(--content-fg); }
    .drop button:hover { background:var(--surface-muted); } .drop small { color:var(--content-muted); }
    .chip { display:flex; align-items:center; justify-content:space-between; height:42px; padding:0 4px 0 12px; border-radius:var(--r-field);
      background:var(--surface-muted); font:600 15px var(--font-sans); }
    .pill { display:inline-flex; align-items:center; gap:4px; border:1px solid var(--surface-border); background:var(--surface); color:var(--content-fg);
      border-radius:999px; padding:6px 14px; font:600 14px var(--font-sans); cursor:pointer; text-decoration:none; }
    .pill mat-icon { font-size:18px; width:18px; height:18px; }
    .ico { border:0; background:none; cursor:pointer; color:var(--content-muted); } .ico:disabled { opacity:.3; cursor:default; }
    .scroll { overflow-x:auto; } .t { width:100%; border-collapse:collapse; }
    .t th, .t td { text-align:left; padding:6px; border-bottom:1px solid var(--surface-border); font:400 14px var(--font-sans); white-space:nowrap; }
    .t th { color:var(--content-muted); font-weight:600; font-size:12px; text-transform:uppercase; letter-spacing:.04em; } .n { text-align:right; }
    .t tbody td { vertical-align:baseline; }
    .t .kg { display:block; margin-top:2px; font-size:12px; color:var(--content-muted); }
    .t tfoot td { border-bottom:0; }
    .hint { margin:6px 0 0; font:400 13px var(--font-sans); color:var(--content-muted); }
    .warn { display:flex; align-items:center; gap:8px; margin:0; padding:10px 14px; border-radius:var(--r-field); background:var(--warning-bg, #fff6e0); color:var(--content-fg); }
    .cr { display:grid; grid-template-columns:1fr 140px; align-items:center; gap:8px; font:500 14px var(--font-sans); color:var(--content-muted); }
    .num { text-align:right; }
    .in.bad { border-color:var(--danger); box-shadow:0 0 0 1px var(--danger); }
    .err { display:block; font:500 12.5px var(--font-sans); color:var(--danger); }
    .errsum { display:flex; align-items:center; gap:6px; margin:4px 0 0; font:500 13px var(--font-sans); color:var(--danger); }
    .errsum mat-icon { font-size:18px; width:18px; height:18px; }
    .tot { display:flex; justify-content:space-between; font:500 14px var(--font-sans); color:var(--content-muted); padding:2px 0; } .tot b { color:var(--content-fg); }
    .grand { display:flex; justify-content:space-between; align-items:center; margin:6px 0; padding:12px 14px; border-radius:14px;
      background:linear-gradient(155deg,#1e1b3a,#3a3570); color:#fff; font:600 15px var(--font-sans); } .grand b { font-size:22px; }
    .acts { display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; margin-top:6px; }
    @media (max-width:1200px) { .ib__grid { grid-template-columns:1fr; } .charges { position:static; } }
    @media (max-width:900px) { .two { grid-template-columns:1fr; } .g4 { grid-template-columns:repeat(2, minmax(0,1fr)); } .span3 { grid-column:span 2; } }
    @media (max-width:520px) { .g4, .g2 { grid-template-columns:1fr; } .span2, .span3 { grid-column:auto; } }
  `]
})
export class IntlBooking {
  private readonly service = inject(InternationalService);
  private readonly customers = inject(CustomerService);
  private readonly masters = inject(MasterDataService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly isAdmin = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);
  protected readonly companyWide = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.FINANCE_USER]);
  protected readonly today = todayIst();
  protected readonly directions: IntlDirection[] = ['EXPORT', 'IMPORT'];
  protected readonly billTypes: IntlBillType[] = ['CASH', 'CREDIT'];
  protected readonly kycTypes = KYC_TYPES;
  protected readonly payOptions = PAY_CASH_BILL;
  protected readonly countries = INTL_COUNTRIES;
  protected readonly chargeKeys = CHARGE_KEYS;
  protected readonly gstKeys = GST_KEYS;
  protected readonly labels = CHARGE_LABELS;

  /** The booking being corrected; null when booking a new one. */
  protected readonly editId = inject(ActivatedRoute).snapshot.paramMap.get('id');
  protected readonly original = signal<IntlShipment | null>(null);
  protected readonly loadError = signal('');
  /** Why the open booking cannot be saved; null when it can. */
  protected readonly editBlocked = computed(() => {
    const s = this.original();
    if (!s) return null;
    if (s.status === 'CANCELLED') return 'This booking is cancelled and cannot be edited.';
    return (s.shipmentStatus ?? 'BOOKED') === 'BOOKED' ? null : 'This shipment has left the Booked stage and cannot be edited any more.';
  });
  /** Still the courier it was booked with: its fuel % is the booked one. */
  protected readonly bookedCourier = computed(() => !!this.original() && this.original()!.courierId === this.courierId());

  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly couriers = signal<IntlCourier[]>([]);
  protected readonly branchOptions = signal<SelectOption[]>([]);

  protected readonly direction = signal<IntlDirection>('EXPORT');
  protected readonly bookingDate = signal(this.today);
  protected readonly billType = signal<IntlBillType>('CASH');
  protected readonly branchId = signal('');
  protected readonly courierId = signal('');
  protected readonly awbNo = signal('');
  protected readonly product = signal<IntlProduct>('NON_DOCUMENT');
  protected readonly forwardNo = signal('');
  protected readonly description = signal('');
  protected readonly declaredValue = signal('');

  protected readonly customer = signal<Customer | null>(null);
  protected readonly custQuery = signal('');
  protected readonly custResults = signal<Customer[]>([]);
  private readonly custSearch$ = new Subject<string>();
  protected readonly cnName = signal('');
  protected readonly cnContact = signal('');
  protected readonly cnAddress = signal('');
  protected readonly cnPincode = signal('');
  protected readonly cnCity = signal('');
  protected readonly cnState = signal('');
  protected readonly kycType = signal<IntlKycType | ''>('');
  protected readonly kycNumber = signal('');

  protected readonly ceName = signal('');
  protected readonly ceCompany = signal('');
  protected readonly country = signal('');
  protected readonly ceAddress = signal('');
  protected readonly ceCity = signal('');
  protected readonly ceZip = signal('');
  protected readonly ceContact = signal('');
  protected readonly ceEmail = signal('');

  protected readonly rows = signal<BoxRow[]>([emptyRow()]);
  protected readonly charges = signal<Record<ChargeKey, string>>(
    { freight: '', destination: '', ess: '', transport: '', clearance: '', other: '', cgst: '', sgst: '', igst: '' });
  protected readonly payBy = signal<IntlPayBy>('CASH');
  protected readonly refNo = signal('');

  /** Fields the user has left (their errors show from then on); after a Book press every error shows. */
  protected readonly touched = signal<ReadonlySet<string>>(new Set());
  protected readonly submitted = signal(false);
  /** Every problem of the form, by field key, in form order: empty when the booking can be sent. */
  protected readonly errors = computed(() => this.validate());
  protected readonly invalidCount = computed(() => Object.keys(this.errors()).length);

  protected readonly courier = computed(() => this.couriers().find((c) => c.id === this.courierId()) ?? null);
  protected readonly fuelPercent = computed(() => Number(this.courier()?.fuelSurchargePercent ?? 0));
  protected readonly countryInfo = computed(() => INTL_COUNTRIES.find((c) => c.code === this.country()) ?? null);
  protected readonly weights = computed(() => this.rows().map((r) => lineWeights({
    boxes: num(r.boxes) ?? 0, weightPerBox: gramsToKg(r.weightGrams) ?? 0, lengthCm: num(r.lengthCm), widthCm: num(r.widthCm),
    heightCm: num(r.heightCm), chargeableWeight: gramsToKg(r.chargeableGrams)
  })));
  protected readonly totalBoxes = computed(() => this.rows().reduce((s, r) => s + (Math.trunc(num(r.boxes) ?? 0) || 0), 0));
  protected readonly totalActual = computed(() => round3(this.weights().reduce((s, w) => s + w.actual, 0)));
  protected readonly totalChargeable = computed(() => chargeableKg(this.product() === 'DOCUMENT', this.weights().reduce((s, w) => s + w.chargeable, 0)));
  protected readonly totals = computed(() => {
    const c = this.charges();
    return chargeTotals({
      freight: num(c.freight), destination: num(c.destination), ess: num(c.ess), transport: num(c.transport),
      clearance: num(c.clearance), other: num(c.other), cgst: num(c.cgst), sgst: num(c.sgst), igst: num(c.igst)
    }, this.fuelPercent());
  });

  constructor() {
    inject(BreadcrumbService).set([{ label: 'OCCPL Operation' }, { label: this.editId ? 'Edit International Booking' : 'International Booking' }]);
    if (this.editId) this.open(this.editId);
    else this.service.couriers(true).subscribe({
      next: (c) => { this.couriers.set(c); this.loaded.set(true); if (c.length === 1) this.courierId.set(c[0].id); },
      error: () => { this.loaded.set(true); this.notify.error('Could not load the international couriers.'); }
    });
    if (this.companyWide) {
      this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    }
    this.custSearch$.pipe(
      debounceTime(250), distinctUntilChanged(),
      switchMap((q) => q.trim().length < 2 ? of(null)
        : this.customers.list({ page: 0, size: 6, status: 'ACTIVE', search: q.trim() }).pipe(catchError(() => of(null)))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((p) => this.custResults.set(p?.content ?? []));
  }

  /** Loads the booking to correct, with the couriers (the booked one also when it is inactive by now) and its customer. */
  private open(id: string): void {
    forkJoin([this.service.get(id), this.service.couriers(true)]).pipe(
      switchMap(([s, couriers]) => (s.customerId ? this.customers.get(s.customerId).pipe(catchError(() => of(null))) : of(null))
        .pipe(map((customer) => ({ s, couriers, customer })))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: ({ s, couriers, customer }) => {
        const booked: IntlCourier = { id: s.courierId, name: s.courierName, forwarder: s.forwarder, fuelSurchargePercent: Number(s.fuelPercent), active: true };
        this.couriers.set([booked, ...couriers.filter((c) => c.id !== s.courierId)].sort((a, b) => a.name.localeCompare(b.name)));
        this.loaded.set(true);
        // The customer's own page may be closed to this role: keep the link, named by the consigner.
        this.customer.set(s.customerId ? (customer as Customer | null) ?? { id: s.customerId, displayName: s.consignerName, customerCode: 'customer' } as Customer : null);
        this.fill(s);
        this.original.set(s);
      },
      error: (err: HttpErrorResponse) => this.loadError.set(err.error?.message ?? 'Could not open the booking.')
    });
  }

  private fill(s: IntlShipment): void {
    const text = (v: unknown) => v === null || v === undefined ? '' : String(v);
    const amount = (v: unknown) => Number(v) ? String(Number(v)) : '';
    this.direction.set(s.direction);
    this.bookingDate.set(s.bookingDate);
    this.billType.set(s.billType);
    this.branchId.set(s.branchId);
    this.courierId.set(s.courierId);
    this.awbNo.set(s.awbNo);
    this.product.set(s.product);
    this.forwardNo.set(text(s.forwardNo));
    this.description.set(text(s.description));
    // A document booked without a value holds its grand total: left blank, so it follows the new total.
    this.declaredValue.set(s.product === 'DOCUMENT' && Number(s.declaredValue) === Number(s.grandTotal) ? '' : amount(s.declaredValue));
    this.cnName.set(s.consignerName);
    this.cnContact.set(text(s.consignerContact));
    this.cnAddress.set(text(s.consignerAddress));
    this.cnPincode.set(text(s.consignerPincode));
    this.cnCity.set(text(s.consignerCity));
    this.cnState.set(text(s.consignerState));
    this.kycType.set(s.kycType ?? '');
    this.kycNumber.set(text(s.kycNumber));
    this.ceName.set(s.consigneeName);
    this.ceCompany.set(text(s.consigneeCompany));
    this.country.set(s.countryCode);
    this.ceAddress.set(text(s.consigneeAddress));
    this.ceCity.set(text(s.consigneeCity));
    this.ceZip.set(text(s.consigneeZipcode));
    this.ceContact.set(text(s.consigneeContact));
    this.ceEmail.set(text(s.consigneeEmail));
    const rows = (s.packages ?? []).map((p): BoxRow => ({ boxes: String(p.boxes), weightGrams: kgToGrams(p.weightPerBox),
      lengthCm: amount(p.lengthCm), widthCm: amount(p.widthCm), heightCm: amount(p.heightCm), chargeableGrams: '' }));
    // Only the total of the chargeable weights is stored, not the row a higher one was typed on: the last row takes the rest.
    const extra = round3(Number(s.chargeableWeight) - (s.packages ?? []).reduce((t, p) => t + Number(p.chargeableWeight), 0));
    if (rows.length && extra > 0) rows[rows.length - 1].chargeableGrams = kgToGrams(Number(s.packages![rows.length - 1].chargeableWeight) + extra);
    this.rows.set(rows.length ? rows : [emptyRow()]);
    this.charges.set({ freight: amount(s.freight), destination: amount(s.destination), ess: amount(s.ess), transport: amount(s.transport),
      clearance: amount(s.clearance), other: amount(s.other), cgst: amount(s.cgst), sgst: amount(s.sgst), igst: amount(s.igst) });
    this.payBy.set(s.payBy);
    this.refNo.set(text(s.refNo));
  }

  protected v(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected inr(n: number): string {
    return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  protected setBill(b: IntlBillType): void {
    this.billType.set(b);
    this.payBy.set(b === 'CREDIT' ? 'CREDIT' : 'CASH');
  }

  protected searchCustomer(q: string): void {
    this.custQuery.set(q);
    this.custSearch$.next(q);
  }

  protected pickCustomer(c: Customer): void {
    this.customer.set(c);
    this.custResults.set([]);
    this.custQuery.set('');
    if (!this.cnName().trim()) this.cnName.set(c.displayName);
    if (!this.cnContact().trim() && c.mobile) this.cnContact.set(c.mobile);
  }

  protected clearCustomer(): void {
    this.customer.set(null);
  }

  protected onPincode(pin: string): void {
    this.cnPincode.set(pin);
    if (!/^\d{6}$/.test(pin)) return;
    this.masters.pincodeGeo(pin).pipe(catchError(() => of(null))).subscribe((g) => {
      if (!g?.matched || this.cnPincode() !== pin) return;
      if (g.cityName || g.districtName) this.cnCity.set(g.cityName || g.districtName || '');
      if (g.stateName) this.cnState.set(g.stateName);
    });
  }

  protected addRow(): void {
    this.rows.update((r) => [...r, emptyRow()]);
  }

  protected removeRow(i: number): void {
    this.rows.update((r) => r.length > 1 ? r.filter((_, j) => j !== i) : r);
  }

  /** Whole grams only, as in Quick Booking. */
  protected setGrams(i: number, key: 'weightGrams' | 'chargeableGrams', e: Event): void {
    const el = e.target as HTMLInputElement;
    el.value = el.value.replace(/\D/g, '').slice(0, 9);
    this.setRow(i, key, el.value);
  }

  protected kg(grams: string): number | null { return gramsToKg(grams); }
  protected grams(kg: number): string { return kgToGrams(kg); }

  protected setRow(i: number, key: keyof BoxRow, value: string): void {
    this.rows.update((r) => r.map((row, j) => j === i ? { ...row, [key]: value } : row));
  }

  protected setCharge(key: ChargeKey, value: string): void {
    this.charges.update((c) => ({ ...c, [key]: value }));
  }

  /** The field's error, once the field was left or Book was pressed; null otherwise. */
  protected err(key: string): string | null {
    const m = this.errors()[key];
    return m && (this.submitted() || this.touched().has(key)) ? m : null;
  }

  protected touch(key: string): void {
    if (!this.touched().has(key)) this.touched.update((t) => new Set(t).add(key));
  }

  /** The first thing missing or wrong, in form order; null when the booking can be sent. */
  protected problem(): string | null {
    return Object.values(this.errors())[0] ?? null;
  }

  /**
   * IS027: every rule of the booking, as the server's Bean Validation checks it. Required: courier, airway number,
   * content description, declared value (non-document), consigner name / 10-digit Indian mobile / address / 6-digit
   * pincode / city, consignee name / country / address / city / zip (where the country uses one) / phone (7 to 15 digits),
   * box rows (boxes >= 1, weight > 0, all three sizes > 0 or none) and a charge; email and KYC number checked when given.
   */
  private validate(): Record<string, string> {
    const e: Record<string, string> = {};
    const blank = (s: string) => !s.trim();
    if (this.companyWide && !this.branchId()) e['branch'] = 'Choose the branch.';
    if (!this.courierId()) e['courier'] = 'Choose the courier.';
    const awb = this.awbNo().trim().replace(/\s+/g, '');
    if (!awb) e['awb'] = 'Enter the airway number.';
    else if (!/^[A-Z0-9-]{4,30}$/.test(awb)) e['awb'] = 'Enter the airway number (letters, digits and -, 4 to 30).';
    if (this.billType() === 'CREDIT' && !this.customer()) e['customer'] = 'A credit booking needs the customer.';
    if (blank(this.description())) e['description'] = 'Enter the content description.';
    const declared = num(this.declaredValue());
    if (declared !== null && !(declared >= 0)) e['declaredValue'] = 'The declared value cannot be negative.';
    else if (this.product() === 'NON_DOCUMENT' && !(declared !== null && declared > 0)) e['declaredValue'] = 'Enter the declared value of the contents.';

    if (blank(this.cnName())) e['cnName'] = 'Enter the consigner name.';
    if (blank(this.cnContact())) e['cnContact'] = 'Enter the consigner mobile number.';
    else if (!indianMobile(this.cnContact())) e['cnContact'] = 'Enter a 10-digit Indian mobile number.';
    if (blank(this.cnAddress())) e['cnAddress'] = 'Enter the consigner address.';
    if (blank(this.cnPincode())) e['cnPincode'] = 'Enter the consigner pincode.';
    else if (!isPincode(this.cnPincode())) e['cnPincode'] = 'The pincode has 6 digits.';
    if (blank(this.cnCity())) e['cnCity'] = 'Enter the consigner city.';
    if (this.kycType()) {
      const k = blank(this.kycNumber()) ? `Enter the ${this.kycType()} number.` : kycProblem(this.kycType(), this.kycNumber());
      if (k) e['kycNumber'] = k;
    }

    if (blank(this.ceName())) e['ceName'] = 'Enter the consignee name.';
    const country = this.countryInfo();
    if (!country) e['country'] = 'Choose the destination country.';
    if (blank(this.ceAddress())) e['ceAddress'] = 'Enter the consignee address.';
    if (blank(this.ceCity())) e['ceCity'] = 'Enter the consignee city.';
    if (blank(this.ceZip())) { if (country?.postcode !== false) e['ceZip'] = 'Enter the zip / postal code.'; }
    else if (!isZip(this.ceZip())) e['ceZip'] = 'Letters, digits, space or dash (2 to 12).';
    const phone = this.consigneePhone();
    if (!phone) e['ceContact'] = 'Enter the consignee phone number.';
    else if (!isIntlPhone(phone)) e['ceContact'] = 'Enter a phone number with 7 to 15 digits (with the country code).';
    else if (phone.length > 20) e['ceContact'] = 'The phone number is too long.';
    if (!blank(this.ceEmail()) && !isEmail(this.ceEmail())) e['ceEmail'] = 'Enter a valid email.';

    for (const [i, r] of this.rows().entries()) {
      const boxes = num(r.boxes), wt = num(r.weightGrams);
      const dims = [r.lengthCm, r.widthCm, r.heightCm].map(num);
      const given = dims.filter((d) => d !== null && d !== 0).length;
      let m: string | null = null;
      if (boxes === null || !Number.isInteger(boxes) || boxes < 1) m = `Row ${i + 1}: enter the number of boxes (1 or more).`;
      else if (wt === null || !(wt > 0)) m = `Row ${i + 1}: enter the weight per box in grams (more than 0).`;
      else if (dims.some((d) => d !== null && !(d >= 0))) m = `Row ${i + 1}: the length, width and height must be more than 0 cm.`;
      else if (given !== 0 && given !== 3) m = `Row ${i + 1}: enter all of length, width and height, or none.`;
      if (m) e['row' + i] = m;
    }
    const c = this.charges();
    for (const k of [...CHARGE_KEYS, ...GST_KEYS]) {
      const n = num(c[k]);
      if (n !== null && !(n >= 0)) e['charge-' + k] = `The ${CHARGE_LABELS[k].toLowerCase()} cannot be negative.`;
    }
    if (!(this.totals().total > 0)) e['charges'] = 'Enter the freight or another charge.';
    return e;
  }

  /** The consignee phone as it is sent: with the country's dialling code unless typed with a +. */
  private consigneePhone(): string | null {
    const contact = this.ceContact().trim();
    if (!contact) return null;
    return contact.startsWith('+') ? contact : `${this.countryInfo()?.dial ?? '+'} ${contact}`;
  }

  /** Scrolls to and focuses the first field with an error. */
  private focusFirstInvalid(): void {
    const key = Object.keys(this.errors())[0];
    if (!key) return;
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>(`[data-field="${key}"]`);
      if (!el) return;
      el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      el.focus({ preventScroll: true });
    });
  }

  protected request(): IntlBookRequest {
    const c = this.charges();
    const country = this.countryInfo()!;
    return {
      branchId: this.companyWide ? this.branchId() || null : null, bookingDate: this.bookingDate() || null,
      direction: this.direction(), billType: this.billType(), product: this.product(), courierId: this.courierId(),
      awbNo: this.awbNo().trim().replace(/\s+/g, ''), forwardNo: this.forwardNo().trim() || null,
      description: this.description().trim() || null, declaredValue: num(this.declaredValue()), customerId: this.customer()?.id ?? null,
      consignerName: this.cnName().trim(), consignerContact: this.cnContact().trim(), consignerAddress: this.cnAddress().trim(),
      consignerPincode: this.cnPincode().trim() || null, consignerState: this.cnState().trim() || null, consignerCity: this.cnCity().trim() || null,
      kycType: this.kycType() || null, kycNumber: this.kycType() ? this.kycNumber().trim() || null : null,
      consigneeName: this.ceName().trim(), consigneeCompany: this.ceCompany().trim() || null, consigneeAddress: this.ceAddress().trim(),
      consigneeCity: this.ceCity().trim() || null, consigneeZipcode: this.ceZip().trim() || null,
      countryCode: country.code, countryName: country.name,
      consigneeContact: this.consigneePhone(),
      consigneeEmail: this.ceEmail().trim() || null,
      packages: this.rows().map((r) => ({
        boxes: Number(r.boxes), weightPerBox: gramsToKg(r.weightGrams)!, lengthCm: num(r.lengthCm) || null, widthCm: num(r.widthCm) || null,
        heightCm: num(r.heightCm) || null, chargeableWeight: gramsToKg(r.chargeableGrams) || null
      })),
      charges: {
        freight: num(c.freight), destination: num(c.destination), ess: num(c.ess), transport: num(c.transport),
        clearance: num(c.clearance), other: num(c.other), cgst: num(c.cgst), sgst: num(c.sgst), igst: num(c.igst)
      },
      payBy: this.billType() === 'CREDIT' ? 'CREDIT' : this.payBy(), refNo: this.refNo().trim() || null
    };
  }

  protected submit(print: boolean): void {
    this.submitted.set(true);
    const p = this.problem();
    if (p) {
      this.notify.error(this.invalidCount() > 1 ? `${p} (${this.invalidCount()} fields need attention.)` : p);
      this.focusFirstInvalid();
      return;
    }
    this.busy.set(true);
    const original = this.original();
    (original ? this.service.update(original.id, original.version ?? null, this.request()) : this.service.book(this.request())).subscribe({
      next: (s: IntlShipment) => {
        this.busy.set(false);
        this.notify.success(`${original ? 'Saved' : 'Booked'} ${s.awbNo} · grand total ${this.inr(Number(s.grandTotal))}.`);
        if (print) printIntlReceipt(s, this.auth.companyName());
        this.router.navigate(['/shipments/international']);
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        // A 400 from the server's Bean Validation lists the fields; show the first one's message.
        this.notify.error(err.error?.errors?.[0]?.message ?? err.error?.message ?? (original ? 'Could not save the booking.' : 'Could not book the shipment.'));
      }
    });
  }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
