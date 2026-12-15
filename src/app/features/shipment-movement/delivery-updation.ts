import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Observable, concatMap, from, map, of, switchMap, toArray, catchError } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { Page } from '@core/models/page.model';
import {
  DeliveryProof, DeliveryUpdationRow, DrsDetail, DrsShipmentRow, DrsSummary, POD_OVERRIDE_REASONS, PodOverrideReason, UndeliveredReason
} from '@core/models/shipment.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { CoLoaderService } from '@features/manifest/co-loader.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentMovementService } from './shipment-movement.service';

/** The office override rules, shared by the single dialog and the bulk DRS dialog. */
function overrideNoteMissing(reason: string | undefined, note: string | undefined): boolean {
  return reason === 'OTHER' && !note?.trim();
}
const OVERRIDE_NOTE_MESSAGE = 'Add a note for the Other reason.';
/** The override fields for a delivery: only when there is no photo and a reason was chosen. */
function overrideFields(photoUrl: string | null, reason: PodOverrideReason | '' | undefined, note: string | undefined) {
  return !photoUrl && reason ? { overrideReason: reason, overrideNote: note?.trim() || null } : {};
}

type Tab = 'pending' | 'drs' | 'delivered';
type Outcome = 'DELIVERED' | 'UNDELIVERED' | 'RTO';

const PROOFS: { value: DeliveryProof; label: string }[] = [
  { value: 'DROP', label: 'Drop' }, { value: 'SIGNATURE', label: 'Signature' }, { value: 'STAMP_AND_SIGN', label: 'Stamp and Sign' }
];
/** The previous software's undelivered "proof" list, each kept as a reason (and a note where two share one). */
const UNDELIVERED: { value: string; label: string; reason: UndeliveredReason; note?: string }[] = [
  { value: 'CUSTOMER_INSTRUCTION', label: 'As per instruction given by customer', reason: 'CUSTOMER_INSTRUCTION' },
  { value: 'CLOSED', label: 'Closed', reason: 'PREMISES_CLOSED' },
  { value: 'HOLD', label: 'Hold', reason: 'HOLD' },
  { value: 'MISROUTE', label: 'Missroute', reason: 'MISROUTE' },
  { value: 'NO_SERVICE', label: 'No Service', reason: 'NO_SERVICE' },
  { value: 'REFUSED', label: 'Refused', reason: 'REFUSED' },
  { value: 'SHIFTED', label: 'Shifted', reason: 'SHIFTED' },
  { value: 'SHORT_ADDRESS', label: 'Short Address', reason: 'ADDRESS_INCORRECT', note: 'Short address' },
  { value: 'WRONG_ADDRESS', label: 'Wrong Address', reason: 'ADDRESS_INCORRECT', note: 'Wrong address' },
  { value: 'NOT_AVAILABLE', label: 'Receiver not available', reason: 'RECEIVER_NOT_AVAILABLE' },
  { value: 'COD_NOT_READY', label: 'COD amount not ready', reason: 'COD_NOT_READY' },
  { value: 'OTHER', label: 'Other', reason: 'OTHER' }
];
const MAX_PHOTO = 2 * 1024 * 1024;
/** Photos one delivery may carry: the main one and 9 more (the server's limit). */
const MAX_PHOTOS = 10;

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The update form, for one shipment (dialog) or one DRS row. */
interface UpdateForm {
  outcome: Outcome | '';
  deliveredOn: string;
  proof: string;
  receivedBy: string;
  relation: string;
  remarks: string;
  /** Single-shipment dialog only: office delivers without a photo (see Delivery's override). */
  overrideReason?: PodOverrideReason | '';
  overrideNote?: string;
}

/** One shipment of an open DRS, with its pending outcome. */
interface DrsLine extends UpdateForm { row: DrsShipmentRow; done: boolean; error: string | null; }

/**
 * Delivery Updation, as in the previous software: three tabs.
 *  - Pending for Delivery: shipments out for delivery; click one to record its outcome (delivered with proof, received
 *    by, relation, date and photo; undelivered with the reason; or return to office / RTO).
 *  - Update DRS: a delivery run's shipments at once, each with its outcome, the run's photos (up to 10) for all.
 *  - Delivered: closed deliveries with how they were proved.
 */
