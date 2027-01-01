import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { concat, of, switchMap, tap, toArray } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import {
  APPLIES_LABELS, CALC_LABELS, ChargeAppliesWhen, ChargeCalcMethod, ChargeRequest, LanePlace, ROUNDING_LABELS, RateCard,
  RateLane, RateSlab, SlabRateType, TariffCharge, TariffImportResult, TariffStatus, TotalRounding, placeLabel
} from '@core/models/zone-tariff.model';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { StatusBadge } from '@shared/components/status-badge/status-badge';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { CustomerService } from '@features/customer/customer.service';
import { ZoneTariffService } from './zone-tariff.service';

const ROUNDING_OPTS: SelectOption[] = (Object.keys(ROUNDING_LABELS) as TotalRounding[]).map((r) => ({ value: r, label: ROUNDING_LABELS[r] }));
const APPLIES_OPTS: SelectOption[] = (Object.keys(APPLIES_LABELS) as ChargeAppliesWhen[]).map((a) => ({ value: a, label: APPLIES_LABELS[a] }));
const CALC_OPTS: SelectOption[] = (Object.keys(CALC_LABELS) as ChargeCalcMethod[]).map((m) => ({ value: m, label: CALC_LABELS[m] }));
const SLAB_TYPE_OPTS: SelectOption[] = [{ value: 'FIXED', label: 'Fixed' }, { value: 'PER_EXTRA_KG', label: 'Per extra kg' },
  { value: 'PER_BOX', label: 'Per box' }];
const STATUS_OPTS: SelectOption[] = [{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }];

interface GridRow { key: string; lane: RateLane; slab: RateSlab; index: number; }

type SlabGroup = FormGroup<{
  weightFromKg: FormControl<number | null>; weightToKg: FormControl<number | null>;
  rateType: FormControl<string>; rate: FormControl<number | null>; stepKg: FormControl<number | null>;
}>;

/** Whether a package-type option is Document (not Non Document). */
export function isDocumentPackage(label: string | undefined | null): boolean {
  return !!label && /\bdoc/i.test(label) && !/non[\s-]?doc/i.test(label);
}

/**
 * A new lane's starting slabs: the first 500 g at a fixed rate, then a rate for each extra step up to 9999 kg —
 * every 500 g for Documents, every 1 kg for everything else. E.g. Document 40 fixed + 100 per 500 g: 1.5 kg = 240.
 * Before a package type is chosen: up to 250 g, 500 g and 1 kg fixed, then per extra kg.
 */
export function defaultSlabs(document: boolean | null = null): RateSlab[] {
  if (document === null) {
    return [
      { weightFromKg: 0.001, weightToKg: 0.25, rateType: 'FIXED', rate: 0, stepKg: null },
      { weightFromKg: 0.251, weightToKg: 0.5, rateType: 'FIXED', rate: 0, stepKg: null },
      { weightFromKg: 0.501, weightToKg: 1, rateType: 'FIXED', rate: 0, stepKg: null },
      { weightFromKg: 1.001, weightToKg: 9999, rateType: 'PER_EXTRA_KG', rate: 0, stepKg: 1 }
    ];
  }
  return [
    { weightFromKg: 0.001, weightToKg: 0.5, rateType: 'FIXED', rate: 0, stepKg: null },
    { weightFromKg: 0.501, weightToKg: 9999, rateType: 'PER_EXTRA_KG', rate: 0, stepKg: document ? 0.5 : 1 }
  ];
}

/** "Add a lane from PUNE" / "Edit lane from PUNE"; without the zone while it is not known. */
export function laneHeading(editing: boolean, fromZone: string | null | undefined): string {
  return (editing ? 'Edit lane' : 'Add a lane') + (fromZone ? ` from ${fromZone}` : '');
}

/**
 * One rate card: its header (from zone, dates, GST, rounding), its lanes — every weight slab of one to zone × service
 * type × package type, saved together — and its charges. A new card is created inactive; activate it once it has rates.
 *
 * Freight: the first slab whose upper weight reaches the shipment's weight. Fixed is its rate. Per extra kg is the
 * fixed slab before it plus the rate for each extra kg (or part of one) above that slab.
 */
