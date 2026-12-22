import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { distinctUntilChanged, map } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { Customer } from '@core/models/customer.model';
import { BusinessCustomerService } from '../business-customer/business-customer.service';
import {
  ADDON_CALCS, ADDON_CODES, Addon, BASES, COMPONENTS, CardForm, CardView, FIXED_MODES, FixedCustomer, LANES, LEGS, LaneKind, Leg,
  LineForm, RateBasis, RateField, SimParcel, SimResult, blankCard, blankFixedCustomer, blankLine, blankParcel, copyOf, fieldsFor, laneText,
  monthlyTotal, nextSlab, statusLabel, toCardForm,
  toRequest
} from './rate-card.model';
import { RateCardService } from './rate-card.service';
import { today } from './rate-card-list';
import { BillingPartner, GST_TYPES, PartnerRole } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

const num = (v: string): number | null => (v.trim() === '' || isNaN(+v) ? null : +v);

const FIELD_LABEL: Record<Exclude<RateField, 'fallback' | 'slabs'>, string> = {
  rate: 'Rate ₹', boxRate: '₹ per box', minKg: 'Minimum kg', minCharge: 'Minimum ₹', excessRate: '₹ per kg above',
  baseAmount: 'Base ₹', baseKg: 'Base covers kg', extraKgStep: 'Extra step kg', pct: '%'
};

/** Rate label by basis ("₹ per kg", "₹ per box", …). */
function rateLabel(b: RateBasis): string {
  switch (b) {
    case 'PER_KG': return '₹ per kg';
    case 'BASE_PLUS_KG': return '₹ per extra step';
    case 'PER_BOX': return '₹ per box';
    case 'PER_LR': return '₹ per LR';
    case 'PER_TRIP': return '₹ per trip';
    default: return 'Rate ₹';
  }
}

/**
 * Vendor Billing → Rate cards → one card. A draft is edited here and sent for approval; an approved card is read-only
 * (start a new version to change it). The simulator prices sample parcels with the saved card, nothing is stored.
 */