@Component({
  selector: 'app-delivery-updation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, MatIconModule, UiButton, UiPagination],
  template: `
    <div class="du">
      <header class="page__head">
        <div><h1 class="text-h1">Delivery Updation</h1>
          <p class="text-caption">Record what happened to each shipment out for delivery, one by one or a whole DRS at once.</p></div>
        <div class="page__actions"><app-button variant="stroked" icon="refresh" (pressed)="refresh()">Refresh</app-button></div>
      </header>

      <nav class="tabs" role="tablist">
        <button type="button" role="tab" class="tab" [class.tab--on]="tab() === 'pending'" (click)="setTab('pending')">
          <mat-icon>pending_actions</mat-icon>Pending for Delivery<span class="cnt">{{ pending()?.totalElements ?? '…' }}</span></button>
        <button type="button" role="tab" class="tab" [class.tab--on]="tab() === 'drs'" (click)="setTab('drs')">
          <mat-icon>assignment</mat-icon>Update DRS<span class="cnt">{{ drsList()?.length ?? '…' }}</span></button>
        <button type="button" role="tab" class="tab" [class.tab--on]="tab() === 'delivered'" (click)="setTab('delivered')">
          <mat-icon>task_alt</mat-icon>Delivered<span class="cnt">{{ delivered()?.totalElements ?? '…' }}</span></button>
      </nav>

      <section class="card">
        <div class="bar">
          <div class="search">
            <mat-icon>search</mat-icon>
            <input type="search" [placeholder]="tab() === 'drs' ? 'Search DRS' : 'Search shipment no, consignee or DRS…'"
                   [ngModel]="search()" (ngModelChange)="onSearch($event)" aria-label="Search deliveries" />
          </div>
        </div>

        @if (loading()) {
          <p class="muted center">Loading…</p>
        } @else if (tab() === 'pending') {
          @if (!pending()?.content?.length) {
            <p class="muted center">Nothing is out for delivery{{ search() ? ' for this search' : '' }}.</p>
          } @else {
            <div class="scroll">
              <table class="t">
                <thead><tr><th>Booking date</th><th>Shipment No</th><th>Package</th><th>Branch</th><th>To</th><th>Status</th>
                  <th>Delivery person</th><th>DRS</th><th>Forwarding no.</th><th>Out for delivery</th><th>Assigned by</th></tr></thead>
                <tbody>
                  @for (r of pending()!.content; track r.shipmentId) {
                    <tr (click)="open(r)" tabindex="0" (keydown.enter)="open(r)">
                      <td>{{ r.bookingDate | date: 'dd-MM-yyyy' }}</td>
                      <td class="awb">{{ r.shipmentNumber || r.trackingNumber }}</td>
                      <td>{{ r.packageType || '—' }}</td>
                      <td>{{ r.bookingBranch || '—' }}</td>
                      <td>{{ r.destination || '—' }}</td>
                      <td><span class="pill">Pending for delivery</span></td>
                      <td>{{ r.deliveryPerson || '—' }}</td>
                      <td>{{ r.drsNumber || '—' }}</td>
                      <td>{{ r.forwardingNumber || '—' }}</td>
                      <td>{{ r.outForDeliveryAt | date: 'dd-MM-yyyy HH:mm' }}</td>
                      <td>{{ r.assignedBy || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (pending()!.totalPages > 1) { <app-pagination [page]="pending()!" (pageChange)="loadList($event)" /> }
          }
        } @else if (tab() === 'drs') {
          @if (!drsShown().length) {
            <p class="muted center">No DRS in the last 30 days{{ search() ? ' for this search' : '' }}.</p>
          } @else {
            <div class="scroll">
              <table class="t">
                <thead><tr><th>DRS ID</th><th>DRS Date</th><th>Selected Person</th><th>Actions</th></tr></thead>
                <tbody>
                  @for (d of drsShown(); track d.deliveryUserId + d.deliveryBranchId + d.runDate + d.drsNumber) {
                    <tr (click)="openDrs(d)">
                      <td class="awb">{{ d.drsNumber || '—' }}</td>
                      <td>{{ d.runDate | date: 'dd-MM-yyyy' }}</td>
                      <td>{{ deliveryBy(d) }}</td>
                      <td><app-button variant="stroked" (pressed)="openDrs(d)" (click)="$event.stopPropagation()">View Shipments</app-button></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        } @else {
          @if (!delivered()?.content?.length) {
            <p class="muted center">No deliveries recorded{{ search() ? ' for this search' : '' }}.</p>
          } @else {
            <div class="scroll">
              <table class="t">
                <thead><tr><th>Booking date</th><th>Shipment No</th><th>Package</th><th>Branch</th><th>Delivered</th><th>Proof</th>
                  <th>Received by</th><th>Relation</th><th>Remarks</th><th>Delivered by</th><th>Updated by</th><th>Photo</th></tr></thead>
                <tbody>
                  @for (r of delivered()!.content; track r.shipmentId) {
                    <tr class="ro">
                      <td>{{ r.bookingDate | date: 'dd-MM-yyyy' }}</td>
                      <td class="awb">{{ r.shipmentNumber || r.trackingNumber }}</td>
                      <td>{{ r.packageType || '—' }}</td>
                      <td>{{ r.bookingBranch || '—' }}</td>
                      <td>{{ r.deliveredAt | date: 'dd-MM-yyyy' }}</td>
                      <td>{{ r.proofLabel || '—' }}</td>
                      <td>{{ r.receivedBy || '—' }}</td>
                      <td>{{ r.relation || '—' }}</td>
                      <td class="wrap">{{ r.remarks || '—' }}</td>
                      <td>{{ r.deliveryPerson || '—' }}</td>
                      <td>{{ r.updatedBy || '—' }}</td>
                      <td>@if (photosOf(r); as ps) { @if (ps.length) { <button type="button" class="link" (click)="photo.set(ps)">{{ ps.length > 1 ? 'View ' + ps.length + ' photos' : 'View photo' }}</button> } @else { — } }</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (delivered()!.totalPages > 1) { <app-pagination [page]="delivered()!" (pageChange)="loadList($event)" /> }
          }
        }
      </section>

      <!-- Update one shipment -->
      @if (current(); as r) {
        <div class="scrim" (click)="close()"></div>
        <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="du-title" (keydown.escape)="close()">
          <header class="dlg__head"><h2 id="du-title">Update delivery · {{ r.shipmentNumber || r.trackingNumber }}</h2>
            <button type="button" class="x" aria-label="Close" (click)="close()"><mat-icon>close</mat-icon></button></header>
          <div class="dlg__body">
            <p class="muted">{{ r.consignee }} · {{ r.destination }} · {{ r.deliveryPerson || 'no delivery person' }} · {{ r.drsNumber }}</p>
            <div class="grid">
              <label class="f">Status
                <select [(ngModel)]="form.outcome" (ngModelChange)="form.proof = ''">
                  <option value="">Select status</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="UNDELIVERED">Undelivered</option>
                  <option value="RTO">Return to Office (RTO)</option>
                </select></label>
              <label class="f">Delivered date
                <input type="date" [(ngModel)]="form.deliveredOn" [max]="maxDate" [disabled]="form.outcome !== 'DELIVERED'" /></label>
              @if (form.outcome === 'DELIVERED' || form.outcome === 'UNDELIVERED') {
                <label class="f">{{ form.outcome === 'DELIVERED' ? 'Proof' : 'Reason' }}
                  <select [(ngModel)]="form.proof">
                    <option value="">Select</option>
                    @for (p of (form.outcome === 'DELIVERED' ? proofs : undelivered); track p.value) { <option [value]="p.value">{{ p.label }}</option> }
                  </select></label>
              }
              @if (form.outcome === 'DELIVERED') {
                <label class="f">Received by <input [(ngModel)]="form.receivedBy" maxlength="150" placeholder="Name of the person" /></label>
                <label class="f">Relation <input [(ngModel)]="form.relation" maxlength="50" placeholder="Self, Security, Neighbour…" /></label>
              }
              <label class="f f--wide">Remarks <textarea [(ngModel)]="form.remarks" rows="3" maxlength="255"></textarea></label>
            </div>
            @if (form.outcome === 'DELIVERED') {
              <div class="photo">
                <input #ph type="file" accept="image/*" multiple hidden (change)="pickPhoto(ph.files); ph.value = ''" />
                <app-button variant="stroked" icon="photo_camera" [disabled]="photoFiles().length >= maxPhotos" (pressed)="ph.click()">{{ photoFiles().length ? 'Add photos' : 'Upload photos' }}</app-button>
                @for (p of photoFiles(); track $index) {
                  <span class="chip">{{ p.name }}<button type="button" class="chip__x" [attr.aria-label]="'Remove ' + p.name" (click)="removePhoto($index)"><mat-icon>close</mat-icon></button></span>
                }
              </div>
              @if (!photoFiles().length) {
                <div class="grid">
                  <label class="f">No photo? Deliver without POD
                    <select [(ngModel)]="form.overrideReason">
                      <option value="">Select a reason (office override)</option>
                      @for (o of overrideReasons; track o.value) { <option [value]="o.value">{{ o.label }}</option> }
                    </select></label>
                  @if (form.overrideReason) {
                    <label class="f">Note {{ form.overrideReason === 'OTHER' ? '(required)' : '(optional)' }}
                      <input [(ngModel)]="form.overrideNote" maxlength="255" /></label>
                  }
                </div>
              }
            }
            @if (dialogError()) { <p class="err" role="alert">{{ dialogError() }}</p> }
          </div>
          <footer class="dlg__foot">
            <app-button variant="stroked" (pressed)="close()">Cancel</app-button>
            <app-button icon="done" [loading]="saving()" (pressed)="saveOne()">Update</app-button>
          </footer>
        </div>
      }

      <!-- Update a DRS (as in the old software: Shipment No, Status, Remarks; one photo for the DRS) -->
      @if (drs(); as d) {
        <div class="scrim" (click)="closeDrs()"></div>
        <div class="dlg dlg--wide" role="dialog" aria-modal="true" aria-labelledby="drs-title" (keydown.escape)="closeDrs()">
          <header class="dlg__head"><h2 id="drs-title">Update Shipment Statuses for DRS {{ d.drsNumber || '' }}</h2>
            <button type="button" class="x" aria-label="Close" (click)="closeDrs()"><mat-icon>close</mat-icon></button></header>
          <div class="dlg__body">
            <div class="scroll">
              <table class="t t--form">
                <thead><tr><th>Shipment No</th><th>Status</th><th>Remarks</th></tr></thead>
                <tbody>
                  @for (l of drsLines(); track l.row.shipmentId) {
                    <tr class="ro">
                      <td class="awb">{{ l.row.shipmentNumber }}</td>
                      @if (l.row.status !== 'OUT_FOR_DELIVERY' || l.done) {
                        <td class="muted">{{ l.done ? doneText(l.outcome) : statusText(l.row.status) }}</td><td class="muted">{{ l.done ? l.remarks : '' }}</td>
                      } @else {
                        <td><select [(ngModel)]="l.outcome" [attr.aria-label]="'Status of ' + l.row.shipmentNumber">
                          <option value="">Select Status</option><option value="DELIVERED">Delivered</option><option value="RTO">RTO</option><option value="UNDELIVERED">Undelivered</option>
                        </select></td>
                        <td><input [(ngModel)]="l.remarks" maxlength="255" placeholder="Enter remarks" [attr.aria-label]="'Remarks for ' + l.row.shipmentNumber" /></td>
                      }
                    </tr>
                    @if (l.error) { <tr class="ro"><td></td><td colspan="2" class="err">{{ l.error }}</td></tr> }
                  }
                </tbody>
              </table>
            </div>
            <div class="photo photo--col">
              <input #dph type="file" accept="image/*" multiple hidden (change)="pickDrsPhoto(dph.files); dph.value = ''" />
              <app-button variant="stroked" icon="photo_camera" [disabled]="photoFiles().length + drsPhotoUrls().length >= maxPhotos" (pressed)="dph.click()">Select Photos</app-button>
              <app-button icon="cloud_upload" [loading]="uploading()" [disabled]="!photoFiles().length || uploading()" (pressed)="uploadDrsPhoto()">{{ uploading() ? 'Uploading...' : 'Upload Photos' }}</app-button>
              @if (drsPhotoUrls().length) { <span class="ok">{{ drsPhotoUrls().length }} photo(s) uploaded.</span> }
              <span class="muted">Up to {{ maxPhotos }} photos, 2 MB each.</span>
            </div>
            <div class="photo">
              @for (p of photoFiles(); track $index) {
                <span class="chip">{{ p.name }}<button type="button" class="chip__x" [attr.aria-label]="'Remove ' + p.name" (click)="removePhoto($index)"><mat-icon>close</mat-icon></button></span>
              }
            </div>
            @if (drsNeedsOverride()) {
              <div class="grid">
                <label class="f">No photo? Deliver without POD
                  <select [value]="drsOverrideReason()" (change)="drsOverrideReason.set($any($event.target).value)" aria-label="Override reason">
                    <option value="">Select a reason (office override)</option>
                    @for (o of overrideReasons; track o.value) { <option [value]="o.value">{{ o.label }}</option> }
                  </select></label>
                @if (drsOverrideReason()) {
                  <label class="f">Note {{ drsOverrideReason() === 'OTHER' ? '(required)' : '(optional)' }}
                    <input [value]="drsOverrideNote()" (input)="drsOverrideNote.set($any($event.target).value)" maxlength="255" aria-label="Override note" /></label>
                }
              </div>
            }
            @if (dialogError()) { <p class="err" role="alert">{{ dialogError() }}</p> }
          </div>
          <footer class="dlg__foot">
            <app-button variant="stroked" (pressed)="closeDrs()">Cancel</app-button>
            <app-button [loading]="saving()" [disabled]="!drsChosen()" (pressed)="saveDrs()">Update</app-button>
          </footer>
        </div>
      }

      @if (photo(); as urls) {
        <div class="scrim" (click)="photo.set(null)"></div>
        <div class="dlg" role="dialog" aria-modal="true" aria-label="Delivery photos" (keydown.escape)="photo.set(null)">
          <header class="dlg__head"><h2>{{ urls.length > 1 ? 'Delivery photos (' + urls.length + ')' : 'Delivery photo' }}</h2>
            <button type="button" class="x" aria-label="Close" (click)="photo.set(null)"><mat-icon>close</mat-icon></button></header>
          <div class="dlg__body pods">
            @for (url of urls; track $index) {
              <a [href]="url" target="_blank" rel="noopener"><img [src]="url" [alt]="'Proof of delivery photo ' + ($index + 1)" class="pod" /></a>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .du { display:flex; flex-direction:column; gap:16px; }
    .tabs { display:flex; gap:4px; border-bottom:1px solid var(--surface-border); overflow-x:auto; }
    .tab { display:inline-flex; align-items:center; gap:8px; padding:12px 18px; border:0; background:none; cursor:pointer; white-space:nowrap;
      font:600 16px var(--font-sans); color:var(--content-muted); border-bottom:3px solid transparent; margin-bottom:-1px; }
    .tab mat-icon { font-size:20px; width:20px; height:20px; }
    .tab--on { color:var(--brand-700); border-bottom-color:var(--brand-600); }
    .cnt { min-width:24px; padding:2px 8px; border-radius:999px; background:var(--surface-muted); font:600 13px var(--font-sans); text-align:center; }
    .tab--on .cnt { background:var(--brand-50); color:var(--brand-700); }
    .card { background:var(--surface); border:1px solid var(--surface-border); border-radius:14px; padding:18px; display:flex; flex-direction:column; gap:12px; min-width:0; }
    .bar { display:flex; gap:12px; flex-wrap:wrap; }
    .search { display:flex; align-items:center; gap:8px; flex:1; max-width:520px; padding:0 12px; height:44px; border:1px solid var(--surface-border); border-radius:10px; background:var(--surface); }
    .search mat-icon { color:var(--content-muted); }
    .search input { flex:1; border:0; outline:0; background:transparent; font:400 16px var(--font-sans); color:var(--content-fg); }
    .scroll { overflow-x:auto; }
    .t { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    .t th { text-align:left; padding:8px 10px; font:600 13px var(--font-sans); color:var(--content-muted); text-transform:uppercase; letter-spacing:.04em;
      border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    .t td { padding:10px; border-bottom:1px solid var(--surface-border); white-space:nowrap; }
    .t td.wrap { white-space:normal; min-width:160px; }
    .t tbody tr { cursor:pointer; }
    .t tbody tr.ro { cursor:default; }
    .t tbody tr:hover { background:var(--surface-muted, #fafafa); }
    .t .n { text-align:right; }
    .t--form select, .t--form input { height:36px; padding:0 8px; border:1px solid var(--surface-border); border-radius:8px; background:var(--surface); color:var(--content-fg); font:400 15px var(--font-sans); min-width:120px; }
    .awb { font-weight:600; font-variant-numeric:tabular-nums; }
    .pill { display:inline-block; padding:2px 10px; border-radius:999px; background:var(--warning-bg); color:var(--warning); font:600 13px var(--font-sans); }
    .link { border:0; background:none; color:var(--brand-700); font:600 15px var(--font-sans); cursor:pointer; padding:0; }
    .muted { color:var(--content-muted); }
    .center { text-align:center; padding:24px 0; margin:0; }
    .scrim { position:fixed; inset:0; background:rgb(0 0 0 / 35%); z-index:1000; }
    .dlg { position:fixed; z-index:1001; top:50%; left:50%; transform:translate(-50%, -50%); width:min(620px, calc(100vw - 32px)); max-height:calc(100vh - 48px);
      display:flex; flex-direction:column; background:var(--surface); border-radius:16px; box-shadow:0 20px 60px rgb(0 0 0 / 25%); }
    .dlg--wide { width:min(1040px, calc(100vw - 32px)); }
    .dlg__head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:18px 20px; border-bottom:1px solid var(--surface-border); }
    .dlg__head h2 { margin:0; font:600 19px var(--font-sans); }
    .x { border:0; background:none; cursor:pointer; color:var(--content-muted); display:inline-flex; padding:4px; border-radius:8px; }
    .dlg__body { padding:16px 20px; overflow:auto; display:flex; flex-direction:column; gap:14px; }
    .dlg__foot { display:flex; justify-content:flex-end; gap:10px; padding:14px 20px; border-top:1px solid var(--surface-border); }
    .grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:14px 16px; }
    .f { display:flex; flex-direction:column; gap:6px; font:600 14px var(--font-sans); color:var(--content-muted); }
    .f--wide { grid-column:1 / -1; }
    .f input, .f select, .f textarea { min-height:42px; padding:8px 10px; border:1px solid var(--surface-border); border-radius:10px; background:var(--surface);
      color:var(--content-fg); font:400 16px var(--font-sans); box-sizing:border-box; }
    .f--date { flex-direction:row; align-items:center; gap:10px; }
    .photo { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
    .photo--col { margin-top:14px; }
    .chip { display:inline-flex; align-items:center; gap:4px; padding:4px 6px 4px 12px; border-radius:16px; background:var(--surface-muted, #f1f2f6);
      font:500 14px var(--font-sans); color:var(--content-fg); max-width:260px; }
    .chip__x { border:0; background:none; cursor:pointer; display:inline-flex; padding:2px; color:var(--content-muted); border-radius:50%; }
    .chip__x mat-icon { font-size:18px; width:18px; height:18px; } .chip__x:hover { background:var(--surface-border); }
    .ok { color:var(--success, #1a7f37); font-weight:600; }
    .err { margin:0; color:var(--danger); font:500 15px var(--font-sans); white-space:normal; }
    .pod { max-width:100%; border-radius:10px; display:block; }
    .pods { display:flex; flex-direction:column; gap:12px; max-height:75vh; overflow:auto; }
    @media (max-width:640px){ .grid { grid-template-columns:1fr; } }
  `]
})
export class DeliveryUpdation implements OnInit {
  private readonly movement = inject(ShipmentMovementService);
  private readonly coLoaderService = inject(CoLoaderService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  protected readonly proofs = PROOFS;
  protected readonly undelivered = UNDELIVERED;
  protected readonly overrideReasons = POD_OVERRIDE_REASONS;
  protected readonly maxDate = today();

  protected readonly tab = signal<Tab>('pending');
  protected readonly search = signal('');
  protected readonly loading = signal(false);
  protected readonly pending = signal<Page<DeliveryUpdationRow> | null>(null);
  protected readonly delivered = signal<Page<DeliveryUpdationRow> | null>(null);
  protected readonly drsList = signal<DrsSummary[] | null>(null);
  protected readonly people = signal<Map<string, string>>(new Map());
  protected readonly coLoaders = signal<Map<string, string>>(new Map());
  protected readonly vendors = signal<Map<string, string>>(new Map());
  protected readonly current = signal<DeliveryUpdationRow | null>(null);
  protected readonly drs = signal<DrsDetail | null>(null);
  protected readonly drsLines = signal<DrsLine[]>([]);
  protected readonly maxPhotos = MAX_PHOTOS;
  /** Photos chosen, not uploaded yet. */
  protected readonly photoFiles = signal<File[]>([]);
  /** Update DRS: one override (reason and note) for every delivered row that has no photo. */
  protected readonly drsOverrideReason = signal<PodOverrideReason | ''>('');
  protected readonly drsOverrideNote = signal('');
  /** The POD photos open in the viewer (one delivery's, all of them). */
  protected readonly photo = signal<string[] | null>(null);
  /** A delivered row's photos; older servers send only the first one. */
  protected photosOf(r: DeliveryUpdationRow): string[] {
    return r.photoUrls?.length ? r.photoUrls : r.photoUrl ? [r.photoUrl] : [];
  }
  protected readonly saving = signal(false);
  /** Update DRS: the run's photos are uploaded on their own first (Upload Photos), as in the old software. */
  protected readonly uploading = signal(false);
  protected readonly drsPhotoUrls = signal<string[]>([]);
  protected readonly dialogError = signal<string | null>(null);
  protected form: UpdateForm = this.blank();
  protected drsDate = today();
  private listPage = 0;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly drsShown = computed(() => {
    const q = this.search().trim().toLowerCase();
    const list = this.drsList() ?? [];
    return q ? list.filter((d) => (d.drsNumber ?? '').toLowerCase().includes(q) || this.deliveryBy(d).toLowerCase().includes(q)) : list;
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Operations' }, { label: 'Delivery Updation' }]);
    this.coLoaderService.list(true).subscribe({ next: (c) => this.coLoaders.set(new Map(c.map((x) => [x.id, x.name]))), error: () => undefined });
    this.masters.branchDirectory().subscribe({ next: (b) => this.vendors.set(new Map(b.map((x) => [x.id, `${x.branchName} (${x.branchCode})`]))), error: () => undefined });
    this.movement.userOptions().subscribe({ next: (u) => this.people.set(new Map(u.map((x) => [x.id, x.label]))), error: () => undefined });
    this.loadList(0);
    this.loadCounts();
  }

  protected setTab(t: Tab): void {
    if (this.tab() === t) return;
    this.tab.set(t);
    this.search.set('');
    this.loadList(0);
  }

  protected onSearch(v: string): void {
    this.search.set(v);
    if (this.tab() === 'drs') return; // filtered on the page
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.loadList(0), 300);
  }

  protected refresh(): void {
    this.loadList(this.listPage);
    this.loadCounts();
  }

  /** Each tab's count, so the tab bar shows them all from the start. */
  private loadCounts(): void {
    this.movement.deliveryUpdation('PENDING', '', 0, 1).subscribe({ next: (p) => { if (this.tab() !== 'pending') this.pending.set(p); }, error: () => undefined });
    this.movement.deliveryUpdation('DELIVERED', '', 0, 1).subscribe({ next: (p) => { if (this.tab() !== 'delivered') this.delivered.set(p); }, error: () => undefined });
    this.movement.listDrs().subscribe({ next: (d) => this.drsList.set(d), error: () => this.drsList.set([]) });
  }

  protected loadList(page: number): void {
    this.listPage = page;
    const t = this.tab();
    this.loading.set(true);
    if (t === 'drs') {
      this.movement.listDrs().subscribe({
        next: (d) => { this.drsList.set(d); this.loading.set(false); },
        error: () => { this.drsList.set([]); this.loading.set(false); }
      });
      return;
    }
    this.movement.deliveryUpdation(t === 'pending' ? 'PENDING' : 'DELIVERED', this.search(), page).subscribe({
      next: (p) => { (t === 'pending' ? this.pending : this.delivered).set(p); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loading.set(false); this.notify.error(e.error?.message ?? 'Deliveries could not be loaded.'); }
    });
  }

  /** Who takes the run out: the delivery boy, or the co-loader or vendor named on it. */
  protected deliveryBy(d: DrsSummary): string {
    if (d.coLoaderId) return `${this.coLoaders().get(d.coLoaderId) ?? '—'} (co-loader)`;
    if (d.vendorBranchId) return `${this.vendors().get(d.vendorBranchId) ?? '—'} (vendor)`;
    return this.personName(d.deliveryUserId);
  }
  protected personName(id: string | null): string { return (id && this.people().get(id)) || '—'; }

  protected statusText(s: string | null): string {
    return s === 'DELIVERED' ? 'Delivered' : s ? s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : '—';
  }

  // ------------------------------------------------------------------ one shipment

  private blank(): UpdateForm {
    return { outcome: '', deliveredOn: today(), proof: '', receivedBy: '', relation: '', remarks: '', overrideReason: '', overrideNote: '' };
  }

  protected open(r: DeliveryUpdationRow): void {
    this.form = this.blank();
    this.photoFiles.set([]);
    this.dialogError.set(null);
    this.current.set(r);
  }

  protected close(): void { this.current.set(null); this.photoFiles.set([]); }

  protected pickPhoto(files: FileList | null): void {
    const problem = this.addPhotos(files, 0);
    if (problem) this.notify.error(problem);
  }

  protected removePhoto(i: number): void { this.photoFiles.update((l) => l.filter((_, k) => k !== i)); }

  /** Adds the image files chosen, up to the limit; returns what was refused, or null. */
  private addPhotos(files: FileList | File[] | null, alreadyUploaded: number): string | null {
    const picked = Array.from(files ?? []);
    if (!picked.length) return null;
    const ok: File[] = [];
    const problems: string[] = [];
    for (const f of picked) {
      if (!f.type.startsWith('image/')) problems.push(`${f.name} is not an image.`);
      else if (f.size > MAX_PHOTO) problems.push(`${f.name} is larger than 2 MB. Choose a smaller one.`);
      else ok.push(f);
    }
    const room = MAX_PHOTOS - alreadyUploaded - this.photoFiles().length;
    if (ok.length > room) problems.push(`At most ${MAX_PHOTOS} photos: ${ok.length - Math.max(room, 0)} not added.`);
    if (room > 0) this.photoFiles.update((l) => [...l, ...ok.slice(0, room)]);
    return problems.length ? problems.join(' ') : null;
  }

  /** Uploads the photos one after another for a shipment; their URLs in the same order. */
  private uploadAll(shipmentId: string, photos: File[]): Observable<string[]> {
    return photos.length ? from(photos).pipe(
      concatMap((p) => this.movement.uploadPodFile(shipmentId, p, 'PHOTO').pipe(map((u) => u.url))), toArray()) : of([]);
  }

  protected saveOne(): void {
    const r = this.current();
    if (!r) return;
    const problem = this.check(this.form);
    if (problem) { this.dialogError.set(problem); return; }
    this.saving.set(true);
    this.dialogError.set(null);
    this.apply(r.shipmentId, this.form, this.photoFiles()).subscribe({
      next: () => {
        this.saving.set(false);
        this.notify.success(`${r.shipmentNumber || r.trackingNumber} updated.`);
        this.close();
        this.refresh();
      },
      error: (e: HttpErrorResponse) => { this.saving.set(false); this.dialogError.set(e.error?.message ?? 'The delivery could not be updated.'); }
    });
  }

  /** What is missing before an update can be saved, or null. */
  private check(f: UpdateForm): string | null {
    if (!f.outcome) return 'Choose the status.';
    if (f.outcome === 'DELIVERED') {
      if (!f.proof) return 'Choose the proof of delivery.';
      if (!f.receivedBy.trim()) return 'Enter who received it.';
      if (f.deliveredOn && f.deliveredOn > today()) return 'The delivered date cannot be in the future.';
    }
    if (f.outcome === 'DELIVERED' && overrideNoteMissing(f.overrideReason, f.overrideNote)) return OVERRIDE_NOTE_MESSAGE;
    if (f.outcome === 'UNDELIVERED' && !f.proof) return 'Choose why it was not delivered.';
    return null;
  }

  /** Saves one outcome: delivered (photos first when there are some), undelivered, or return to office. */
  private apply(shipmentId: string, f: UpdateForm, photos: File[], photoUrls?: string[]): Observable<unknown> {
    const remarks = f.remarks.trim() || null;
    if (f.outcome === 'DELIVERED') {
      const urls$: Observable<string[]> = photoUrls !== undefined ? of(photoUrls) : this.uploadAll(shipmentId, photos);
      return urls$.pipe(switchMap((urls) => {
        const url = urls[0] ?? null;
        return this.movement.deliver({
          shipmentId, receiverName: f.receivedBy.trim(), remarks, photoUrl: url,
          ...(urls.length > 1 ? { morePhotoUrls: urls.slice(1) } : {}),
          receiverRelation: f.relation.trim() || null, proofType: (f.proof || null) as DeliveryProof | null,
          deliveredOn: f.deliveredOn && f.deliveredOn !== today() ? f.deliveredOn : null,
          ...overrideFields(url, f.overrideReason, f.overrideNote)
        });
      }));
    }
    if (f.outcome === 'UNDELIVERED') {
      const pick = UNDELIVERED.find((u) => u.value === f.proof)!;
      const note = [pick.note, remarks].filter(Boolean).join(' · ') || (pick.reason === 'OTHER' ? 'Not delivered' : null);
      return this.movement.markUndelivered(shipmentId, pick.reason, note);
    }
    return this.movement.returnToSender(shipmentId, remarks ? `Return to office (RTO): ${remarks}` : 'Return to office (RTO)');
  }

  // ------------------------------------------------------------------ a whole DRS

  protected openDrs(d: DrsSummary): void {
    this.dialogError.set(null);
    this.photoFiles.set([]);
    this.drsPhotoUrls.set([]);
    this.drsOverrideReason.set('');
    this.drsOverrideNote.set('');
    this.drsDate = today();
    this.movement.drsDetail(d.deliveryUserId, d.deliveryBranchId, d.runDate, d.coLoaderId ?? null, d.drsNumber ?? null).subscribe({
      next: (detail) => {
        this.drsLines.set(detail.shipments.map((row) => ({ row, done: false, error: null, outcome: '', deliveredOn: today(),
          proof: '', receivedBy: row.receiverName ?? '', relation: '', remarks: '' })));
        this.drs.set(detail);
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'The DRS could not be opened.')
    });
  }

  protected closeDrs(): void { this.drs.set(null); this.drsLines.set([]); this.photoFiles.set([]); this.drsPhotoUrls.set([]); }

  /** The override fields show while some chosen row is Delivered and no photo is attached. */
  protected drsNeedsOverride(): boolean {
    return !this.photoFiles().length && !this.drsPhotoUrls().length
      && this.drsLines().some((l) => !l.done && l.row.status === 'OUT_FOR_DELIVERY' && l.outcome === 'DELIVERED');
  }

  protected doneText(outcome: string): string {
    return outcome === 'DELIVERED' ? 'Delivered' : outcome === 'RTO' ? 'RTO' : outcome === 'UNDELIVERED' ? 'Undelivered' : 'Updated';
  }

  /** Select Photos: several at once (or again to add more), up to 10 for the run with those already uploaded. */
  protected pickDrsPhoto(files: FileList | File[] | null): void {
    this.dialogError.set(this.addPhotos(files, this.drsPhotoUrls().length));
  }

  /** Upload Photos: stores the run's photos once; Update then attaches them to every delivered shipment. */
  protected uploadDrsPhoto(): void {
    const photos = this.photoFiles();
    const first = this.drsLines().find((l) => !l.done && l.row.status === 'OUT_FOR_DELIVERY') ?? this.drsLines()[0];
    if (!photos.length || !first) return;
    this.uploading.set(true);
    this.uploadAll(first.row.shipmentId, photos).subscribe({
      next: (urls) => {
        this.uploading.set(false);
        this.drsPhotoUrls.update((u) => [...u, ...urls]);
        this.photoFiles.set([]);
        this.notify.success(urls.length === 1 ? 'Photo uploaded successfully!' : `${urls.length} photos uploaded successfully!`);
      },
      error: (e: HttpErrorResponse) => { this.uploading.set(false); this.dialogError.set(e.error?.message ?? 'Failed to upload photo.'); }
    });
  }

  protected drsChosen(): number {
    return this.drsLines().filter((l) => !l.done && l.row.status === 'OUT_FOR_DELIVERY' && !!l.outcome).length;
  }

  /** Saves every chosen outcome in turn; the run's photos (uploaded once) go with every delivered shipment. */
  protected saveDrs(): void {
    const lines = this.drsLines().filter((l) => !l.done && l.row.status === 'OUT_FOR_DELIVERY' && !!l.outcome);
    for (const l of lines) {
      // As in the old software a DRS row has only a status and remarks: delivered = received by the consignee,
      // undelivered = reason "Other" with the remarks; today's date.
      l.deliveredOn = today();
      l.receivedBy = (l.row.receiverName ?? '').trim() || 'Consignee';
      l.proof = l.outcome === 'UNDELIVERED' ? 'OTHER' : '';
      l.error = null;
    }
    const noPhoto = !this.photoFiles().length && !this.drsPhotoUrls().length;
    if (noPhoto && lines.some((l) => l.outcome === 'DELIVERED') && overrideNoteMissing(this.drsOverrideReason(), this.drsOverrideNote())) {
      this.dialogError.set(OVERRIDE_NOTE_MESSAGE);
      return;
    }
    for (const l of lines) { l.overrideReason = this.drsOverrideReason(); l.overrideNote = this.drsOverrideNote(); }
    if (lines.some((l) => l.error)) { this.drsLines.set([...this.drsLines()]); this.dialogError.set('Fix the rows marked in red.'); return; }
    this.saving.set(true);
    this.dialogError.set(null);
    const firstDelivered = lines.find((l) => l.outcome === 'DELIVERED');
    const pending = this.photoFiles();
    // The photos uploaded with Upload Photos, then any selected but not uploaded yet, uploaded now.
    const urls$: Observable<string[]> = pending.length && firstDelivered
      ? this.uploadAll(firstDelivered.row.shipmentId, pending).pipe(map((more) => [...this.drsPhotoUrls(), ...more]))
      : of(this.drsPhotoUrls());
    urls$.pipe(
      switchMap((urls) => from(lines).pipe(
        concatMap((l) => this.apply(l.row.shipmentId, l, [], urls).pipe(
          map(() => { l.done = true; l.error = null; return true; }),
          catchError((e: HttpErrorResponse) => { l.error = e.error?.message ?? 'Not updated.'; return of(false); }))),
        toArray()))
    ).subscribe({
      next: (results) => {
        this.saving.set(false);
        this.drsLines.set([...this.drsLines()]);
        const ok = results.filter(Boolean).length;
        if (ok) this.notify.success(`${ok} shipment(s) updated.`);
        if (ok < results.length) this.dialogError.set(`${results.length - ok} could not be updated; see the rows in red.`);
        this.refresh();
      },
      error: (e: HttpErrorResponse) => { this.saving.set(false); this.dialogError.set(e.error?.message ?? 'The photo could not be uploaded.'); }
    });
  }
}
