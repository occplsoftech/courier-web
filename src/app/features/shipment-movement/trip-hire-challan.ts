import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { clientPager } from '@shared/utils/client-pager';
import { printLetterhead } from '@shared/utils/letterhead-print.util';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { PermissionService } from '@core/auth/permission.service';
import { CompanyProfileService, CompanyLetterhead } from '@features/company/company-profile.service';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { FlowType, Manifest, DispatchManifestResponse, Shipment } from '@core/models/shipment.model';
import { ManifestService } from '@features/manifest/manifest.service';
import { VehicleService } from '@features/manifest/vehicle.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { MASTER_DEFINITIONS } from '@features/masters/master.config';
import { ShipmentMovementService } from './shipment-movement.service';
import { ManifestCard } from './components/manifest-card';
import { TruckIllustration } from '@shared/components/illustrations/truck-illustration';
import { SettingsService } from '@features/settings/settings.service';
import { DecimalPipe } from '@angular/common';
import { CoLoaderService } from '@features/manifest/co-loader.service';
import { ForwardingService } from '@features/vendor-billing/forwarding.service';
import { CostEstimate, LegEstimate, estimateSummary, legTitle } from '@features/vendor-billing/forwarding.model';
import { TransportMode } from '@core/models/shipment.model';

/** Trip Hire Challan (THC) — renamed from "Dispatch" on direct request; the dispatch
 *  action itself is unchanged. A worklist of every open ("loading sheet created")
 *  manifest, each carrying its own THC action; picking one opens its shipment checklist
 *  and Assign Vehicle & Driver below. Unchecking a shipment only drops its row
 *  client-side (`pendingRemovals` — no popup, no immediate status change, on direct
 *  request); the actual `ManifestService.removeShipment` calls (same mutation
 *  `ManifestCard`'s own remove button uses) fire from `dispatch()`, right before the
 *  dispatch POST itself, so nothing about the manifest changes until Dispatch is
 *  clicked. Requires the manifest to still carry at least one MANIFEST_CREATED
 *  ("loading sheet created") shipment at dispatch time (enforced server-side).
 *  Departure Time is operator-entered and optional — blank defaults server-side to the
 *  dispatch moment itself (see Manifest.dispatch). Once dispatched, the THC preview tab
 *  opens automatically (`window.open` + `document.write`, no PDF service) with the
 *  manifest's vehicle/driver/departure and its LR table; that tab carries its own Print
 *  and Download PDF buttons (both `window.print()` — "Save as PDF" in the browser's print
 *  dialog *is* the PDF export, there's no separate file written). "Preview THC" on this
 *  page just reopens the same tab for an already-dispatched manifest. The THC follows a
 *  branded challan layout (KTC-style: title bar, company/challan-number header, meta strip,
 *  bordered shipment table, total row, terms & conditions, signature footer). The printed
 *  challan number is not `manifestNumber` itself but `THC/<booking-branch-code>/<DDMMYY
 *  dispatch date>/<manifestNumber's own random suffix>` (see `thcNumber()`) — the branch
 *  code and date make it human-readable on paper, the suffix keeps it unique without a new
 *  backend sequence. Its TO PAY FREIGHT column only shows a figure for `topayModeIds` —
 *  `collectAtDelivery` but not `cashOnDelivery` — since COD cash and billed/paid freight
 *  aren't the trip's to-pay amount; the footer total only adds up that column. INVOICE NO
 *  is each shipment's own current E-Way Bill invoice number — `Shipment.invoiceNumber`,
 *  batch-fetched server-side by `/manifests/{id}/shipments` the same "one query, not one
 *  per row" way as `netAmount`/`deliveredAt` already are (see `ShipmentService
 *  .invoiceNumbersFor`) — blank ("—") for a shipment with no E-Way Bill, the normal case
 *  below the mandatory-value threshold. E-WAY BILL NO is the distinct, government-issued
 *  number itself (`Shipment.ewayBillNumber`, `ShipmentService.ewayBillNumbersFor`) — also
 *  blank until Part-A has actually succeeded, which for a shipment dispatched right after
 *  booking may still be in flight or `FAILED`; Part-B (this dispatch's own vehicle/
 *  transport details) is filled in server-side right after this THC is generated, not
 *  reflected on the printed copy itself. The QR code encodes the challan number as plain
 *  text (same `qrcode-generator` lib `consignment-print.util.ts` already uses for the LR's
 *  own QR, no CDN dependency). */