@Component({
  selector: 'app-rate-card-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, MatIconModule, RouterLink, UiButton, UiCard],
  template: `
    <div class="re">
      <header class="page__head">
        <div><h1 class="text-h1">@if (view(); as v) { {{ v.card.partnerName }} · v{{ v.card.cardVersion }} } @else { New rate card }</h1>
          <p class="text-caption">@if (view(); as v) { {{ v.card.partnerRole === 'VENDOR' ? 'Vendor' : 'Co-loader' }} card ·
            <span class="st" [attr.data-s]="v.card.status">{{ status() }}</span>
            @if (v.card.source === 'PDP_COPY') { · copied from PDP rates } }
            @else { Pick the partner and role, then its lanes and rates. }</p></div>
        <a class="pill" routerLink="/vendor-billing/rate-cards">Back to rate cards</a>
      </header>

      @if (copiedFrom(); as c) {
        <p class="banner">Rates copied from {{ c }}. Pick the partner, check the dates and rates, then save the draft. The card copied from is not changed.</p>
      }
      @if (view(); as v) {
        @if (v.card.status === 'PENDING_APPROVAL') {
          <p class="banner">Waiting for approval, so it can't be changed. To change it, withdraw the request in <a routerLink="/approvals">Approvals</a>.</p>
        } @else if (v.card.status === 'APPROVED') {
          <p class="banner banner--ok">Approved@if (v.approvedAt) { on {{ v.approvedAt | date: 'd MMM y' }} }. An approved card is never edited:
            start a new version and it replaces this one from its start date once approved.
            @if (isAdmin()) { <button type="button" class="pill" [disabled]="busy()" (click)="newVersion()">Start new version</button> }</p>
        }
      }

      <fieldset class="fs" [disabled]="!editable()">
        <app-card title="Partner and validity">
          <div class="g">
            @if (!id) {
              <label class="f f--2"><span class="f__l">Partner <b class="req">*</b></span>
                <select class="in" aria-label="Partner" (change)="pickPartner($any($event.target).value)">
                  <option value="" [selected]="!f().partnerId">Choose…</option>
                  @for (p of partners(); track p.id) { <option [value]="p.id" [selected]="f().partnerId === p.id">{{ p.name }}</option> }
                </select></label>
              <label class="f"><span class="f__l">Role <b class="req">*</b></span>
                <select class="in" aria-label="Role" (change)="pickRole($any($event.target).value)">
                  @for (r of roleChoices(); track r) { <option [value]="r" [selected]="f().partnerRole === r">{{ r === 'VENDOR' ? 'Vendor' : 'Co-loader' }}</option> }
                </select></label>
            }
            <label class="f"><span class="f__l">Valid from <b class="req">*</b></span>
              <input class="in" type="date" [value]="f().validFrom" (change)="set('validFrom', $any($event.target).value)" /></label>
            <label class="f"><span class="f__l">Valid to</span>
              <input class="in" type="date" [value]="f().validTo ?? ''" (change)="set('validTo', $any($event.target).value || null)" /></label>
            <label class="f"><span class="f__l">Bills per</span>
              <select class="in" aria-label="Bills per" (change)="set('billingUnit', $any($event.target).value)">
                <option value="SHIPMENT_LR" [selected]="f().billingUnit === 'SHIPMENT_LR'">Shipment (our LR)</option>
                <option value="MANIFEST_LR" [selected]="f().billingUnit === 'MANIFEST_LR'">Manifest LR (co-loader's LR)</option>
              </select></label>
            <label class="f"><span class="f__l">GST</span>
              <select class="in" aria-label="GST" (change)="set('gstType', $any($event.target).value || null)">
                @if (!id) { <option value="" [selected]="!f().gstType">As on the partner</option> }
                @for (t of gstTypes; track t.value) { <option [value]="t.value" [selected]="f().gstType === t.value">{{ t.label }}</option> }
              </select></label>
            @if (f().gstType && f().gstType !== 'NONE') {
              <label class="f"><span class="f__l">GST rate %</span><input class="in" inputmode="decimal" [value]="f().gstRate ?? ''" (input)="setNum('gstRate', $event)" /></label>
            }
            <label class="f f--2"><span class="f__l">Notes</span><input class="in" maxlength="500" [value]="f().notes ?? ''" (input)="set('notes', $any($event.target).value)" /></label>
          </div>
        </app-card>

        <app-card title="Weight" subtitle="How the billed weight is worked out before the rates apply.">
          <div class="g">
            <label class="f"><span class="f__l">Weight</span>
              <select class="in" aria-label="Weight type" (change)="set('weightType', $any($event.target).value)">
                <option value="CHARGEABLE" [selected]="f().weightType === 'CHARGEABLE'">Chargeable (higher of actual and volumetric)</option>
                <option value="ACTUAL" [selected]="f().weightType === 'ACTUAL'">Actual only</option>
              </select></label>
            @if (f().weightType === 'CHARGEABLE') {
              <label class="f"><span class="f__l">Volumetric divisor</span><input class="in" inputmode="numeric" placeholder="4500" [value]="f().volumetricDivisor ?? ''" (input)="setNum('volumetricDivisor', $event)" /></label>
              <label class="f"><span class="f__l">or CFT factor (kg per cu ft)</span><input class="in" inputmode="decimal" placeholder="e.g. 6" [value]="f().cftFactor ?? ''" (input)="setNum('cftFactor', $event)" /></label>
            }
            <label class="f"><span class="f__l">Compare and round</span>
              <select class="in" aria-label="Compare level" (change)="set('compareLevel', $any($event.target).value)">
                <option value="PIECE" [selected]="f().compareLevel === 'PIECE'">Box by box, then add up</option>
                <option value="LR" [selected]="f().compareLevel === 'LR'">Whole LR</option>
              </select></label>
            <label class="f"><span class="f__l">Round up to kg</span><input class="in" inputmode="decimal" placeholder="1 or 0.5" [value]="f().roundingStep ?? ''" (input)="setNum('roundingStep', $event)" /></label>
          </div>
        </app-card>

        <app-card title="Rate lines" subtitle="One line per leg and lane. The most specific lane wins: pincode, city (from an origin), city, district, zone, then everywhere else.">
          @for (l of f().lines; track l.key; let i = $index) {
            <div class="line">
              <div class="line__head"><b>Line {{ i + 1 }}</b> <span class="sub">{{ lane(l) }}</span>
                <button type="button" class="ico" [attr.aria-label]="'Remove line ' + (i + 1)" (click)="removeLine(l.key)"><mat-icon>delete</mat-icon></button></div>
              <div class="g">
                <label class="f"><span class="f__l">Leg</span>
                  <select class="in" [attr.aria-label]="'Leg of line ' + (i + 1)" (change)="patch(l.key, { leg: $any($event.target).value })">
                    @for (o of legs; track o.value) { <option [value]="o.value" [selected]="l.leg === o.value">{{ o.label }}</option> }
                  </select></label>
                @if (l.basis !== 'MONTHLY_FIXED') {
                <label class="f"><span class="f__l">To</span>
                  <select class="in" [attr.aria-label]="'Lane of line ' + (i + 1)" (change)="patch(l.key, { lane: $any($event.target).value })">
                    @for (o of lanes; track o.value) { <option [value]="o.value" [selected]="l.lane === o.value">{{ o.label }}</option> }
                  </select></label>
                @switch (l.lane) {
                  @case ('PINCODES') {
                    <label class="f f--2"><span class="f__l">Pincodes (commas or spaces)</span>
                      <input class="in" [value]="l.destPincodes" (input)="patch(l.key, { destPincodes: $any($event.target).value })" placeholder="411001, 411002" /></label>
                  }
                  @case ('ZONE') {
                    <label class="f"><span class="f__l">Zone</span>
                      <input class="in up" maxlength="30" [value]="l.destZone" (input)="patch(l.key, { destZone: $any($event.target).value })" placeholder="WEST" /></label>
                  }
                  @case ('CITY') {
                    <label class="f f--2"><span class="f__l">City: {{ l.destCityName || 'enter a pincode in it' }}</span>
                      <input class="in" inputmode="numeric" maxlength="6" placeholder="A pincode in the city" (change)="find(l.key, 'CITY', $any($event.target).value)" /></label>
                  }
                  @case ('DISTRICT') {
                    <label class="f f--2"><span class="f__l">District: {{ l.destDistrictName || 'enter a pincode in it' }}</span>
                      <input class="in" inputmode="numeric" maxlength="6" placeholder="A pincode in the district" (change)="find(l.key, 'DISTRICT', $any($event.target).value)" /></label>
                  }
                }
                <label class="f"><span class="f__l">From city (optional): {{ l.originCityName || 'any' }}</span>
                  <span class="row"><input class="in" inputmode="numeric" maxlength="6" placeholder="A pincode in it" (change)="find(l.key, 'ORIGIN', $any($event.target).value)" />
                    @if (l.originCityId) { <button type="button" class="ico" aria-label="Any origin" (click)="patch(l.key, { originCityId: null, originCityName: null })"><mat-icon>close</mat-icon></button> }</span></label>
                }
                <label class="f"><span class="f__l">Priced</span>
                  <select class="in" [attr.aria-label]="'Basis of line ' + (i + 1)" (change)="patch(l.key, { basis: $any($event.target).value })">
                    @for (o of bases; track o.value) { <option [value]="o.value" [selected]="l.basis === o.value">{{ o.label }}</option> }
                  </select></label>
                @for (k of numFields(l); track k) {
                  <label class="f"><span class="f__l">{{ fieldLabel(k, l.basis) }}</span>
                    <input class="in" inputmode="decimal" [value]="$any(l)[k] ?? ''" (input)="patchNum(l.key, k, $event)" /></label>
                }
                @if (has(l, 'fallback')) {
                  <label class="f"><span class="f__l">If forward freight unknown</span>
                    <select class="in" aria-label="Fallback" (change)="patch(l.key, { fallbackBasis: $any($event.target).value || null })">
                      <option value="" [selected]="!l.fallbackBasis">No fallback</option>
                      <option value="PER_KG" [selected]="l.fallbackBasis === 'PER_KG'">₹ per kg</option>
                      <option value="PER_BOX" [selected]="l.fallbackBasis === 'PER_BOX'">₹ per box</option>
                      <option value="PER_LR" [selected]="l.fallbackBasis === 'PER_LR'">₹ per LR</option>
                    </select></label>
                  @if (l.fallbackBasis) {
                    <label class="f"><span class="f__l">Fallback rate ₹</span><input class="in" inputmode="decimal" [value]="l.fallbackRate ?? ''" (input)="patchNum(l.key, 'fallbackRate', $event)" /></label>
                  }
                }
              </div>
              @if (l.basis === 'MONTHLY_FIXED') {
                <div class="g">
                  <label class="f"><span class="f__l">Charged</span>
                    <select class="in" [attr.aria-label]="'Fixed mode of line ' + (i + 1)" (change)="patch(l.key, { fixedMode: $any($event.target).value })">
                      @for (o of fixedModes; track o.value) { <option [value]="o.value" [selected]="l.fixedMode === o.value">{{ o.label }}</option> }
                    </select></label>
                  @if (l.fixedMode === 'GROUP') {
                    <label class="f"><span class="f__l">Group's monthly ₹</span>
                      <input class="in" inputmode="decimal" aria-label="Group amount" [value]="l.groupAmount ?? ''" (input)="patchNum(l.key, 'groupAmount', $event)" /></label>
                    <label class="f"><span class="f__l">LR cap for the group (optional)</span>
                      <input class="in" inputmode="numeric" aria-label="Group LR cap" [value]="l.groupLrCap ?? ''" (input)="patchNum(l.key, 'groupLrCap', $event)" /></label>
                    <label class="f"><span class="f__l">₹ per LR above the cap</span>
                      <input class="in" inputmode="decimal" aria-label="Group rate above cap" [value]="l.groupOverCapRate ?? ''" (input)="patchNum(l.key, 'groupOverCapRate', $event)" /></label>
                    <label class="chk"><input type="checkbox" aria-label="Group pro-rata" [checked]="l.groupProrate" (change)="patch(l.key, { groupProrate: $any($event.target).checked })" />
                      Pro-rata for part months (the days at least one customer was covered)</label>
                  }
                </div>
                @if (l.customers.length) { <div class="fxc"><table class="slabs">
                  <thead><tr><th>Customer</th>@if (l.fixedMode === 'PER_CUSTOMER') { <th>Monthly ₹</th> }<th>Covered from</th><th>to</th>
                    @if (l.fixedMode === 'PER_CUSTOMER') { <th>Pro-rata</th><th>LR cap</th><th>₹ above cap</th> }<th></th></tr></thead>
                  <tbody>@for (c of l.customers; track $index; let j = $index) {
                    <tr><td class="nm">{{ c.customerName }}</td>
                      @if (l.fixedMode === 'PER_CUSTOMER') {
                        <td><input class="in in--s" inputmode="decimal" [attr.aria-label]="'Monthly amount of ' + c.customerName" [value]="c.monthlyAmount ?? ''" (input)="fixedNum(l.key, j, 'monthlyAmount', $event)" /></td>
                      }
                      <td><input class="in in--s" type="date" [attr.aria-label]="'Covered from of ' + c.customerName" [value]="c.coveredFrom ?? ''" (change)="fixed(l.key, j, { coveredFrom: $any($event.target).value || null })" /></td>
                      <td><input class="in in--s" type="date" [attr.aria-label]="'Covered to of ' + c.customerName" [value]="c.coveredTo ?? ''" (change)="fixed(l.key, j, { coveredTo: $any($event.target).value || null })" /></td>
                      @if (l.fixedMode === 'PER_CUSTOMER') {
                        <td><input type="checkbox" [attr.aria-label]="'Pro-rata for ' + c.customerName" [checked]="c.prorate" (change)="fixed(l.key, j, { prorate: $any($event.target).checked })" /></td>
                        <td><input class="in in--s" inputmode="numeric" [attr.aria-label]="'LR cap of ' + c.customerName" [value]="c.lrCap ?? ''" (input)="fixedNum(l.key, j, 'lrCap', $event)" /></td>
                        <td><input class="in in--s" inputmode="decimal" [attr.aria-label]="'Rate above cap of ' + c.customerName" [value]="c.overCapRate ?? ''" (input)="fixedNum(l.key, j, 'overCapRate', $event)" /></td>
                      }
                      <td><button type="button" class="ico" [attr.aria-label]="'Untick ' + c.customerName" (click)="untick(l.key, j)"><mat-icon>close</mat-icon></button></td></tr>
                  }</tbody>
                </table></div> }
                @if (editable()) {
                  <div class="cl">
                    <div class="cl__bar">
                      <input class="in in--s" type="search" placeholder="Search clients" [attr.aria-label]="'Search clients on line ' + (i + 1)" [value]="clientQ(l.key)" (input)="setClientQ(l.key, $any($event.target).value)" />
                      <button type="button" class="pill" [disabled]="!clientsShown(l).length" (click)="tickAll(l.key)">Select all{{ clientQ(l.key).trim() ? ' found' : '' }}</button>
                      <button type="button" class="pill" [disabled]="!l.customers.length" (click)="clearClients(l.key)">Clear</button>
                      @if (l.fixedMode === 'PER_CUSTOMER') {
                        <label class="cl__amt"><span class="f__l">Amount per client / month ₹</span>
                          <input class="in in--s" inputmode="decimal" [attr.aria-label]="'Amount per client on line ' + (i + 1)" [value]="perClient(l.key) ?? ''" (input)="setPerClient(l.key, $event)" /></label>
                        <button type="button" class="pill" [disabled]="perClient(l.key) == null || !l.customers.length" (click)="applyPerClient(l.key)">Set for all selected</button>
                      }
                    </div>
                    <div class="cl__list" role="group" [attr.aria-label]="'Clients of line ' + (i + 1)">
                      @for (c of clientsShown(l); track c.id) {
                        <label class="cl__c"><input type="checkbox" [checked]="isTicked(l, c.id)" (change)="toggleClient(l.key, c.id)" /> {{ c.displayName }}</label>
                      } @empty { <span class="sub">{{ bizCustomers().length ? 'No client matches.' : 'No business customers to tick.' }}</span> }
                    </div>
                  </div>
                }
                <div class="cl__sum" aria-live="polite">
                  <div>Selected clients<b>{{ l.customers.length }}</b></div>
                  @if (l.fixedMode === 'PER_CUSTOMER') { <div>Amount per client / month<b>{{ amountText(l) }}</b></div> }
                  <div>Combined monthly commitment<b>₹{{ monthlyTotal(l) | number: '1.0-2' }}</b></div>
                </div>
                @if (l.customers.length && l.fixedMode === 'PER_CUSTOMER' && unpriced(l)) {
                  <p class="hint warn">{{ unpriced(l) }} selected client(s) have no monthly amount yet.</p>
                }
                <p class="hint">Shipments of a ticked customer on this leg cost nothing on their own while it is covered; on the 1st each customer
                  (or the group) is charged the month's amount, pro-rata if it was covered part of the month, plus each LR above the cap.
                  A month with no shipments is still charged.</p>
              }
              @if (has(l, 'slabs')) {
                <table class="slabs">
                  <thead><tr><th>From kg</th><th>Up to kg</th><th>₹ per kg</th><th></th></tr></thead>
                  <tbody>@for (s of l.slabs; track $index; let j = $index) {
                    <tr><td><input class="in in--s" inputmode="decimal" [attr.aria-label]="'Slab ' + (j + 1) + ' from'" [value]="s.fromKg ?? ''" (input)="slab(l.key, j, 'fromKg', $event)" /></td>
                      <td><input class="in in--s" inputmode="decimal" [attr.aria-label]="'Slab ' + (j + 1) + ' to'" placeholder="and above" [value]="s.toKg ?? ''" (input)="slab(l.key, j, 'toKg', $event)" /></td>
                      <td><input class="in in--s" inputmode="decimal" [attr.aria-label]="'Slab ' + (j + 1) + ' rate'" [value]="s.rate ?? ''" (input)="slab(l.key, j, 'rate', $event)" /></td>
                      <td><button type="button" class="ico" [attr.aria-label]="'Remove slab ' + (j + 1)" (click)="removeSlab(l.key, j)"><mat-icon>close</mat-icon></button></td></tr>
                  }</tbody>
                </table>
                <button type="button" class="pill" (click)="addSlab(l.key)"><mat-icon>add</mat-icon> Add slab</button>
                <p class="hint">The whole weight is charged at the rate of the slab it falls in. Slabs start at 0 and follow on; leave the last "up to" blank.</p>
              }
            </div>
          }
          <div class="acts acts--l"><button type="button" class="pill" (click)="addLine()"><mat-icon>add</mat-icon> Add line</button></div>
        </app-card>

        <app-card title="Add-ons" subtitle="Charged on top of the freight. Percentages are worked out first, then flat amounts; ODA, appointment and office pickup only on the parcels they apply to.">
          @if (!f().addons.length) { <p class="muted">No add-ons.</p> }
          @for (a of f().addons; track $index; let i = $index) {
            <div class="g g--row">
              <label class="f"><span class="f__l">Add-on</span>
                <select class="in" [attr.aria-label]="'Add-on ' + (i + 1)" (change)="addon(i, { code: $any($event.target).value || null })">
                  <option value="" [selected]="!a.code">Choose…</option>
                  @for (o of addonCodes; track o.value) { <option [value]="o.value" [selected]="a.code === o.value">{{ o.label }}</option> }
                </select></label>
              <label class="f"><span class="f__l">On</span>
                <select class="in" [attr.aria-label]="'Leg of add-on ' + (i + 1)" (change)="addon(i, { leg: $any($event.target).value || null })">
                  <option value="" [selected]="!a.leg">Every leg</option>
                  @for (o of legs; track o.value) { <option [value]="o.value" [selected]="a.leg === o.value">{{ o.label }}</option> }
                </select></label>
              <label class="f"><span class="f__l">Worked out</span>
                <select class="in" [attr.aria-label]="'Calculation of add-on ' + (i + 1)" (change)="addon(i, { calc: $any($event.target).value || null })">
                  <option value="" [selected]="!a.calc">Choose…</option>
                  @for (o of addonCalcs; track o.value) { <option [value]="o.value" [selected]="a.calc === o.value">{{ o.label }}</option> }
                </select></label>
              <label class="f"><span class="f__l">Amount</span><input class="in" inputmode="decimal" [value]="a.value ?? ''" (input)="addon(i, { value: num($any($event.target).value) })" /></label>
              <label class="f"><span class="f__l">Minimum ₹</span><input class="in" inputmode="decimal" [value]="a.minValue ?? ''" (input)="addon(i, { minValue: num($any($event.target).value) })" /></label>
              <button type="button" class="ico ico--end" [attr.aria-label]="'Remove add-on ' + (i + 1)" (click)="removeAddon(i)"><mat-icon>delete</mat-icon></button>
            </div>
          }
          <div class="acts acts--l"><button type="button" class="pill" (click)="addAddon()"><mat-icon>add</mat-icon> Add add-on</button></div>
        </app-card>

        <app-card title="To-pay and COD shares" subtitle="What part of the money the vendor collects is theirs to keep (used from the COD and to-pay phase).">
          @if (!f().shares.length) { <p class="muted">None: the vendor keeps nothing of what it collects.</p> }
          @for (s of f().shares; track $index; let i = $index) {
            <div class="g g--row">
              <label class="f"><span class="f__l">Collected</span>
                <select class="in" [attr.aria-label]="'Share ' + (i + 1)" (change)="share(i, { component: $any($event.target).value || null })">
                  <option value="" [selected]="!s.component">Choose…</option>
                  @for (o of components; track o.value) { <option [value]="o.value" [selected]="s.component === o.value">{{ o.label }}</option> }
                </select></label>
              <label class="f"><span class="f__l">Vendor keeps %</span><input class="in" inputmode="decimal" [value]="s.vendorSharePct ?? ''" (input)="share(i, { vendorSharePct: num($any($event.target).value) })" /></label>
              <button type="button" class="ico ico--end" [attr.aria-label]="'Remove share ' + (i + 1)" (click)="removeShare(i)"><mat-icon>delete</mat-icon></button>
            </div>
          }
          <div class="acts acts--l"><button type="button" class="pill" (click)="addShare()"><mat-icon>add</mat-icon> Add share</button></div>
        </app-card>
      </fieldset>

      @if (editable()) {
        <div class="acts">
          @if (id) { <app-button variant="stroked" icon="delete" [disabled]="busy()" (pressed)="remove()">Delete draft</app-button> }
          <app-button variant="stroked" icon="save" [loading]="busy()" (pressed)="save()">{{ id ? 'Save draft' : 'Create draft' }}</app-button>
          @if (id) { <app-button icon="send" [disabled]="busy()" (pressed)="submit()">Save and send for approval</app-button> }
        </div>
      }

      @if (view()) {
        <app-card title="Try it" subtitle="Price sample parcels with the saved card. Nothing is stored. Save the draft first to try your changes.">
          <div class="g">
            <label class="f"><span class="f__l">Leg</span>
              <select class="in" aria-label="Simulator leg" (change)="simLeg.set($any($event.target).value)">
                @for (o of legs; track o.value) { <option [value]="o.value" [selected]="simLeg() === o.value">{{ o.label }}</option> }
              </select></label>
            <label class="f"><span class="f__l">To pincode</span><input class="in" inputmode="numeric" maxlength="6" [value]="simDest()" (input)="simDest.set($any($event.target).value)" /></label>
            <label class="f"><span class="f__l">From pincode</span><input class="in" inputmode="numeric" maxlength="6" [value]="simOrigin()" (input)="simOrigin.set($any($event.target).value)" /></label>
            @if (hasTrip()) { <label class="f"><span class="f__l">Trips</span><input class="in" inputmode="numeric" [value]="simTrips()" (input)="simTrips.set(+$any($event.target).value || 1)" /></label> }
          </div>
          @for (p of parcels(); track $index; let i = $index) {
            <div class="parcel">
              <b>Shipment {{ i + 1 }}</b>
              @for (b of p.pieces; track $index; let j = $index) {
                <div class="g g--row">
                  <label class="f"><span class="f__l">Box {{ j + 1 }} kg</span><input class="in" inputmode="decimal" [value]="b.actualKg ?? ''" (input)="piece(i, j, 'actualKg', $event)" /></label>
                  <label class="f"><span class="f__l">L cm</span><input class="in" inputmode="decimal" [value]="b.l ?? ''" (input)="piece(i, j, 'l', $event)" /></label>
                  <label class="f"><span class="f__l">W cm</span><input class="in" inputmode="decimal" [value]="b.w ?? ''" (input)="piece(i, j, 'w', $event)" /></label>
                  <label class="f"><span class="f__l">H cm</span><input class="in" inputmode="decimal" [value]="b.h ?? ''" (input)="piece(i, j, 'h', $event)" /></label>
                </div>
              }
              <div class="g g--row">
                <button type="button" class="pill" (click)="addPiece(i)"><mat-icon>add</mat-icon> Box</button>
                <label class="f"><span class="f__l">Declared value ₹</span><input class="in" inputmode="decimal" [value]="p.declaredValue ?? ''" (input)="parcel(i, { declaredValue: num($any($event.target).value) })" /></label>
                <label class="f"><span class="f__l">ODA</span>
                  <select class="in" aria-label="ODA" (change)="parcel(i, { oda: $any($event.target).value === '' ? null : $any($event.target).value === 'Y' })">
                    <option value="" [selected]="p.oda === null">As the pincode says</option><option value="Y" [selected]="p.oda === true">Yes</option><option value="N" [selected]="p.oda === false">No</option>
                  </select></label>
                <label class="f"><span class="f__l">Attempts</span><input class="in" inputmode="numeric" [value]="p.attempts" (input)="parcel(i, { attempts: +$any($event.target).value || 0 })" /></label>
                @if (simLeg() === 'RTO' || simLeg() === 'REVERSE_PICKUP') {
                  <label class="f"><span class="f__l">Forward freight ₹</span><input class="in" inputmode="decimal" [value]="p.forwardFreight ?? ''" (input)="parcel(i, { forwardFreight: num($any($event.target).value) })" /></label>
                }
              </div>
            </div>
          }
          <div class="acts acts--l">
            <button type="button" class="pill" (click)="addParcel()"><mat-icon>add</mat-icon> Shipment</button>
            <app-button icon="calculate" [loading]="simBusy()" (pressed)="simulate()">Price it</app-button>
          </div>
          @if (sim(); as s) {
            <div class="sim">
              <p><b>Total ₹{{ s.result.total | number: '1.2-2' }}</b> · {{ s.result.laneLabel }} ({{ s.result.laneLevel.toLowerCase().replaceAll('_', ' ') }})
                · billed {{ s.result.billedKg }} kg, {{ s.result.boxes }} box(es)
                @if (s.destination; as d) { · to {{ d.placeName || d.cityName }}@if (d.oda) { (ODA) } }</p>
              <ol>@for (st of s.result.steps; track $index) { <li>{{ st }}</li> }</ol>
            </div>
          }
        </app-card>
      }
    </div>
  `,
  styles: [`
    .re { display: flex; flex-direction: column; gap: 16px; }
    .fs { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
    .g { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; align-items: end; }
    .g--row { grid-template-columns: repeat(5, minmax(0, 1fr)) 40px; margin-bottom: 8px; }
    .f { display: flex; flex-direction: column; gap: 6px; min-width: 0; } .f--2 { grid-column: span 2; }
    .f__l { font: 500 14px var(--font-sans); color: var(--content-muted); overflow-wrap: anywhere; } .req { color: var(--danger); }
    .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); min-width: 0; width: 100%; box-sizing: border-box; }
    .in:disabled, select.in:disabled { background: var(--surface-muted); color: var(--content-fg); }
    .in--s { height: 38px; } .up { text-transform: uppercase; }
    .row { display: flex; gap: 4px; align-items: center; }
    .line { border: 1px solid var(--surface-border); border-radius: 12px; padding: 14px; margin-bottom: 12px; }
    .line__head { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; } .line__head .ico { margin-left: auto; }
    .slabs { border-collapse: collapse; margin: 12px 0 8px; } .slabs th { text-align: left; font: 600 13px var(--font-sans); color: var(--content-muted); padding: 4px 6px; }
    .slabs td { padding: 3px 6px; }
    .fxc { max-width: 100%; overflow-x: auto; } .fxc .in--s { min-width: 110px; } .fxc .nm { font: 500 15px var(--font-sans); white-space: nowrap; }
    .chk { display: flex; gap: 8px; align-items: center; font: 400 14px var(--font-sans); grid-column: span 2; }
    .cl { margin-top: 10px; padding: 12px; border: 1px solid var(--surface-border); border-radius: 12px; }
    .cl__bar { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; } .cl__bar > .in { flex: 1 1 200px; width: auto; }
    .cl__amt { display: flex; flex-direction: column; gap: 4px; width: 200px; }
    .cl__list { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 6px 14px; margin-top: 10px; max-height: 220px; overflow: auto; }
    .cl__c { display: flex; gap: 8px; align-items: center; font: 400 15px var(--font-sans); cursor: pointer; }
    .cl__sum { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-top: 10px; padding: 12px 14px; border-radius: 12px; background: var(--surface-muted); color: var(--content-muted); font: 400 14px var(--font-sans); }
    .cl__sum b { display: block; color: var(--content-fg); font: 700 19px var(--font-sans); } .warn { color: #8a5300; }
    .hint { margin: 8px 0 0; color: var(--content-muted); font: 400 14px var(--font-sans); }
    .pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); cursor: pointer; text-decoration: none; }
    .pill mat-icon { font-size: 18px; width: 18px; height: 18px; }
    fieldset:disabled .pill, fieldset:disabled .ico { display: none; }
    .ico { border: 0; background: none; cursor: pointer; color: var(--content-muted); } .ico--end { align-self: center; }
    .acts { display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; align-items: center; } .acts--l { justify-content: flex-start; margin-top: 8px; }
    .sub { color: var(--content-muted); font-size: 14px; }
    .st { padding: 2px 10px; border-radius: 999px; background: var(--surface-muted); font: 600 13px var(--font-sans); }
    .st[data-s=APPROVED] { background: var(--success-bg); color: var(--success); } .st[data-s=PENDING_APPROVAL] { background: #fff4e0; color: #8a5300; }
    .banner { margin: 0; padding: 12px 16px; border-radius: 12px; background: #fff4e0; color: #8a5300; font: 400 15px var(--font-sans); display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    .banner--ok { background: var(--success-bg); color: var(--success); }
    .parcel { border-top: 1px dashed var(--surface-border); padding-top: 12px; margin-top: 12px; }
    .sim { margin-top: 14px; padding: 14px; border-radius: 12px; background: var(--surface-muted); font: 400 15px var(--font-sans); }
    .sim p { margin: 0 0 8px; } .sim ol { margin: 0; padding-left: 20px; line-height: 1.6; }
    .muted { color: var(--content-muted); margin: 0 0 8px; }
    @media (max-width: 900px) { .g, .g--row { grid-template-columns: 1fr; } .f--2 { grid-column: auto; } }
  `]
})
export class RateCardEditor {
  private readonly service = inject(RateCardService);
  private readonly partnerService = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly breadcrumbs = inject(BreadcrumbService);

