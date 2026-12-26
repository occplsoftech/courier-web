import { UiSelect } from '@shared/components/ui-select/ui-select';
import { controlFor } from '@shared/utils/signal-control.util';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { NotAdded, explainNotPending, noteNotAdded } from './not-added.util';
import { ShipmentService } from '@features/shipment/shipment.service';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { map, of, switchMap } from 'rxjs';
import { Manifest, Shipment } from '@core/models/shipment.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { startBarcodeCamera } from '@shared/utils/barcode-camera.util';
import { ManifestService } from '@features/manifest/manifest.service';
import { ShipmentMovementService } from '../shipment-movement.service';
import { ForwardingService } from '@features/vendor-billing/forwarding.service';
import { CostEstimate, LegEstimate, VendorPickupOtp, estimateSummary, legTitle } from '@features/vendor-billing/forwarding.model';
import { TransportMode } from '@core/models/shipment.model';

export interface Opt { value: string; label: string; }

/**
 * Edit a draft (Created) manifest from Scan → Manifest tab, then Dispatch it: trip details (co-loader, own vehicle and
 * driver, bags), With / Without Forwarder No., scan more Pending Outscan AWBs in, remove AWBs (back to Pending Outscan),
 * a forwarder number per AWB (typed or scanned), and Qty / Wt through the normal Edit Shipment page (freight is
 * recalculated there; the AWB comes back onto this manifest when it is saved).
 */