@Component({
  selector: 'app-trip-hire-challan',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiPagination, DecimalPipe, ReactiveFormsModule, UiCard, UiLoader, UiButton, UiSelect, UiInput, ManifestCard, TruckIllustration],
  template: `
    <div class="page">
      <header class="page__head" data-tour="thc-head">
        <div class="page__head-row">
          <app-truck-illustration class="page__head-ill" [size]="52" />
          <div><h1 class="text-h1">{{ isMsrtc ? 'Finalize Manifest' : 'Trip Hire Challan (THC)' }}</h1>
          <p class="text-caption">Assign a vehicle and driver, then send the manifest out.</p></div>
        </div>
        <app-button variant="stroked" icon="refresh" (pressed)="loadOpenManifests()">Refresh</app-button>
      </header>

      @if (!manifest()) {
        <app-card title="Search Manifest">
          <div class="row">
            <app-input [control]="searchControl" label="Manifest Number" placeholder="MFT-260101-1234" (keydown.enter)="search()" />
            <app-button icon="search" [loading]="searching()" (pressed)="search()">Search</app-button>
          </div>
        </app-card>

        <h2 class="text-h2 section-title">{{ isMsrtc ? 'Manifest Created' : 'Loading Sheet Created' }}</h2>
        @if (loadingManifests()) {
          <app-loader [minHeight]="120" caption="Loading…" />
        } @else if (!openManifests().length) {
          <app-card><p class="empty">No manifest is ready for a Trip Hire Challan.</p></app-card>
        } @else {
          @for (m of openManifests(); track m.id) {
            <app-manifest-card [manifest]="m" [branchNames]="branchNames()" [showDispatchAction]="true" (dispatch)="selectManifest($event)" />
          }
        }
      }

      @if (manifest(); as m) {
        <app-card>
          <div class="mh">
            <div><strong>{{ m.manifestNumber }}</strong>
              <span class="text-caption">{{ branchNames().get(m.bookingBranchId) || '—' }} → {{ manifestToLabel(m) }} &nbsp;·&nbsp; Status: {{ m.status }}</span></div>
            <div class="mh__actions">
              @if (m.status !== 'CREATED') {
                <app-button variant="stroked" icon="visibility" [loading]="previewing()" (pressed)="previewThc()">Preview THC</app-button>
              }
              <app-button variant="stroked" icon="close" (pressed)="reset()">Change Manifest</app-button>
            </div>
          </div>
        </app-card>

        @if (m.status === 'CREATED') {
          <app-card title="Shipments on this THC" subtitle="Uncheck a shipment to leave it off this THC — it's removed from the loading sheet when you click Dispatch.">
            @if (loadingShipments()) {
              <app-loader [minHeight]="80" caption="Loading…" />
            } @else if (!manifestShipments().length) {
              <p class="empty">No shipments left on this manifest.</p>
            } @else {
              <div class="tbl__wrap">
                <table class="tbl">
                  <thead>
                    <tr><th></th><th>#</th><th>Shipment No.</th><th>Sender → Receiver</th><th>From Branch → To Branch</th><th>From City → To City</th><th class="tbl--right">Weight</th></tr>
                  </thead>
                  <tbody>
                    @for (s of manifestShipmentsPager.rows(); track s.id; let i = $index) {
                      <tr>
                        <td><input type="checkbox" checked (change)="unselectShipment(s)" /></td>
                        <td>{{ manifestShipmentsPager.offset() + i + 1 }}</td>
                        <td>{{ s.shipmentNumber }}</td>
                        <td>{{ s.senderName }} → {{ s.receiverName }}</td>
                        <td>{{ branchNames().get(s.bookingBranchId) || '—' }} → {{ branchNames().get(s.deliveryBranchId ?? '') || '—' }}</td>
                        <td>{{ s.fromCity || '—' }} → {{ s.toCity || '—' }}</td>
                        <td class="tbl--right">{{ s.chargeableWeight }} kg</td>
                      </tr>
                    }
                  </tbody>
                </table>
        @if (manifestShipmentsPager.paged()) { <app-pagination [page]="manifestShipmentsPager.page()" (pageChange)="manifestShipmentsPager.go($event)" /> }
              </div>
            }
          </app-card>

          <app-card title="Handover" subtitle="Filled in from the loading sheet. A co-loader trip needs no vehicle or driver of ours.">
            <div class="df">
              <div class="grid2">
                <div id="thc-cl"><app-select [control]="c('coLoaderId')" label="Co-Loader" [options]="coLoaderOptions()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
                <label class="fld"><span class="fld__l">CD No.</span>
                  <input class="fld__i" id="thc-cd" maxlength="60" [formControl]="c('forwardingNumber')" placeholder="Co-loader docket no." /></label>
                <app-input [control]="c('bagsCount')" type="number" label="Bags" placeholder="0" />
                <label class="fld"><span class="fld__l">Seal No.</span>
                  <input class="fld__i" id="thc-seal" maxlength="40" [formControl]="c('sealNumber')" placeholder="Seal on the vehicle or bag" /></label>
                <div id="thc-mode"><app-select [control]="c('transportMode')" label="Mode" [options]="modes" [allowEmpty]="true" emptyLabel="Not given" placeholder="Not given" /></div>
              </div>
              <section class="est" aria-live="polite" aria-label="Partner cost">
                @if (estimating()) { <p class="fld__hint">Working out what the partners are paid…</p> }
                @else if (estimateError()) { <p class="fld__hint">{{ estimateError() }}</p> }
                @else if (estimate(); as e) {
                  <p class="est__sum" id="thc-est" [class.est__sum--bad]="e.blocked">{{ estimateLine() }}</p>
                  @for (l of e.legs; track l.leg + l.role) {
                    <p class="est__leg"><b>{{ legName(l) }}</b>
                      @if (l.billingPartner) { ₹{{ l.taxable | number: '1.2-2' }}@if (l.gst) { + GST ₹{{ l.gst | number: '1.2-2' }} }
                        @if (l.problems) { <span class="est__bad">· {{ l.problems }} without a rate</span> } }
                      @else { <span class="fld__hint">not billed here</span> }</p>
                  }
                }
              </section>
            </div>
          </app-card>

          <app-card title="Assign Vehicle & Driver">
            <form [formGroup]="form" (ngSubmit)="dispatch()" class="df">
              <div class="grid2">
                <app-select [control]="c('vehicleId')" [label]="c('coLoaderId').value ? 'Vehicle (optional)' : 'Vehicle'" [options]="vehicleOptions()" [allowEmpty]="!!c('coLoaderId').value" emptyLabel="None" placeholder="Select vehicle" />
                <app-select [control]="c('driverUserId')" [label]="c('coLoaderId').value ? 'Driver (optional)' : 'Driver'" [options]="driverOptions()" [allowEmpty]="!!c('coLoaderId').value" emptyLabel="None" placeholder="Select driver" />
              </div>

              <div class="otp">
                @if (!otpVerified()) {
                  <app-button type="button" variant="stroked" icon="sms" [loading]="sendingOtp()"
                    [disabled]="!c('driverUserId').value || resendCooldown() > 0" (pressed)="requestOtp()">
                    {{ otpRequested() ? (resendCooldown() > 0 ? 'Resend OTP (' + resendCooldown() + 's)' : 'Resend OTP') : 'Send Driver OTP (optional)' }}
                  </app-button>
                  @if (otpRequested()) {
                    <span class="text-caption">Sent to {{ maskedMobile() }} — valid {{ otpExpiresInMinutes() }} min.</span>
                    <app-input [control]="otpControl" type="tel" label="Enter OTP" placeholder="4-digit code" [maxLength]="4" />
                    <app-button type="button" icon="check" [loading]="verifyingOtp()" (pressed)="verifyOtp()">Verify OTP</app-button>
                  }
                } @else {
                  <span class="otp__ok">✓ Driver OTP verified</span>
                }
              </div>

              <label class="fld"><span class="fld__l">Departure Time</span>
                <input class="fld__i" type="datetime-local" [formControl]="c('departureTime')" />
                <span class="fld__hint">Defaults to now — adjust if the vehicle left earlier/later</span></label>
              <div class="grid2">
                <app-input [control]="c('fuelCost')" type="number" label="Fuel Cost" placeholder="0.00" />
                <app-input [control]="c('driverAdvance')" type="number" label="Driver Advance" placeholder="0.00" />
                <app-input [control]="c('tollAmount')" type="number" label="Toll" placeholder="0.00" />
                <app-input [control]="c('otherAmount')" type="number" label="Other Amount" placeholder="0.00" />
              </div>
              @if (!vehicleOptions().length) { <p class="empty">No active vehicles — add one first.</p> }
              @if (!manifestShipments().length && !loadingShipments()) { <p class="empty">No shipments left on this manifest — cannot dispatch.</p> }
              <div class="df__bar">
                <app-button type="submit" icon="outbound" [loading]="dispatching()" [disabled]="!manifestShipments().length || estimate()?.blocked === true">Dispatch</app-button>
              </div>
            </form>
          </app-card>
        } @else {
          <app-card title="Shipments on this THC" subtitle="Tracking — this manifest has already been dispatched.">
            @if (loadingShipments()) {
              <app-loader [minHeight]="80" caption="Loading…" />
            } @else if (!manifestShipments().length) {
              <p class="empty">No shipments on this manifest.</p>
            } @else {
              <div class="tbl__wrap">
                <table class="tbl">
                  <thead>
                    <tr><th>#</th><th>Shipment No.</th><th>Sender → Receiver</th><th>From City → To City</th><th>Status</th>
                      @if (canOverrideStatus()) { <th></th> }</tr>
                  </thead>
                  <tbody>
                    @for (s of manifestShipments(); track s.id; let i = $index) {
                      <tr>
                        <td>{{ i + 1 }}</td>
                        <td>{{ s.shipmentNumber }}</td>
                        <td>{{ s.senderName }} → {{ s.receiverName }}</td>
                        <td>{{ s.fromCity || '—' }} → {{ s.toCity || '—' }}</td>
                        <td>{{ s.status }}</td>
                        @if (canOverrideStatus()) {
                          <td><app-button variant="stroked" icon="edit" (pressed)="openOverride(s)">Change Status</app-button></td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </app-card>

          @if (overridingShipment(); as os) {
            <app-card title="Change status — {{ os.shipmentNumber }}" subtitle="Manual override — bypasses the normal THC/DRS/Deliver flow.">
              <form [formGroup]="overrideForm" (ngSubmit)="submitOverride()" class="df">
                <div class="grid2">
                  <app-select [control]="oc('targetStatus')" label="New Status" [options]="statusOptions" placeholder="Select status" />
                  @if (oc('targetStatus').value === 'OUT_FOR_DELIVERY') {
                    <app-select [control]="oc('deliveryUserId')" label="Delivery User" [options]="driverOptions()" placeholder="Select delivery user" />
                  }
                  @if (oc('targetStatus').value === 'DELIVERED') {
                    <app-input [control]="oc('receiverName')" label="Receiver Name" placeholder="Who received it" />
                  }
                </div>
                <label class="fld"><span class="fld__l">Reason</span>
                  <textarea class="fld__i fld__i--area" rows="2" [formControl]="oc('reason')" placeholder="Why this override is needed"></textarea>
                </label>
                <div class="df__bar">
                  <app-button type="button" variant="stroked" icon="close" (pressed)="overridingShipment.set(null)">Cancel</app-button>
                  <app-button type="submit" icon="check" [loading]="overrideSaving()">Update Status</app-button>
                </div>
              </form>
            </app-card>
          }
        }

        @if (result(); as r) {
          <app-card title="Dispatched">
            <p>{{ r.shipmentCount }} shipment(s) moved to DISPATCHED on vehicle assignment.</p>
          </app-card>
        }
      }
    </div>
  `,
  styles: [`
    .page__head { display:flex; justify-content:space-between; align-items:flex-start; }
    .row { display:flex; gap:12px; align-items:flex-end; }
    .row app-input { flex:1; }
    .df { display:flex; flex-direction:column; gap:16px; }
    .df__bar { display:flex; justify-content:flex-end; gap:10px; }
    .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:16px 20px; }
    .otp { display:flex; flex-wrap:wrap; align-items:flex-end; gap:12px; padding:12px; background:var(--surface-muted); border-radius:var(--r-field); }
    .otp app-input { min-width:160px; }
    .otp__ok { font:600 17px var(--font-sans); color:var(--success-600, #1a7f37); }
    .mh { display:flex; justify-content:space-between; align-items:center; gap:12px; }
    .mh strong { display:block; font:600 18px var(--font-sans); }
    .mh__actions { display:flex; gap:10px; }
    .section-title { margin:8px 0 0; }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:20px; }
    .tbl__wrap { overflow-x:auto; border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .tbl { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    .tbl th { text-align:left; padding:10px 14px; background:var(--surface-muted); color:var(--content-muted); font:600 14px var(--font-sans); text-transform:uppercase; letter-spacing:.03em; white-space:nowrap; }
    .tbl td { padding:10px 14px; border-top:1px solid var(--surface-border); white-space:nowrap; }
    .tbl--right { text-align:right; }
    .fld { display:flex; flex-direction:column; gap:6px; }
    .fld__l { font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld__i { height:44px; padding:0 14px; background:var(--surface-muted); border:1px solid transparent;
      border-radius:var(--r-field); box-shadow:var(--shadow-clay-inset); font:400 17px var(--font-sans); color:var(--content-fg); }
    .fld__i:focus { outline:0; border-color:var(--brand-400); box-shadow:var(--shadow-clay-inset), 0 0 0 3px var(--brand-100); }
    .fld__i--area { height:auto; padding:10px 14px; resize:vertical; font-family:var(--font-sans); }
    .fld__hint { font:400 15px var(--font-sans); color:var(--content-muted); }
    .est { display:flex; flex-direction:column; gap:4px; padding:12px 14px; border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .est__sum { margin:0; font:600 16px var(--font-sans); color:var(--content-fg); }
    .est__sum--bad, .est__bad { color:var(--danger-600, #b42318); }
    .est__leg { margin:0; font:400 16px var(--font-sans); color:var(--content-fg); }
    @media (max-width:760px){ .grid2 { grid-template-columns:1fr; } }
  `]
})
export class TripHireChallan implements OnInit, OnDestroy {
  /** One page of manifestShipments() at a time (the whole list stays loaded for search, filters and selection). */
  protected readonly manifestShipmentsPager = clientPager(() => this.manifestShipments());
  private readonly fb = inject(FormBuilder);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionService);
  private readonly route = inject(ActivatedRoute);
  /** MSRTC's Finalize Manifest reuses this screen; the route says which flow's manifests it lists. */
  protected readonly flowType: FlowType = this.route.snapshot.data['flowType'] === 'MSRTC' ? 'MSRTC' : 'STANDARD';
  protected readonly isMsrtc = this.flowType === 'MSRTC';
  private readonly manifestService = inject(ManifestService);
  private readonly vehicleService = inject(VehicleService);
  private readonly masterData = inject(MasterDataService);
  private readonly movementService = inject(ShipmentMovementService);
  private readonly companyProfile = inject(CompanyProfileService);
  private readonly settingsService = inject(SettingsService);

  readonly manifest = signal<Manifest | null>(null);
  readonly result = signal<DispatchManifestResponse | null>(null);
  readonly searching = signal(false);
  readonly dispatching = signal(false);
  readonly previewing = signal(false);
  /** Ids of payment modes that are `collectAtDelivery` but NOT `cashOnDelivery` — i.e. pure
   *  "To Pay" freight, the only figure the THC's To Pay Freight column carries. COD is cash
   *  the driver collects on delivery, not freight owed on the trip itself, so it's excluded. */
  readonly topayModeIds = signal<Set<string>>(new Set());
  readonly vehicleOptions = signal<SelectOption[]>([]);
  readonly driverOptions = signal<SelectOption[]>([]);
  readonly openManifests = signal<Manifest[]>([]);
  readonly loadingManifests = signal(true);
  readonly branchNames = signal<Map<string, string>>(new Map());
  readonly branchCodes = signal<Map<string, string>>(new Map());
  /** Driver id -> {name, mobile} for the THC's own DRIVER MOBILE field — same
   *  `userDirectory()` lookup DRS Report/Detail already uses for the same reason
   *  (`userOptions()`'s Lookup has no mobile slot). */
  readonly driverDirectory = signal<Map<string, { name: string; mobile: string }>>(new Map());
  /** Company letterhead for the THC header (name/address/GST beside the logo) — same
   *  `CompanyProfileService` `consignment-print.util.ts` uses for the LR. */
  readonly companyLetterhead = signal<CompanyLetterhead | null>(null);
  readonly manifestShipments = signal<Shipment[]>([]);
  readonly loadingShipments = signal(false);
  /** Driver OTP — optional for now (direct request): sending/verifying it works
   *  end to end but doesn't block Dispatch. Still reset whenever the driver selection
   *  changes so a code issued for one driver is never shown as verified for another. */
  readonly sendingOtp = signal(false);
  readonly verifyingOtp = signal(false);
  readonly otpRequested = signal(false);
  readonly otpVerified = signal(false);
  readonly maskedMobile = signal('');
  readonly otpExpiresInMinutes = signal(5);
  readonly otpControl = new FormControl('', [Validators.pattern(/^\d{4}$/)]);
  /** Seconds left before Resend OTP is clickable again — starts at 15 on every successful
   *  send (first send or resend alike), ticks down once a second. */
  readonly resendCooldown = signal(0);
  private resendTimer: ReturnType<typeof setInterval> | null = null;
  /** Ids unchecked in "Shipments on this THC" — dropped from the row list right
   *  away, but not actually detached (ManifestService.removeShipment) until dispatch()
   *  fires, so unchecking causes no server-side change on its own. */
  readonly pendingRemovals = signal<string[]>([]);

  /** Company Settings > Shipment > Manual Status Override — read once at page load. */
  readonly manualOverrideEnabled = signal(false);
  /** Which row's "Change Status" form is open, if any — one at a time, same treatment
   *  the dispatch form itself gets. */
  readonly overridingShipment = signal<Shipment | null>(null);
  readonly overrideSaving = signal(false);
  readonly statusOptions: SelectOption[] = [
    { value: 'BOOKED', label: 'Booked' },
    { value: 'READY_FOR_MANIFEST', label: 'Ready For Manifest' },
    { value: 'MANIFEST_CREATED', label: 'Manifest Created (Loading Sheet)' },
    { value: 'DISPATCHED', label: 'Dispatched' },
    { value: 'IN_SCAN', label: 'In Scan / Received' },
    { value: 'OUT_FOR_DELIVERY', label: 'Out For Delivery' },
    { value: 'DELIVERED', label: 'Delivered' },
    { value: 'RETURNED', label: 'Returned' },
    { value: 'CANCELLED', label: 'Cancelled' }
  ];
  readonly overrideForm: FormGroup = this.fb.group({
    targetStatus: [null as string | null, Validators.required],
    reason: ['', Validators.required],
    deliveryUserId: [null as string | null],
    receiverName: ['']
  });

  readonly searchControl = new FormControl('');
  private readonly coLoaderService = inject(CoLoaderService);
  private readonly forwarding = inject(ForwardingService);
  readonly coLoaderOptions = signal<SelectOption[]>([]);
  protected readonly modes: SelectOption[] = [{ value: 'ROAD', label: 'Road' }, { value: 'RAIL', label: 'Rail' }, { value: 'AIR', label: 'Air' }];
  /** Vendor billing phase 8: what the co-loader and vendor would be paid if this manifest left now. */
  readonly estimate = signal<CostEstimate | null>(null);
  readonly estimating = signal(false);
  readonly estimateError = signal<string | null>(null);
  protected estimateLine(): string { return estimateSummary(this.estimate()); }
  protected legName(l: LegEstimate): string { return legTitle(l); }

  readonly form: FormGroup = this.fb.group({
    vehicleId: [null as string | null, Validators.required],
    driverUserId: [null as string | null, Validators.required],
    // The handover saved on the loading sheet. Dispatch writes these back as sent, so they must
    // start from the manifest's own values or a THC dispatch would clear them.
    coLoaderId: [null as string | null],
    forwardingNumber: [null as string | null, Validators.maxLength(60)],
    bagsCount: [null as number | null, Validators.min(0)],
    sealNumber: [null as string | null, Validators.maxLength(40)],
    transportMode: [null as TransportMode | null],
    departureTime: [this.nowLocalDateTime() as string | null],
    fuelCost: [null as number | null, Validators.min(0)],
    driverAdvance: [null as number | null, Validators.min(0)],
    tollAmount: [null as number | null, Validators.min(0)],
    otherAmount: [null as number | null, Validators.min(0)]
  });

  ngOnInit(): void {
    this.breadcrumb.set(this.isMsrtc
      ? [{ label: 'MSRTC' }, { label: 'Finalize Manifest' }]
      : [{ label: 'Operations' }, { label: 'Trip Hire Challan (THC)' }]);
    this.vehicleService.list(true).subscribe((v) =>
      this.vehicleOptions.set(v.map((x) => ({ value: x.id, label: x.vehicleNumber }))));
    this.movementService.userOptions().subscribe((u) =>
      this.driverOptions.set(u.map((x) => ({ value: x.id, label: x.label }))));
    this.movementService.userDirectory().subscribe((m) => this.driverDirectory.set(m));
    this.companyProfile.get().pipe(catchError(() => of(null))).subscribe((c) => this.companyLetterhead.set(c));
    this.masterData.branchDirectory().subscribe((list) => {
      this.branchNames.set(new Map(list.map((b) =>
        [b.id, `${b.branchName} (${b.branchCode})${b.city ? ' — ' + b.city : ''}`])));
      this.branchCodes.set(new Map(list.map((b) => [b.id, b.branchCode])));
    });
    this.masterData.list(MASTER_DEFINITIONS['payment-modes'], { page: 0, size: 100, status: 'ACTIVE' }).subscribe((p) =>
      this.topayModeIds.set(new Set(p.content
        .filter((r) => r['collectAtDelivery'] === true && r['cashOnDelivery'] !== true)
        .map((r) => r.id))));
    this.c('driverUserId').valueChanges.subscribe(() => this.resetOtpState());
    this.coLoaderService.list().subscribe({ next: (c) => this.coLoaderOptions.set(c.map((x) => ({ value: x.id, label: x.name }))), error: () => undefined });
    // A co-loader carries the load, so our own vehicle and driver become optional; the estimate follows the co-loader.
    this.c('coLoaderId').valueChanges.subscribe((id) => {
      for (const k of ['vehicleId', 'driverUserId']) {
        this.c(k).setValidators(id ? null : Validators.required);
        this.c(k).updateValueAndValidity({ emitEvent: false });
      }
      this.loadEstimate();
    });
    // Digits-only, 4 chars max — strips anything a paste or a non-numeric keyboard slips
    // in, since the field itself (a plain text input) doesn't block that on its own.
    this.otpControl.valueChanges.subscribe((v) => {
      const digits = (v ?? '').replace(/\D/g, '').slice(0, 4);
      if (digits !== v) this.otpControl.setValue(digits, { emitEvent: false });
    });
    this.settingsService.get().subscribe({
      next: (d) => {
        const shipment = (d as { shipment?: { manualStatusOverrideEnabled?: boolean } })?.shipment;
        this.manualOverrideEnabled.set(shipment?.manualStatusOverrideEnabled === true);
      },
      error: () => this.manualOverrideEnabled.set(false)
    });
    this.loadOpenManifests();
    const manifestNumber = this.route.snapshot.queryParamMap.get('manifestNumber');
    if (manifestNumber) {
      this.searchControl.setValue(manifestNumber);
      this.search();
    }
  }

  protected c(name: string): FormControl { return this.form.get(name) as FormControl; }

  /** A branch-bound user only ever sees their own branch's load sheets; branch-less admins see all. */
  private branchScope(): { bookingBranchId?: string; flowType: FlowType } {
    const branchId = this.auth.user()?.branchId;
    return branchId ? { bookingBranchId: branchId, flowType: this.flowType } : { flowType: this.flowType };
  }

  loadOpenManifests(): void {
    this.loadingManifests.set(true);
    this.manifestService.list({ page: 0, size: 50, status: 'CREATED', sort: 'createdAt,desc', ...this.branchScope() }).subscribe({
      next: (p) => { this.openManifests.set(p.content); this.loadingManifests.set(false); },
      error: () => { this.openManifests.set([]); this.loadingManifests.set(false); }
    });
  }

  selectManifest(m: Manifest): void {
    this.manifest.set(m);
    this.result.set(null);
    this.resetOtpState();
    this.c('departureTime').setValue(this.nowLocalDateTime());
    this.prefillHandover(m);
    this.loadManifestShipments(m);
  }

  search(): void {
    const query = this.searchControl.value?.trim();
    if (!query) return;
    this.searching.set(true);
    this.manifestService.list({ page: 0, size: 1, search: query, ...this.branchScope() }).subscribe({
      next: (p) => {
        this.searching.set(false);
        if (!p.content.length) { this.notify.error('No manifest found.'); return; }
        this.manifest.set(p.content[0]);
        this.result.set(null);
        this.resetOtpState();
        this.c('departureTime').setValue(this.nowLocalDateTime());
        this.prefillHandover(p.content[0]);
        this.loadManifestShipments(p.content[0]);
      },
      error: (e: HttpErrorResponse) => { this.searching.set(false); this.notify.error(e.error?.message ?? 'Search failed.'); }
    });
  }

  reset(): void {
    this.manifest.set(null);
    this.result.set(null);
    this.manifestShipments.set([]);
    this.pendingRemovals.set([]);
    this.form.reset();
    this.c('departureTime').setValue(this.nowLocalDateTime());
    this.resetOtpState();
    this.estimate.set(null);
    this.estimateError.set(null);
  }

  /** Starts the handover fields from what the loading sheet already holds (co-loader, bags, seal, mode). */
  private prefillHandover(m: Manifest): void {
    this.form.patchValue({ forwardingNumber: m.forwardingNumber ?? null, sealNumber: m.sealNumber ?? null, transportMode: m.transportMode ?? null, bagsCount: m.bagsCount ?? null }, { emitEvent: false });
    // Set last: its valueChanges re-checks the vehicle/driver rules and loads the estimate.
    this.c('coLoaderId').setValue(m.coLoaderId ?? null);
  }

  private loadEstimate(): void {
    const m = this.manifest();
    if (!m || m.status !== 'CREATED') { this.estimate.set(null); return; }
    this.estimating.set(true);
    this.estimateError.set(null);
    this.forwarding.estimate(m.id, this.c('coLoaderId').value || null).subscribe({
      next: (e) => { this.estimating.set(false); this.estimate.set(e); },
      error: (e: HttpErrorResponse) => { this.estimating.set(false); this.estimate.set(null); this.estimateError.set(e.error?.message ?? 'Could not work out the partner cost.'); }
    });
  }

  /** `datetime-local` wants `YYYY-MM-DDTHH:mm` in the viewer's own local time, not UTC —
   *  `toISOString()` would silently shift the displayed value by the timezone offset. */
  private nowLocalDateTime(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  private resetOtpState(): void {
    this.otpRequested.set(false);
    this.otpVerified.set(false);
    this.maskedMobile.set('');
    this.otpControl.reset();
    this.stopResendCooldown();
  }

  requestOtp(): void {
    const manifest = this.manifest();
    const driverUserId = this.c('driverUserId').value;
    if (!manifest || !driverUserId) return;
    this.sendingOtp.set(true);
    this.movementService.requestDispatchOtp(manifest.id, driverUserId).subscribe({
      next: (r) => {
        this.sendingOtp.set(false);
        this.otpRequested.set(true);
        this.otpVerified.set(false);
        this.maskedMobile.set(r.maskedMobile);
        this.otpExpiresInMinutes.set(r.expiresInMinutes);
        this.otpControl.reset();
        this.notify.success(`OTP sent to ${r.maskedMobile}.`);
        this.startResendCooldown();
      },
      error: (e: HttpErrorResponse) => { this.sendingOtp.set(false); this.notify.error(e.error?.message ?? 'Could not send OTP.'); }
    });
  }

  private startResendCooldown(): void {
    this.stopResendCooldown();
    this.resendCooldown.set(15);
    this.resendTimer = setInterval(() => {
      const next = this.resendCooldown() - 1;
      if (next <= 0) { this.stopResendCooldown(); return; }
      this.resendCooldown.set(next);
    }, 1000);
  }

  private stopResendCooldown(): void {
    if (this.resendTimer !== null) { clearInterval(this.resendTimer); this.resendTimer = null; }
    this.resendCooldown.set(0);
  }

  ngOnDestroy(): void {
    this.stopResendCooldown();
  }

  verifyOtp(): void {
    const manifest = this.manifest();
    const driverUserId = this.c('driverUserId').value;
    const otp = this.otpControl.value?.trim();
    if (!manifest || !driverUserId || !otp) return;
    this.verifyingOtp.set(true);
    this.movementService.verifyDispatchOtp(manifest.id, driverUserId, otp).subscribe({
      next: () => {
        this.verifyingOtp.set(false);
        this.otpVerified.set(true);
        this.notify.success('OTP verified.');
      },
      error: (e: HttpErrorResponse) => { this.verifyingOtp.set(false); this.notify.error(e.error?.message ?? 'Incorrect OTP.'); }
    });
  }

  private loadManifestShipments(m: Manifest): void {
    this.pendingRemovals.set([]);
    this.overridingShipment.set(null);
    this.loadingShipments.set(true);
    this.manifestService.shipments(m.id).subscribe({
      next: (s) => { this.manifestShipments.set(s); this.loadingShipments.set(false); },
      error: () => { this.manifestShipments.set([]); this.loadingShipments.set(false); }
    });
  }

  /** Drops the row locally only — no confirm, no server call. The shipment is actually
   *  detached at dispatch() time, right before the vehicle/driver are assigned. */
  protected unselectShipment(shipment: Shipment): void {
    this.manifestShipments.update((list) => list.filter((s) => s.id !== shipment.id));
    this.pendingRemovals.update((ids) => [...ids, shipment.id]);
  }

  protected oc(name: string): FormControl { return this.overrideForm.get(name) as FormControl; }

  /** Company-level opt-in plus COMPANY_ADMIN/BRANCH_MANAGER, or a created role ticked OPS_THC_UPDATE — see
   *  ShipmentService.overrideStatus's own doc for what this bypasses. */
  protected canOverrideStatus(): boolean {
    return this.manualOverrideEnabled()
      && (this.auth.hasAnyRole(['COMPANY_ADMIN', 'BRANCH_MANAGER']) || (this.perms.onlyCreatedRoles() && this.perms.hasPermission('OPS_THC_UPDATE')));
  }

  protected openOverride(shipment: Shipment): void {
    this.overrideForm.reset({ targetStatus: null, reason: '', deliveryUserId: null, receiverName: '' });
    this.overridingShipment.set(shipment);
  }

  protected submitOverride(): void {
    const shipment = this.overridingShipment();
    if (!shipment || this.overrideForm.invalid) { this.overrideForm.markAllAsTouched(); return; }
    const v = this.overrideForm.getRawValue();
    this.overrideSaving.set(true);
    this.movementService.overrideStatus(shipment.id, {
      targetStatus: v.targetStatus, reason: v.reason,
      deliveryUserId: v.deliveryUserId || null, receiverName: v.receiverName || null
    }).subscribe({
      next: (r) => {
        this.overrideSaving.set(false);
        this.overridingShipment.set(null);
        this.manifestShipments.update((list) =>
          list.map((s) => s.id === shipment.id ? { ...s, status: r.shipment.status } : s));
        if (r.warning) this.notify.error(r.warning); else this.notify.success('Shipment status updated.');
      },
      error: (e: HttpErrorResponse) => {
        this.overrideSaving.set(false);
        this.notify.error(e.error?.message ?? 'Could not override status.');
      }
    });
  }

  dispatch(): void {
    const manifest = this.manifest();
    if (!manifest || this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.dispatching.set(true);
    const removals = this.pendingRemovals();
    const removed$: Observable<unknown> = removals.length
      ? forkJoin(removals.map((shipmentId) => this.manifestService.removeShipment(manifest.id, shipmentId)))
      : of(null);
    removed$.pipe(
      switchMap(() => {
        const v = this.form.getRawValue();
        return this.movementService.dispatch({
          manifestId: manifest.id, vehicleId: v.vehicleId || null, driverUserId: v.driverUserId || null,
          departureTime: v.departureTime ? new Date(v.departureTime).toISOString() : null,
          fuelCost: v.fuelCost, driverAdvance: v.driverAdvance,
          tollAmount: v.tollAmount, otherAmount: v.otherAmount,
          coLoaderId: v.coLoaderId || null,
          // Kept from the loading sheet: dispatch saves exactly what it is sent.
          forwardingNumber: v.forwardingNumber?.trim() ?? '',
          bagsCount: v.bagsCount ?? null,
          sealNumber: v.sealNumber?.trim() || null,
          transportMode: v.transportMode || null
        });
      })
    ).subscribe({
      next: (r) => {
        const v2 = this.form.getRawValue();
        this.dispatching.set(false);
        this.result.set(r);
        this.pendingRemovals.set([]);
        const dispatched: Manifest = {
          ...manifest, status: r.status, vehicleId: r.vehicleId, driverUserId: r.driverUserId,
          dispatchedAt: r.dispatchedAt, departureTime: r.departureTime,
          fuelCost: r.fuelCost, driverAdvance: r.driverAdvance,
          tollAmount: r.tollAmount, otherAmount: r.otherAmount,
          coLoaderId: v2.coLoaderId || null, forwardingNumber: v2.forwardingNumber?.trim() || null, bagsCount: v2.bagsCount ?? null,
          sealNumber: v2.sealNumber?.trim() || null, transportMode: v2.transportMode || null
        };
        this.manifest.set(dispatched);
        this.notify.success(`Manifest ${r.manifestNumber} dispatched.`);
        this.loadOpenManifests();
        this.openThcTab(dispatched, this.manifestShipments());
        // Refresh so the tracking table (rendered once status !== 'CREATED') shows each
        // shipment's real post-dispatch status instead of the stale pre-dispatch snapshot.
        this.loadManifestShipments(dispatched);
      },
      error: (e: HttpErrorResponse) => { this.dispatching.set(false); this.notify.error(e.error?.message ?? 'Could not dispatch the manifest.'); }
    });
  }

  previewThc(): void {
    const m = this.manifest();
    if (!m || m.status === 'CREATED') return;
    this.previewing.set(true);
    this.manifestService.shipments(m.id).subscribe({
      next: (shipments) => { this.previewing.set(false); this.openThcTab(m, shipments); },
      error: () => { this.previewing.set(false); this.openThcTab(m, []); }
    });
  }

  private label(id: string | null | undefined, options: SelectOption[]): string {
    return options.find((o) => o.value === id)?.label ?? id ?? '—';
  }

  /** DIRECT_COMPANY_DELIVERY has no delivery branch — a real label for it beats a bare
   *  dash, same treatment ManifestCard/Loading Sheet's own print already give it. */
  protected manifestToLabel(m: Manifest): string {
    if (m.deliveryMode === 'DIRECT_COMPANY_DELIVERY') return 'Direct Company Delivery';
    return (m.deliveryBranchId ? this.branchNames().get(m.deliveryBranchId) : null) ?? '—';
  }


  /** `THC/<booking-branch-code>/<DDMMYY dispatch date>/<manifestNumber's own random
   *  suffix>` — human-readable on paper, still unique without a new DB sequence. Falls back
   *  to "now" when there's no dispatch/departure time yet (a not-yet-dispatched preview). */
  private thcNumber(m: Manifest): string {
    const code = this.branchCodes().get(m.bookingBranchId) ?? 'NA';
    const dispatched = m.departureTime ?? m.dispatchedAt;
    const d = dispatched ? new Date(dispatched) : new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    const seq = m.manifestNumber.split('-').pop() ?? m.manifestNumber;
    return `THC/${code}/${dd}${mm}${yy}/${seq}`;
  }

  /** The house print header (shared `printLetterhead`): boxed letterhead with the THC number's QR, the trip details, the
   *  shipments (TO PAY FREIGHT only for To-Pay modes), trip expenses and the terms. Landscape: twelve columns. */
  private openThcTab(m: Manifest, shipments: Shipment[]): void {
    const topayIds = this.topayModeIds();
    const topay = (s: Shipment): number | null => topayIds.has(s.paymentModeId) ? (s.netAmount ?? 0) : null;
    const qty = (s: Shipment) => s.numberOfPackages ?? 0;
    const company = this.companyLetterhead();
    const companyName = company?.companyName ?? this.auth.companyName() ?? 'the company';
    const dispatched = m.departureTime ?? m.dispatchedAt;
    const when = dispatched ? new Date(dispatched) : null;
    const driver = this.driverDirectory().get(m.driverUserId ?? '');
    const thcNumber = this.thcNumber(m);
    const exp: [string, number][] = [['Fuel Cost', m.fuelCost ?? 0], ['Driver Advance', m.driverAdvance ?? 0], ['Toll', m.tollAmount ?? 0], ['Other', m.otherAmount ?? 0]];
    const totalExpenses = exp.reduce((a, [, v]) => a + v, 0);
    const ok = printLetterhead({
      title: 'TRIP HIRE CHALLAN', company, logo: this.auth.companyLogo(), qr: thcNumber, landscape: true, tableFontPx: 12,
      details: [
        [{ label: 'THC No', value: thcNumber, big: true }, { label: 'Manifest', value: m.manifestNumber }],
        [{ label: 'Date', value: when ? when.toLocaleDateString('en-GB') : '—', big: true }, { label: 'Time', value: when ? when.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—' }],
        [{ label: 'From', value: this.branchNames().get(m.bookingBranchId) ?? '—', big: true }, { label: 'To', value: this.manifestToLabel(m) }],
        [{ label: 'Vehicle No', value: this.label(m.vehicleId, this.vehicleOptions()), big: true }, { label: 'Qty (pkgs)', value: String(m.totalPackages) }],
        [{ label: 'Driver', value: this.label(m.driverUserId, this.driverOptions()), big: true }, { label: 'Driver Mobile', value: driver?.mobile || '—' }],
        ...(m.forwardingNumber ? [[{ label: 'CD No', value: m.forwardingNumber, big: true }]] : [])],
      columns: [{ label: 'Sr', width: '30px' }, { label: 'Shipment No', nowrap: true }, { label: 'Invoice No' }, { label: 'E-Way Bill No' },
        { label: 'Consignor' }, { label: 'Consignee' }, { label: 'From City' }, { label: 'To City' }, { label: 'Booking Date', nowrap: true },
        { label: 'Qty', right: true }, { label: 'Weight', right: true }, { label: 'To Pay Freight', right: true }],
      rows: shipments.map((s, i) => [String(i + 1), s.shipmentNumber, s.invoiceNumber || '—', s.ewayBillNumber || '—', s.senderName ?? '',
        s.receiverName ?? '', s.fromCity || '—', s.toCity || '—', s.bookingDate ? new Date(s.bookingDate).toLocaleDateString('en-GB') : '—',
        String(qty(s)), String(s.chargeableWeight ?? ''), topay(s) != null ? String(topay(s)) : '']),
      totals: ['', 'Total', '', '', '', '', '', '', '', String(shipments.reduce((a, s) => a + qty(s), 0)),
        String(shipments.reduce((a, s) => a + (s.chargeableWeight ?? 0), 0)), String(shipments.reduce((a, s) => a + (topay(s) ?? 0), 0))],
      sections: [
        ...(totalExpenses > 0 ? [{ title: 'Trip expenses', fields: [...exp.map(([k, v]) => [k, v ? String(v) : '—'] as [string, string]), ['Total expenses', String(totalExpenses)] as [string, string]] }] : []),
        { title: 'Terms & conditions', lines: [
          'Goods are carried entirely at the owner\'s risk.',
          'Driver must carry a valid driving license, RC and this Trip Hire Challan for the entire trip.',
          'Vehicle and load must match the QTY and shipment list stated above at every checkpoint.',
          'Any shortage, damage or tampering of seal must be reported to the branch immediately.',
          `${companyName} is not liable for delay or loss caused by circumstances beyond its control.`,
          'Freight/other charges become payable only on safe and timely delivery at the destination branch.',
          'Driver is responsible for the vehicle, load and all documents until handover is acknowledged at destination.',
          'Any discrepancy in quantity or condition must be reported at the time of delivery.',
          'All disputes are subject to the jurisdiction of the courts at the booking branch\'s location.'] }],
      signatures: ['Driver', 'Branch In-charge']
    });
    if (!ok) this.notify.error('Pop-up blocked — allow pop-ups to preview the THC.');
  }

}