  /** The card on screen; null while making one. Follows the address: a new version opens on this same page. */
  private readonly cardId = signal<string | null>(null);
  protected get id(): string | null { return this.cardId(); }
  protected readonly legs = LEGS;
  protected readonly lanes = LANES;
  protected readonly bases = BASES;
  protected readonly addonCodes = ADDON_CODES;
  protected readonly addonCalcs = ADDON_CALCS;
  protected readonly components = COMPONENTS;
  protected readonly gstTypes = GST_TYPES;
  protected readonly fixedModes = FIXED_MODES;
  private readonly customerService = inject(BusinessCustomerService);
  protected readonly bizCustomers = signal<Customer[]>([]);
  private bizLoaded = false;
  protected readonly num = num;

  protected readonly view = signal<CardView | null>(null);
  protected readonly f = signal<CardForm>(blankCard(null, 'VENDOR', today()));
  protected readonly partners = signal<BillingPartner[]>([]);
  protected readonly busy = signal(false);
  /** The card a new one was copied from, in words. */
  protected readonly copiedFrom = signal<string | null>(null);
  private readonly perms = inject(PermissionService);
  protected readonly isAdmin = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN] }));

  protected readonly editable = computed(() => (this.id ? !!this.view()?.canEdit : true));
  protected readonly status = computed(() => { const v = this.view(); return v ? statusLabel(v.card, today()) : ''; });
  protected readonly roleChoices = computed<PartnerRole[]>(() => {
    const p = this.partners().find((x) => x.id === this.f().partnerId);
    return p ? p.roles : ['VENDOR', 'CO_LOADER'];
  });

  protected readonly simLeg = signal<Leg>('LAST_MILE');
  protected readonly simDest = signal('');
  protected readonly simOrigin = signal('');
  protected readonly simTrips = signal(1);
  protected readonly parcels = signal<SimParcel[]>([blankParcel()]);
  protected readonly sim = signal<SimResult | null>(null);
  protected readonly simBusy = signal(false);
  protected readonly hasTrip = computed(() => (this.view()?.lines ?? []).some((l) => l.basis === 'PER_TRIP'));

  constructor() {
    this.route.paramMap.pipe(
      map((p) => p.get('id')), map((id) => (id && id !== 'new' ? id : null)), distinctUntilChanged(), takeUntilDestroyed()
    ).subscribe((id) => this.open(id));
  }

  /** Starts clean for this address, so one card's rates are never saved on another. */
  private open(id: string | null): void {
    this.cardId.set(id);
    this.view.set(null);
    this.f.set(blankCard(null, 'VENDOR', today()));
    this.sim.set(null);
    this.copiedFrom.set(null);
    this.breadcrumbs.set([{ label: 'Vendor' }, { label: 'Rate & Service Mapping', route: '/vendor-billing/rate-cards' }, { label: this.id ? 'Card' : 'New' }]);
    if (id) {
      this.load(id);
    } else {
      this.partnerService.list().subscribe({
        next: (ps) => this.partners.set(ps.filter((p) => p.status === 'ACTIVE')),
        error: () => this.notify.error('Could not load the partners.')
      });
      const from = this.route.snapshot?.queryParamMap?.get('from');
      if (from) this.startFrom(from);
    }
  }

  /** A new card filled with another card's rates; nothing is saved until the user picks the partner and saves. */
  private startFrom(id: string): void {
    this.service.get(id).subscribe({
      next: (v) => {
        if (this.id) return;
        const picked = this.f().partnerId;
        this.f.set(copyOf(v, today()));
        if (picked) this.pickPartner(picked);
        this.copiedFrom.set(`${v.card.partnerName ?? 'a card'}, version ${v.card.cardVersion}`);
        if (v.lines.some((l) => l.basis === 'MONTHLY_FIXED')) this.loadCustomers();
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not load the card to copy.')
    });
  }

  private load(id: string): void {
    this.service.get(id).subscribe({
      next: (v) => { if (this.id === id) this.loaded(v); },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not load the rate card.')
    });
  }

  private loaded(v: CardView): void {
    this.view.set(v);
    this.f.set(toCardForm(v));
    if (v.lines.length) this.simLeg.set(v.lines[0].leg);
    if (v.canEdit && v.lines.some((l) => l.basis === 'MONTHLY_FIXED')) this.loadCustomers();
  }

  /** The active business customers, loaded once the card has a monthly fixed line to tick them on. */
  private loadCustomers(): void {
    if (this.bizLoaded) return;
    this.bizLoaded = true;
    this.customerService.businessCustomers().subscribe({
      next: (p) => this.bizCustomers.set(p.content),
      error: () => { this.bizLoaded = false; this.notify.error('Could not load the business customers.'); }
    });
  }

  // ---------------------------------------------------------------- header

  protected set<K extends keyof CardForm>(k: K, v: CardForm[K]): void { this.f.update((f) => ({ ...f, [k]: v })); }
  protected setNum(k: keyof CardForm, e: Event): void { this.set(k, num((e.target as HTMLInputElement).value) as never); }

  protected pickPartner(id: string): void {
    const p = this.partners().find((x) => x.id === id);
    const role: PartnerRole = p?.roles.includes(this.f().partnerRole) ? this.f().partnerRole : p?.roles[0] ?? 'VENDOR';
    const same = role === this.f().partnerRole;
    this.f.update((f) => ({ ...f, partnerId: id || null }));
    if (!same) this.pickRole(role); // a copied card keeps its own billing unit
  }

  protected pickRole(role: PartnerRole): void {
    this.f.update((f) => ({ ...f, partnerRole: role, billingUnit: role === 'CO_LOADER' ? 'MANIFEST_LR' : 'SHIPMENT_LR' }));
  }

  // ---------------------------------------------------------------- lines

  protected lane(l: LineForm): string { return laneText(l); }
  protected has(l: LineForm, k: RateField): boolean { return fieldsFor(l.basis).includes(k); }
  protected numFields(l: LineForm): Exclude<RateField, 'fallback' | 'slabs'>[] {
    return fieldsFor(l.basis).filter((k): k is Exclude<RateField, 'fallback' | 'slabs'> => k !== 'fallback' && k !== 'slabs');
  }
  protected fieldLabel(k: Exclude<RateField, 'fallback' | 'slabs'>, b: RateBasis): string {
    if (k === 'rate') return rateLabel(b);
    if (k === 'minKg' && b === 'BOX_MIN_PLUS_KG') return 'kg included per box';
    if (k === 'pct') return b === 'PCT_OF_VALUE' ? '% of value' : '% of forward freight';
    return FIELD_LABEL[k];
  }

  protected patch(key: number, p: Partial<LineForm>): void {
    this.f.update((f) => ({ ...f, lines: f.lines.map((l) => (l.key === key ? { ...l, ...p } : l)) }));
    if (p.basis === 'MONTHLY_FIXED') this.loadCustomers();
    if (p.basis === 'SLAB_KG') {
      const l = this.f().lines.find((x) => x.key === key);
      if (l && !l.slabs.length) this.patch(key, { slabs: [{ fromKg: 0, toKg: null, rate: null }] });
    }
  }
  protected patchNum(key: number, k: keyof LineForm, e: Event): void { this.patch(key, { [k]: num((e.target as HTMLInputElement).value) }); }

  protected addLine(): void {
    const last = this.f().lines[this.f().lines.length - 1];
    this.f.update((f) => ({ ...f, lines: [...f.lines, blankLine(last?.leg ?? 'LAST_MILE')] }));
  }
  protected removeLine(key: number): void { this.f.update((f) => ({ ...f, lines: f.lines.filter((l) => l.key !== key) })); }

  /** What is typed in each line's client box, by line: a search, and the amount newly ticked clients get. */
  private readonly clientBox = signal<Record<number, { q?: string; amount?: number | null }>>({});
  protected clientQ(key: number): string { return this.clientBox()[key]?.q ?? ''; }
  protected setClientQ(key: number, q: string): void { this.clientBox.update((b) => ({ ...b, [key]: { ...b[key], q } })); }
  protected perClient(key: number): number | null { return this.clientBox()[key]?.amount ?? null; }
  protected setPerClient(key: number, e: Event): void {
    const amount = num((e.target as HTMLInputElement).value);
    this.clientBox.update((b) => ({ ...b, [key]: { ...b[key], amount } }));
  }

  protected clientsShown(l: LineForm): Customer[] {
    const q = this.clientQ(l.key).trim().toLowerCase();
    return q ? this.bizCustomers().filter((c) => c.displayName.toLowerCase().includes(q)) : this.bizCustomers();
  }
  protected isTicked(l: LineForm, customerId: string): boolean { return l.customers.some((c) => c.customerId === customerId); }
  protected toggleClient(key: number, customerId: string): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (!l) return;
    if (this.isTicked(l, customerId)) this.untick(key, l.customers.findIndex((c) => c.customerId === customerId));
    else this.tick(key, [customerId]);
  }
  /** Adds the clients not ticked yet, each at the amount typed above; the ones already there keep theirs. */
  protected tick(key: number, customerIds: string[]): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (!l) return;
    const add = this.bizCustomers().filter((c) => customerIds.includes(c.id) && !this.isTicked(l, c.id));
    this.patch(key, { customers: [...l.customers, ...add.map((c) => ({
      ...blankFixedCustomer(this.f().validFrom || null), customerId: c.id, customerName: c.displayName, monthlyAmount: this.perClient(key)
    }))] });
  }
  protected tickAll(key: number): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (l) this.tick(key, this.clientsShown(l).map((c) => c.id));
  }
  protected clearClients(key: number): void { this.patch(key, { customers: [] }); }
  protected applyPerClient(key: number): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (l) this.patch(key, { customers: l.customers.map((c) => ({ ...c, monthlyAmount: this.perClient(key) })) });
  }
  protected readonly monthlyTotal = monthlyTotal;
  protected unpriced(l: LineForm): number { return l.customers.filter((c) => c.monthlyAmount == null).length; }
  /** One amount when every client pays the same, else the range. */
  protected amountText(l: LineForm): string {
    const a = l.customers.map((c) => c.monthlyAmount).filter((x): x is number => x != null);
    if (!a.length) return '—';
    const [lo, hi] = [Math.min(...a), Math.max(...a)].map((x) => '₹' + x.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
    return lo === hi ? lo : `${lo} to ${hi}`;
  }
  protected untick(key: number, j: number): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (l) this.patch(key, { customers: l.customers.filter((_, i) => i !== j) });
  }
  protected fixed(key: number, j: number, p: Partial<FixedCustomer>): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (l) this.patch(key, { customers: l.customers.map((c, i) => (i === j ? { ...c, ...p } : c)) });
  }
  protected fixedNum(key: number, j: number, k: 'monthlyAmount' | 'lrCap' | 'overCapRate', e: Event): void {
    this.fixed(key, j, { [k]: num((e.target as HTMLInputElement).value) });
  }

  protected addSlab(key: number): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (l) this.patch(key, { slabs: [...l.slabs, nextSlab(l.slabs)] });
  }
  protected removeSlab(key: number, j: number): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (l) this.patch(key, { slabs: l.slabs.filter((_, i) => i !== j) });
  }
  protected slab(key: number, j: number, k: 'fromKg' | 'toKg' | 'rate', e: Event): void {
    const l = this.f().lines.find((x) => x.key === key);
    if (l) this.patch(key, { slabs: l.slabs.map((s, i) => (i === j ? { ...s, [k]: num((e.target as HTMLInputElement).value) } : s)) });
  }

  /** A city or district is picked by entering a pincode in it. */
  protected find(key: number, what: 'CITY' | 'DISTRICT' | 'ORIGIN', raw: string): void {
    const pin = raw.trim();
    if (!pin) return;
    if (!/^\d{6}$/.test(pin)) { this.notify.error('Enter a 6-digit pincode.'); return; }
    this.service.lookup(pin).subscribe({
      next: (p) => {
        if (what === 'DISTRICT') {
          if (!p.districtId) { this.notify.error(`Pincode ${pin} has no district in the master.`); return; }
          this.patch(key, { destDistrictId: p.districtId, destDistrictName: p.districtName });
        } else {
          if (!p.cityId) { this.notify.error(`Pincode ${pin} has no city in the master.`); return; }
          this.patch(key, what === 'CITY' ? { destCityId: p.cityId, destCityName: p.cityName } : { originCityId: p.cityId, originCityName: p.cityName });
        }
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not look the pincode up.')
    });
  }

  // ---------------------------------------------------------------- add-ons and shares

  protected addon(i: number, p: Partial<Addon>): void { this.f.update((f) => ({ ...f, addons: f.addons.map((a, j) => (j === i ? { ...a, ...p } : a)) })); }
  protected addAddon(): void { this.f.update((f) => ({ ...f, addons: [...f.addons, { leg: null, code: null, calc: null, value: null, minValue: null }] })); }
  protected removeAddon(i: number): void { this.f.update((f) => ({ ...f, addons: f.addons.filter((_, j) => j !== i) })); }
  protected share(i: number, p: Partial<CardForm['shares'][number]>): void { this.f.update((f) => ({ ...f, shares: f.shares.map((s, j) => (j === i ? { ...s, ...p } : s)) })); }
  protected addShare(): void { this.f.update((f) => ({ ...f, shares: [...f.shares, { component: null, vendorSharePct: null }] })); }
  protected removeShare(i: number): void { this.f.update((f) => ({ ...f, shares: f.shares.filter((_, j) => j !== i) })); }

  // ---------------------------------------------------------------- actions

  protected save(then?: (v: CardView) => void): void {
    if (!this.id && !this.f().partnerId) { this.notify.error('Choose the partner.'); return; }
    if (!this.f().validFrom) { this.notify.error('Enter the date the card starts.'); return; }
    this.busy.set(true);
    const body = toRequest(this.f());
    (this.id ? this.service.update(this.id, body) : this.service.create(body)).subscribe({
      next: (v) => {
        this.busy.set(false);
        if (!this.id) { this.notify.success('Draft created.'); this.router.navigate(['/vendor-billing/rate-cards', v.card.id]); return; }
        this.loaded(v);
        if (then) then(v); else this.notify.success('Draft saved.');
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not save the card.'); }
    });
  }

  protected submit(): void {
    this.save((v) => {
      this.busy.set(true);
      this.service.submit(v.card.id).subscribe({
        next: (s) => { this.busy.set(false); this.loaded(s); this.notify.success('Sent for approval.'); },
        error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not send the card.'); }
      });
    });
  }

  protected remove(): void {
    if (!this.id || !confirm('Delete this draft card?')) return;
    this.busy.set(true);
    this.service.delete(this.id).subscribe({
      next: () => { this.busy.set(false); this.notify.success('Draft deleted.'); this.router.navigate(['/vendor-billing/rate-cards']); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not delete the draft.'); }
    });
  }

  protected newVersion(): void {
    if (!this.id) return;
    this.busy.set(true);
    this.service.newVersion(this.id).subscribe({
      next: (v) => { this.busy.set(false); this.notify.success(`Draft version ${v.card.cardVersion} started.`); this.router.navigate(['/vendor-billing/rate-cards', v.card.id]); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not start a new version.'); }
    });
  }

  // ---------------------------------------------------------------- simulator

  protected parcel(i: number, p: Partial<SimParcel>): void { this.parcels.update((ps) => ps.map((x, j) => (j === i ? { ...x, ...p } : x))); }
  protected piece(i: number, j: number, k: 'actualKg' | 'l' | 'w' | 'h', e: Event): void {
    const v = num((e.target as HTMLInputElement).value);
    this.parcels.update((ps) => ps.map((x, a) => (a === i ? { ...x, pieces: x.pieces.map((b, c) => (c === j ? { ...b, [k]: v } : b)) } : x)));
  }
  protected addPiece(i: number): void { this.parcel(i, { pieces: [...this.parcels()[i].pieces, { actualKg: null, l: null, w: null, h: null }] }); }
  protected addParcel(): void { this.parcels.update((ps) => [...ps, blankParcel()]); }

  protected simulate(): void {
    const v = this.view();
    if (!v) return;
    if (this.parcels().some((p) => p.pieces.some((b) => b.actualKg == null))) { this.notify.error('Enter the weight of every box.'); return; }
    this.simBusy.set(true);
    this.service.simulate(v.card.id, {
      leg: this.simLeg(), destPincode: this.simDest().trim() || null, originPincode: this.simOrigin().trim() || null,
      parcels: this.parcels(), trips: this.hasTrip() ? this.simTrips() : null
    }).subscribe({
      next: (r) => { this.simBusy.set(false); this.sim.set(r); },
      error: (e: HttpErrorResponse) => { this.simBusy.set(false); this.sim.set(null); this.notify.error(e.error?.message ?? 'Could not price it.'); }
    });
  }
}
