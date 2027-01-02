import { ShipmentActivityCard } from './shipment-activity';
import { ShipmentChangeHistory } from './shipment-change-history';
import { ShipmentBusCrossingCard } from '@features/bus-depot/shipment-bus-crossing-card';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { forkJoin, from, of } from 'rxjs';
import { catchError, concatMap, map, tap } from 'rxjs/operators';
import { AuthService } from '@core/auth/auth.service';
import { ShipmentExpensesCard } from './components/shipment-expenses-card';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { RIGHT } from '@core/auth/right-access';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { AppRole } from '@core/models/role.model';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { MasterDataService } from '@features/masters/master-data.service';
import { switchBlocker, switchMessage } from './payment-mode-switch';
import { canCancelShipment, cancelShipmentPrompt } from './cancel-shipment';
import { ShipmentResponse, ShipmentCharge, TimelineStep, ShipmentDrs, ShipmentStatusHistoryEntry, JourneyStep, Manifest, ShipmentEwayBillInfo, PaymentModeChange, PaymentModeTarget } from '@core/models/shipment.model';
import { TrackingCard } from './components/tracking-card';
import { ChargeSummary } from './components/charge-summary';
import { AddPodInput, ShipmentPodCard } from './components/shipment-pod-card';
import { PodFilesUpload, ShipmentPodFilesCard } from './components/shipment-pod-files-card';
import { BookingSummaryCard } from './components/booking-summary-card';
import { PodService } from '@core/services/pod.service';
import { PodFile, PodVerification, ProofPhoto } from '@core/models/pod.model';
import { ShipmentCommunicationCard } from '@features/communication/components/shipment-communication-card';
import { ShipmentService } from './shipment.service';
import { courierHistory, manifestTo } from './courier-history';
import { EwayBillService } from './eway-bill.service';
import { paymentLabel, printConsignmentNote } from './consignment-note-print.util';
import { PrintLabels, ShipmentPrintService } from './shipment-print.service';
import { ShipmentForwardDialog } from './shipment-forward-dialog';
import { ShipmentResolveForwardDialog } from './shipment-resolve-forward-dialog';
import { emptyPage } from '@core/models/page.model';
import { TicketService } from '@core/services/ticket.service';
import { Ticket } from '@core/models/ticket.model';
import { FollowUpService } from '@core/services/follow-up.service';
import { FollowUp } from '@core/models/follow-up.model';
import { ManifestService } from '@features/manifest/manifest.service';
import { VehicleService } from '@features/manifest/vehicle.service';
import { ShipmentMovementService } from '@features/shipment-movement/shipment-movement.service';

const WRITERS = [AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.BOOKING_OPERATOR];
interface MovementDoc {
  manifest: Manifest;
  createdAt: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  vehicle: string | null;
  driver: { name: string; mobile: string } | null;
}

const TIMELINE_ICONS: Record<string, string> = {
  BOOKED: 'add_box', MANIFEST_CREATED: 'qr_code_scanner',
  DISPATCHED: 'outbound', IN_SCAN: 'move_to_inbox', OUT_FOR_DELIVERY: 'directions_run',
  DELIVERED: 'task_alt'
};

/** Shipment Details — the booking in full, with the sender/receiver resolved, and links
 *  to the three sub-resource pages (Charges, History, Documents) the backend exposes as
 *  their own endpoints. */
import { ShipmentPayment } from '@core/models/shipment.model';
import { RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult } from './components/razorpay-qr-dialog';
import { CompanyQrDialog, CompanyQrDialogData, companyQrMessage } from './components/company-qr-dialog';