@Component({
  selector: 'app-manifest-edit-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, DatePipe, MatIconModule, UiButton, UiSelect],
  template: `
    <div class="ovl" (keydown.escape)="close()">
      <div class="dlg" [class.dlg--ask]="confirming()" role="dialog" aria-modal="true" aria-labelledby="me-title">
        @if (!confirming()) {
          <!-- Same layout as Assign Outscan Item (create). Left: the details. Right: the scan box, the scans with an issue, the shipments. -->
          <aside class="side">
            <h2 id="me-title" class="dlg__t">Edit Manifest {{ manifest().manifestNumber }} <span class="st">Created</span></h2>

            <section class="grp"><b class="grp__h">Details</b>
              <div class="f"><span class="f__l">Branch</span><div class="in in--ro"><mat-icon>lock</mat-icon>{{ toLabel() }}</div></div>
              <!-- app-select: a plain dropdown, or type-to-search once it has more than 25 options. -->
              <div id="me-cl"><app-select [control]="coLoaderCtl" label="Co-Loader" [options]="coLoaders()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
              <div id="me-vd"><app-select [control]="vendorCtl" label="Vendor" [options]="vendors()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
              <label class="f"><span class="f__l">CD No.</span><input class="in" id="me-cd" maxlength="60" autocomplete="off" [value]="cdNo()" (input)="cdNo.set($any($event.target).value)" placeholder="Co-loader docket no." /></label>
              <label class="f"><span class="f__l">Bags</span><input class="in" id="me-bags" inputmode="numeric" maxlength="4" [value]="bags()" (input)="bags.set(digits($event))" /></label>
            </section>

            <section class="grp"><b class="grp__h">Vehicle &amp; driver (optional)</b>
              <div class="g2">
                <app-select [control]="vehicleCtl" label="Vehicle" [options]="vehicles()" [allowEmpty]="true" emptyLabel="None" placeholder="None" />
                <app-select [control]="driverCtl" label="Driver" [options]="users()" [allowEmpty]="true" emptyLabel="None" placeholder="None" />
              </div>
              <label class="f"><span class="f__l">Seal No.</span><input class="in" id="me-seal" maxlength="40" [value]="seal()" (input)="seal.set($any($event.target).value)" placeholder="Seal on the vehicle or bag" /></label>
              <div id="me-mode"><app-select [control]="modeCtl" label="Mode" [options]="modes" [allowEmpty]="true" emptyLabel="Not given" placeholder="Not given" /></div>
            </section>

            <section class="grp"><b class="grp__h">Forwarder No.</b>
              <div class="seg" role="radiogroup" aria-label="Forwarder number">
                <button type="button" role="radio" class="opt" id="me-fwd-no" [class.opt--on]="!withFwd()" [attr.aria-checked]="!withFwd()" (click)="withFwd.set(false)"><span class="dot"></span><b>Without</b></button>
                <button type="button" role="radio" class="opt" id="me-fwd-yes" [class.opt--on]="withFwd()" [attr.aria-checked]="withFwd()" (click)="withFwd.set(true)"><span class="dot"></span><b>With</b></button>
              </div>
              <small class="muted">With: each shipment needs the co-loader's own number (typed or scanned).</small>
            </section>
          </aside>

          <main class="main">
            <div class="scan">
              <div class="scan__box"><mat-icon>qr_code_scanner</mat-icon>
                <!-- scanBox.value: a barcode gun types and presses Enter before a redraw, so [value] alone never sees a change to clear. -->
                <input #scanBox id="me-awb" [value]="awbText()" (input)="awbText.set($any($event.target).value)" (keydown.enter)="addTyped(); scanBox.value = ''; $event.preventDefault()"
                       placeholder="Scan or type shipment no, Enter to add" autocomplete="off" aria-label="Shipment No" /></div>
              <button type="button" class="scanbtn" (click)="openCamera(null)"><mat-icon>photo_camera</mat-icon>CAMERA</button>
            </div>

            <section class="pane pane--issue na" role="region" aria-label="Scanned but issue">
              <div class="pane__h"><b>Scanned but issue ({{ notAdded().length }})</b>
                <span class="muted">not put on this manifest, and why</span>
                @if (notAdded().length) { <button type="button" class="na__clr" (click)="notAdded.set([])">Clear</button> }</div>
              <div class="pane__b">
                <table class="t na__t"><thead><tr><th>Shipment No</th><th>Issue</th><th>Scanned at</th></tr></thead>
                  <tbody>
                    @for (n of notAdded(); track n.awb) {
                      <tr class="issue"><td class="mono na__awb">{{ n.awb }}</td><td>{{ n.reason }}</td><td class="muted">{{ n.at | date: 'HH:mm:ss' }}</td></tr>
                    } @empty { <tr><td colspan="3" class="empty">No issues: every scan so far was added.</td></tr> }
                  </tbody></table>
              </div>
            </section>

            <section class="pane pane--ok">
              <div class="pane__h"><b>Scanned ({{ rows().length }})</b>
                @if (rows().length) { <span class="tally">{{ rows().length }} shipment(s) · {{ totalQty() }} pcs · {{ totalWt() | number: '1.0-2' }} kg</span> }
                @if (withFwd() && rows().length) { <span class="muted">Forwarder No. {{ fwdDone() }} of {{ rows().length }} entered</span> }
                <span class="muted pane__r">newest on top</span></div>
              <div class="pane__b">
                <table class="t">
                  <thead><tr><th>#</th><th>Shipment No</th><th>Receiver</th><th>To</th><th class="n">Qty</th><th class="n">Actual wt</th>
                    @if (withFwd()) { <th>Forwarder No. <b class="req">*</b></th> }<th></th></tr></thead>
                  <tbody>
                    @for (s of rowsNewestFirst(); track s.id; let i = $index) {
                      <tr [attr.data-row]="s.id" [class.just]="s.id === lastAdded()"><td class="muted">{{ rows().length - i }}</td><td class="mono">{{ s.shipmentNumber }}</td><td>{{ s.receiverName }}</td><td>{{ s.toCity || '—' }}</td>
                        <td class="n">{{ s.numberOfPackages ?? 1 }}</td><td class="n">{{ s.actualWeight ?? s.chargeableWeight | number: '1.0-2' }} kg</td>
                        @if (withFwd()) {
                          <td><div class="fwd" [class.fwd--miss]="!fwdOf(s.id)">
                            <input [id]="'me-fwd-' + i" maxlength="60" [value]="fwdOf(s.id)" (input)="setFwd(s.id, $any($event.target).value)" placeholder="Enter or scan"
                                   [attr.aria-label]="'Forwarder number for ' + s.shipmentNumber" />
                            <button type="button" (click)="openCamera(s.id)" [attr.aria-label]="'Scan forwarder number for ' + s.shipmentNumber"><mat-icon>qr_code_scanner</mat-icon></button></div></td>
                        }
                        <td class="acts-c"><button type="button" class="pill" (click)="editLoad(s)" [disabled]="busy()"><mat-icon>edit</mat-icon>Qty / Wt</button>
                          <button type="button" class="pill pill--rm" (click)="remove(s)" [disabled]="busy()"><mat-icon>close</mat-icon>Remove</button></td></tr>
                    } @empty { <tr><td [attr.colspan]="withFwd() ? 8 : 7" class="empty">No shipment on this manifest — scan one above, or delete the manifest.</td></tr> }
                  </tbody>
                </table>
              </div>
            </section>

            @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
            <div class="acts">
              <span class="tot"><b>{{ rows().length }}</b> shipment(s) · <b>{{ totalQty() }}</b> pcs · <b>{{ totalWt() | number: '1.0-2' }} kg</b></span>
              <button type="button" class="txt" (click)="close()">CLOSE</button>
              <button type="button" class="pill pill--save" id="me-save" (click)="save()" [disabled]="busy()">SAVE CHANGES</button>
              <app-button icon="local_shipping" [loading]="busy()" [disabled]="!canDispatch()" (pressed)="askDispatch()">DISPATCH</app-button></div>
          </main>
        } @else {
          <h2 id="me-title" class="dlg__t">Dispatch {{ manifest().manifestNumber }}?</h2>
          <p class="sum">To <b>{{ toLabel() }}</b> · Co-loader <b>{{ label(coLoaders(), coLoaderId()) || 'None' }}</b>
            @if (vehicleId() || driverId()) { · {{ label(vehicles(), vehicleId()) || '—' }} / {{ label(users(), driverId()) || '—' }} }
            · {{ rows().length }} shipment(s) · {{ totalQty() }} pcs · {{ totalWt() | number: '1.0-2' }} kg · {{ bags() || 0 }} bag(s)
            @if (cdNo().trim()) { · CD No. <b>{{ cdNo().trim() }}</b> }
            @if (seal().trim()) { · Seal <b>{{ seal().trim() }}</b> } @if (mode()) { · {{ label(modes, mode()) }} }</p>
          <p class="muted">The shipments move to Outscan and show in the branch's Pending Inscan. The manifest is locked after this.</p>
          <section class="est" aria-live="polite" aria-label="Partner cost">
            @if (estimating()) { <p class="muted">Working out what the partners are paid…</p> }
            @else if (estimateError()) { <p class="muted">{{ estimateError() }}</p> }
            @else if (estimate(); as e) {
              <p class="est__sum" id="me-est" [class.est__sum--bad]="e.blocked">{{ summary() }}</p>
              @for (l of e.legs; track l.leg + l.role) {
                <details class="leg" [open]="l.billingPartner && l.problems > 0">
                  <summary><b>{{ title(l) }}</b>
                    @if (l.billingPartner) { <span>₹{{ l.taxable | number: '1.2-2' }}@if (l.gst) { + GST ₹{{ l.gst | number: '1.2-2' }} }</span> }
                    @else { <span class="muted">not billed here</span> }
                    @if (l.billingPartner && l.problems) { <span class="bad">{{ l.problems }} without a rate</span> }</summary>
                  <div class="tw tw--sm"><table class="t"><tbody>
                    @for (x of l.lines; track x.ref) {
                      <tr><td class="mono">{{ x.ref }}</td>
                        <td>@if (x.problem) { <span [class.bad]="l.billingPartner">{{ x.problem }}</span> } @else if (x.fixed) { <span class="muted">Monthly fixed</span> } @else { ₹{{ x.taxable | number: '1.2-2' }} }</td></tr>
                    }
                  </tbody></table></div>
                </details>
              }
            }
          </section>
          @if (canVendorPickup()) {
            <label class="chk"><input type="checkbox" id="me-vp" [checked]="vendorPickup()" (change)="setVendorPickup($any($event.target).checked)" />
              The vendor collects it from our office (confirmed by an OTP sent to the vendor)</label>
            @if (vendorPickup()) {
              <div class="otp">
                @if (otpOk()) { <span class="ok">✓ Vendor pickup confirmed</span> }
                @else {
                  <app-button variant="stroked" icon="sms" [loading]="otpBusy()" (pressed)="sendOtp()">{{ otp() ? 'Send again' : 'Send OTP to the vendor' }}</app-button>
                  @if (otp(); as o) {
                    <span class="muted">Sent to {{ o.vendorName }} ({{ o.maskedMobile }}), valid {{ o.expiresInMinutes }} min.</span>
                    <input class="in otp__in" id="me-otp" inputmode="numeric" maxlength="4" placeholder="Code" [value]="otpCode()"
                           (input)="otpCode.set(digits($event))" aria-label="Code the vendor reads out" />
                    <app-button icon="check" [loading]="otpBusy()" [disabled]="otpCode().length !== 4" (pressed)="verifyOtp()">Verify</app-button>
                  }
                }
              </div>
            }
          }
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <div class="acts"><button type="button" class="txt" (click)="cancelDispatch()">CANCEL</button>
            <app-button icon="local_shipping" [loading]="busy()" [disabled]="blocked() || estimating()" (pressed)="dispatch()">DISPATCH</app-button></div>
        }
      </div>
      @if (camera()) {
        <div class="cam" role="dialog" aria-modal="true" aria-label="Scan">
          <div class="cam__box"><div class="cam__top"><b>{{ camFor() ? 'Scan Forwarder No.' : 'Scan Shipment No' }}</b><button type="button" class="x" (click)="closeCamera()" aria-label="Close">✕</button></div>
            <div class="cam__view"><video id="me-video" playsinline muted></video><div class="cam__frame"></div></div>
            <p class="cam__msg">{{ cameraMsg() }}</p></div>
        </div>
      }
    </div>
  `,
  styles: [`
    .ovl { position: fixed; inset: 0; z-index: 1000; background: rgb(15 16 32 / 55%); display: grid; place-items: center; padding: 16px; }
    /* Same box and columns as Assign Outscan Item. */
    .dlg { width: min(1240px, 100%); height: min(860px, calc(100vh - 32px)); background: var(--surface); border-radius: 18px; overflow: hidden;
      display: grid; grid-template-columns: 330px minmax(0, 1fr); box-shadow: 0 30px 60px rgb(0 0 0 / 30%); }
    /* The Dispatch question: one column. */
    .dlg--ask { width: min(1000px, 100%); height: auto; max-height: calc(100vh - 32px); overflow-y: auto; padding: 22px 24px; display: flex; flex-direction: column; gap: 12px; }
    .side { background: var(--surface-muted); border-right: 1px solid var(--surface-border); padding: 20px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
    .dlg__t { margin: 0 0 2px; font: 600 21px var(--font-sans); display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .grp { background: var(--surface); border: 1px solid var(--surface-border); border-radius: 14px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .grp__h { font: 700 12px var(--font-sans); color: var(--content-muted); text-transform: uppercase; letter-spacing: .04em; }
    .main { padding: 18px 20px; display: grid; grid-template-rows: auto minmax(120px, .8fr) minmax(180px, 1.2fr) auto auto; gap: 12px; min-width: 0; min-height: 0; }
    .st { padding: 3px 10px; border-radius: 999px; background: #fff7e6; color: #b45309; font: 600 13px var(--font-sans); }
    .f { display: flex; flex-direction: column; gap: 6px; min-width: 0; } .f__l { font: 500 14px var(--font-sans); color: var(--content-muted); } .req { color: var(--danger); }
    .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 15px var(--font-sans); min-width: 0; }
    .in--ro { display: flex; align-items: center; gap: 6px; background: var(--surface-muted); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .in--ro mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--content-muted); }
    .g2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; } .g2 app-select { min-width: 0; }
    .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .opt { display: flex; align-items: center; gap: 10px; border: 1.5px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 12px; padding: 9px 12px; font: 400 15px var(--font-sans); cursor: pointer; }
    .dot { flex: none; width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--surface-border); }
    .opt--on { background: var(--brand-50); border-color: var(--brand-600); color: var(--brand-700); } .opt--on .dot { border-color: var(--brand-600); box-shadow: inset 0 0 0 4px var(--brand-50); background: var(--brand-600); }
    .scan { display: flex; gap: 10px; min-width: 0; }
    .pane { border: 1px solid var(--surface-border); border-radius: 14px; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
    .pane__h { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 9px 12px; border-bottom: 1px solid var(--surface-border); font: 400 13px var(--font-sans); }
    .pane__h b { font: 700 15px var(--font-sans); }
    .pane__r { margin-left: auto; }
    .pane__b { overflow: auto; min-height: 0; flex: 1; }
    .pane--issue { border-color: rgba(179, 18, 58, .35); } .pane--issue .pane__h { background: var(--danger-bg, #fdecee); } .pane--issue .pane__h b { color: var(--danger, #b3123a); }
    .pane--ok .pane__h { background: #f3faf6; } .pane--ok .pane__h b { color: var(--success, #1f8a4c); }
    .na__clr { margin-left: auto; border: 0; background: transparent; color: var(--danger, #b3123a); font-weight: 600; cursor: pointer; }
    .na__awb { white-space: nowrap; }
    tr.issue td { background: #fff7f8; }
    .tally { background: #e7f5ec; color: var(--success, #1f8a4c); border-radius: 999px; padding: 3px 10px; font-weight: 600; }
    .scan__box { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 0 12px; height: 46px; border: 2px solid var(--brand-600); border-radius: var(--r-field); }
    .scan__box mat-icon { color: var(--brand-600); } .scan__box input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: 400 16px var(--font-sans); color: var(--content-fg); }
    .scanbtn { flex: none; display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 10px; padding: 0 16px; background: var(--content-fg); color: #fff; font: 600 14px var(--font-sans); cursor: pointer; }
    .tw { overflow: auto; border: 1px solid var(--surface-border); border-radius: 12px; }
    tr.just td { animation: just 1.6s ease-out; }
    @keyframes just { from { background: var(--brand-50, #fdecef); } to { background: transparent; } }
    .t { width: 100%; border-collapse: collapse; font: 400 14px var(--font-sans); }
    .t th { text-align: left; padding: 9px 10px; background: var(--surface-muted); color: var(--content-muted); font-weight: 600; white-space: nowrap; position: sticky; top: 0; z-index: 1; }
    .t td { padding: 7px 10px; border-top: 1px solid var(--surface-border); vertical-align: middle; }
    .n { text-align: right; white-space: nowrap; } .mono { font-family: var(--font-mono, monospace); font-weight: 600; white-space: nowrap; }
    .muted { color: var(--content-muted); } .empty { text-align: center; color: var(--content-muted); padding: 18px; }
    .fwd { display: flex; align-items: center; border: 1px solid var(--surface-border); border-radius: 8px; min-width: 160px; } .fwd--miss { border-color: var(--danger); }
    .fwd input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; padding: 7px 8px; font: 400 14px var(--font-sans); color: var(--content-fg); }
    .fwd button { border: 0; background: none; cursor: pointer; color: var(--content-muted); display: grid; padding: 4px; } .fwd mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .acts-c { white-space: nowrap; text-align: right; }
    .pill { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 5px 11px; font: 600 13px var(--font-sans); cursor: pointer; }
    .pill mat-icon { font-size: 16px; width: 16px; height: 16px; } .pill--rm { color: var(--danger); } .pill--save { color: var(--brand-700); border-color: var(--brand-600); padding: 9px 16px; border-radius: 10px; }
    .err { margin: 0; color: var(--danger); font: 500 14px var(--font-sans); } .sum { margin: 0; font: 400 15px/1.6 var(--font-sans); }
    .acts { display: flex; justify-content: flex-end; align-items: center; gap: 14px; margin-top: 4px; flex-wrap: wrap; }
    .tot { margin-right: auto; font: 400 15px var(--font-sans); } .tot b { font-size: 17px; }
    .txt { border: 0; background: none; font: 600 15px var(--font-sans); color: var(--content-muted); cursor: pointer; }
    .cam { position: fixed; inset: 0; z-index: 1010; background: rgb(15 16 32 / 92%); display: grid; place-items: center; padding: 16px; }
    .cam__box { width: min(420px, 100%); background: #0f1020; border-radius: 20px; overflow: hidden; color: #fff; }
    .cam__top { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: var(--occpl-gradient-brand, #b3123a); }
    .x { border: 0; background: none; color: #fff; font-size: 22px; cursor: pointer; }
    .cam__view { position: relative; aspect-ratio: 3 / 4; background: #000; } .cam__view video { width: 100%; height: 100%; object-fit: cover; }
    .cam__frame { position: absolute; left: 10%; right: 10%; top: 32%; height: 34%; border: 3px solid #fff; border-radius: 18px; box-shadow: 0 0 0 999px rgb(0 0 0 / 35%); }
    .cam__msg { margin: 0; padding: 12px 16px; text-align: center; color: #d5d7ea; }
    .est { display: flex; flex-direction: column; gap: 6px; border: 1px solid var(--surface-border); border-radius: 12px; padding: 10px 12px; }
    .est__sum { margin: 0; font: 600 15px var(--font-sans); } .est__sum--bad { color: var(--danger); }
    .leg summary { cursor: pointer; display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; padding: 4px 0; }
    .bad { color: var(--danger); font-weight: 600; } .tw--sm { max-height: 200px; margin-top: 4px; }
    .chk { display: flex; align-items: center; gap: 8px; font: 500 15px var(--font-sans); cursor: pointer; }
    .chk input { width: 18px; height: 18px; accent-color: var(--brand-600); }
    .otp { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 12px; background: var(--surface-muted); border-radius: var(--r-field); }
    .otp__in { width: 110px; letter-spacing: 4px; text-align: center; } .ok { font: 600 15px var(--font-sans); color: var(--success-600, #1a7f37); }
    @media (max-width: 900px) {
      /* One column that scrolls as a whole, as on Assign Outscan Item. */
      .dlg:not(.dlg--ask) { display: block; height: auto; max-height: calc(100vh - 32px); overflow-y: auto; }
      .side { border-right: 0; border-bottom: 1px solid var(--surface-border); overflow: visible; }
      .main { display: flex; flex-direction: column; }
      .pane { overflow: visible; }
      .pane__b { flex: none; max-height: 300px; }
      .tot { flex-basis: 100%; }
    }
    @media (max-width: 600px) { .na__t th:nth-child(3), .na__t td:nth-child(3) { display: none; } .g2 { grid-template-columns: 1fr; } .scanbtn { padding: 0 12px; } .dlg--ask { padding: 18px 16px; } }
  `]
})
export class ManifestEditDialog implements OnInit {
  readonly manifest = input.required<Manifest>();
  /** Parcels pending outscan at this branch: what can be scanned onto the manifest. */
  readonly pending = input<Shipment[]>([]);
  readonly branches = input<Opt[]>([]);
  readonly vendors = input<Opt[]>([]);
  readonly coLoaders = input<Opt[]>([]);
  readonly vehicles = input<Opt[]>([]);
  readonly users = input<Opt[]>([]);
  /** Open straight on the Dispatch confirmation (the row's Dispatch button). */
  readonly startDispatch = input(false);
  /** Something changed on the server (AWB added / removed, dispatched): the list should reload. Text = a message to show. */
  readonly changed = output<string | null>();
  readonly closed = output<void>();

