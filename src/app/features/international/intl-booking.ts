import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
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

/** One editable box row: every field as typed. */
export interface BoxRow { boxes: string; weightPerBox: string; lengthCm: string; widthCm: string; heightCm: string; chargeableWeight: string; }

const emptyRow = (): BoxRow => ({ boxes: '1', weightPerBox: '', lengthCm: '', widthCm: '', heightCm: '', chargeableWeight: '' });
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

/** Today's date in India, yyyy-MM-dd. */
function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * International Booking (owner, 2026-12-10), laid out as the old software's international form: shipment, consigner
 * (India), consignee (abroad), box rows and the charges panel. The courier's airway number is the shipment number.
 * Charges and GST are typed; the fuel % comes from the courier master; the server adds everything up again.
 * A cash bill paid in cash adds to the booking user's petty cash.
 */
@Component({
  selector: 'app-intl-booking',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink, UiButton],
  template: `
    <div class="ib">
      <header class="ib__head">
        <div><h1 class="text-h1">International Booking</h1>
          <p class="text-caption">Export / import through a courier. The courier's airway number is the shipment number.</p></div>
        <a class="pill" routerLink="/shipments/international"><mat-icon>list</mat-icon> International Shipments</a>
      </header>

      @if (!couriers().length && loaded()) {
        <p class="warn" data-no-couriers><mat-icon>info</mat-icon> No international couriers yet.
          @if (isAdmin) { <a routerLink="/masters/international-couriers">Add them in Masters → International Couriers.</a> }
          @else { Ask a company admin to add them. }</p>
      }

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
                  <select class="in" id="ib-branch" [value]="branchId()" (change)="branchId.set(v($event))">
                    <option value="">Choose…</option>
                    @for (b of branchOptions(); track b.value) { <option [value]="b.value">{{ b.label }}</option> }
                  </select></label>
              }
              <label class="f"><span class="f__l">Courier <b class="req">*</b></span>
                <select class="in" id="ib-courier" [value]="courierId()" (change)="courierId.set(v($event))">
                  <option value="">Choose…</option>
                  @for (c of couriers(); track c.id) { <option [value]="c.id">{{ c.name }}</option> }
                </select></label>
              <label class="f"><span class="f__l">Airway No (AWB) <b class="req">*</b></span>
                <input class="in mono" id="ib-awb" maxlength="40" [value]="awbNo()" (input)="awbNo.set(v($event).toUpperCase())" placeholder="Courier's airway number" /></label>
              <label class="f"><span class="f__l">Product</span>
                <select class="in" [value]="product()" (change)="product.set($any(v($event)))">
                  <option value="NON_DOCUMENT">Non-document</option><option value="DOCUMENT">Document</option>
                </select></label>
              <label class="f"><span class="f__l">Forwarder</span>
                <input class="in" readonly [value]="courier()?.forwarder || '—'" aria-readonly="true" /></label>
              <label class="f"><span class="f__l">Forward No</span>
                <input class="in" maxlength="60" [value]="forwardNo()" (input)="forwardNo.set(v($event))" /></label>
              <label class="f span3"><span class="f__l">Description</span>
                <input class="in" maxlength="500" [value]="description()" (input)="description.set(v($event))" placeholder="What is inside" /></label>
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
                    <input class="in" id="ib-cust" [value]="custQuery()" (input)="searchCustomer(v($event))" placeholder="Search customer by name / mobile / code" autocomplete="off" />
                    @if (custResults().length) {
                      <ul class="drop">@for (c of custResults(); track c.id) {
                        <li><button type="button" (click)="pickCustomer(c)">{{ c.displayName }} <small>{{ c.mobile }} · {{ c.customerCode }}</small></button></li>
                      }</ul>
                    }
                  }
                </div>
                <label class="f"><span class="f__l">Name <b class="req">*</b></span><input class="in" maxlength="150" [value]="cnName()" (input)="cnName.set(v($event))" /></label>
                <label class="f"><span class="f__l">Contact <b class="req">*</b></span><input class="in" maxlength="20" inputmode="tel" [value]="cnContact()" (input)="cnContact.set(v($event))" /></label>
                <label class="f span2"><span class="f__l">Address <b class="req">*</b></span><input class="in" maxlength="500" [value]="cnAddress()" (input)="cnAddress.set(v($event))" /></label>
                <label class="f"><span class="f__l">Pincode</span><input class="in" maxlength="6" inputmode="numeric" [value]="cnPincode()" (input)="onPincode(v($event))" /></label>
                <label class="f"><span class="f__l">City</span><input class="in" maxlength="100" [value]="cnCity()" (input)="cnCity.set(v($event))" /></label>
                <label class="f"><span class="f__l">State</span><input class="in" maxlength="100" [value]="cnState()" (input)="cnState.set(v($event))" /></label>
                <div class="f span2"><span class="f__l">KYC</span>
                  <div class="kyc">
                    <select class="in" [value]="kycType()" (change)="kycType.set($any(v($event)))" aria-label="KYC type">
                      <option value="">None</option>
                      @for (k of kycTypes; track k.value) { <option [value]="k.value">{{ k.label }}</option> }
                    </select>
                    <input class="in" maxlength="40" [value]="kycNumber()" (input)="kycNumber.set(v($event))" aria-label="KYC number" placeholder="Number" [disabled]="!kycType()" />
                  </div></div>
              </div>
            </section>

            <section class="card" aria-label="Consignee">
              <h2 class="sec"><mat-icon>public</mat-icon> Consignee (abroad)</h2>
              <div class="g g2">
                <label class="f"><span class="f__l">Name <b class="req">*</b></span><input class="in" maxlength="150" [value]="ceName()" (input)="ceName.set(v($event))" /></label>
                <label class="f"><span class="f__l">Company</span><input class="in" maxlength="150" [value]="ceCompany()" (input)="ceCompany.set(v($event))" /></label>
                <label class="f span2"><span class="f__l">Country <b class="req">*</b></span>
                  <select class="in" id="ib-country" [value]="country()" (change)="country.set(v($event))">
                    <option value="">Choose…</option>
                    @for (c of countries; track c.code) { <option [value]="c.code">{{ c.name }}</option> }
                  </select></label>
                <label class="f span2"><span class="f__l">Address <b class="req">*</b></span><input class="in" maxlength="500" [value]="ceAddress()" (input)="ceAddress.set(v($event))" /></label>
                <label class="f"><span class="f__l">City</span><input class="in" maxlength="100" [value]="ceCity()" (input)="ceCity.set(v($event))" /></label>
                <label class="f"><span class="f__l">Zip code</span><input class="in" maxlength="20" [value]="ceZip()" (input)="ceZip.set(v($event))" /></label>
                <label class="f"><span class="f__l">Contact</span>
                  <div class="dial"><span>{{ countryInfo()?.dial || '+' }}</span>
                    <input class="in" maxlength="20" inputmode="tel" [value]="ceContact()" (input)="ceContact.set(v($event))" /></div></label>
                <label class="f"><span class="f__l">Email</span><input class="in" type="email" maxlength="150" [value]="ceEmail()" (input)="ceEmail.set(v($event))" /></label>
              </div>
            </section>
          </div>

          <section class="card" aria-label="Boxes">
            <div class="sec__row"><h2 class="sec"><mat-icon>inventory_2</mat-icon> Boxes</h2>
              <button type="button" class="pill" (click)="addRow()" data-add-row><mat-icon>add</mat-icon> Add row</button></div>
            <div class="scroll"><table class="t">
              <thead><tr><th>#</th><th>Boxes</th><th>Weight / box (kg)</th><th class="n">Actual (kg)</th><th>L × W × H (cm)</th><th>Chargeable (kg)</th><th></th></tr></thead>
              <tbody>
                @for (r of rows(); track $index; let i = $index) {
                  <tr [attr.data-row]="i">
                    <td>{{ i + 1 }}</td>
                    <td><input class="in sm" type="number" min="1" step="1" [value]="r.boxes" (input)="setRow(i, 'boxes', v($event))" aria-label="Boxes" /></td>
                    <td><input class="in sm" type="number" min="0" step="0.001" [value]="r.weightPerBox" (input)="setRow(i, 'weightPerBox', v($event))" aria-label="Weight per box" /></td>
                    <td class="n">{{ weights()[i].actual }}</td>
                    <td class="lwh">
                      <input class="in xs" type="number" min="0" [value]="r.lengthCm" (input)="setRow(i, 'lengthCm', v($event))" aria-label="Length" placeholder="L" />
                      <input class="in xs" type="number" min="0" [value]="r.widthCm" (input)="setRow(i, 'widthCm', v($event))" aria-label="Width" placeholder="W" />
                      <input class="in xs" type="number" min="0" [value]="r.heightCm" (input)="setRow(i, 'heightCm', v($event))" aria-label="Height" placeholder="H" /></td>
                    <td><input class="in sm" type="number" min="0" step="0.001" [value]="r.chargeableWeight" (input)="setRow(i, 'chargeableWeight', v($event))"
                               [placeholder]="weights()[i].chargeable" aria-label="Chargeable weight" /></td>
                    <td><button type="button" class="ico" (click)="removeRow(i)" [disabled]="rows().length === 1" aria-label="Remove row"><mat-icon>delete</mat-icon></button></td>
                  </tr>
                }
              </tbody>
              <tfoot><tr><td></td><td><b data-total-boxes>{{ totalBoxes() }}</b></td><td></td><td class="n"><b>{{ totalActual() }}</b></td><td></td>
                <td><b data-total-chargeable>{{ totalChargeable() }}</b></td><td></td></tr></tfoot>
            </table></div>
            <p class="hint">Chargeable = the larger of actual and volumetric (L × W × H ÷ 5000 per box), or a higher weight you type.</p>
          </section>
        </div>

        <aside class="card charges" aria-label="Charges">
          <h2 class="sec"><mat-icon>receipt_long</mat-icon> Charges</h2>
          @for (k of chargeKeys; track k) {
            <label class="cr"><span>{{ labels[k] }}</span>
              <input class="in num" type="number" min="0" step="0.01" inputmode="decimal" [value]="charges()[k]" (input)="setCharge(k, v($event))" [attr.data-charge]="k" /></label>
          }
          <div class="tot"><span>Total</span><b data-total>{{ inr(totals().total) }}</b></div>
          <div class="tot"><span>Fuel {{ fuelPercent() }}% <small>(courier master)</small></span><b data-fuel>{{ inr(totals().fuel) }}</b></div>
          <div class="tot"><span>Sub total</span><b data-sub>{{ inr(totals().subTotal) }}</b></div>
          @for (k of gstKeys; track k) {
            <label class="cr"><span>{{ labels[k] }}</span>
              <input class="in num" type="number" min="0" step="0.01" inputmode="decimal" [value]="charges()[k]" (input)="setCharge(k, v($event))" [attr.data-charge]="k" /></label>
          }
          <div class="grand"><span>Grand total</span><b data-grand>{{ inr(totals().grandTotal) }}</b></div>
          <label class="cr"><span>Pay by</span>
            @if (billType() === 'CREDIT') { <input class="in" readonly value="Credit" /> }
            @else {
              <select class="in" [value]="payBy()" (change)="payBy.set($any(v($event)))" id="ib-payby">
                @for (p of payOptions; track p.value) { <option [value]="p.value">{{ p.label }}</option> }
              </select>
            }</label>
          @if (payBy() !== 'CASH' && billType() === 'CASH') {
            <label class="cr"><span>Ref no</span><input class="in" maxlength="60" [value]="refNo()" (input)="refNo.set(v($event))" placeholder="UTR / txn id" /></label>
          }
          @if (billType() === 'CASH' && payBy() === 'CASH') { <p class="hint" data-petty>Cash received adds to your petty cash.</p> }
          <div class="acts">
            <app-button icon="print" variant="stroked" [loading]="busy()" (pressed)="submit(true)" data-book-print>Book &amp; print</app-button>
            <app-button icon="check" [loading]="busy()" (pressed)="submit(false)" data-book>Book</app-button>
          </div>
        </aside>
      </div>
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
    .in.sm { width:100px; } .in.xs { width:64px; } .lwh { display:flex; gap:4px; }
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
    .t tfoot td { border-bottom:0; }
    .hint { margin:6px 0 0; font:400 13px var(--font-sans); color:var(--content-muted); }
    .warn { display:flex; align-items:center; gap:8px; margin:0; padding:10px 14px; border-radius:var(--r-field); background:var(--warning-bg, #fff6e0); color:var(--content-fg); }
    .cr { display:grid; grid-template-columns:1fr 140px; align-items:center; gap:8px; font:500 14px var(--font-sans); color:var(--content-muted); }
    .num { text-align:right; }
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

  protected readonly courier = computed(() => this.couriers().find((c) => c.id === this.courierId()) ?? null);
  protected readonly fuelPercent = computed(() => Number(this.courier()?.fuelSurchargePercent ?? 0));
  protected readonly countryInfo = computed(() => INTL_COUNTRIES.find((c) => c.code === this.country()) ?? null);
  protected readonly weights = computed(() => this.rows().map((r) => lineWeights({
    boxes: num(r.boxes) ?? 0, weightPerBox: num(r.weightPerBox) ?? 0, lengthCm: num(r.lengthCm), widthCm: num(r.widthCm),
    heightCm: num(r.heightCm), chargeableWeight: num(r.chargeableWeight)
  })));
  protected readonly totalBoxes = computed(() => this.rows().reduce((s, r) => s + (Math.trunc(num(r.boxes) ?? 0) || 0), 0));
  protected readonly totalActual = computed(() => round3(this.weights().reduce((s, w) => s + w.actual, 0)));
  protected readonly totalChargeable = computed(() => round3(this.weights().reduce((s, w) => s + w.chargeable, 0)));
  protected readonly totals = computed(() => {
    const c = this.charges();
    return chargeTotals({
      freight: num(c.freight), destination: num(c.destination), ess: num(c.ess), transport: num(c.transport),
      clearance: num(c.clearance), other: num(c.other), cgst: num(c.cgst), sgst: num(c.sgst), igst: num(c.igst)
    }, this.fuelPercent());
  });

  constructor() {
    inject(BreadcrumbService).set([{ label: 'OCCPL Operation' }, { label: 'International Booking' }]);
    this.service.couriers(true).subscribe({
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

  protected setRow(i: number, key: keyof BoxRow, value: string): void {
    this.rows.update((r) => r.map((row, j) => j === i ? { ...row, [key]: value } : row));
  }

  protected setCharge(key: ChargeKey, value: string): void {
    this.charges.update((c) => ({ ...c, [key]: value }));
  }

  /** The first thing missing or wrong, in form order; null when the booking can be sent. */
  protected problem(): string | null {
    if (this.companyWide && !this.branchId()) return 'Choose the branch.';
    if (!this.courierId()) return 'Choose the courier.';
    if (!/^[A-Z0-9-]{4,40}$/.test(this.awbNo().trim().replace(/\s+/g, ''))) return 'Enter the airway number (letters, digits and -, 4 to 40).';
    if (this.billType() === 'CREDIT' && !this.customer()) return 'A credit booking needs the customer.';
    if (!this.cnName().trim() || !this.cnContact().trim() || !this.cnAddress().trim()) return 'Enter the consigner name, contact and address.';
    if (this.cnPincode().trim() && !/^\d{6}$/.test(this.cnPincode().trim())) return 'The consigner pincode has 6 digits.';
    if (this.kycType() && !this.kycNumber().trim()) return 'Enter the KYC number.';
    if (!this.ceName().trim() || !this.ceAddress().trim()) return 'Enter the consignee name and address.';
    if (!this.countryInfo()) return 'Choose the destination country.';
    for (const [i, r] of this.rows().entries()) {
      const boxes = num(r.boxes), wt = num(r.weightPerBox);
      if (boxes === null || !Number.isInteger(boxes) || boxes < 1) return `Row ${i + 1}: enter the number of boxes.`;
      if (wt === null || !(wt > 0)) return `Row ${i + 1}: enter the weight per box.`;
      const dims = [r.lengthCm, r.widthCm, r.heightCm].filter((d) => (num(d) ?? 0) > 0).length;
      if (dims !== 0 && dims !== 3) return `Row ${i + 1}: enter all of length, width and height, or none.`;
    }
    const c = this.charges();
    for (const k of [...CHARGE_KEYS, ...GST_KEYS]) {
      const n = num(c[k]);
      if (n !== null && !(n >= 0)) return `The ${CHARGE_LABELS[k].toLowerCase()} is not valid.`;
    }
    if (!(this.totals().total > 0)) return 'Enter the freight or another charge.';
    return null;
  }

  protected request(): IntlBookRequest {
    const c = this.charges();
    const country = this.countryInfo()!;
    const contact = this.ceContact().trim();
    return {
      branchId: this.companyWide ? this.branchId() || null : null, bookingDate: this.bookingDate() || null,
      direction: this.direction(), billType: this.billType(), product: this.product(), courierId: this.courierId(),
      awbNo: this.awbNo().trim().replace(/\s+/g, ''), forwardNo: this.forwardNo().trim() || null,
      description: this.description().trim() || null, customerId: this.customer()?.id ?? null,
      consignerName: this.cnName().trim(), consignerContact: this.cnContact().trim(), consignerAddress: this.cnAddress().trim(),
      consignerPincode: this.cnPincode().trim() || null, consignerState: this.cnState().trim() || null, consignerCity: this.cnCity().trim() || null,
      kycType: this.kycType() || null, kycNumber: this.kycType() ? this.kycNumber().trim() || null : null,
      consigneeName: this.ceName().trim(), consigneeCompany: this.ceCompany().trim() || null, consigneeAddress: this.ceAddress().trim(),
      consigneeCity: this.ceCity().trim() || null, consigneeZipcode: this.ceZip().trim() || null,
      countryCode: country.code, countryName: country.name,
      consigneeContact: contact ? (contact.startsWith('+') ? contact : `${country.dial} ${contact}`) : null,
      consigneeEmail: this.ceEmail().trim() || null,
      packages: this.rows().map((r) => ({
        boxes: Number(r.boxes), weightPerBox: Number(r.weightPerBox), lengthCm: num(r.lengthCm) || null, widthCm: num(r.widthCm) || null,
        heightCm: num(r.heightCm) || null, chargeableWeight: num(r.chargeableWeight) || null
      })),
      charges: {
        freight: num(c.freight), destination: num(c.destination), ess: num(c.ess), transport: num(c.transport),
        clearance: num(c.clearance), other: num(c.other), cgst: num(c.cgst), sgst: num(c.sgst), igst: num(c.igst)
      },
      payBy: this.billType() === 'CREDIT' ? 'CREDIT' : this.payBy(), refNo: this.refNo().trim() || null
    };
  }

  protected submit(print: boolean): void {
    const p = this.problem();
    if (p) { this.notify.error(p); return; }
    this.busy.set(true);
    this.service.book(this.request()).subscribe({
      next: (s: IntlShipment) => {
        this.busy.set(false);
        this.notify.success(`Booked ${s.awbNo} · grand total ${this.inr(Number(s.grandTotal))}.`);
        if (print) printIntlReceipt(s, this.auth.companyName());
        this.router.navigate(['/shipments/international']);
      },
      error: (err: HttpErrorResponse) => { this.busy.set(false); this.notify.error(err.error?.message ?? 'Could not book the shipment.'); }
    });
  }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