@Component({
  selector: 'app-shipment-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ShipmentExpensesCard, DecimalPipe, DatePipe, RouterLink, MatIconModule, UiCard, UiLoader, UiButton, TrackingCard, ShipmentActivityCard, ShipmentChangeHistory,
    ChargeSummary, BookingSummaryCard, ShipmentCommunicationCard, ShipmentBusCrossingCard, ShipmentPodCard, ShipmentPodFilesCard],
  template: `
    @if (loading()) {
      <app-loader [minHeight]="320" caption="Loading…" />
    } @else if (!shipment()) {
      <app-card><p class="empty">Shipment not found or outside your scope.</p></app-card>
    } @else {
      <div class="sv">
        @if (whereNow(); as w) {
          <div class="sv__where" role="status" data-where-now>
            <mat-icon>{{ w.icon }}</mat-icon>
            <div>
              <strong>{{ w.title }}</strong>
              @if (w.sub) { <span>{{ w.sub }}</span> }
            </div>
          </div>
        }
        <app-tracking-card [shipmentNumber]="shipment()!.shipmentNumber" [trackingNumber]="shipment()!.trackingNumber"
                           [status]="shipment()!.status" [undelivered]="shipment()!.undelivered" [returning]="!!shipment()!.rto"
                           [bookingDate]="shipment()!.bookingDate"
                           [expectedDeliveryDate]="shipment()!.expectedDeliveryDate ?? null"
                           [deliveredAt]="shipment()!.deliveredAt ?? null"
                           [holders]="holders()"
                           [forwarder]="forwarder()"
                           [weight]="shipment()!.actualWeight" [chargeableWeight]="shipment()!.chargeableWeight" />

        @if (paymentMode(); as pm) {
          @if (pm.changed) {
            <div class="pm-flag" role="status">
              <mat-icon>swap_horiz</mat-icon>
              <div>
                <strong>Payment mode changed by admin</strong>
                <span>{{ pm.changedFromModeName }} → {{ pm.currentModeName }}
                  @if (pm.changedAt) { · {{ pm.changedAt | date: 'dd MMM yyyy, h:mm a' }} }</span>
              </div>
            </div>
          }
        }

        @if (shipment()!.international; as intl) {
          <div class="sv__intl" role="note" data-international>
            <mat-icon>public</mat-icon>
            <span><b>International {{ intl.direction === 'IMPORT' ? 'import' : 'export' }}</b>
              · {{ intl.countryName }}@if (intl.courierName) { · {{ intl.courierName }}@if (intl.forwarder) { ({{ intl.forwarder }}) } }
              @if (intl.consigneeCompany) { · {{ intl.consigneeCompany }} }
              · <a routerLink="/shipments/international">International Shipments</a></span>
          </div>
        }

        @if (partnerLine(); as pl) {
          <div class="sv__intl sv__partner" role="note" data-partner-status [class.sv__partner--flag]="pl.flagged">
            <mat-icon>{{ pl.flagged ? 'report' : 'local_shipping' }}</mat-icon>
            <span><b>Partner status</b> · {{ pl.text }}@if (pl.checkedAt) { · checked {{ pl.checkedAt | date: 'd MMM, h:mm a' }} }
              @if (pl.note) { · <span class="sv__partner-note">{{ pl.note }}</span> }</span>
          </div>
        }

        @if (razorpayDue(); as cp) {
          <div class="sv__paydue" role="alert" data-pay-due>
            <mat-icon>payments</mat-icon>
            <span><b>Payment pending</b> · Razorpay · ₹{{ cp.amount | number: '1.2-2' }}</span>
            <span class="sv__spacer"></span>
            @if (isCompanyLevel()) {
              <app-button variant="stroked" icon="check" (pressed)="receivedOnCompanyQr()">Received on company QR</app-button>
            }
            <app-button variant="primary" icon="qr_code_2" (pressed)="showPaymentQr()">Pay with Razorpay</app-button>
          </div>
        }

        <!-- Booking at a glance: route, payment mode, forwarding no., booking branch and who booked it. -->
        <app-booking-summary-card
          [fromCity]="shipment()!.fromCity ?? null" [fromPincode]="shipment()!.pickupPincode"
          [toCity]="shipment()!.toCity ?? null" [toPincode]="shipment()!.deliveryPincode"
          [paymentMode]="paymentModeLabel(shipment()!.paymentModeId) + (shipment()!.codAmount ? ' · collect ₹' + shipment()!.codAmount : '')" [defaultRate]="shipment()!.defaultRate === true" [ratePending]="shipment()!.ratePending === true" [paymentStatus]="counterPayment()?.status ?? null"
          [forwardingNumbers]="forwardingNumbers()"
          [bookingBranch]="branchLabel(shipment()!.bookingBranchId)"
          [bookedBy]="shipment()!.createdByName ?? null" [bookedAt]="shipment()!.createdDate ?? shipment()!.bookingDate"
          [forwarderNumber]="shipment()!.forwarderNumber ?? null"
          [canEditForwarding]="can().update && shipment()!.status !== 'CANCELLED'" [saving]="forwardingSaving()"
          (saveForwarding)="saveForwarderNumber($event)" />

        <div class="sv__actions">
          <a class="sv__link" [routerLink]="['/shipments', id, 'history']"><mat-icon>history</mat-icon> History</a>
          <a class="sv__link" [routerLink]="['/shipments', id, 'documents']"><mat-icon>description</mat-icon> Documents</a>
          <a class="sv__link" [routerLink]="['/support/tickets/new']"
             [queryParams]="{ shipmentId: id, branchId: shipment()!.bookingBranchId }">
            <mat-icon>support_agent</mat-icon> Raise Ticket</a>
          <a class="sv__link" [routerLink]="['/follow-ups/new']"
             [queryParams]="{ shipmentId: id, branchId: shipment()!.bookingBranchId }">
            <mat-icon>event_repeat</mat-icon> Create Follow-up</a>
          <span class="sv__spacer"></span>
          <app-button variant="stroked" icon="label" (pressed)="printLabels()">Print Labels</app-button>
          <app-button variant="stroked" icon="receipt" [loading]="challanBusy()" (pressed)="printChallan()" data-delivery-challan>Delivery Challan</app-button>
          <app-button variant="stroked" icon="receipt_long" [loading]="dlc2Busy()" (pressed)="printDlc2()" data-dlc2>Delivery Challan (DLC 2)</app-button>
          @if (charge(); as c) {
            <app-button variant="stroked" icon="print" (pressed)="print3(c)">Booking Receipt</app-button>
          }
          @if (canCashBill()) {
            <app-button variant="stroked" icon="receipt_long" (pressed)="cashBill()" data-cash-bill>Cash Bill (GST)</app-button>
          }
          @if (canEdit()) {
            <app-button variant="stroked" icon="edit" (pressed)="edit()">Edit</app-button>
          }
          @if (canRecalculate()) {
            <app-button variant="stroked" icon="price_change" [loading]="recalcBusy()" (pressed)="recalculate()" data-recalculate>Recalculate charges</app-button>
          }
          @if (canForward()) {
            <app-button variant="stroked" icon="local_shipping" (pressed)="forward()">Forward to courier</app-button>
          }
          @if (can().cancel && cancellable()) {
            <app-button variant="danger" icon="cancel" (pressed)="cancel()" data-cancel-shipment>Cancel shipment</app-button>
          }
          @if (canUndoDelivery()) {
            <app-button variant="danger" icon="undo" [loading]="undoBusy()" (pressed)="undoDelivery()" data-undo-delivery>Mark not delivered</app-button>
          }
        </div>

        @if (!shipment()!.forward && shipment()!.partnerCarrier; as p) {
          <app-card title="Partner carrier">
            <p class="sv__name" data-partner-carrier>Booked for {{ p.service }}</p>
            <p class="sv__sub">We do not deliver to {{ shipment()!.deliveryPincode }}. Bring it to the hub and forward it to {{ p.service }} from there; the price is already in the customer's amount.</p>
          </app-card>
        }
        @if (shipment()!.forward; as f) {
          <app-card title="Courier partner">
            @if (f.state === 'BOOKED') {
              <p class="sv__name">Forwarded to {{ courierName(f.provider) }} · {{ f.service }}</p>
              <p class="sv__sub">Courier AWB <strong>{{ f.awb || '—' }}</strong>@if (f.cost !== null) { · our cost ₹{{ f.cost | number: '1.2-2' }} }
                @if (f.forwardedAt) { · {{ f.forwardedAt | date: 'dd MMM yyyy, h:mm a' }} }</p>
              <p class="sv__sub">The customer keeps the OCCPL shipment number {{ shipment()!.shipmentNumber }}; the courier delivers.</p>
              @if (f.labelUrl) { <p class="sv__sub"><a class="sv__link" [href]="f.labelUrl" target="_blank" rel="noopener"><mat-icon>label</mat-icon> Open the courier's label</a></p> }
            } @else if (f.state === 'UNKNOWN') {
              <p class="sv__name">Forward to {{ courierName(f.provider) }} not confirmed</p>
              <p class="sv__sub">We could not tell whether {{ courierName(f.provider) }} accepted it{{ f.note ? ' (' + f.note + ')' : '' }}. Check with the courier before trying again; it is not retried automatically.</p>
              @if (canResolve()) {
                <app-button variant="stroked" icon="rule" (pressed)="resolveForward()">Resolve</app-button>
              }
            } @else {
              <p class="sv__sub">Being forwarded to {{ courierName(f.provider) }}…</p>
            }
          </app-card>
        }

        @if (shipment()!.returnPickup) {
          <app-card title="Reverse shipment (return pickup)">
            <p class="sv__name">Collect from the sender and deliver back to the business customer</p>
            <p class="sv__sub">The receiver is the business customer, who is billed for it. The sender is whoever the parcel is collected from.</p>
          </app-card>
        }

        @if (failedNow(); as u) {
          <div class="pm-flag sv__failed" role="status" data-undelivered>
            <mat-icon>report</mat-icon>
            <div>
              <strong>Undelivered (attempt {{ u.attempts }}){{ u.reasonLabel ? ': ' + u.reasonLabel : '' }}</strong>
              <span>@if (u.at) { {{ u.at | date: 'dd MMM yyyy, h:mm a' }} }@if (u.note) { · {{ u.note }} } · Waiting to be sent out again or returned</span>
            </div>
          </div>
        }

        @if (shipment()!.rto; as r) {
          <app-card title="Return to sender (RTO)">
            @if (shipment()!.status === 'RETURNED') {
              <p class="sv__name">Handed back to the sender@if (r.handedTo) { · received by {{ r.handedTo }} }</p>
              @if (r.deliveredAt) { <p class="sv__sub">{{ r.deliveredAt | date: 'dd MMM yyyy, h:mm a' }}</p> }
            } @else if (r.backAtOrigin) {
              <p class="sv__name">Back at the booking branch — hand it back to the sender</p>
              <p class="sv__sub"><a class="sv__link" href="/movement/returns"><mat-icon>assignment_return</mat-icon> Open Returns (RTO)</a></p>
            } @else {
              <p class="sv__name">On its way back to the booking branch</p>
              <p class="sv__sub">It travels on a normal Load Sheet to its booking branch, then is handed back from Returns (RTO).</p>
            }
            @if (r.startedAt) { <p class="sv__sub">Return started {{ r.startedAt | date: 'dd MMM yyyy, h:mm a' }}</p> }
          </app-card>
        }

        <div class="sv__grid-parties">
          <app-card title="Sender">
            <p class="sv__name">{{ shipment()!.senderName }}</p>
            <p class="sv__sub">{{ shipment()!.senderContact }}</p>
            <p class="sv__sub">{{ shipment()!.senderAddress }}</p>
          </app-card>

          <app-card title="Receiver">
            <p class="sv__name">{{ shipment()!.receiverName }}</p>
            <p class="sv__sub">{{ shipment()!.receiverContact }}</p>
            <p class="sv__sub">{{ shipment()!.receiverAddress }}</p>
          </app-card>
        </div>

        <div class="sv__grid2">
          <app-card [title]="combinedHistory() ? 'Shipment history' : 'Timeline'">
            @if (loadingDetails()) {
              <app-loader [minHeight]="140" caption="Loading…" />
            } @else if (combinedHistory(); as lines) {
              <!-- Went to an outside courier, failed a delivery or is a return: every step, with the courier's scans, newest first. -->
              @if (drs()?.courierTracking && !drs()?.courierTracking?.scans?.length) { <p class="text-caption">The courier has not sent any scans yet.</p> }
              <div class="tl" data-combined-history>
                @for (l of lines; track $index) {
                  <div class="tl__row tl__row--done" [class.tl__row--bad]="l.step === 'UNDELIVERED'" [attr.data-step]="l.step">
                    <div class="tl__icon"><mat-icon>{{ l.courier ? 'local_shipping' : (l.step && stepIcon(l.step)) || timelineIcon(l.status ?? '') }}</mat-icon></div>
                    <div class="tl__body">
                      <strong>{{ l.title }}</strong>
                      @if (l.note) { <span class="text-caption">{{ l.note }}</span> }
                      <span class="text-caption">{{ l.readable ? (l.at | date: 'd MMM y, h:mm a') : l.at }}</span>
                    </div>
                  </div>
                }
              </div>
            } @else {
              <div class="tl">
                @for (step of steps(); track step.status; let i = $index) {
                  <div class="tl__row" [class.tl__row--done]="step.completed">
                    <div class="tl__icon"><mat-icon>{{ timelineIcon(step.status) }}</mat-icon></div>
                    <div class="tl__body">
                      <strong>{{ step.label }}</strong>
                      @if (stepTo(step); as to) { <span class="text-caption" data-manifest-to>{{ to }}</span> }
                      @if (step.completed) {
                        <span class="text-caption">{{ step.changedAt | date: 'medium' }}</span>
                      } @else if (step.status === 'BOOKED' && laterDone(i) && shipment()?.bookingDate) {
                        <span class="text-caption">{{ shipment()!.bookingDate | date: 'mediumDate' }}</span>
                      } @else if (laterDone(i)) {
                        <span class="text-caption tl__pending">Skipped</span>
                      } @else {
                        <span class="text-caption tl__pending">Pending</span>
                      }
                    </div>
                  </div>
                }
              </div>
            }
          </app-card>

          <app-card title="Charges">
            @if (loadingDetails()) {
              <app-loader [minHeight]="140" caption="Loading…" />
            } @else if (charge()?.amountsHidden) {
              <p class="amt-hidden" data-amounts-hidden><mat-icon>lock</mat-icon>Credit (To Be Billed) shipment: its amounts are billed to the client and are shown to the company admin only.</p>
            } @else if (charge(); as c) {
              <app-charge-summary [charges]="c" />
              @if (paymentMode(); as pm) {
                @if (pm.changeable) {
                  <div class="pm-edit">
                    <span class="pm-edit__l">Payment mode: <strong>{{ pm.currentModeName }}</strong></span>
                    @for (t of pm.targets; track t.id) {
                      <app-button variant="stroked" icon="swap_horiz" [loading]="paymentModeSaving()"
                                  (pressed)="changePaymentMode(pm, t)">Change to {{ t.name }}</app-button>
                    }
                    <span class="rate-edit__h">Any status but cancelled. Switching moves the booking wallet, and the delivery branch wallet once it has the shipment.</span>
                  </div>
                }
              }
              @if (canEditRate()) {
                <div class="rate-edit">
                  <label class="rate-edit__l">Rate/KG
                    <input class="rate-edit__i" type="number" min="0.01" step="0.01"
                           [value]="rateInput() ?? currentRatePerKg()" (input)="onRateInput($event)" />
                  </label>
                  <app-button variant="stroked" icon="calculate" [loading]="rateCalculating()"
                              [disabled]="rateInput() === null" (pressed)="calculateRate()">Calculate</app-button>
                  <app-button icon="check" [loading]="rateSaving()" [disabled]="!ratePreview()"
                              (pressed)="saveRate()">Update Rate/KG</app-button>
                  <span class="rate-edit__h">Calculate to preview the new charges, then update.</span>
                </div>
                @if (ratePreview(); as p) {
                  <div class="rate-preview">
                    <div class="rate-preview__t">Preview at {{ rateInput() | number: '1.2-2' }}/KG — not saved yet</div>
                    <app-charge-summary [charges]="p" />
                  </div>
                }
              }
            } @else {
              <p class="empty">No charge record.</p>
            }
          </app-card>

          <!-- Charges added after booking, with a reason; billed on the customer's invoice (no GST). -->
          <app-shipment-expenses-card [shipmentId]="shipment()!.id" [active]="shipment()!.status !== 'CANCELLED'" />
        </div>

        <app-card title="Loading Sheet / THC" subtitle="Every load sheet this shipment has travelled on">
          @if (loadingMovement()) {
            <app-loader [minHeight]="100" caption="Loading…" />
          } @else if (!movementDocs().length) {
            <p class="empty">Not on a loading sheet yet.</p>
          } @else {
            <div class="mt-wrap">
              <table class="mt">
                <thead>
                  <tr>
                    <th>Loading Sheet / THC No.</th><th>To</th><th>Status</th><th>Created</th><th>Dispatched</th>
                    <th>Received</th><th>Vehicle</th><th>Driver</th><th>CD No.</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of movementDocs(); track d.manifest.id) {
                    <tr>
                      <td class="mt__strong">{{ d.manifest.manifestNumber }}</td>
                      <td>{{ docTo(d.manifest) }}</td>
                      <td><span class="tag">{{ d.manifest.status }}</span></td>
                      <td>{{ d.createdAt | date: 'dd MMM yyyy, h:mm a' }}</td>
                      <td>{{ d.dispatchedAt ? (d.dispatchedAt | date: 'dd MMM yyyy, h:mm a') : '—' }}</td>
                      <td>{{ d.receivedAt ? (d.receivedAt | date: 'dd MMM yyyy, h:mm a') : 'Pending' }}</td>
                      <td>{{ d.vehicle || '—' }}</td>
                      <td>{{ d.driver ? d.driver.name + (d.driver.mobile !== '—' ? ' · ' + d.driver.mobile : '') : '—' }}</td>
                      <td class="mono">{{ d.manifest.forwardingNumber || '—' }}</td>
                      <td>
                        <a class="sv__link" [routerLink]="['/movement/trip-hire-challan']" [queryParams]="{ manifestNumber: d.manifest.manifestNumber }">
                          <mat-icon>outbound</mat-icon> THC</a>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </app-card>

        <app-card title="DRS (Delivery Run Sheet)">
          @if (loadingMovement()) {
            <app-loader [minHeight]="100" caption="Loading…" />
          } @else if (drs(); as r) {
            <div class="mt-wrap">
              <table class="mt">
                <thead>
                  <tr>
                    <th>DRS No.</th><th>Status</th><th>Created</th><th>Delivered</th>
                    <th>Delivery Person</th><th>Vehicle</th><th>Received By</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td class="mt__strong">{{ r.drsNumber || '—' }}</td>
                    <td><span class="tag">{{ words(r.status) }}</span></td>
                    <td>{{ r.assignedAt | date: 'dd MMM yyyy, h:mm a' }}</td>
                    <td>{{ r.deliveredAt ? (r.deliveredAt | date: 'dd MMM yyyy, h:mm a') : 'Pending' }}</td>
                    <td>{{ deliveryPerson() || '—' }}</td>
                    <td>{{ drsVehicle() || '—' }}</td>
                    <td>{{ r.receiverName || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          } @else {
            <p class="empty">Not out for delivery yet.</p>
          }
        </app-card>

        <app-shipment-change-history [shipmentId]="id" [shipmentNumber]="shipment()!.shipmentNumber" />

        <app-shipment-activity [shipmentId]="id" [shipmentNumber]="shipment()!.shipmentNumber" />

        <div class="sv__grid2">
          <app-card title="Tickets" [subtitle]="tickets().length + ' raised for this shipment'">
            @if (loadingRelated()) {
              <app-loader [minHeight]="80" caption="Loading…" />
            } @else if (!tickets().length) {
              <p class="empty">No tickets raised for this shipment.</p>
            } @else {
              <div class="rel">
                @for (t of tickets(); track t.id) {
                  <a class="rel__row" [routerLink]="['/support/tickets', t.id]">
                    <span class="rel__title">{{ t.ticketNumber }} — {{ t.subject }}</span>
                    <span class="tag">{{ t.status }}</span>
                  </a>
                }
              </div>
            }
          </app-card>

          <app-card title="Follow-ups" [subtitle]="followUps().length + ' raised for this shipment'">
            @if (loadingRelated()) {
              <app-loader [minHeight]="80" caption="Loading…" />
            } @else if (!followUps().length) {
              <p class="empty">No follow-ups raised for this shipment.</p>
            } @else {
              <div class="rel">
                @for (f of followUps(); track f.id) {
                  <a class="rel__row" [routerLink]="['/follow-ups', f.id]">
                    <span class="rel__title">{{ f.title }}</span>
                    <span class="tag">{{ f.status }}</span>
                  </a>
                }
              </div>
            }
          </app-card>
        </div>

        @if (!loadingDetails() && isCompanyLevel() && charge(); as c) {
          <app-card title="Booking Branch Commission" subtitle="Computed from the booking branch's own charge percentages.">
            <div class="commission">
              <div class="commission__row"><span>Commission on Basic Freight</span><strong>{{ c.commissionOnBasicFreight | number:'1.2-2' }}</strong></div>
              <div class="commission__row"><span>Branch Commission on Other Amount</span><strong>{{ c.branchCommissionOnOtherAmount | number:'1.2-2' }}</strong></div>
              <div class="commission__row"><span>Company Commission on Basic Freight</span><strong>{{ c.companyCommissionOnBasicFreight | number:'1.2-2' }}</strong></div>
              <div class="commission__row commission__row--total"><span>Total Commission</span><strong>{{ c.totalCommission | number:'1.2-2' }}</strong></div>
            </div>
          </app-card>
        }

        <div class="sv__grid">
          <app-card title="Service">
            <dl class="kv">
              <dt>Delivery Branch</dt><dd>{{ branchLabel(shipment()!.deliveryBranchId) }}</dd>
              @if (shipment()!.status !== 'DELIVERED' && shipment()!.currentLocationId) {
                <dt>Current Stock</dt><dd>Stock at {{ branchLabel(shipment()!.currentLocationId!) }}</dd>
              }
              <dt>Service Type</dt><dd>{{ serviceTypeLabel(shipment()!.serviceTypeId) }}</dd>
              <dt>Package Type</dt><dd>{{ packageTypeLabel(shipment()!.packageTypeId) }}</dd>
              @if (counterPayment(); as cp) {
                <dt>Paid By</dt>
                <dd class="cpay">
                  {{ cp.method === 'RAZORPAY' ? 'Razorpay' : cp.method === 'UPI_QR' ? 'UPI QR' : 'Cash' }}
                  · ₹{{ cp.amount | number: '1.2-2' }}
                  <span class="cpay__st" [class.cpay__st--due]="cp.status === 'PENDING'">{{ cp.status === 'PAID' ? 'Paid' : 'Payment pending' }}</span>
                  @if (cp.reference) { <span class="cpay__ref">Ref {{ cp.reference }}</span> }
                </dd>
              }
              <dt>Shipment Type</dt><dd>{{ shipment()!.shipmentType === 'NON_DOCUMENT' ? 'Non-document' : words(shipment()!.shipmentType) }}</dd>
              <dt>Delivery Type</dt><dd>{{ shipment()!.deliveryType === 'DOOR' ? 'Door Delivery' : 'Office Delivery' }}</dd>
              @if (shipment()!.appointmentDelivery) {
                <dt>Appointment Delivery</dt>
                <dd>{{ shipment()!.appointmentDate }} · {{ shipment()!.appointmentTimeSlot }}</dd>
              }
              @if (shipment()!.insuranceApplicable) {
                <dt>FOV</dt><dd>Applicable (2% of Invoice Value)</dd>
              }
            </dl>
          </app-card>

          @if (shipment()!.flowType === 'MSRTC') {
            <app-shipment-bus-crossing-card [shipmentId]="shipment()!.id" [canEdit]="can().update"
              [fromBranchId]="shipment()!.bookingBranchId" [toBranchId]="shipment()!.deliveryBranchId ?? null" />
          }

          <app-card title="Weight &amp; Value">
            <dl class="kv">
              <dt>Actual Weight</dt><dd class="mono">{{ shipment()!.actualWeight | number: '1.3-3' }} kg</dd>
              <dt>Volumetric Weight</dt><dd class="mono">{{ shipment()!.volumetricWeight | number: '1.3-3' }} kg</dd>
              <dt>Chargeable Weight</dt><dd class="mono">{{ shipment()!.chargeableWeight | number: '1.3-3' }} kg@if (shipment()!.minWeightApplied) { (customer's minimum) }</dd>
              <dt>Number of Packages</dt><dd>{{ shipment()!.numberOfPackages }}</dd>
              @if (shipment()!.declaredValue) { <dt>Declared Value</dt><dd class="mono">{{ shipment()!.declaredValue | number: '1.2-2' }}</dd> }
            </dl>
          </app-card>

          <app-card title="Items" [subtitle]="shipment()!.items.length + ' package(s)'">
            <div class="sv__desc">
              <span><span class="sv__desc-l">Description</span> {{ description() || '—' }}</span>
              @if (canEditDescription()) {
                <app-button variant="stroked" icon="edit_note" id="sv-edit-desc" [loading]="descriptionSaving()" (pressed)="editDescription()">Edit Description</app-button>
              }
            </div>
            <div class="sv__items">
              @for (i of shipment()!.items; track i.id) {
                <div class="sv__item">
                  <span>{{ i.itemName }} × {{ i.quantity }}@if (i.fragile) { <span class="tag">Fragile</span> }@if (i.dangerousGoods) { <span class="tag tag--d">DG</span> }</span>
                  <span class="mono">{{ i.weight }} kg</span>
                </div>
              }
            </div>
          </app-card>

          @if (shipment()!.remarks) {
            <app-card title="Remarks"><p class="sv__remarks">{{ shipment()!.remarks }}</p></app-card>
          }

          @if (shipment()!.ewayBillRequired || shipment()!.invoiceValue || shipment()!.ewayBill) {
            <app-card title="E-Way Bill" subtitle="Part-A generated at booking, Part-B at manifest dispatch.">
              <dl class="kv">
                <dt>Required</dt><dd>{{ shipment()!.ewayBillRequired ? 'Yes' : 'No' }}</dd>
                @if (shipment()!.invoiceValue != null) {
                  <dt>Invoice Value</dt><dd class="mono">{{ shipment()!.invoiceValue | number: '1.2-2' }}</dd>
                }
                @if (shipment()!.ewayBill; as eb) {
                  <dt>Overall Status</dt>
                  <dd><span class="eway-status" [class.eway-status--failed]="eb.status === 'FAILED'"
                            [class.eway-status--done]="eb.status === 'GENERATED'">{{ eb.status }}</span></dd>
                  <dt>E-Way Bill Number</dt><dd class="mono">{{ eb.ewayBillNumber || '— not yet issued —' }}</dd>
                  <dt>Part-A</dt><dd>{{ partAStatusLabel(eb) }}</dd>
                  <dt>Part-B</dt><dd>{{ partBStatusLabel(eb) }}</dd>
                  @if (eb.validFrom || eb.validUntil) {
                    <dt>Validity</dt>
                    <dd>{{ eb.validFrom ? (eb.validFrom | date: 'mediumDate') : '—' }} – {{ eb.validUntil ? (eb.validUntil | date: 'mediumDate') : '—' }}</dd>
                  }
                  @if (eb.status === 'FAILED' && eb.lastError) {
                    <dt>Failure Reason</dt><dd class="eway-missing">{{ eb.lastError }}</dd>
                  }
                  @if (eb.documentUrl) {
                    <dt>Document</dt><dd><a [href]="eb.documentUrl" target="_blank" rel="noopener">View document</a></dd>
                  }
                } @else if (shipment()!.ewayBillRequired) {
                  <dt>E-Way Bill</dt><dd class="eway-missing">Not generated yet</dd>
                }
              </dl>
              @if (can().update && shipment()!.ewayBill; as eb) {
                <div class="eway-actions">
                  @if (canRetryEwayBill(eb)) {
                    <app-button variant="stroked" [loading]="ewayBillBusy()" (pressed)="retryEwayBill(eb.id)">Retry</app-button>
                  }
                  @if (eb.status !== 'CANCELLED') {
                    <app-button variant="stroked" (pressed)="ewayBillFile.click()">Upload Document</app-button>
                    <input #ewayBillFile type="file" accept=".pdf,.jpg,.jpeg,.png" hidden (change)="onEwayBillFile($event, eb.id)" />
                    <app-button variant="danger" [loading]="ewayBillBusy()" (pressed)="cancelEwayBill(eb.id)">Cancel</app-button>
                  }
                </div>
              }
            </app-card>
          }

          @if (shipment()!.shipmentImageUrl) {
            <app-card title="Shipment Photo">
              <img class="sv__pod" [src]="shipment()!.shipmentImageUrl" alt="Shipment photo" />
            </app-card>
          }

          @if (shipment()!.installation; as ins) {
            <app-card title="Installation" subtitle="The customer asked for installation at delivery.">
              <dl class="kv">
                <dt>Status</dt>
                <dd>{{ ins.status === 'INSTALLED' ? 'Installed' : ins.status === 'NOT_INSTALLED' ? 'Not installed' : 'Not recorded yet' }}</dd>
                @if (ins.status === 'INSTALLED') {
                  <dt>Installation charge</dt><dd>{{ ins.charge != null ? ('₹' + ins.charge + ' + GST') : 'None (not set in the Charges Master)' }}</dd>
                }
                @if (ins.recordedAt) { <dt>Recorded</dt><dd>{{ ins.recordedAt | date: 'medium' }}</dd> }
              </dl>
              @if (!ins.status && shipment()!.status === 'DELIVERED' && can().update) {
                <div class="eway-actions">
                  <app-button [loading]="installationBusy()" (pressed)="recordInstallation(true)">Installed</app-button>
                  <app-button variant="stroked" [loading]="installationBusy()" (pressed)="recordInstallation(false)">Not installed</app-button>
                </div>
              }
            </app-card>
          }

          <app-shipment-pod-card [photoUrl]="shipment()!.podPhotoUrl ?? null" [signatureUrl]="shipment()!.podSignatureUrl ?? null"
                                 [deliveredAt]="shipment()!.deliveredAt ?? null"
                                 [override]="shipment()!.podOverride ?? null" [verification]="podVerification()" [proofPhotos]="proofPhotos()" [delivered]="shipment()!.status === 'DELIVERED'"
                                 [canManage]="canManagePod()" [defaultReceiver]="shipment()!.receiverName" [busy]="podBusy()"
                                 (addPod)="addPod($event)" (removePod)="removePod()" />

          <app-shipment-pod-files-card [files]="podFiles()" [canUpload]="canUploadPodFiles()" [canRemove]="isCompanyLevel()"
                                       [busy]="podFilesBusy()" (upload)="uploadPodFiles($event)" (remove)="removePodFile($event)" />

          <app-shipment-communication-card [shipmentId]="shipment()!.id" />
        </div>
      </div>
    }
  `,
  styles: [`
    .cpay { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .cpay__st { padding: 2px 10px; border-radius: 999px; font: 700 13px var(--font-sans); background: #e6f6ec; color: #16794a; }
    .cpay__st--due { background: #fff6e0; color: #8a5a00; }
    .cpay__ref { font: 400 13px var(--font-sans); color: var(--content-muted); }
    .mt-wrap { overflow-x:auto; }
    .mt { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    .mt th { text-align:left; padding:10px 12px; font-weight:600; font-size:15px; color:var(--content-muted);
      border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    .mt td { padding:12px; border-bottom:1px solid var(--surface-border); color:var(--content-fg); white-space:nowrap; }
    .mt tbody tr:last-child td { border-bottom:0; }
    .mt__strong { font-weight:600; }
    .mt .tag { margin-left:0; background:var(--brand-100); color:var(--brand-700); }
    .sv { display:flex; flex-direction:column; gap:16px; }
    .sv__actions { display:flex; align-items:center; gap:16px; flex-wrap:wrap; }
    .sv__link { display:inline-flex; align-items:center; gap:6px; font:600 16px var(--font-sans); color:var(--content-fg);
      text-decoration:none; padding:8px 4px; }
    .sv__link:hover { color:var(--brand-600); }
    .sv__link mat-icon { font-size:18px; width:18px; height:18px; }
    .sv__spacer { flex:1; }
    .sv__where { display:flex; align-items:center; gap:14px; padding:16px 22px; border-radius:var(--r-card-lg); background:var(--brand-50); border:1px solid var(--brand-100); color:var(--brand-700); }
    .sv__where mat-icon { flex:none; font-size:30px; width:30px; height:30px; }
    .sv__where div { display:flex; flex-direction:column; gap:2px; min-width:0; overflow-wrap:anywhere; }
    .sv__where strong { font:700 20px var(--font-sans); }
    .sv__where span { font:400 16px var(--font-sans); color:var(--content-fg); }
    .sv__intl { display:flex; align-items:center; gap:8px; padding:10px 14px; border-radius:12px; background:var(--color-surface-2, #f3f4f8); font-size:13px; }
    .sv__partner--flag { background:var(--danger-bg, #FEE2E2); color:var(--danger, #B91C1C); }
    .sv__partner-note { font-weight:600; }
    .sv__intl mat-icon { font-size:18px; width:18px; height:18px; }
    .sv__paydue { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:10px 14px; border-radius:12px; background:#fff6e0; color:#8a5a00; border:1px solid #f3d48a; font-size:14px; }
    .sv__paydue mat-icon { font-size:20px; width:20px; height:20px; }
    .sv__grid-parties { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
    .sv__grid2 { display:grid; grid-template-columns:1.3fr 1fr; gap:16px; align-items:start; }
    .tl { display:flex; flex-direction:column; }
    .tl__row { display:flex; gap:14px; align-items:flex-start; padding:10px 4px; position:relative; }
    .tl__row:not(:last-child)::before { content:''; position:absolute; left:19px; top:40px; bottom:-2px; width:2px; background:var(--surface-border); }
    .tl__icon { width:38px; height:38px; border-radius:50%; background:var(--surface-muted); color:var(--content-muted); display:grid; place-items:center; flex:0 0 auto; z-index:1; }
    .sv__failed { border-color:var(--danger); background:var(--danger-bg); color:var(--danger); }
    .tl__row--bad .tl__icon.tl__icon { background:var(--danger-bg); color:var(--danger); }
    .tl__row--bad .tl__body strong { color:var(--danger); }
    .tl__row--done .tl__icon { background:var(--brand-50); color:var(--brand-600); }
    .tl__body { display:flex; flex-direction:column; gap:2px; padding-top:6px; }
    .tl__body strong { font:600 17px var(--font-sans); color:var(--content-fg); }
    .tl__row:not(.tl__row--done) .tl__body strong { color:var(--content-muted); }
    .tl__pending { font-style:italic; }
    .sv__grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
    .sv__grid app-card:nth-child(3) { grid-column:1 / -1; }
    .sv__name { margin:0; font:600 18px var(--font-sans); color:var(--content-fg); }
    .sv__sub { margin:4px 0 0; font:400 16px var(--font-sans); color:var(--content-muted); }
    .kv { display:grid; grid-template-columns:160px 1fr; gap:10px 16px; margin:0; }
    .kv dt { font:500 16px var(--font-sans); color:var(--content-muted); }
    .kv dd { font:600 17px var(--font-sans); color:var(--content-fg); margin:0; }
    .mono { font-family:var(--font-mono, ui-monospace); }
    .sv__items { display:flex; flex-direction:column; gap:6px; }
    .sv__item { display:flex; justify-content:space-between; font:400 16px var(--font-sans); color:var(--content-fg);
      padding:6px 0; border-bottom:1px solid var(--surface-border); }
    .tag { font:600 13px var(--font-sans); padding:2px 6px; border-radius:6px; background:var(--warning-bg); color:var(--warning); margin-left:6px; }
    .tag--d { background:var(--danger-bg); color:var(--danger); }
    .rate-edit { display:flex; align-items:flex-end; gap:12px; flex-wrap:wrap; margin-top:16px; padding-top:16px; border-top:1px solid var(--border, #e5e7eb); }
    .rate-edit__l { display:flex; flex-direction:column; gap:4px; font:500 15px var(--font-sans); color:var(--content-fg); }
    .rate-edit__i { width:120px; padding:8px 10px; font:400 17px var(--font-sans); border:1px solid var(--border, #d1d5db); border-radius:6px; background:transparent; color:inherit; }
    .pm-flag { display:flex; align-items:center; gap:12px; padding:12px 16px; border-radius:10px; border:1px solid var(--warning, #f59e0b); background:var(--warning-bg, #fef3c7); color:var(--warning-fg, #92400e); }
    .pm-flag mat-icon { flex:none; }
    .pm-flag div { display:flex; flex-direction:column; gap:2px; font:400 16px var(--font-sans); }
    .pm-flag strong { font-weight:600; }
    .pm-edit { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-top:16px; padding-top:16px; border-top:1px solid var(--border, #e5e7eb); }
    .pm-edit__l { font:400 17px var(--font-sans); }
    .rate-preview { margin-top:12px; padding:12px; border:1px dashed var(--border, #d1d5db); border-radius:8px; }
    .rate-preview__t { font:600 15px var(--font-sans); margin-bottom:8px; opacity:.8; }
    .rate-edit__h { font:400 15px var(--font-sans); opacity:.7; }
    .sv__desc { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:12px; font:600 17px var(--font-sans); color:var(--content-fg); }
    .sv__desc-l { font:500 16px var(--font-sans); color:var(--content-muted); margin-right:6px; }
    .amt-hidden { display:flex; align-items:center; gap:8px; margin:0; font:500 16px var(--font-sans); color:var(--content-muted); }
    .amt-hidden mat-icon { color:var(--brand-500); }
    .sv__remarks { margin:0; font:400 17px var(--font-sans); color:var(--content-fg); }
    .sv__pod { display:block; max-width:100%; max-height:360px; border-radius:var(--r-field); border:1px solid var(--surface-border); }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:24px; }
    .commission { display:flex; flex-direction:column; gap:10px; }
    .commission__row { display:flex; align-items:center; justify-content:space-between; font:400 17px var(--font-sans); color:var(--content-fg); }
    .commission__row strong { font-weight:600; }
    .commission__row--total { border-top:1px solid var(--surface-border); padding-top:10px; margin-top:2px; }
    .commission__row--total strong { color:var(--brand-600); }
    .eway-missing { color:var(--danger); }
    .eway-actions { display:flex; gap:10px; margin-top:14px; flex-wrap:wrap; }
    .eway-status { font:600 15px var(--font-sans); letter-spacing:.02em; }
    .eway-status--done { color:var(--brand-600); }
    .eway-status--failed { color:var(--danger); }
    .rel { display:flex; flex-direction:column; gap:2px; }
    .rel__row { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 4px;
      border-bottom:1px solid var(--surface-border); text-decoration:none; color:var(--content-fg); }
    .rel__row:last-child { border-bottom:0; }
    .rel__row:hover .rel__title { color:var(--brand-600); }
    .rel__title { font:500 16px var(--font-sans); }
    @media (max-width:860px){ .sv__grid-parties { grid-template-columns:1fr; } .sv__grid { grid-template-columns:1fr; } .sv__grid app-card:nth-child(3) { grid-column:auto; } .sv__grid2 { grid-template-columns:1fr; } }
  `]
})
export class ShipmentView implements OnInit {
  private readonly service = inject(ShipmentService);
  private readonly ewayBillService = inject(EwayBillService);
  private readonly ticketService = inject(TicketService);
  private readonly followUpService = inject(FollowUpService);
  private readonly manifestService = inject(ManifestService);
  private readonly vehicleService = inject(VehicleService);
  private readonly movementService = inject(ShipmentMovementService);
  private readonly podService = inject(PodService);
  private readonly auth = inject(AuthService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly confirmDialog = inject(DialogService);
  private readonly matDialog = inject(MatDialog);
  private readonly printer = inject(ShipmentPrintService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly loading = signal(true);
  readonly shipment = signal<ShipmentResponse | null>(null);
  /** Latest POD verification (app capture time/location) — only looked up for delivered shipments. */
  readonly podVerification = signal<PodVerification | null>(null);
  readonly proofPhotos = signal<ProofPhoto[]>([]);
  readonly loadingDetails = signal(true);
  readonly steps = signal<TimelineStep[]>([]);
  readonly charge = signal<ShipmentCharge | null>(null);
  readonly ewayBillBusy = signal(false);

  readonly loadingRelated = signal(true);
  readonly tickets = signal<Ticket[]>([]);
  readonly followUps = signal<FollowUp[]>([]);

  readonly loadingMovement = signal(false);
  readonly movementDocs = signal<MovementDoc[]>([]);
  readonly drs = signal<ShipmentDrs | null>(null);
  readonly statusHistory = signal<ShipmentStatusHistoryEntry[]>([]);
  readonly drsUser = signal<{ name: string; mobile: string } | null>(null);
  readonly drsVehicle = signal<string | null>(null);

  private readonly branchOptions = signal<SelectOption[]>([]);
  private readonly serviceTypeOptions = signal<SelectOption[]>([]);
  private readonly packageTypeOptions = signal<SelectOption[]>([]);
  private readonly paymentModeOptions = signal<SelectOption[]>([]);

  readonly forwardingSaving = signal(false);

  saveForwarderNumber(value: string): void {
    const s = this.shipment();
    if (!s) return;
    this.forwardingSaving.set(true);
    this.service.setForwarderNumber(s.id, value).subscribe({
      next: (r) => {
        this.forwardingSaving.set(false);
        this.shipment.update((cur) => (cur ? { ...cur, forwarderNumber: r.forwarderNumber } : cur));
        this.notify.success(r.forwarderNumber ? 'Forwarding number saved' : 'Forwarding number removed');
      },
      error: () => this.forwardingSaving.set(false)
    });
  }

  /** Anyone with edit rights edits a BOOKED shipment; the company admin may correct one at any status but cancelled. */
  readonly canEdit = computed(() => {
    const st = this.shipment()?.status;
    if (!st || !this.can().edit) return false;
    // An international booking is corrected on its own form, by booking staff, only while it is Booked.
    if (this.shipment()?.international) {
      return st === 'BOOKED' && this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.BOOKING_OPERATOR]);
    }
    return st === 'BOOKED' || (this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]) && st !== 'CANCELLED');
  });
  /** Company admin, as on Recalculate Charges; an international or cancelled booking is never priced again. */
  readonly canRecalculate = computed(() => {
    const s = this.shipment();
    return !!s && !s.international && s.status !== 'CANCELLED' && this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);
  });
  readonly recalcBusy = signal(false);
  /** The package description: every item's name, as the booking screens save it. */
  readonly description = computed(() => [...new Set((this.shipment()?.items ?? []).map((i) => i.itemName))].join(', '));
  /** Edit Description: anyone with edit rights, at any status but cancelled (only the description changes). */
  readonly canEditDescription = computed(() => {
    const s = this.shipment();
    return !!s && s.status !== 'CANCELLED' && s.items.length > 0 && this.can().edit;
  });
  readonly descriptionSaving = signal(false);

  editDescription(): void {
    const s = this.shipment();
    if (!s) return;
    this.confirmDialog.prompt({
      title: 'Edit Description', icon: 'edit_note',
      message: `What ${s.shipmentNumber} contains. It shows on the shipment, its prints and reports.`,
      label: 'Description', placeholder: 'e.g. Documents, Clothes, Mobile accessories', confirmLabel: 'Save', maxLength: 150,
      value: this.description()
    }).subscribe((text) => {
      if (!text || text === this.description()) return;
      this.descriptionSaving.set(true);
      this.service.setDescription(s.id, text).subscribe({
        next: () => { this.descriptionSaving.set(false); this.notify.success('Description saved.'); this.load(); },
        error: (e) => { this.descriptionSaving.set(false); this.notify.error(e?.error?.message ?? 'Could not save the description.'); }
      });
    });
  }

  /** The company admin adds or removes the POD at any status short of cancelled / returned. */
  readonly canManagePod = computed(() => {
    const st = this.shipment()?.status;
    return !!st && st !== 'CANCELLED' && st !== 'RETURNED' && this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);
  });
  readonly podBusy = signal(false);

  /** POD and proof files office staff attach at any status (images or PDF). */
  readonly podFiles = signal<PodFile[]>([]);
  readonly podFilesBusy = signal(false);
  readonly canUploadPodFiles = computed(() => !!this.shipment()
    && this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.HUB_MANAGER, AppRole.BOOKING_OPERATOR]));

  private loadPodFiles(shipmentId: string): void {
    this.service.podFiles(shipmentId).subscribe({ next: (l) => this.podFiles.set(l ?? []), error: () => undefined });
  }

  uploadPodFiles(u: PodFilesUpload): void {
    const s = this.shipment();
    if (!s || !u.files.length) return;
    this.podFilesBusy.set(true);
    let done = 0;
    from(u.files).pipe(concatMap((f) => this.service.addPodFile(s.id, u.type, f).pipe(tap((l) => { done++; this.podFiles.set(l ?? []); }))))
      .subscribe({
        complete: () => {
          this.podFilesBusy.set(false);
          const what = u.type === 'PROOF' ? 'proof' : 'POD';
          this.notify.success(done === 1 ? `${what === 'POD' ? 'POD' : 'Proof'} file uploaded.` : `${done} ${what} files uploaded.`);
        },
        error: (e) => {
          this.podFilesBusy.set(false);
          this.loadPodFiles(s.id);
          const msg = e?.error?.message ?? 'Could not upload the file.';
          this.notify.error(done ? `${done} of ${u.files.length} uploaded. ${msg}` : msg);
        }
      });
  }

  removePodFile(f: PodFile): void {
    const s = this.shipment();
    if (!s) return;
    this.confirmDialog.prompt({
      title: 'Remove file',
      message: `Remove this ${f.type === 'PROOF' ? 'proof' : 'POD'} file from ${s.shipmentNumber}? It is kept in the history.`,
      label: 'Reason', placeholder: 'e.g. wrong file', confirmLabel: 'Remove', danger: true, maxLength: 255
    }).subscribe((reason) => {
      if (!reason) return;
      this.podFilesBusy.set(true);
      this.service.removePodFile(s.id, f.id, reason).subscribe({
        next: () => { this.podFilesBusy.set(false); this.notify.success('File removed.'); this.loadPodFiles(s.id); },
        error: (e) => { this.podFilesBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not remove the file.'); }
      });
    });
  }

  addPod(p: AddPodInput): void {
    const s = this.shipment();
    if (!s) return;
    this.podBusy.set(true);
    this.podService.uploadByCompany(s.id, { photo: p.photo, signature: p.signature, receiverName: p.receiverName,
      deliveryDate: p.deliveryDate, remark: p.remark }).subscribe({
      next: () => {
        this.podBusy.set(false);
        this.notify.success(s.status === 'DELIVERED' ? 'POD added.' : 'POD added and the shipment marked Delivered.');
        this.load();
      },
      error: (e) => { this.podBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not add the POD.'); }
    });
  }

  /**
   * A delivery recorded by mistake (owner, 2026-12-19): the Company Admin, or a Branch Manager (the server checks the
   * shipment is their branch's), takes it back with a reason.
   */
  readonly canUndoDelivery = computed(() => this.shipment()?.status === 'DELIVERED'
    && this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER]));
  readonly undoBusy = signal(false);

  undoDelivery(): void {
    const s = this.shipment();
    if (!s) return;
    this.confirmDialog.prompt({
      title: 'Mark not delivered',
      message: `Take back the delivery of ${s.shipmentNumber}? It goes back to its delivery branch (In-scan) and can go on a new DRS. `
        + 'Its POD is removed, cash collected at delivery is due again, and what the delivery paid (COD, DRS charge, commissions, '
        + 'partner earning) is reversed. Money paid online stays paid. A delivered message already sent to the customer cannot be taken back.',
      label: 'Reason', placeholder: 'e.g. marked delivered by mistake, parcel still with the delivery boy',
      confirmLabel: 'Mark not delivered', danger: true, maxLength: 255
    }).subscribe((reason) => {
      if (!reason?.trim()) return;
      this.undoBusy.set(true);
      this.service.undoDelivery(s.id, reason.trim()).subscribe({
        next: () => { this.undoBusy.set(false); this.notify.success(`${s.shipmentNumber} is not delivered: back at its branch for a new DRS.`); this.load(); },
        error: (e) => { this.undoBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not mark it not delivered.'); }
      });
    });
  }

  removePod(): void {
    const s = this.shipment();
    if (!s) return;
    this.confirmDialog.prompt({
      title: 'Remove POD',
      message: `Remove the POD photo and signature of ${s.shipmentNumber}? The shipment stays Delivered and you can add a new POD. The removed files are kept in the history.`,
      label: 'Reason', placeholder: 'e.g. wrong photo', confirmLabel: 'Remove POD', danger: true, maxLength: 255
    }).subscribe((reason) => {
      if (!reason) return;
      this.podBusy.set(true);
      this.service.removePod(s.id, reason).subscribe({
        next: () => { this.podBusy.set(false); this.notify.success('POD removed.'); this.load(); },
        error: (e) => { this.podBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not remove the POD.'); }
      });
    });
  }

  readonly can = computed(() => ({
    /** Edit and Edit Description. `update` below also covers forwarding, crossings and e-way bill, which only WRITERS may change. */
    edit: this.perms.canAccess({ roles: WRITERS, permissions: ['SHIPMENT_UPDATE'], ...RIGHT.editShipment }),
    update: this.perms.canAccess({ roles: WRITERS, permissions: ['SHIPMENT_UPDATE'] }),
    cancel: this.perms.canAccess({ roles: WRITERS, permissions: ['SHIPMENT_DELETE'] })
  }));
  /** The admin, or a branch / hub manager, on a shipment still at the hub that was not forwarded (the backend checks the hub is theirs). */
  readonly canForward = computed(() => {
    const st = this.shipment()?.status;
    return !!this.shipment() && !this.shipment()!.forward
      && (st === 'BOOKED' || st === 'READY_FOR_MANIFEST' || st === 'IN_SCAN')
      && this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.HUB_MANAGER]);
  });
  /** Forwarding No.: the co-loader's number for this AWB (outscan), then the courier partner's AWB when it was
   *  forwarded to one, each once. */
  /** The co-loader's courier's latest status from Shipway; null when the shipment is not tracked. */
  protected readonly partnerLine = computed(() => {
    const p = this.shipment()?.partnerStatus;
    if (!p) return null;
    const status = p.text || p.code || (p.error ? 'Not registered with Shipway' : 'Waiting for the first check');
    const flagged = p.outcome === 'FLAGGED';
    return {
      text: `${p.courier || 'Shipway'}: ${status}`,
      checkedAt: p.checkedAt ?? null,
      flagged,
      note: flagged ? 'Check with the courier and update by hand.' : (p.error ?? null)
    };
  });

  readonly forwardingNumbers = computed(() => {
    const s = this.shipment();
    if (!s) return [] as string[];
    const out: string[] = [];
    const own = s.forwarderNumber?.trim();
    if (own) out.push(own);
    const courier = s.forward?.state === 'BOOKED' ? s.forward.awb?.trim() : null;
    if (courier && courier !== own) out.push(`${courier} (${this.courierName(s.forward!.provider)})`);
    return out;
  });

  readonly canResolve = computed(() => this.shipment()?.forward?.state === 'UNKNOWN'
    && this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER, AppRole.HUB_MANAGER]));
  readonly cancellable = computed(() => !!this.shipment() && canCancelShipment(this.shipment()!.status,
    this.auth.hasAnyRole([AppRole.COMPANY_ADMIN, AppRole.BRANCH_MANAGER])));
  /** Commission is a company-level figure — hidden for branch-level roles tracking
   *  someone else's shipment (BRANCH_MANAGER, BOOKING_OPERATOR, etc). */
  readonly rateInput = signal<number | null>(null);
  readonly rateSaving = signal(false);
  readonly rateCalculating = signal(false);
  /** Charges recalculated for the typed Rate/KG; cleared whenever the input changes. */
  readonly ratePreview = signal<ShipmentCharge | null>(null);
  /** Admin-only, BOOKED-only — the backend enforces both, this just hides the control. */
  readonly canEditRate = computed(() =>
    this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]) && this.shipment()?.status === 'BOOKED');
  readonly currentRatePerKg = computed(() => {
    const c = this.charge(); const w = this.shipment()?.chargeableWeight;
    return c && w ? Math.round((c.freight / w) * 100) / 100 : 0;
  });

  /** DELHIVERY -> Delhivery (the shipment carries the courier's code). */
  protected courierName(code: string | null): string {
    return code ? code.charAt(0) + code.slice(1).toLowerCase().replace(/_(\w)/g, (_, c: string) => ' ' + c.toUpperCase()) : 'the courier';
  }

  protected forward(): void {
    const s = this.shipment();
    if (!s) return;
    this.matDialog.open(ShipmentForwardDialog, { data: { shipmentId: s.id, shipmentNumber: s.shipmentNumber }, autoFocus: false, panelClass: 'app-dialog' })
      .afterClosed().subscribe((r) => { if (r) this.load(); });
  }

  protected resolveForward(): void {
    const s = this.shipment();
    if (!s) return;
    this.matDialog.open(ShipmentResolveForwardDialog, {
      data: { shipmentId: s.id, shipmentNumber: s.shipmentNumber, courier: this.courierName(s.forward?.provider ?? null) },
      autoFocus: false, panelClass: 'app-dialog'
    }).afterClosed().subscribe((r) => { if (r) this.load(); });
  }

  protected onRateInput(e: Event): void {
    const v = Number((e.target as HTMLInputElement).value);
    this.rateInput.set(Number.isFinite(v) && v > 0 ? v : null);
    this.ratePreview.set(null);
  }

  protected calculateRate(): void {
    const s = this.shipment(); const rate = this.rateInput();
    if (!s || rate === null) return;
    this.rateCalculating.set(true);
    this.service.previewRatePerKg(s.id, rate).subscribe({
      next: (c) => { this.rateCalculating.set(false); this.ratePreview.set(c); },
      error: (e) => { this.rateCalculating.set(false); this.notify.error(e?.error?.message ?? 'Could not calculate.'); }
    });
  }

  protected saveRate(): void {
    const s = this.shipment(); const rate = this.rateInput();
    if (!s || rate === null) return;
    this.rateSaving.set(true);
    this.service.updateRatePerKg(s.id, s.version, rate).subscribe({
      next: () => { this.rateSaving.set(false); this.rateInput.set(null); this.ratePreview.set(null); this.notify.success('Rate/KG updated.'); this.load(); },
      error: (e) => { this.rateSaving.set(false); this.notify.error(e?.error?.message ?? 'Could not update Rate/KG.'); }
    });
  }

  readonly isCompanyLevel = computed(() => this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]));

  /** Admin-side PAID / TO_PAY switch state (null for branch users — the backend refuses them). */
  readonly paymentMode = signal<PaymentModeChange | null>(null);
  readonly paymentModeSaving = signal(false);

  private loadPaymentMode(): void {
    if (!this.isCompanyLevel()) { this.paymentMode.set(null); return; }
    this.service.paymentModeChange(this.id).pipe(catchError(() => of(null)))
      .subscribe((pm) => this.paymentMode.set(pm));
  }

  protected changePaymentMode(pm: PaymentModeChange, target: PaymentModeTarget): void {
    const s = this.shipment();
    if (!s) return;
    const blocker = switchBlocker(pm, target);
    if (blocker) {
      this.notify.error(blocker);
      return;
    }
    const message = switchMessage(pm, target);
    this.confirmDialog.confirm({
      title: `Change to ${target.name}`, message, confirmLabel: `Change to ${target.name}`
    }).subscribe((ok) => {
      if (!ok) return;
      this.paymentModeSaving.set(true);
      this.service.changePaymentMode(s.id, s.version, target.id).subscribe({
        next: () => {
          this.paymentModeSaving.set(false);
          this.notify.success(`Payment mode changed to ${target.name}.`);
          this.load();
        },
        error: (e) => {
          this.paymentModeSaving.set(false);
          this.notify.error(e?.error?.message ?? 'Could not change the payment mode.');
        }
      });
    });
  }

  id = '';

  /** How the customer paid a Paid booking (Razorpay QR / cash / UPI QR). */
  readonly counterPayment = signal<ShipmentPayment | null>(null);
  /** A Razorpay payment still to be collected: its Pay button sits at the top of the page. */
  protected readonly razorpayDue = computed(() => {
    const cp = this.counterPayment();
    return cp && cp.status === 'PENDING' && cp.method === 'RAZORPAY' && this.shipment()?.status !== 'CANCELLED' ? cp : null;
  });

  private loadCounterPayment(): void {
    this.service.payment(this.id).pipe(catchError(() => of(null))).subscribe((p) => this.counterPayment.set(p));
  }

  /** Razorpay payment still due: take it through Razorpay Checkout (the wallet recharge popup); it turns Paid by itself. */
  protected showPaymentQr(): void {
    const s = this.shipment();
    if (!s) return;
    this.matDialog.open<RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult>(RazorpayQrDialog,
      { data: { shipmentId: s.id, shipmentNumber: s.shipmentNumber }, disableClose: true, autoFocus: false })
      .afterClosed().subscribe((result) => {
        if (result === 'PAID') this.notify.success(`Payment received. Shipment ${s.shipmentNumber} is paid.`);
        this.loadCounterPayment();
      });
  }

  /** The customer paid into the company's own QR instead of Razorpay: take the UTR and mark it paid. */
  protected receivedOnCompanyQr(): void {
    const s = this.shipment(), due = this.razorpayDue();
    if (!s || !due) return;
    this.matDialog.open<CompanyQrDialog, CompanyQrDialogData, ShipmentPayment>(CompanyQrDialog,
      { data: { shipmentId: s.id, shipmentNumber: s.shipmentNumber, amount: due.amount, bookingDate: s.bookingDate } })
      .afterClosed().subscribe((p) => {
        if (!p) return;
        this.notify.success(companyQrMessage(s.shipmentNumber, p));
        this.counterPayment.set(p);
      });
  }

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') ?? '';
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    this.masters.options('service-types').subscribe((o) => this.serviceTypeOptions.set(o));
    this.masters.options('package-types').subscribe((o) => this.packageTypeOptions.set(o));
    this.masters.options('payment-modes').subscribe((o) => this.paymentModeOptions.set(o));
    this.load();
  }

  protected readonly installationBusy = signal(false);

  /** Installed adds the Charges Master's Installation Charges (plus GST) to the shipment; asks first, since it is once only. */
  protected recordInstallation(installed: boolean): void {
    const s = this.shipment();
    if (!s) return;
    this.confirmDialog.confirm({
      title: installed ? 'Record as installed?' : 'Record as not installed?',
      message: installed ? 'The Installation Charges from the Charges Master (plus GST) are added to this shipment. This cannot be changed later.'
        : 'No installation charge is added. This cannot be changed later.',
      confirmLabel: installed ? 'Installed' : 'Not installed'
    }).subscribe((ok) => {
      if (!ok) return;
      this.installationBusy.set(true);
      this.movementService.recordInstallation(s.id, installed).subscribe({
        next: (updated) => { this.installationBusy.set(false); this.shipment.set(updated); this.notify.success('Installation recorded.'); },
        error: (e: { error?: { message?: string } }) => { this.installationBusy.set(false); this.notify.error(e.error?.message ?? 'Could not record the installation.'); }
      });
    });
  }

  private load(): void {
    this.loading.set(true);
    this.service.get(this.id).subscribe({
      next: (s) => {
        this.shipment.set(s);
        this.breadcrumb.set([{ label: 'Shipments', route: '/shipments' }, { label: s.shipmentNumber }]);
        this.loading.set(false);
        this.loadDetails();
        this.loadPaymentMode();
        this.loadCounterPayment();
        this.loadRelated();
        this.loadMovement(s.manifestId ?? null);
        this.podVerification.set(null);
        this.proofPhotos.set([]);
        if (s.status === 'DELIVERED') this.podService.getLatest(s.id).subscribe({ next: (v) => this.podVerification.set(v), error: () => undefined });
        this.loadProofPhotos(s.id);
        this.podFiles.set([]);
        this.loadPodFiles(s.id);
      },
      error: () => { this.shipment.set(null); this.loading.set(false); }
    });
  }

  /** Proof photos matter most after a failed attempt, so they load for every status. */
  private loadProofPhotos(shipmentId: string): void {
    this.podService.getProofPhotos(shipmentId).subscribe({ next: (l) => this.proofPhotos.set(l ?? []), error: () => undefined });
  }

  private loadDetails(): void {
    this.loadingDetails.set(true);
    forkJoin({
      steps: this.service.timeline(this.id),
      charge: this.service.charges(this.id).pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ steps, charge }) => {
        this.steps.set(steps);
        this.charge.set(charge);
        this.loadingDetails.set(false);
      },
      error: () => this.loadingDetails.set(false)
    });
  }

  /** Tickets/follow-ups already raised against this shipment — the create links in
   *  the actions bar only cover raising a new one. */
  private loadRelated(): void {
    this.loadingRelated.set(true);
    forkJoin({
      tickets: this.ticketService.search({ page: 0, size: 5, sort: 'createdAt,desc', relatedShipmentId: this.id })
        .pipe(catchError(() => of(emptyPage<Ticket>()))),
      followUps: this.followUpService.search({ page: 0, size: 5, sort: 'dueDate,desc', shipment: this.id })
        .pipe(catchError(() => of(emptyPage<FollowUp>())))
    }).subscribe(({ tickets, followUps }) => {
      this.tickets.set(tickets.content);
      this.followUps.set(followUps.content);
      this.loadingRelated.set(false);
    });
  }

  /** Loading Sheet / THC history (every manifest named in the status log, plus the
   *  current one) and the DRS row. A Load Sheet and its THC are the same `Manifest`. */
  private loadMovement(currentManifestId: string | null): void {
    this.loadingMovement.set(true);
    forkJoin({
      history: this.service.history(this.id).pipe(catchError(() => of([] as ShipmentStatusHistoryEntry[]))),
      drs: this.service.deliveryRun(this.id).pipe(catchError(() => of(null))),
      // Silent: a role without the staff-picker ticks may not read GET /users; the page then shows no contact column.
      dir: this.movementService.userDirectory({ silent: true }).pipe(catchError(() => of(new Map<string, { name: string; mobile: string }>())))
    }).subscribe(({ history, drs, dir }) => {
      const ids: string[] = [];
      for (const h of history) if (h.manifestId && !ids.includes(h.manifestId)) ids.push(h.manifestId);
      if (currentManifestId && !ids.includes(currentManifestId)) ids.push(currentManifestId);

      const vehicleIds = new Set<string>();
      if (drs?.vehicleId) vehicleIds.add(drs.vehicleId);
      this.drs.set(drs);
      this.statusHistory.set(history);
      this.drsUser.set(drs ? dir.get(drs.deliveryUserId) ?? null : null);

      const manifests$ = ids.length
        ? forkJoin(ids.map((id) => this.manifestService.getQuiet(id).pipe(catchError(() => of(null)))))
        : of([] as (Manifest | null)[]);
      manifests$.subscribe((list) => {
        const manifests = list.filter((m): m is Manifest => !!m);
        manifests.forEach((m) => m.vehicleId && vehicleIds.add(m.vehicleId));
        const vehicles$ = vehicleIds.size
          ? forkJoin([...vehicleIds].map((vid) => this.vehicleService.get(vid)
              .pipe(map((v) => [vid, v.vehicleNumber] as const), catchError(() => of([vid, null] as const)))))
          : of([] as (readonly [string, string | null])[]);
        vehicles$.subscribe((pairs) => {
          const vNames = new Map(pairs);
          const at = (m: Manifest, status: string, last = false): string | null => {
            const rows = history.filter((h) => h.manifestId === m.id && h.status === status);
            return rows.length ? rows[last ? rows.length - 1 : 0].changedAt : null;
          };
          this.movementDocs.set(manifests.map((m) => ({
            manifest: m,
            createdAt: at(m, 'MANIFEST_CREATED') ?? m.createdAt ?? null,
            dispatchedAt: at(m, 'DISPATCHED') ?? m.departureTime ?? m.dispatchedAt ?? null,
            receivedAt: at(m, 'IN_SCAN', true),
            vehicle: m.vehicleId ? vNames.get(m.vehicleId) ?? null : null,
            driver: m.driverUserId ? dir.get(m.driverUserId) ?? null : null
          })));
          this.drsVehicle.set(drs?.vehicleId ? vNames.get(drs.vehicleId) ?? null : null);
          this.loadingMovement.set(false);
        });
      });
    });
  }

  /** Where the manifest of a fixed step goes: that of the entry the step shows, else the latest such entry. */
  stepTo(step: TimelineStep): string | null {
    const same = step.completed ? this.statusHistory().filter((h) => h.status === step.status) : [];
    const entry = same.find((h) => h.changedAt === step.changedAt) ?? same[same.length - 1];
    return entry ? manifestTo(entry) : null;
  }
  docTo(m: Manifest): string {
    const branch = (id: string | null | undefined) => (id && this.branchOptions().find((o) => o.value === id)?.label) || null;
    return this.statusHistory().find((h) => h.manifestId === m.id && h.manifestTo)?.manifestTo
      ?? branch(m.deliveryBranchId) ?? m.destinationCity ?? '—';
  }

  stepIcon(step: JourneyStep): string | null {
    return step === 'UNDELIVERED' ? 'report' : step.startsWith('RTO') || step === 'RETURNED' ? 'assignment_return' : null;
  }
  /** The last failed attempt, until the parcel goes out again, is delivered or returned. */
  readonly failedNow = computed(() => {
    const s = this.shipment();
    return s?.status === 'IN_SCAN' && s.undelivered?.open ? s.undelivered : null;
  });
  timelineIcon(status: string): string { return TIMELINE_ICONS[status] ?? 'circle'; }

  /** A step with no record before one that happened was skipped (e.g. an imported shipment, or a local delivery
   *  with no loading sheet), not still pending. */
  laterDone(index: number): boolean { return this.steps().slice(index + 1).some((s) => s.completed); }

  /** "DELIVERED" → "Delivered", "OUT_FOR_DELIVERY" → "Out for delivery". */
  words(code: string | null | undefined): string {
    return code ? code.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : '—';
  }

  branchLabel(id: string | null | undefined): string { return this.branchOptions().find((o) => o.value === id)?.label ?? id ?? '—'; }
  /** The delivery user (with mobile, when this role may read users), co-loader or vendor on the DRS. */
  readonly deliveryPerson = computed(() => {
    const u = this.drsUser();
    const name = this.drs()?.deliveryPerson || u?.name;
    return name ? name + (u && u.mobile !== '—' ? ' · ' + u.mobile : '') : null;
  });
  /** Who has it, or delivered it, for the top card; nothing in between (an old DRS no longer says where it is). */
  readonly holders = computed((): { label: string; name: string }[] => {
    const d = this.drs();
    const st = this.shipment()?.status;
    if (!d || (st !== 'OUT_FOR_DELIVERY' && st !== 'DELIVERED')) return [];
    const mobile = this.drsUser()?.mobile;
    // An older server names the run's people in one text only, without saying which kind each is.
    if (!d.deliveryUserName && !d.coLoaderName && !d.vendorName) return d.deliveryPerson ? [{ label: 'Delivery person', name: d.deliveryPerson }] : [];
    const user = d.deliveryUserName ? d.deliveryUserName + (mobile && mobile !== '—' ? ' · ' + mobile : '') : null;
    return [{ label: 'Delivery operator', name: user }, { label: 'Co-loader', name: d.coLoaderName }, { label: 'Vendor', name: d.vendorName }]
      .filter((h): h is { label: string; name: string } => !!h.name);
  });
  /** The outside courier's name (when known) and number, once a forwarding number is entered. */
  readonly forwarder = computed((): string | null => {
    const s = this.shipment();
    const own = s?.forwarderNumber?.trim();
    const booked = s?.forward?.state === 'BOOKED' ? s.forward : null;
    const number = own || booked?.awb?.trim();
    if (!number) return null;
    const name = s?.partnerStatus?.courier || (booked ? this.courierName(booked.provider) : null) || this.drs()?.coLoaderName;
    return [name, number].filter(Boolean).join(' · ');
  });
  /** Every step (with the outside courier's scans) as one list, once Shipway tracks the shipment or it failed a delivery or
   *  is a return: the fixed steps have room for one try only. Null otherwise. */
  readonly combinedHistory = computed(() => {
    const tracking = this.drs()?.courierTracking;
    if (!tracking && !this.statusHistory().some((h) => h.step)) return null;
    const t = tracking ?? { withCourier: false, scans: [] };
    const branch = (id: string | null | undefined) => (id && this.branchOptions().find((o) => o.value === id)?.label) || null;
    return courierHistory(this.statusHistory(), t, this.drs()?.deliveryPerson ?? this.shipment()?.partnerStatus?.courier ?? null, branch);
  });
  /** Where the parcel is now, for the top of the page; null once it is delivered, returned or cancelled. */
  readonly whereNow = computed((): { icon: string; title: string; sub: string | null } | null => {
    const s = this.shipment();
    if (!s) return null;
    // Null until the branch list is in, so no raw id flashes.
    const branch = (id: string | null | undefined) => (id && this.branchOptions().find((o) => o.value === id)?.label) || null;
    const here = branch(s.currentLocationId ?? (s.status === 'BOOKED' ? s.bookingBranchId : null));
    switch (s.status) {
      case 'OUT_FOR_DELIVERY': {
        const who = this.deliveryPerson();
        const from = here ?? branch(this.drs()?.deliveryBranchId);
        const drsNo = this.drs()?.drsNumber;
        const t = this.drs()?.courierTracking;
        if (t?.withCourier && t.location) {
          return { icon: 'location_on', title: `Now at ${t.location}`,
            sub: [t.scans[0]?.status || t.status, who && `With ${who}`, from && `Sent from: ${from}`, drsNo].filter(Boolean).join(' · ') || null };
        }
        return { icon: 'delivery_dining', title: who ? `Out for delivery with ${who}` : 'Out for delivery',
          sub: [from && `Current branch: ${from}`, drsNo].filter(Boolean).join(' · ') || null };
      }
      case 'DISPATCHED': {
        const to = branch(s.nextLocationId);
        return to ? { icon: 'local_shipping', title: `In transit to ${to}`, sub: here && `Left ${here}` }
          : here ? { icon: 'local_shipping', title: `In transit from ${here}`, sub: null } : null;
      }
      case 'BOOKED': case 'READY_FOR_MANIFEST': case 'MANIFEST_CREATED': case 'IN_SCAN':
        return here ? { icon: 'location_on', title: `Currently at ${here}`, sub: null } : null;
      default: return null;
    }
  });
  serviceTypeLabel(id: string): string { return this.serviceTypeOptions().find((o) => o.value === id)?.label ?? id; }
  packageTypeLabel(id: string | null | undefined): string { return this.packageTypeOptions().find((o) => o.value === id)?.label ?? id ?? '—'; }
  paymentModeLabel(id: string): string { return this.paymentModeOptions().find((o) => o.value === id)?.label ?? id; }

  edit(): void {
    this.router.navigate(this.shipment()?.international ? ['/shipments/international', this.id, 'edit'] : ['/shipments', this.id, 'edit']);
  }

  /** Opens Recalculate Charges on this one shipment: its amount now and after, before anything is changed. */
  recalculate(): void {
    this.recalcBusy.set(true);
    this.service.editForm(this.id).subscribe({
      next: (f) => {
        this.recalcBusy.set(false);
        if (!f.businessCustomerId) {
          this.notify.error('Only a business customer\'s credit booking can be recalculated. Use Edit for this one.');
          return;
        }
        const day = this.shipment()!.bookingDate.slice(0, 10);
        this.router.navigate(['/business-customer/recalculate-charges'],
          { queryParams: { customerId: f.businessCustomerId, from: day, to: day, shipmentId: this.id } });
      },
      error: (e) => { this.recalcBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not open Recalculate Charges.'); }
    });
  }

  private buildPrintData(c: ShipmentCharge) {
    return this.printer.copyData(this.shipment()!, c, this.printLabelNames());
  }

  /** The masters this page already loaded, for the prints. */
  private printLabelNames(): PrintLabels {
    return {
      branch: (id) => this.branchLabel(id), serviceType: (id) => this.serviceTypeLabel(id),
      packageType: (id) => this.packageTypeLabel(id), paymentMode: (id) => this.paymentModeLabel(id)
    };
  }

  /** One label per package (`numberOfPackages`), all under this shipment's single AWB. */
  printLabels(): void {
    this.printer.labelData(this.shipment()!, this.printLabelNames()).subscribe((data) => this.printer.openLabels(data));
  }

  readonly challanBusy = signal(false);

  /** The Delivery Challan with the goods' value, as on the Shipment Booking report. */
  printChallan(): void {
    const s = this.shipment()!;
    this.challanBusy.set(true);
    this.printer.printChallan(s.id).subscribe({
      next: () => this.challanBusy.set(false),
      error: () => { this.challanBusy.set(false); this.notify.error(`Could not print the delivery challan of ${s.shipmentNumber}.`); }
    });
  }

  readonly dlc2Busy = signal(false);

  /** The delivery person's challan with the U Code, as on the Shipment Booking report. */
  printDlc2(): void {
    const s = this.shipment()!;
    this.dlc2Busy.set(true);
    this.printer.printDlc2(s.id).subscribe({
      next: () => this.dlc2Busy.set(false),
      error: () => { this.dlc2Busy.set(false); this.notify.error(`Could not print DLC 2 of ${s.shipmentNumber}.`); }
    });
  }

  /** Booking staff, on a domestic Paid booking; the dialog says why when it still gets no bill (e.g. a business customer's). */
  readonly canCashBill = computed(() => {
    const s = this.shipment();
    return !!s && !s.international && this.perms.canAccess({ roles: WRITERS })
      && paymentLabel(this.paymentModeLabel(s.paymentModeId)) === 'Cash';
  });

  cashBill(): void {
    const s = this.shipment()!;
    this.printer.openCashBill({ shipmentId: s.id, shipmentNumber: s.shipmentNumber });
  }

  print3(c: ShipmentCharge): void {
    this.buildPrintData(c).subscribe((data) => printConsignmentNote(data));
  }

  // ------------------------------------------------------------------- E-Way Bill

  /** Part-A is done once a provider-issued number exists — independent of the current
   *  `status`, so a row FAILED at Part-B still shows Part-A as generated. Mirrors
   *  backend `EwayBill.partAGenerated()`. */
  protected partAStatusLabel(eb: ShipmentEwayBillInfo): string {
    if (eb.ewayBillNumber) return 'Generated';
    if (eb.status === 'FAILED') return 'Failed';
    if (eb.status === 'CANCELLED') return 'Cancelled';
    return 'Pending';
  }

  protected partBStatusLabel(eb: ShipmentEwayBillInfo): string {
    if (eb.status === 'GENERATED') return 'Generated';
    if (eb.status === 'CANCELLED') return 'Cancelled';
    if (eb.status === 'EXPIRED') return 'Expired';
    if (!eb.ewayBillNumber) return 'Awaiting Part-A';
    if (eb.status === 'FAILED') return 'Failed';
    return 'Awaiting vehicle assignment';
  }

  protected canRetryEwayBill(eb: ShipmentEwayBillInfo): boolean {
    return eb.status === 'FAILED' || eb.status === 'EXPIRED';
  }

  retryEwayBill(id: string): void {
    this.ewayBillBusy.set(true);
    this.ewayBillService.retry(id).subscribe({
      next: () => { this.ewayBillBusy.set(false); this.notify.success('E-Way Bill retried.'); this.load(); },
      error: (e) => { this.ewayBillBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not retry the E-Way Bill.'); }
    });
  }

  onEwayBillFile(event: Event, ewayBillId: string): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.ewayBillBusy.set(true);
    this.ewayBillService.upload(ewayBillId, file).subscribe({
      next: () => { this.ewayBillBusy.set(false); this.notify.success('E-Way Bill document uploaded.'); this.load(); },
      error: (e) => { this.ewayBillBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not upload the document.'); }
    });
  }

  cancelEwayBill(id: string): void {
    this.confirmDialog.prompt({
      title: 'Cancel E-Way Bill',
      message: 'This E-Way Bill will be cancelled and cannot be edited, validated or documented again.',
      label: 'Reason (optional)', placeholder: 'Amended, reissued…',
      confirmLabel: 'Cancel E-Way Bill', danger: true
    }).subscribe((reason) => {
      if (reason === undefined) return;
      this.ewayBillBusy.set(true);
      this.ewayBillService.cancel(id, reason).subscribe({
        next: () => { this.ewayBillBusy.set(false); this.notify.success('E-Way Bill cancelled.'); this.load(); },
        error: (e) => { this.ewayBillBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not cancel the E-Way Bill.'); }
      });
    });
  }

  cancel(): void {
    const s = this.shipment()!;
    this.confirmDialog.prompt(cancelShipmentPrompt(s.shipmentNumber, s.status)).subscribe((reason) => {
      if (!reason?.trim()) return;
      this.service.cancel(this.id, reason.trim()).subscribe({
        next: () => { this.notify.success('Shipment cancelled.'); this.load(); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not cancel the shipment.')
      });
    });
  }
}