  private readonly manifests = inject(ManifestService);
  private readonly shipmentsApi = inject(ShipmentService);
  /** Every scanned AWB that could not go on the manifest, newest first, with why (kept while the dialog is open). */
  protected readonly notAdded = signal<NotAdded[]>([]);
  private readonly movement = inject(ShipmentMovementService);
  private readonly forwarding = inject(ForwardingService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly rows = signal<Shipment[]>([]);
  protected readonly coLoaderId = signal('');
  protected readonly vehicleId = signal('');
  protected readonly driverId = signal('');
  protected readonly coLoaderCtl = controlFor(this.coLoaderId);
  protected readonly vendorId = signal('');
  protected readonly vendorCtl = controlFor(this.vendorId);
  protected readonly vehicleCtl = controlFor(this.vehicleId);
  protected readonly driverCtl = controlFor(this.driverId);
  protected readonly bags = signal('');
  /** CD number: the co-loader's docket for the whole manifest. */
  protected readonly cdNo = signal('');
  protected readonly withFwd = signal(false);
  private readonly fwd = signal<Record<string, string>>({});
  protected readonly awbText = signal('');
  protected readonly awbError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly confirming = signal(false);

  // Vendor billing phase 8: seal and mode, the partner cost before it leaves, and a vendor collecting from our office.
  protected readonly seal = signal('');
  protected readonly mode = signal('');
  protected readonly modeCtl = controlFor(this.mode);
  protected readonly modes: Opt[] = [{ value: 'ROAD', label: 'Road' }, { value: 'RAIL', label: 'Rail' }, { value: 'AIR', label: 'Air' }];
  protected readonly estimate = signal<CostEstimate | null>(null);
  protected readonly estimating = signal(false);
  protected readonly estimateError = signal<string | null>(null);
  protected readonly summary = computed(() => estimateSummary(this.estimate()));
  protected readonly vendorPickup = signal(false);
  protected readonly otp = signal<VendorPickupOtp | null>(null);
  protected readonly otpCode = signal('');
  protected readonly otpOk = signal(false);
  protected readonly otpBusy = signal(false);
  /** A vendor on the manifest and no co-loader: the vendor may collect it from our office. */
  protected readonly canVendorPickup = computed(() => !!this.vendorId() && !this.coLoaderId());
  /** Nothing leaves while a billing partner cannot be paid for a parcel, or a vendor pickup is not confirmed. */
  protected readonly blocked = computed(() => this.estimate()?.blocked === true || (this.vendorPickup() && !this.otpOk()));
  protected title(l: LegEstimate): string { return legTitle(l); }

  protected readonly totalQty = computed(() => this.rows().reduce((a, s) => a + (s.numberOfPackages ?? 1), 0));
  protected readonly totalWt = computed(() => this.rows().reduce((a, s) => a + Number(s.actualWeight ?? s.chargeableWeight ?? 0), 0));
  protected readonly fwdDone = computed(() => this.rows().filter((s) => this.fwdOf(s.id)).length);
  protected readonly canDispatch = computed(() => !!this.rows().length && (!this.withFwd() || this.fwdDone() === this.rows().length));
  /** Where the manifest goes: a branch or a Pickup-Delivery Partner (the scan page lists those apart), else Direct delivery. */
  protected readonly toLabel = computed(() => {
    const id = this.manifest().deliveryBranchId;
    if (!id) return 'Direct delivery';
    return this.label(this.branches(), id) || this.label(this.vendors(), id) || 'the delivery branch';
  });

  protected readonly camera = signal(false);
  protected readonly camFor = signal<string | null>(null);
  protected readonly cameraMsg = signal('');
  private stopCamera: (() => void) | null = null;

  ngOnInit(): void {
    const m = this.manifest();
    this.coLoaderId.set(m.coLoaderId ?? '');
    this.vendorId.set(m.vendorBranchId ?? '');
    this.vehicleId.set(m.vehicleId ?? '');
    this.driverId.set(m.driverUserId ?? '');
    this.bags.set(m.bagsCount != null ? String(m.bagsCount) : '');
    this.cdNo.set(m.forwardingNumber ?? '');
    this.seal.set(m.sealNumber ?? '');
    this.mode.set(m.transportMode ?? '');
    this.destroyRef.onDestroy(() => this.closeCamera());
    this.load(true);
  }

  private load(first = false): void {
    this.manifests.shipments(this.manifest().id).subscribe({
      next: (rows) => {
        this.rows.set(rows);
        const id = this.lastAdded();
        if (id) setTimeout(() => document.querySelector(`app-manifest-edit-dialog tr[data-row="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
        // Keep what was typed here; fill the rest from what is saved.
        this.fwd.update((cur) => Object.fromEntries(rows.map((s) => [s.id, cur[s.id] ?? s.forwarderNumber ?? ''])));
        if (first) {
          this.withFwd.set(rows.some((s) => !!s.forwarderNumber));
          if (this.startDispatch()) this.askDispatch();
        }
      },
      error: (e: HttpErrorResponse) => this.error.set(e.error?.message ?? 'Could not load this manifest.')
    });
  }

  protected label(opts: Opt[], id: string | null | undefined): string { return id ? (opts.find((o) => o.value === id)?.label ?? '') : ''; }
  protected digits(e: Event): string { const el = e.target as HTMLInputElement; el.value = el.value.replace(/\D/g, '').slice(0, 4); return el.value; }
  protected fwdOf(id: string): string { return (this.fwd()[id] ?? '').trim(); }
  protected setFwd(id: string, v: string): void { this.fwd.update((m) => ({ ...m, [id]: v.slice(0, 60) })); }
  protected close(): void { this.closeCamera(); this.closed.emit(); }

  /** The shipment just scanned onto the manifest: highlighted, and scrolled into view once the list reloads. */
  protected readonly lastAdded = signal<string | null>(null);

  /** Shipments scanned on while this is open, oldest first. */
  private readonly addedHere = signal<string[]>([]);
  /** The list as on create: the latest scan on top, then what was already on the manifest. */
  protected readonly rowsNewestFirst = computed(() => {
    const at = new Map(this.addedHere().map((id, i) => [id, i]));
    return [...this.rows()].sort((a, b) => (at.get(b.id) ?? -1) - (at.get(a.id) ?? -1));
  });

  /** Adds Pending Outscan AWBs onto the manifest right away. */
  addAwb(raw: string): void {
    const v = raw.trim().toUpperCase();
    if (!v) return;
    if (this.rows().some((s) => s.shipmentNumber?.toUpperCase() === v || s.trackingNumber?.toUpperCase() === v)) {
      this.awbError.set(`Shipment ${v} is already on this manifest.`);
      this.notAdded.update((l) => noteNotAdded(l, v, 'Already on this manifest (scanned twice).'));
      return;
    }
    const hit = this.pending().find((s) => s.shipmentNumber?.toUpperCase() === v || s.trackingNumber?.toUpperCase() === v);
    if (!hit) {
      this.awbError.set(`Shipment ${v} is not pending outscan at this branch.`);
      this.notAdded.update((l) => noteNotAdded(l, v, 'Checking…'));
      explainNotPending(this.shipmentsApi, v, this.manifest().bookingBranchId, this.branches()).subscribe((why) => {
        this.notAdded.update((l) => l.map((n) => n.awb === v ? { ...n, reason: why } : n));
        this.awbError.set(`Shipment ${v}: ${why}`);
      });
      return;
    }
    this.notAdded.update((l) => l.filter((n) => n.awb !== v));
    this.awbError.set(null);
    this.busy.set(true);
    this.manifests.addShipments(this.manifest().id, [hit.id]).subscribe({
      next: () => { this.busy.set(false); this.lastAdded.set(hit.id); this.addedHere.update((l) => [...l.filter((id) => id !== hit.id), hit.id]); this.load(); this.changed.emit(null); },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        const why = e.error?.message ?? `Could not add ${v}.`;
        this.awbError.set(why);
        this.notAdded.update((l) => noteNotAdded(l, v, why));
      }
    });
  }
  protected addTyped(): void {
    this.awbText().split(/[\s,;]+/).filter(Boolean).forEach((p) => this.addAwb(p));
    this.awbText.set('');
  }

  /** Off the manifest: back to Pending Outscan. */
  protected remove(s: Shipment): void {
    this.busy.set(true);
    this.manifests.removeShipment(this.manifest().id, s.id).subscribe({
      next: () => { this.busy.set(false); this.load(); this.changed.emit(null); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.error.set(e.error?.message ?? 'Could not remove it.'); }
    });
  }

  /** Qty / weight change freight, so it goes through Edit Shipment: off the draft, edited, then back onto it on save. */
  protected editLoad(s: Shipment): void {
    this.busy.set(true);
    this.save$().pipe(switchMap(() => this.manifests.removeShipment(this.manifest().id, s.id))).subscribe({
      next: () => { this.busy.set(false); this.router.navigate(['/shipments', s.id, 'edit'], { queryParams: { manifest: this.manifest().id } }); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.error.set(e.error?.message ?? 'Could not open it for editing.'); }
    });
  }

  private save$() {
    const m = this.manifest();
    const numbers = Object.fromEntries(this.rows().map((s) => [s.id, this.withFwd() ? this.fwdOf(s.id) : '']));
    return this.manifests.updateDraft(m.id, { coLoaderId: this.coLoaderId() || null, vendorBranchId: this.vendorId() || null,
      vehicleId: this.vehicleId() || null,
      driverUserId: this.driverId() || null, bagsCount: this.bags() ? Number(this.bags()) : null,
      forwardingNumber: this.cdNo().trim() }).pipe(
      switchMap(() => this.rows().length ? this.manifests.setForwarderNumbers(m.id, numbers) : of(undefined)), map(() => undefined));
  }
  protected save(): void {
    if (!!this.vehicleId() !== !!this.driverId()) { this.error.set('Give both the vehicle and the driver, or neither.'); return; }
    this.busy.set(true);
    this.error.set(null);
    this.save$().subscribe({
      next: () => { this.busy.set(false); this.changed.emit(`Manifest ${this.manifest().manifestNumber} saved.`); this.closed.emit(); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.error.set(e.error?.message ?? 'Could not save.'); }
    });
  }

  protected askDispatch(): void {
    if (!this.rows().length) { this.error.set('Add at least one shipment before dispatching.'); return; }
    if (this.withFwd() && this.fwdDone() !== this.rows().length) { this.error.set('Enter the forwarder number for every shipment first.'); return; }
    if (!!this.vehicleId() !== !!this.driverId()) { this.error.set('Give both the vehicle and the driver, or neither.'); return; }
    this.error.set(null);
    this.confirming.set(true);
    this.resetHandover();
    // The draft is saved first: the estimate and the vendor's OTP read the co-loader and vendor from it.
    this.estimating.set(true);
    this.save$().pipe(switchMap(() => this.forwarding.estimate(this.manifest().id, this.coLoaderId() || null))).subscribe({
      next: (e) => { this.estimating.set(false); this.estimate.set(e); },
      error: (e: HttpErrorResponse) => {
        this.estimating.set(false);
        // Ops users without cost access still dispatch; the server checks the rates again as it leaves.
        this.estimateError.set(e.status === 403 ? 'The partner cost is not shown to you; rates are checked as it leaves.'
          : e.error?.message ?? 'Could not work out the partner cost; rates are checked as it leaves.');
      }
    });
  }
  private resetHandover(): void {
    this.estimate.set(null);
    this.estimateError.set(null);
    this.vendorPickup.set(false);
    this.otp.set(null);
    this.otpCode.set('');
    this.otpOk.set(false);
  }
  protected cancelDispatch(): void { this.confirming.set(false); this.resetHandover(); }
  protected setVendorPickup(on: boolean): void {
    this.vendorPickup.set(on);
    if (!on) { this.otp.set(null); this.otpCode.set(''); this.otpOk.set(false); }
  }
  protected sendOtp(): void {
    this.otpBusy.set(true);
    this.error.set(null);
    this.forwarding.vendorPickupOtp(this.manifest().id).subscribe({
      next: (o) => { this.otpBusy.set(false); this.otp.set(o); this.otpCode.set(''); },
      error: (e: HttpErrorResponse) => { this.otpBusy.set(false); this.error.set(e.error?.message ?? 'Could not send the OTP.'); }
    });
  }
  protected verifyOtp(): void {
    const o = this.otp();
    if (!o || this.otpCode().length !== 4) return;
    this.otpBusy.set(true);
    this.error.set(null);
    this.movement.verifyDispatchOtp(this.manifest().id, o.vendorUserId, this.otpCode()).subscribe({
      next: () => { this.otpBusy.set(false); this.otpOk.set(true); },
      error: (e: HttpErrorResponse) => { this.otpBusy.set(false); this.error.set(e.error?.message ?? 'Incorrect OTP.'); }
    });
  }
  protected dispatch(): void {
    const m = this.manifest();
    this.busy.set(true);
    this.error.set(null);
    this.save$().pipe(switchMap(() => this.movement.dispatch({ manifestId: m.id, vehicleId: this.vehicleId() || null, driverUserId: this.driverId() || null,
      coLoaderId: this.coLoaderId() || null, forwardingNumber: this.cdNo().trim(), bagsCount: this.bags() ? Number(this.bags()) : null,
      sealNumber: this.seal().trim() || null, transportMode: (this.mode() || null) as TransportMode | null,
      vendorPickup: this.vendorPickup() && this.otpOk(),
      departureTime: null, fuelCost: null, driverAdvance: null, tollAmount: null, otherAmount: null }))).subscribe({
      next: (r) => { this.busy.set(false); this.changed.emit(`Manifest ${r.manifestNumber} dispatched to ${this.toLabel()} — ${this.rows().length} shipment(s) outscanned.`); this.closed.emit(); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.error.set(e.error?.message ?? 'Could not dispatch.'); }
    });
  }

  // ---- camera: AWBs, or one row's forwarder number
  protected openCamera(forRow: string | null): void {
    this.camFor.set(forRow);
    this.camera.set(true);
    setTimeout(() => {
      const video = document.getElementById('me-video') as HTMLVideoElement | null;
      if (!video) return;
      this.stopCamera = startBarcodeCamera(video, (v) => {
        if (forRow) { this.setFwd(forRow, v); this.closeCamera(); } else { this.addAwb(v); this.cameraMsg.set(this.awbError() ?? `Read ${v}`); }
      }, (t) => this.cameraMsg.set(t));
    });
  }
  protected closeCamera(): void { this.stopCamera?.(); this.stopCamera = null; this.camera.set(false); }
}