@Component({
  selector: 'app-rate-card-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, UiCard, UiInput, UiSelect, UiButton, UiLoader, StatusBadge, MatIconModule],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">{{ isCreate() ? 'New Rate Card' : (card()?.code || 'Rate Card') }}</h1>
          <p class="text-caption">{{ isCreate() ? 'Prices for shipments that start in one from zone.' : card()?.name }}</p>
          @if (card()?.customerId) {
            <p class="text-caption">A business customer's own card: their bookings use it before the company's card. Upload a new sheet from Business Customer → Rate → Upload Rates.</p>
          }
        </div>
        @if (card(); as c) {
          <div class="page__actions">
            <app-status-badge [value]="c.status" [label]="c.status === 'ACTIVE' ? 'Active' : 'Inactive'" />
            @if (canUpdate()) {
              <app-button variant="stroked" [icon]="c.status === 'ACTIVE' ? 'block' : 'check_circle'" (pressed)="toggle()">
                {{ c.status === 'ACTIVE' ? 'Deactivate' : 'Activate' }}</app-button>
            }
            @if (canDelete()) { <app-button variant="stroked" icon="delete" (pressed)="remove()">Delete</app-button> }
          </div>
        }
      </header>

      @if (loading()) {
        <app-loader [minHeight]="240" caption="Loading…" />
      } @else if (!isCreate() && !card()) {
        <app-card><p class="empty">Rate card not found.</p></app-card>
      } @else {
        <app-card title="Rate card" subtitle="Only one active card per from zone may cover a date. GST is CGST + SGST within a state, IGST across states.">
          <div class="grid">
            <app-input [control]="head.controls.code" label="Code" [required]="true" placeholder="e.g. PUNE_CASH_2025" [maxLength]="30" />
            <app-input [control]="head.controls.name" label="Name" [required]="true" placeholder="e.g. Pune cash booking" [maxLength]="100" />
            <app-select [control]="head.controls.fromZoneId" label="From zone" [options]="fromZoneOpts()" placeholder="Select a from zone" />
            <app-input [control]="head.controls.effectiveFrom" label="Valid from" type="date" [required]="true" />
            <app-input [control]="head.controls.effectiveTo" label="Valid to (empty = open)" type="date" />
            <app-input [control]="head.controls.gstPercent" label="GST %" type="number" [min]="0" [max]="100" [step]="0.5" />
            <app-input [control]="head.controls.volumetricDivisor" label="Volumetric divisor (empty = actual weight only)" type="number" [min]="1" placeholder="e.g. 5000" />
            <app-select [control]="head.controls.totalRounding" label="Round the total" [options]="roundingOpts" />
            <app-input [control]="head.controls.description" label="Description" placeholder="Optional" [maxLength]="255" />
          </div>
          @if (card()?.customerId) {
            <label class="rev"><input type="checkbox" [formControl]="head.controls.reversePickup" />
              <span><strong>Use these rates for reverse pickup too</strong>
                <small>A pickup from any of this card's to zones, delivered to {{ card()?.fromZoneCode || 'its from zone' }}, gets the same rate. If the customer has a direct rate for that route, the direct rate is used. On for every customer; untick to stop it for this one.</small></span></label>
          }
          @if (canWriteHead()) {
            <div class="bar"><app-button icon="save" [loading]="saving()" (pressed)="saveHead()">{{ isCreate() ? 'Create Rate Card' : 'Save Card' }}</app-button></div>
          }
        </app-card>

        @if (card(); as c) {
          <app-card title="Rates" [subtitle]="c.laneCount + ' lane(s). A lane is every weight slab of one place, service type and package type. The rate for a city is used first, then for its state, then for the to zone.'">
            @if (c.lanes.length === 0) {
              <p class="empty">No rates yet. Add the first lane below.</p>
            } @else {
              <div class="flt">
                <label>To zone
                  <select [value]="fZone()" (change)="fZone.set($any($event.target).value)">
                    <option value="">All zones</option>
                    @for (z of zoneFilterOpts(); track z.value) { <option [value]="z.value">{{ z.label }}</option> }
                  </select></label>
                <label>Service
                  <select [value]="fService()" (change)="fService.set($any($event.target).value)">
                    <option value="">All services</option>
                    @for (z of serviceFilterOpts(); track z.value) { <option [value]="z.value">{{ z.label }}</option> }
                  </select></label>
                <label>Package
                  <select [value]="fPackage()" (change)="fPackage.set($any($event.target).value)">
                    <option value="">All packages</option>
                    @for (z of packageFilterOpts(); track z.value) { <option [value]="z.value">{{ z.label }}</option> }
                  </select></label>
                @if (fZone() || fService() || fPackage()) { <button type="button" class="lnk" (click)="clearFilters()">Clear filters</button> }
                <span class="flt__n">{{ rows().length }} rate(s) shown</span>
              </div>

              @if (canUpdate()) {
                <div class="bulk">
                  <strong>Change all {{ rows().length }} shown at once</strong>
                  <select [value]="bulkMode()" (change)="bulkMode.set($any($event.target).value)" aria-label="How to change">
                    <option value="PCT_UP">Increase by %</option><option value="PCT_DOWN">Decrease by %</option>
                    <option value="ADD">Add ₹</option><option value="SUB">Subtract ₹</option><option value="SET">Set to ₹</option>
                  </select>
                  <input type="number" min="0" step="0.5" [value]="bulkValue()" (input)="bulkValue.set($any($event.target).valueAsNumber)" aria-label="Amount" />
                  <select [value]="bulkType()" (change)="bulkType.set($any($event.target).value)" aria-label="Which slabs">
                    <option value="ALL">Fixed + per-kg rates</option><option value="FIXED">Fixed rates only</option><option value="PER_EXTRA_KG">Per-kg rates only</option>
                  </select>
                  <app-button variant="stroked" icon="bolt" [disabled]="rows().length === 0 || !(bulkValue() >= 0)" (pressed)="applyBulk()">Apply</app-button>
                </div>
              }

              <div class="scroll">
                <table class="tbl">
                  <thead><tr><th>From zone</th><th>To zone</th><th>City / District / State</th><th>Service</th><th>Package</th><th>Weight (kg)</th><th>Type</th><th class="num">Rate ₹</th><th></th></tr></thead>
                  <tbody>
                    @for (r of rows(); track r.key) {
                      <tr [class.chg]="isChanged(r)">
                        <td data-from-zone>{{ card()?.fromZoneCode }}</td><td>{{ r.lane.toZoneCode }}</td><td>{{ placeLabel(r.lane.toStateName, r.lane.toCityName, r.lane.toDistrictName) }}</td><td>{{ r.lane.serviceTypeCode }}</td><td>{{ r.lane.packageTypeCode }}</td>
                        <td>{{ weightLabel(r.slab) }}</td>
                        <td>{{ r.slab.rateType === 'FIXED' ? 'Fixed' : r.slab.rateType === 'PER_BOX' ? 'Per box' : '+ per ' + (r.slab.stepKg && Number(r.slab.stepKg) !== 1 ? r.slab.stepKg + ' kg' : 'kg') }}</td>
                        <td class="num">
                          @if (canUpdate()) {
                            <input class="cell" type="number" min="0" step="0.5" [value]="rateOf(r)" (input)="setRate(r, $any($event.target).valueAsNumber)" [attr.aria-label]="'Rate ' + (r.lane.toCityName || r.lane.toDistrictName || r.lane.toStateName || r.lane.toZoneCode) + ' ' + weightLabel(r.slab)" />
                          } @else { {{ rateOf(r) }} }
                        </td>
                        <td class="act">
                          @if (isChanged(r)) { <button type="button" class="ico" aria-label="Undo" title="Undo" (click)="undo(r)"><mat-icon>undo</mat-icon></button> }
                        </td>
                      </tr>
                    }
                    @if (rows().length === 0) { <tr><td colspan="9" class="empty">No rates match these filters.</td></tr> }
                  </tbody>
                </table>
              </div>

              @if (canUpdate() && changedCount() > 0) {
                <div class="savebar">
                  <span><strong>{{ changedCount() }}</strong> rate(s) changed in {{ changedLanes().length }} lane(s) — not saved yet.</span>
                  <app-button variant="stroked" (pressed)="discardChanges()">Discard</app-button>
                  <app-button icon="save" [loading]="savingBulk()" (pressed)="saveChanges()">Save {{ changedCount() }} change(s)</app-button>
                </div>
              }

              <h3 class="text-h3 lanes__h">Lanes</h3>
              <div class="wide"><table class="tbl">
                <thead><tr><th>From zone</th><th>To zone</th><th>City / District / State</th><th>Service</th><th>Package</th><th>Slabs</th><th></th></tr></thead>
                <tbody>
                  @for (l of c.lanes; track laneKey(l)) {
                    <tr [class.sel]="editingLane() === laneKey(l)">
                      <td data-from-zone>{{ c.fromZoneCode }}</td><td>{{ l.toZoneCode }}</td><td>{{ placeLabel(l.toStateName, l.toCityName, l.toDistrictName) }}</td><td>{{ l.serviceTypeCode }}</td><td>{{ l.packageTypeCode }}</td>
                      <td class="slabs">{{ slabSummary(l) }}</td>
                      <td class="act">
                        <button type="button" class="ico" aria-label="Edit lane" (click)="editLane(l)"><mat-icon>edit</mat-icon></button>
                        @if (canUpdate()) { <button type="button" class="ico" aria-label="Remove lane" (click)="removeLane(l)"><mat-icon>delete</mat-icon></button> }
                      </td>
                    </tr>
                  }
                </tbody>
              </table></div>
            }

            @if (canUpdate()) {
              <div class="editor">
                <h3 class="text-h3">{{ laneTitle() }}</h3>
                <div class="grid grid--3">
                  <app-select [control]="laneTo" label="To zone" [options]="toZoneOpts()" placeholder="Select a to zone" />
                  <app-select [control]="laneService" label="Service type" [options]="serviceOpts()" placeholder="Select" />
                  <app-select [control]="lanePackage" label="Package type" [options]="packageOpts()" placeholder="Select" />
                </div>
                @if (lanePlace(); as p) {
                  <p class="hint" data-lane-place>These rates are for {{ placeLabel(p.toStateName, p.toCityName, p.toDistrictName) }} only.</p>
                } @else if (!editingLane()) {
                  <div class="grid grid--3">
                    <app-select [control]="laneState" label="State (optional)" [options]="stateOpts()" [allowEmpty]="true" emptyLabel="Whole to zone" placeholder="Whole to zone" />
                    @if (laneState.value) {
                      <app-select [control]="laneDistrict" label="District (optional)" [options]="districtOpts()" [allowEmpty]="true" emptyLabel="Whole state" placeholder="Whole state" />
                    }
                    @if (laneDistrict.value) {
                      <app-select [control]="laneCity" label="City (optional)" [options]="cityOpts()" [allowEmpty]="true" emptyLabel="Whole district" placeholder="Whole district" />
                    }
                  </div>
                }
                <div class="slab slab--head"><span>From kg</span><span>To kg</span><span>Type</span><span>Rate</span><span>Step kg</span><span></span></div>
                @for (g of slabs.controls; track g; let i = $index) {
                  <div class="slab">
                    <app-input [control]="g.controls.weightFromKg" type="number" [min]="0" [step]="0.001" />
                    <app-input [control]="g.controls.weightToKg" type="number" [min]="0" [step]="0.001" />
                    <app-select [control]="g.controls.rateType" [options]="slabTypeOpts" />
                    <app-input [control]="g.controls.rate" type="number" [min]="0" [step]="1" />
                    @if (g.controls.rateType.value === 'PER_EXTRA_KG') {
                      <app-input [control]="g.controls.stepKg" type="number" [min]="0.001" [step]="0.5" placeholder="1" />
                    } @else { <span class="muted">—</span> }
                    <button type="button" class="ico" aria-label="Remove slab" [disabled]="slabs.length === 1" (click)="slabs.removeAt(i)"><mat-icon>close</mat-icon></button>
                  </div>
                }
                <p class="hint">Fixed: the rate is the freight. Per extra kg: the fixed slab before it, plus the rate for each step (Step kg: 0.5 for Documents, 1 for others) or part of one above it. E.g. 40 fixed to 0.5 kg + 100 per 0.5 kg: 1.5 kg = 40 + 100 + 100.</p>
                <div class="bar">
                  <app-button variant="stroked" icon="add" (pressed)="addSlab()">Add slab</app-button>
                  @if (editingLane()) { <app-button variant="stroked" (pressed)="resetLane()">Cancel</app-button> }
                  <app-button icon="save" [loading]="savingLane()" [disabled]="!canSaveLane()" (pressed)="saveLane()">Save lane</app-button>
                </div>
              </div>
            }
          </app-card>

          @if (canUpdate()) {
            <app-card title="Import from Excel" subtitle="The cash-booking sheet: From zone, To zone, State, District, City, Mode, Product, Applicable From, Weight From, Weight To, Rate, Rate Type. Preview first; the import is all or nothing and replaces only the lanes in the sheet.">
              <div class="imp">
                <input #fileInput type="file" accept=".xlsx,.xls" (change)="pickFile($event)" hidden />
                <app-button variant="stroked" icon="upload_file" (pressed)="fileInput.click()">{{ importFile() ? importFile()!.name : 'Choose file' }}</app-button>
                <app-button variant="stroked" icon="preview" [disabled]="!importFile()" [loading]="previewing()" (pressed)="previewImport()">Preview</app-button>
                @if (importPreview(); as p) {
                  <app-button icon="file_download_done" [disabled]="p.errors.length > 0 || p.lanes.length === 0" [loading]="importing()" (pressed)="runImport()">Import {{ p.lanes.length }} lane(s)</app-button>
                }
              </div>
              @if (importPreview(); as p) {
                <p class="imp__sum">{{ p.rowsRead }} rows read · {{ p.duplicateRows }} repeated · {{ p.skippedRows }} skipped · <strong>{{ p.lanes.length }} lanes</strong>
                  ({{ newLanes(p) }} new, {{ p.lanes.length - newLanes(p) }} replace existing)@if (p.errors.length) { · <span class="bad">{{ p.errors.length }} problem(s) to fix</span> }</p>
                @for (w of p.warnings; track $index) { <p class="imp__warn"><mat-icon>info</mat-icon> {{ w.message }}</p> }
                @if (p.errors.length) {
                  <table class="tbl">
                    <thead><tr><th>Row</th><th>Problem</th></tr></thead>
                    <tbody>@for (e of p.errors; track $index) { <tr><td>{{ e.row ?? '—' }}</td><td class="bad">{{ e.message }}</td></tr> }</tbody>
                  </table>
                }
                <table class="tbl">
                  <thead><tr><th>From zone</th><th>To zone</th><th>City / District / State</th><th>Service</th><th>Package</th><th>Slabs</th><th></th></tr></thead>
                  <tbody>
                    @for (l of p.lanes; track $index) {
                      <tr><td data-from-zone>{{ p.fromZoneCode || card()?.fromZoneCode }}</td><td>{{ l.toZoneCode }}</td><td>{{ placeLabel(l.stateName, l.cityName, l.districtName) }}</td><td>{{ l.serviceTypeCode }}</td><td>{{ l.packageTypeCode }}</td><td class="slabs">{{ l.summary }}</td>
                        <td>{{ l.replaces ? 'Replaces' : 'New' }}</td></tr>
                    }
                  </tbody>
                </table>
              }
            </app-card>
          }

          <app-card title="Charges" subtitle="Added on top of freight. Per charge code the most specific rule wins: one for a to zone beats one for a service type, which beats one for all.">
            @if (c.charges.length === 0) {
              <p class="empty">No charges yet — fuel, hamali, docket, COD, FOV, ODA…</p>
            } @else {
              <table class="tbl">
                <thead><tr><th>Code</th><th>Name</th><th>Applies to</th><th>When</th><th>How</th><th>Min / Max</th><th>GST</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  @for (ch of c.charges; track ch.id) {
                    <tr [class.sel]="editingCharge() === ch.id">
                      <td>{{ ch.code }}</td><td>{{ ch.name }}</td><td>{{ chargeScope(ch) }}</td><td>{{ appliesLabel(ch.appliesWhen) }}</td>
                      <td>{{ chargeHow(ch) }}</td>
                      <td>{{ ch.minAmount ?? '—' }} / {{ ch.maxAmount ?? '—' }}</td>
                      <td>{{ ch.taxable ? 'Yes' : 'No' }}</td>
                      <td><app-status-badge [value]="ch.status" [label]="ch.status === 'ACTIVE' ? 'Active' : 'Inactive'" /></td>
                      <td class="act">
                        <button type="button" class="ico" aria-label="Edit charge" (click)="editCharge(ch)"><mat-icon>edit</mat-icon></button>
                        @if (canUpdate()) { <button type="button" class="ico" aria-label="Remove charge" (click)="removeCharge(ch)"><mat-icon>delete</mat-icon></button> }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }

            @if (canUpdate()) {
              <div class="editor">
                <h3 class="text-h3">{{ editingCharge() ? 'Edit charge' : 'Add a charge' }}</h3>
                <div class="grid grid--3">
                  <app-input [control]="charge.controls.code" label="Code" placeholder="FUEL, HAMALI, DOCKET…" [maxLength]="30" />
                  <app-input [control]="charge.controls.name" label="Name (printed)" placeholder="Fuel surcharge" [maxLength]="100" />
                  <app-select [control]="charge.controls.calcMethod" label="Worked out as" [options]="calcOpts" />
                  <app-input [control]="charge.controls.value" [label]="valueLabel()" type="number" [min]="0" [step]="0.5" />
                  <app-input [control]="charge.controls.minAmount" label="Minimum (optional)" type="number" [min]="0" />
                  <app-input [control]="charge.controls.maxAmount" label="Maximum (optional)" type="number" [min]="0" />
                  <app-select [control]="charge.controls.appliesWhen" label="Applies" [options]="appliesOpts" />
                  <app-select [control]="charge.controls.toZoneId" label="Only to zone" [options]="toZoneOpts()" [allowEmpty]="true" emptyLabel="All zones" placeholder="All zones" />
                  <app-select [control]="charge.controls.serviceTypeId" label="Only service type" [options]="serviceOpts()" [allowEmpty]="true" emptyLabel="All" placeholder="All" />
                  <app-select [control]="charge.controls.packageTypeId" label="Only package type" [options]="packageOpts()" [allowEmpty]="true" emptyLabel="All" placeholder="All" />
                  <app-input [control]="charge.controls.displayOrder" label="Print order" type="number" [min]="0" />
                  <app-select [control]="charge.controls.status" label="Status" [options]="statusOpts" />
                </div>
                <label class="chk"><input type="checkbox" [checked]="charge.controls.taxable.value" (change)="charge.controls.taxable.setValue(!charge.controls.taxable.value)" /> GST is charged on this charge</label>
                <div class="bar">
                  @if (editingCharge()) { <app-button variant="stroked" (pressed)="resetCharge()">Cancel</app-button> }
                  <app-button icon="save" [loading]="savingCharge()" (pressed)="saveCharge()">{{ editingCharge() ? 'Save charge' : 'Add charge' }}</app-button>
                </div>
              </div>
            }
          </app-card>
        }

        <div class="bar"><app-button variant="stroked" (pressed)="back()">Back</app-button></div>
      }
    </div>
  `,
  styles: [`
    .wide { overflow-x: auto; }
    .grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:16px 20px; align-items:end; }
    .grid--3 { margin-bottom:12px; }
    .rev { display:flex; gap:10px; align-items:flex-start; margin-top:16px; font:400 16px var(--font-sans); color:var(--content-fg); cursor:pointer; }
    .rev input { width:18px; height:18px; margin-top:2px; flex:none; accent-color:var(--brand-600); }
    .rev small { display:block; margin-top:2px; font-size:14px; color:var(--content-muted); }
    .bar { display:flex; justify-content:flex-end; gap:10px; margin-top:12px; }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:16px; }
    .tbl { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); margin-bottom:16px; }
    .tbl th { text-align:left; font-weight:600; color:var(--content-muted); padding:8px; border-bottom:1px solid var(--surface-border); }
    .tbl td { padding:8px; border-bottom:1px solid var(--surface-border); vertical-align:middle; }
    .tbl tr.sel td { background:var(--surface-muted); }
    .tbl .slabs { color:var(--content-muted); }
    .flt { display:flex; flex-wrap:wrap; gap:12px 16px; align-items:end; margin-bottom:12px; }
    .flt label { display:flex; flex-direction:column; gap:4px; font:600 15px var(--font-sans); color:var(--content-muted); }
    .flt select, .bulk select, .bulk input { height:36px; border:1px solid var(--surface-border); border-radius:8px; padding:0 10px; background:var(--surface-card, #fff); color:var(--content-fg); font:400 17px var(--font-sans); }
    .flt__n { margin-left:auto; font:400 16px var(--font-sans); color:var(--content-muted); }
    .lnk { border:0; background:transparent; color:var(--brand-primary, #c8102e); cursor:pointer; font:600 16px var(--font-sans); padding:8px 0; }
    .bulk { display:flex; flex-wrap:wrap; gap:10px; align-items:center; padding:12px; margin-bottom:12px; border:1px dashed var(--surface-border); border-radius:12px; background:var(--surface-muted); font:400 17px var(--font-sans); }
    .bulk input { width:100px; }
    .scroll { max-height:480px; overflow:auto; margin-bottom:12px; border:1px solid var(--surface-border); border-radius:8px; }
    .scroll .tbl { margin:0; }
    .scroll thead th { position:sticky; top:0; background:var(--surface-card, #fff); z-index:1; }
    .num { text-align:right; }
    .cell { width:96px; height:32px; text-align:right; border:1px solid var(--surface-border); border-radius:6px; padding:0 8px; background:transparent; color:var(--content-fg); font:400 16px var(--font-sans); }
    .cell:focus { outline:2px solid var(--brand-primary, #c8102e); outline-offset:-1px; }
    .tbl tr.chg td { background:color-mix(in srgb, #f59e0b 14%, transparent); }
    .tbl tr.chg .cell { border-color:#f59e0b; font-weight:600; }
    .savebar { position:sticky; bottom:0; display:flex; gap:10px; align-items:center; justify-content:flex-end; padding:12px; margin-bottom:16px; border:1px solid #f59e0b; border-radius:12px; background:var(--surface-card, #fff); font:400 17px var(--font-sans); }
    .savebar span { margin-right:auto; }
    .lanes__h { margin:8px 0; }
    .act { text-align:right; white-space:nowrap; }
    .ico { border:0; background:transparent; cursor:pointer; color:var(--content-muted); display:inline-flex; padding:4px; border-radius:8px; }
    .ico:hover:not([disabled]) { background:var(--surface-muted); color:var(--content-fg); }
    .ico[disabled] { opacity:.4; cursor:default; }
    .editor { border-top:1px solid var(--surface-border); padding-top:16px; }
    .editor h3 { margin:0 0 12px; }
    .slab { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) minmax(0,1.2fr) minmax(0,1fr) minmax(0,0.8fr) 32px; gap:10px; align-items:center; margin-bottom:8px; }
    .slab--head { font:600 15px var(--font-sans); color:var(--content-muted); }
    .muted { color:var(--content-muted); text-align:center; }
    .hint { font:400 15px var(--font-sans); color:var(--content-muted); margin:4px 0 0; }
    .imp { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
    .imp__sum { font:400 17px var(--font-sans); margin:12px 0 8px; }
    .imp__warn { display:flex; align-items:center; gap:6px; font:400 16px var(--font-sans); color:var(--content-muted); margin:4px 0; }
    .imp__warn mat-icon { font-size:18px; width:18px; height:18px; }
    .bad { color:var(--danger); }
    .chk { display:flex; align-items:center; gap:8px; font:400 17px var(--font-sans); margin-top:8px; }
    @media (max-width:900px){ .grid { grid-template-columns:1fr; } .slab { grid-template-columns:1fr 1fr; } }
  `]
})
export class RateCardForm implements OnInit {
  private readonly service = inject(ZoneTariffService);
  private readonly masters = inject(MasterDataService);
  private readonly geo = inject(CustomerService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly confirm = inject(DialogService);

  private readonly cardId = this.route.snapshot.paramMap.get('id');
  protected readonly isCreate = computed(() => !this.cardId);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly savingLane = signal(false);
  protected readonly savingBulk = signal(false);
  protected readonly fZone = signal('');
  protected readonly fService = signal('');
  protected readonly fPackage = signal('');
  protected readonly bulkMode = signal<'PCT_UP' | 'PCT_DOWN' | 'ADD' | 'SUB' | 'SET'>('PCT_UP');
  protected readonly bulkValue = signal<number>(10);
  protected readonly bulkType = signal<'ALL' | 'FIXED' | 'PER_EXTRA_KG'>('ALL');
  /** Rates edited on screen and not saved yet, by row key. */
  private readonly edits = signal<ReadonlyMap<string, number>>(new Map());
  protected readonly Number = Number;
  protected readonly savingCharge = signal(false);
  protected readonly card = signal<RateCard | null>(null);
  protected readonly editingLane = signal<string | null>(null);
  protected readonly editingCharge = signal<string | null>(null);

  /** The lane form's heading, with the saved card's from zone: a lane always starts there. */
  protected readonly laneTitle = computed(() => laneHeading(!!this.editingLane(), this.card()?.fromZoneCode));
  protected readonly fromZoneOpts = signal<SelectOption[]>([]);
  protected readonly toZoneOpts = signal<SelectOption[]>([]);
  protected readonly serviceOpts = signal<SelectOption[]>([]);
  protected readonly packageOpts = signal<SelectOption[]>([]);
  protected readonly roundingOpts = ROUNDING_OPTS;
  protected readonly appliesOpts = APPLIES_OPTS;
  protected readonly calcOpts = CALC_OPTS;
  protected readonly slabTypeOpts = SLAB_TYPE_OPTS;
  protected readonly statusOpts = STATUS_OPTS;

  protected readonly head = new FormGroup({
    code: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(30)] }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
    fromZoneId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    effectiveFrom: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    effectiveTo: new FormControl('', { nonNullable: true }),
    gstPercent: new FormControl<number | null>(18),
    volumetricDivisor: new FormControl<number | null>(null),
    reversePickup: new FormControl(false, { nonNullable: true }),
    totalRounding: new FormControl<string>('NEAREST_RUPEE', { nonNullable: true }),
    description: new FormControl('', { nonNullable: true })
  });

  protected readonly laneTo = new FormControl<string>('', { nonNullable: true });
  protected readonly laneService = new FormControl<string>('', { nonNullable: true });
  protected readonly lanePackage = new FormControl<string>('', { nonNullable: true });
  protected readonly laneState = new FormControl<string>('', { nonNullable: true });
  protected readonly laneDistrict = new FormControl<string>('', { nonNullable: true });
  protected readonly laneCity = new FormControl<string>('', { nonNullable: true });
  protected readonly stateOpts = signal<SelectOption[]>([]);
  protected readonly districtOpts = signal<SelectOption[]>([]);
  protected readonly cityOpts = signal<SelectOption[]>([]);
  /** The city, district or state of the lane being edited: fixed, since another place is another lane. */
  protected readonly lanePlace = signal<LanePlace | null>(null);
  protected readonly placeLabel = placeLabel;
  protected readonly slabs = new FormArray<SlabGroup>([]);

  protected readonly charge = new FormGroup({
    code: new FormControl('', { nonNullable: true }),
    name: new FormControl('', { nonNullable: true }),
    calcMethod: new FormControl<string>('PERCENT_OF_FREIGHT', { nonNullable: true }),
    value: new FormControl<number | null>(null),
    minAmount: new FormControl<number | null>(null),
    maxAmount: new FormControl<number | null>(null),
    appliesWhen: new FormControl<string>('ALWAYS', { nonNullable: true }),
    toZoneId: new FormControl<string>('', { nonNullable: true }),
    serviceTypeId: new FormControl<string>('', { nonNullable: true }),
    packageTypeId: new FormControl<string>('', { nonNullable: true }),
    displayOrder: new FormControl<number | null>(0),
    status: new FormControl<string>('ACTIVE', { nonNullable: true }),
    taxable: new FormControl<boolean>(true, { nonNullable: true })
  });
  private readonly calcTick = signal('PERCENT_OF_FREIGHT');
  protected readonly importFile = signal<File | null>(null);
  protected readonly importPreview = signal<TariffImportResult | null>(null);
  protected readonly previewing = signal(false);
  protected readonly importing = signal(false);

  protected readonly canCreate = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['TARIFF_CREATE'] }));
  protected readonly canUpdate = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['TARIFF_UPDATE'] }));
  protected readonly canDelete = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['TARIFF_DELETE'] }));
  protected readonly canWriteHead = computed(() => this.isCreate() ? this.canCreate() : this.canUpdate());

  protected readonly valueLabel = computed(() => {
    switch (this.calcTick() as ChargeCalcMethod) {
      case 'FLAT': return 'Amount';
      case 'PERCENT_OF_FREIGHT': return '% of freight';
      case 'PER_KG': return 'Amount per kg';
      case 'PER_PIECE': return 'Amount per piece';
      case 'PERCENT_OF_VALUE': return '% of declared value';
    }
  });

  ngOnInit(): void {
    this.breadcrumb.set([
      { label: 'Zone Tariff' }, { label: 'Rate Cards', route: '/zone-tariff/rate-cards' }, { label: this.isCreate() ? 'New' : 'Rates' }
    ]);
    this.service.zones().subscribe((zs) => {
      const opt = (z: { id: string; code: string; name: string }) => ({ value: z.id, label: `${z.code} — ${z.name}` });
      this.fromZoneOpts.set(zs.filter((z) => z.usage !== 'TO').map(opt));
      this.toZoneOpts.set(zs.filter((z) => z.usage !== 'FROM').map(opt));
    });
    this.masters.options('service-types').subscribe((o) => this.serviceOpts.set(o));
    this.masters.options('package-types').subscribe((o) => this.packageOpts.set(o));
    this.charge.controls.calcMethod.valueChanges.subscribe((v) => this.calcTick.set(v));
    this.lanePackage.valueChanges.subscribe(() => this.onLanePackage());
    const opts = (list: { id: string; label: string }[]): SelectOption[] => list.map((o) => ({ value: o.id, label: o.label }));
    this.geo.countries().pipe(switchMap((cs) => cs.length ? this.geo.states(cs[0].id) : of([])))
      .subscribe((s) => this.stateOpts.set(opts(s)));
    // switchMap: a slow list for a state or district picked before must not replace the current one's.
    this.laneState.valueChanges.pipe(
      tap(() => { this.laneDistrict.setValue(''); this.districtOpts.set([]); }),
      switchMap((id) => id ? this.geo.districts(id) : of([]))).subscribe((d) => this.districtOpts.set(opts(d)));
    this.laneDistrict.valueChanges.pipe(
      tap(() => { this.laneCity.setValue(''); this.cityOpts.set([]); }),
      switchMap((id) => id ? this.geo.cities(id) : of([]))).subscribe((c) => this.cityOpts.set(opts(c)));
    this.resetLane();
    if (this.isCreate()) {
      this.head.controls.effectiveFrom.setValue(new Date().toISOString().slice(0, 10));
      this.loading.set(false);
    } else {
      this.service.card(this.cardId!).subscribe({
        next: (c) => {
          if (c.customerId) {
            this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Rate', route: '/business-customer/rates' }, { label: 'Rates' }]);
          }
          this.setCard(c, true); this.loading.set(false);
        },
        error: () => { this.card.set(null); this.loading.set(false); }
      });
    }
    if (!this.canWriteHead()) this.head.disable();
  }

  private setCard(c: RateCard, fillHead = false): void {
    this.card.set(c);
    if (fillHead) {
      // The API leaves empty fields out of its JSON, so every optional one needs its own default here.
      this.head.setValue({
        code: c.code, name: c.name, fromZoneId: c.fromZoneId, effectiveFrom: c.effectiveFrom, effectiveTo: c.effectiveTo ?? '',
        gstPercent: c.gstPercent ?? null, volumetricDivisor: c.volumetricDivisor ?? null,
        totalRounding: c.totalRounding ?? 'NEAREST_RUPEE', description: c.description ?? '', reversePickup: !!c.reversePickup
      });
    }
  }

  // ---------------------------------------------------------------- header

  protected saveHead(): void {
    this.head.markAllAsTouched();
    if (this.head.invalid) { this.notify.error('Fill in the code, name, from zone and start date.'); return; }
    const v = this.head.getRawValue();
    const body = {
      code: v.code.trim(), name: v.name.trim(), fromZoneId: v.fromZoneId, effectiveFrom: v.effectiveFrom,
      effectiveTo: v.effectiveTo || null, gstPercent: v.gstPercent, volumetricDivisor: v.volumetricDivisor || null,
      totalRounding: v.totalRounding as TotalRounding, description: v.description.trim() || null,
      version: this.card()?.version ?? null,
      ...(this.card()?.customerId ? { reversePickup: v.reversePickup } : {})
    };
    this.saving.set(true);
    const fail = (e: HttpErrorResponse) => { this.saving.set(false); this.notify.error(e.error?.message ?? 'Could not save the rate card.'); };
    if (this.isCreate()) {
      this.service.createCard(body).subscribe({
        next: (c) => { this.saving.set(false); this.notify.success('Rate card created. Add its rates, then activate it.'); this.router.navigate(['/zone-tariff/rate-cards', c.id]); },
        error: fail
      });
    } else {
      this.service.updateCard(this.cardId!, body).subscribe({
        next: (c) => { this.saving.set(false); this.setCard(c); this.notify.success('Rate card saved.'); },
        error: fail
      });
    }
  }

  protected toggle(): void {
    const c = this.card()!;
    const call = c.status === 'ACTIVE' ? this.service.deactivateCard(c.id) : this.service.activateCard(c.id);
    call.subscribe({
      next: (n) => { this.setCard(n); this.notify.success(n.status === 'ACTIVE' ? 'Rate card activated.' : 'Rate card deactivated.'); },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not change the status.')
    });
  }

  protected remove(): void {
    const c = this.card()!;
    this.confirm.confirm({
      title: 'Delete rate card?', message: `"${c.code}" with all its rates and charges will be removed.`, confirmLabel: 'Delete', danger: true
    }).subscribe((ok) => {
      if (!ok) return;
      this.service.deleteCard(c.id).subscribe({
        next: () => { this.notify.success('Rate card deleted.'); this.back(); },
        error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not delete the rate card.')
      });
    });
  }

  // ------------------------------------------------- rates grid (filter, edit in place, bulk change)

  protected readonly rows = computed<GridRow[]>(() => {
    const c = this.card();
    if (!c) return [];
    const z = this.fZone(), sv = this.fService(), pk = this.fPackage();
    return c.lanes
      .filter((l) => (!z || l.toZoneId === z) && (!sv || l.serviceTypeId === sv) && (!pk || l.packageTypeId === pk))
      .flatMap((lane) => lane.slabs.map((slab, i) => ({ key: `${this.laneKey(lane)}:${i}`, lane, slab, index: i })));
  });

  private distinct(pick: (l: RateLane) => [string, string | null]): SelectOption[] {
    const seen = new Map<string, string>();
    (this.card()?.lanes ?? []).forEach((l) => { const [id, code] = pick(l); seen.set(id, code ?? id); });
    return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }
  protected readonly zoneFilterOpts = computed(() => this.distinct((l) => [l.toZoneId, l.toZoneCode]));
  protected readonly serviceFilterOpts = computed(() => this.distinct((l) => [l.serviceTypeId, l.serviceTypeCode]));
  protected readonly packageFilterOpts = computed(() => this.distinct((l) => [l.packageTypeId, l.packageTypeCode]));

  protected clearFilters(): void { this.fZone.set(''); this.fService.set(''); this.fPackage.set(''); }

  protected weightLabel(s: RateSlab): string {
    const n = (x: number) => String(Number(x));
    return s.rateType === 'PER_EXTRA_KG' ? `${n(s.weightFromKg)} – ${n(s.weightToKg)}` : `up to ${n(s.weightToKg)}`;
  }

  protected rateOf(r: GridRow): number { return this.edits().get(r.key) ?? Number(r.slab.rate); }
  protected isChanged(r: GridRow): boolean { return this.edits().has(r.key); }

  protected setRate(r: GridRow, v: number): void {
    if (isNaN(v) || v < 0) return;
    this.putEdit(r, Math.round(v * 100) / 100);
  }

  private putEdit(r: GridRow, v: number): void {
    const next = new Map(this.edits());
    if (v === Number(r.slab.rate)) next.delete(r.key); else next.set(r.key, v);
    this.edits.set(next);
  }

  protected undo(r: GridRow): void { const next = new Map(this.edits()); next.delete(r.key); this.edits.set(next); }

  protected applyBulk(): void {
    const v = this.bulkValue(), mode = this.bulkMode(), type = this.bulkType();
    if (!(v >= 0)) return;
    const next = new Map(this.edits());
    for (const r of this.rows()) {
      if (type !== 'ALL' && r.slab.rateType !== type) continue;
      const cur = next.get(r.key) ?? Number(r.slab.rate);
      const raw = mode === 'PCT_UP' ? cur * (1 + v / 100) : mode === 'PCT_DOWN' ? cur * (1 - v / 100)
        : mode === 'ADD' ? cur + v : mode === 'SUB' ? cur - v : v;
      const out = Math.max(0, Math.round(raw * 100) / 100);
      if (out === Number(r.slab.rate)) next.delete(r.key); else next.set(r.key, out);
    }
    this.edits.set(next);
  }

  protected readonly changedCount = computed(() => this.edits().size);

  protected changedLanes(): RateLane[] {
    const keys = new Set([...this.edits().keys()].map((k) => k.slice(0, k.lastIndexOf(':'))));
    return (this.card()?.lanes ?? []).filter((l) => keys.has(this.laneKey(l)));
  }

  protected discardChanges(): void { this.edits.set(new Map()); }

  /** One request per changed lane (the API replaces a lane's slabs whole); the last answer is the refreshed card. */
  protected saveChanges(): void {
    const lanes = this.changedLanes();
    if (lanes.length === 0) return;
    const edits = this.edits();
    this.savingBulk.set(true);
    const calls = lanes.map((l) => this.service.saveLane(this.cardId!, {
      toZoneId: l.toZoneId, toStateId: l.toStateId ?? null, toDistrictId: l.toDistrictId ?? null, toCityId: l.toCityId ?? null,
      serviceTypeId: l.serviceTypeId, packageTypeId: l.packageTypeId,
      slabs: l.slabs.map((s, i) => ({
        weightFromKg: Number(s.weightFromKg), weightToKg: Number(s.weightToKg), rateType: s.rateType,
        rate: edits.get(`${this.laneKey(l)}:${i}`) ?? Number(s.rate), stepKg: s.stepKg
      }))
    }));
    concat(...calls).pipe(toArray()).subscribe({
      next: (cards) => {
        this.savingBulk.set(false); this.edits.set(new Map());
        this.setCard(cards[cards.length - 1]);
        this.notify.success(`Saved ${edits.size} rate(s) in ${lanes.length} lane(s).`);
      },
      error: (e: HttpErrorResponse) => {
        this.savingBulk.set(false);
        this.notify.error((e.error?.message ?? 'Could not save the rates.') + ' Your changes are still on screen.');
      }
    });
  }

  // ----------------------------------------------------------------- lanes

  protected laneKey(l: RateLane): string {
    return `${l.toCityId || l.toDistrictId || l.toStateId || l.toZoneId}:${l.serviceTypeId}:${l.packageTypeId}`;
  }

  protected slabSummary(l: RateLane): string {
    const n = (x: number) => String(Number(x));
    return l.slabs.map((s) => s.rateType === 'FIXED' ? `≤${n(s.weightToKg)} kg ${n(s.rate)}`
      : s.rateType === 'PER_BOX' ? `≤${n(s.weightToKg)} kg ${n(s.rate)}/box`
      : `+${n(s.rate)}/${s.stepKg && Number(s.stepKg) !== 1 ? n(s.stepKg) + ' kg' : 'kg'} to ${n(s.weightToKg)} kg`).join(' · ');
  }

  private slabGroup(s: RateSlab): SlabGroup {
    return new FormGroup({
      weightFromKg: new FormControl<number | null>(s.weightFromKg),
      weightToKg: new FormControl<number | null>(s.weightToKg),
      rateType: new FormControl<string>(s.rateType, { nonNullable: true }),
      rate: new FormControl<number | null>(s.rate),
      stepKg: new FormControl<number | null>(s.stepKg)
    });
  }

  protected addSlab(): void {
    const last = this.slabs.at(this.slabs.length - 1)?.getRawValue();
    const from = last?.weightToKg != null ? Math.round((Number(last.weightToKg) + 0.001) * 1000) / 1000 : 0.001;
    this.slabs.push(this.slabGroup({ weightFromKg: from, weightToKg: from + 1, rateType: 'PER_EXTRA_KG', rate: 0,
      stepKg: this.laneIsDocument() ? 0.5 : 1 }));
  }

  /** The chosen lane package type: true Document, false Non Document, null not chosen yet. */
  private laneIsDocument(): boolean | null {
    const opt = this.packageOpts().find((o) => String(o.value) === this.lanePackage.value);
    return opt ? isDocumentPackage(opt.label) : null;
  }

  /** A new lane whose slabs are still untouched follows its package type's steps (500 g Document, 1 kg otherwise). */
  protected onLanePackage(): void {
    if (this.editingLane() || this.slabs.dirty) return;
    this.slabs.clear();
    defaultSlabs(this.laneIsDocument()).forEach((s) => this.slabs.push(this.slabGroup(s)));
  }

  protected editLane(l: RateLane): void {
    this.editingLane.set(this.laneKey(l));
    this.lanePlace.set(l.toStateId || l.toCityId ? l : null);
    this.laneState.setValue('');
    this.laneTo.setValue(l.toZoneId); this.laneService.setValue(l.serviceTypeId); this.lanePackage.setValue(l.packageTypeId);
    this.slabs.clear();
    l.slabs.forEach((s) => this.slabs.push(this.slabGroup(s)));
  }

  protected resetLane(): void {
    this.editingLane.set(null);
    this.lanePlace.set(null);
    this.laneState.setValue('');
    this.laneTo.setValue(''); this.laneService.setValue(''); this.lanePackage.setValue('');
    this.slabs.clear();
    defaultSlabs().forEach((s) => this.slabs.push(this.slabGroup(s)));
    this.slabs.markAsPristine();
  }

  protected canSaveLane(): boolean {
    return !!this.laneTo.value && !!this.laneService.value && !!this.lanePackage.value;
  }

  protected saveLane(): void {
    if (!this.canSaveLane()) return;
    const place = this.lanePlace();
    const slabs = this.slabs.getRawValue().map((s) => ({
      weightFromKg: Number(s.weightFromKg), weightToKg: Number(s.weightToKg), rateType: s.rateType as SlabRateType,
      rate: Number(s.rate ?? 0), stepKg: s.rateType === 'PER_EXTRA_KG' ? (s.stepKg ? Number(s.stepKg) : 1) : null
    }));
    if (slabs.some((s) => isNaN(s.weightFromKg) || isNaN(s.weightToKg))) { this.notify.error('Every slab needs a from and to weight.'); return; }
    this.savingLane.set(true);
    this.service.saveLane(this.cardId!, {
      toZoneId: this.laneTo.value,
      toStateId: (place ? place.toStateId : this.laneState.value) || null,
      // A city's rate is the city's alone: the district is sent only for a whole district.
      toDistrictId: (place ? place.toDistrictId : this.laneCity.value ? null : this.laneDistrict.value) || null,
      toCityId: (place ? place.toCityId : this.laneCity.value) || null,
      serviceTypeId: this.laneService.value, packageTypeId: this.lanePackage.value, slabs
    }).subscribe({
      next: (c) => { this.savingLane.set(false); this.setCard(c); this.resetLane(); this.notify.success('Rates saved.'); },
      error: (e: HttpErrorResponse) => { this.savingLane.set(false); this.notify.error(e.error?.message ?? 'Could not save the rates.'); }
    });
  }

  protected removeLane(l: RateLane): void {
    this.confirm.confirm({
      title: 'Remove these rates?', message: `${l.toCityId || l.toStateId ? placeLabel(l.toStateName, l.toCityName, l.toDistrictName) : l.toZoneCode} · ${l.serviceTypeCode} · ${l.packageTypeCode} — all its slabs.`,
      confirmLabel: 'Remove', danger: true
    }).subscribe((ok) => {
      if (!ok) return;
      this.service.deleteLane(this.cardId!, l).subscribe({
        next: (c) => { this.setCard(c); if (this.editingLane() === this.laneKey(l)) this.resetLane(); this.notify.success('Rates removed.'); },
        error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not remove the rates.')
      });
    });
  }

  // --------------------------------------------------------------- charges

  protected appliesLabel(a: ChargeAppliesWhen): string { return APPLIES_LABELS[a]; }

  protected chargeScope(c: TariffCharge): string {
    const parts = [c.toZoneCode, c.serviceTypeCode, c.packageTypeCode].filter((p) => !!p);
    return parts.length ? parts.join(' · ') : 'All';
  }

  protected chargeHow(c: TariffCharge): string {
    const v = Number(c.value);
    switch (c.calcMethod) {
      case 'FLAT': return `₹${v}`;
      case 'PERCENT_OF_FREIGHT': return `${v}% of freight`;
      case 'PER_KG': return `₹${v} per kg`;
      case 'PER_PIECE': return `₹${v} per piece`;
      case 'PERCENT_OF_VALUE': return `${v}% of value`;
    }
  }

  protected editCharge(c: TariffCharge): void {
    this.editingCharge.set(c.id);
    this.charge.setValue({
      code: c.code, name: c.name, calcMethod: c.calcMethod, value: c.value, minAmount: c.minAmount ?? null, maxAmount: c.maxAmount ?? null,
      appliesWhen: c.appliesWhen ?? 'ALWAYS', toZoneId: c.toZoneId ?? '', serviceTypeId: c.serviceTypeId ?? '', packageTypeId: c.packageTypeId ?? '',
      displayOrder: c.displayOrder ?? 0, status: c.status ?? 'ACTIVE', taxable: c.taxable ?? true
    });
  }

  protected resetCharge(): void {
    this.editingCharge.set(null);
    this.charge.reset({
      code: '', name: '', calcMethod: 'PERCENT_OF_FREIGHT', value: null, minAmount: null, maxAmount: null, appliesWhen: 'ALWAYS',
      toZoneId: '', serviceTypeId: '', packageTypeId: '', displayOrder: 0, status: 'ACTIVE', taxable: true
    });
  }

  protected saveCharge(): void {
    const v = this.charge.getRawValue();
    if (!v.code.trim() || !v.name.trim() || v.value == null) { this.notify.error('A charge needs a code, a name and a value.'); return; }
    const body: ChargeRequest = {
      code: v.code.trim(), name: v.name.trim(), toZoneId: v.toZoneId || null, serviceTypeId: v.serviceTypeId || null,
      packageTypeId: v.packageTypeId || null, appliesWhen: v.appliesWhen as ChargeAppliesWhen, calcMethod: v.calcMethod as ChargeCalcMethod,
      value: Number(v.value), minAmount: v.minAmount ?? null, maxAmount: v.maxAmount ?? null, taxable: v.taxable,
      displayOrder: v.displayOrder ?? 0, status: v.status as TariffStatus
    };
    const id = this.editingCharge();
    this.savingCharge.set(true);
    (id ? this.service.updateCharge(this.cardId!, id, body) : this.service.addCharge(this.cardId!, body)).subscribe({
      next: (c) => { this.savingCharge.set(false); this.setCard(c); this.resetCharge(); this.notify.success(id ? 'Charge saved.' : 'Charge added.'); },
      error: (e: HttpErrorResponse) => { this.savingCharge.set(false); this.notify.error(e.error?.message ?? 'Could not save the charge.'); }
    });
  }

  protected removeCharge(c: TariffCharge): void {
    this.confirm.confirm({ title: 'Remove charge?', message: `${c.code} — ${c.name}.`, confirmLabel: 'Remove', danger: true }).subscribe((ok) => {
      if (!ok) return;
      this.service.deleteCharge(this.cardId!, c.id).subscribe({
        next: (n) => { this.setCard(n); if (this.editingCharge() === c.id) this.resetCharge(); this.notify.success('Charge removed.'); },
        error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not remove the charge.')
      });
    });
  }

  // ---------------------------------------------------------------- import

  protected newLanes(p: TariffImportResult): number { return p.lanes.filter((l) => !l.replaces).length; }

  protected pickFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.importFile.set(input.files?.[0] ?? null);
    this.importPreview.set(null);
    input.value = '';
  }

  protected previewImport(): void {
    const file = this.importFile();
    if (!file) return;
    this.previewing.set(true);
    this.service.previewImport(this.cardId!, file).subscribe({
      next: (p) => { this.previewing.set(false); this.importPreview.set(p); },
      error: (e: HttpErrorResponse) => { this.previewing.set(false); this.importPreview.set(null); this.notify.error(e.error?.message ?? 'Could not read the sheet.'); }
    });
  }

  protected runImport(): void {
    const file = this.importFile();
    if (!file) return;
    this.importing.set(true);
    this.service.importSheet(this.cardId!, file).subscribe({
      next: (r) => {
        this.importing.set(false); this.importPreview.set(null); this.importFile.set(null);
        this.notify.success(`Imported ${r.lanes.length} lane(s).`);
        this.service.card(this.cardId!).subscribe((c) => this.setCard(c));
      },
      error: (e: HttpErrorResponse) => { this.importing.set(false); this.notify.error(e.error?.message ?? 'Could not import the sheet.'); }
    });
  }

  protected back(): void { this.router.navigate([this.card()?.customerId ? '/business-customer/rates' : '/zone-tariff/rate-cards']); }
}
