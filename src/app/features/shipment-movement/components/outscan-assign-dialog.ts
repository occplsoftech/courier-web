import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormControl } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UiAutocomplete } from '@shared/components/ui-autocomplete/ui-autocomplete';
import { NotAdded, isPendingOutscanHere, lookupAwb, noteNotAdded, whyNotPendingOutscan } from './not-added.util';
import { ShipmentService } from '@features/shipment/shipment.service';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { map, of, switchMap } from 'rxjs';
import { DrsSummary, Manifest, Shipment } from '@core/models/shipment.model';
import { openPrintWindow } from '@shared/utils/letterhead-print.util';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiSelect } from '@shared/components/ui-select/ui-select';
import { controlFor } from '@shared/utils/signal-control.util';
import { ManifestService } from '@features/manifest/manifest.service';
import { ShipmentMovementService } from '../shipment-movement.service';

export interface Opt { value: string; label: string; }
export type AssignCreate = 'manifest' | 'drs';

/**
 * "Assign Outscan Item" (Scan → Pending Outscan → ASSIGN). Create one of:
 *  - Manifest (default): Branch, Co-Loader, Bags, optional own vehicle/driver; "With / Without Forwarder No." —
 *    with, every AWB needs the co-loader's own number (typed or scanned), saved on the shipment and printed.
 *  - DRS: Delivery Boy (staff, co-loader or vendor), optional vehicle — a local delivery run; the same "With / Without
 *    Forwarder No." choice as a manifest.
 * AWBs are scanned (barcode gun, typing or the camera). Layout (owner, 2026-12-02): the details on the left; on the right
 * the scan box, then "Scanned but issue" (every scan that could not go on, with why and when) above "Scanned" (the
 * shipments added, newest on top, with Qty, Actual wt and, with forwarder numbers, each one's number).
 */
/** What the dialog saved: the message, and the manifest or DRS to print in the window opened at the click. */
/** `print`: the clerk chose Save & Print (the new manifest / DRS prints in `printWindow`); false for Save only. */
export interface AssignDone { text: string; manifest?: Manifest; drs?: DrsSummary; printWindow?: Window | null; print?: boolean; }

/** Today's run as a DRS summary, enough to load and print the DRS just created. */
export function newDrs(drsNumber: string, deliveryUserId: string | null, coLoaderId: string | null, branchId: string,
                       count: number, vendorBranchId: string | null = null): DrsSummary {
  const d = new Date();
  const runDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { deliveryUserId, coLoaderId, vendorBranchId, deliveryBranchId: branchId, runDate, drsNumber, shipmentCount: count, deliveredCount: 0,
    pendingCount: count };
}

@Component({
  selector: 'app-outscan-assign-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, DatePipe, MatIconModule, UiButton, UiAutocomplete, UiSelect],
  template: `
    <div class="ovl" (keydown.escape)="cancel()">
      <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="as-title">
        <!-- Left: everything about the manifest / DRS. Right: the scan box, the scans with an issue, the shipments added. -->
        <aside class="side">
          <h2 id="as-title" class="dlg__t">Assign Outscan Item</h2>

          <section class="grp"><b class="grp__h">Create <span class="req">*</span></b>
            <div class="seg" role="radiogroup" aria-label="Create">
              <button type="button" role="radio" class="opt" id="as-mk-man" [class.opt--on]="create() === 'manifest'" [attr.aria-checked]="create() === 'manifest'" (click)="setCreate('manifest')">
                <span class="dot"></span><span><b>Manifest</b><small>To a branch or hub</small></span></button>
              <button type="button" role="radio" class="opt" id="as-mk-drs" [class.opt--on]="create() === 'drs'" [attr.aria-checked]="create() === 'drs'" (click)="setCreate('drs')">
                <span class="dot"></span><span><b>DRS</b><small>Local delivery run</small></span></button>
            </div></section>

          <section class="grp"><b class="grp__h">Details</b>
            @if (create() === 'manifest') {
              <!-- app-select: a plain dropdown, or type-to-search once it has more than 25 options. -->
              <div id="as-branch"><app-select [control]="branchCtl" label="Branch / hub *" [options]="branches()" placeholder="Select branch or hub" /></div>
              <div id="as-coloader"><app-select [control]="coLoaderCtl" label="Co-Loader" [options]="coLoaders()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
              <div id="as-vendor"><app-select [control]="vendorCtl" label="Vendor" [options]="vendors()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
              <label class="f"><span class="f__l">Bags</span><input class="in" id="as-bags" inputmode="numeric" maxlength="4" [value]="bags()" (input)="bags.set(digits($event))" /></label>
            } @else {
              <!-- One of the three delivers the run: picking one clears the other two. -->
              <div class="f" id="as-boy"><app-autocomplete [control]="boyCtl" label="Delivery Boy" [options]="boyOptions()" placeholder="Type a name" /></div>
              <div id="as-drs-coloader"><app-select [control]="drsCoLoaderCtl" label="Co-Loader" [options]="coLoaders()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
              <div id="as-drs-vendor"><app-select [control]="drsVendorCtl" label="Vendor" [options]="vendors()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
              <p class="hint">Pick a delivery boy, a co-loader <b>or</b> a vendor (one of them) <span class="req">*</span></p>
            }
          </section>

          <section class="grp"><b class="grp__h">{{ create() === 'manifest' ? 'Vehicle & driver (optional)' : 'Vehicle (optional)' }}</b>
            @if (create() === 'manifest') {
              <div class="g2">
                <app-select [control]="vehicleCtl" label="Vehicle" [options]="vehicles()" [allowEmpty]="true" emptyLabel="None" placeholder="None" />
                <app-select [control]="driverCtl" label="Driver" [options]="users()" [allowEmpty]="true" emptyLabel="None" placeholder="None" />
              </div>
            } @else {
              <div id="as-drs-veh"><app-select [control]="vehicleCtl" label="Vehicle" [options]="vehicles()" [allowEmpty]="true" emptyLabel="None" placeholder="None" /></div>
            }
          </section>

          <section class="grp"><b class="grp__h">Forwarder No.</b>
            <div class="seg seg--sm" role="radiogroup" aria-label="Forwarder number">
              <button type="button" role="radio" class="opt" id="as-fwd-no" [class.opt--on]="!withFwd()" [attr.aria-checked]="!withFwd()" (click)="withFwd.set(false)"><span class="dot"></span><b>Without</b></button>
              <button type="button" role="radio" class="opt" id="as-fwd-yes" [class.opt--on]="withFwd()" [attr.aria-checked]="withFwd()" (click)="withFwd.set(true)"><span class="dot"></span><b>With</b></button>
            </div>
            <small class="muted">With: each shipment needs the co-loader's own number (typed or scanned).</small>
          </section>
        </aside>

        <main class="main">
          <div class="scan">
            <div class="scan__box"><mat-icon>qr_code_scanner</mat-icon>
              <!-- scanBox.value: a barcode gun types and presses Enter before a redraw, so [value] alone never sees a change to clear. -->
              <input #scanBox id="as-awb" [value]="awbText()" (input)="awbText.set($any($event.target).value)" (keydown.enter)="addTyped(); scanBox.value = ''; $event.preventDefault()"
                     (paste)="onPaste($event)" placeholder="Scan or type shipment no, Enter to add" autocomplete="off" aria-label="Shipment No" /></div>
            <button type="button" class="scanbtn" (click)="openCamera(null)"><mat-icon>photo_camera</mat-icon>CAMERA</button>
          </div>

          <!-- Scanned but issue: every scan that could not go on, with why — never mixed with the ones that did. -->
          <section class="pane pane--issue na" role="region" aria-label="Scanned but issue">
            <div class="pane__h"><b>Scanned but issue ({{ notAdded().length }})</b>
              <span class="muted">not put on this {{ create() === 'manifest' ? 'manifest' : 'DRS' }}, and why</span>
              @if (notAdded().length) { <button type="button" class="na__clr" (click)="notAdded.set([])">Clear</button> }</div>
            <div class="pane__b">
              <table class="t na__t"><thead><tr><th>Shipment No</th><th>Issue</th><th>Scanned at</th><th></th></tr></thead>
                <tbody>
                  @for (n of notAdded(); track n.awb) {
                    <tr class="bad"><td class="mono na__awb">{{ n.awb }}</td><td>{{ n.reason }}</td><td class="muted">{{ n.at | date: 'HH:mm:ss' }}</td>
                      <td><button type="button" class="rm" (click)="dropIssue(n.awb)" [attr.aria-label]="'Remove ' + n.awb"><mat-icon>close</mat-icon></button></td></tr>
                  } @empty { <tr><td colspan="4" class="empty">No issues: every scan so far was added.</td></tr> }
                </tbody></table>
            </div>
          </section>

          <section class="pane pane--ok">
            <div class="pane__h"><b>Scanned ({{ picked().length }})</b>
              @if (picked().length) { <span class="sum">{{ picked().length }} shipment(s) · {{ totalQty() }} pcs · {{ totalWt() | number: '1.0-2' }} kg</span> }
              @if (showFwd() && picked().length) { <span class="muted">Forwarder No. {{ fwdDone() }} of {{ picked().length }} entered</span> }
              <span class="muted pane__r">newest on top</span></div>
            <div class="pane__b tw">
              <table class="t">
                <thead><tr><th>#</th><th>Shipment No</th><th>Receiver</th>
                  @if (create() === 'drs') { <th>Address</th> } @else { <th>To</th> }
                  <th class="n">Qty</th><th class="n">Actual wt</th>
                  @if (showFwd()) { <th>Forwarder No. <b class="req">*</b></th> }
                  <th></th></tr></thead>
                <tbody>
                  @for (s of pickedNewestFirst(); track s.id; let i = $index) {
                    <tr [attr.data-row]="s.id" [class.just]="s.id === lastAdded()">
                      <td class="muted">{{ picked().length - i }}</td><td class="mono">{{ s.shipmentNumber }}</td><td>{{ s.receiverName }}</td>
                      @if (create() === 'drs') { <td class="addr">{{ s.receiverAddress || '—' }}</td> } @else { <td>{{ s.toCity || '—' }}</td> }
                      <td class="n">{{ s.numberOfPackages ?? 1 }}</td><td class="n">{{ s.actualWeight ?? s.chargeableWeight | number: '1.0-2' }} kg</td>
                      @if (showFwd()) {
                        <td><div class="fwd" [class.fwd--miss]="!fwdOf(s.id)">
                          <input [id]="'as-fwd-' + i" maxlength="60" [value]="fwdOf(s.id)" (input)="setFwd(s.id, $any($event.target).value)"
                                 (keydown.enter)="nextFwd(i); $event.preventDefault()" placeholder="Enter or scan" [attr.aria-label]="'Forwarder number for ' + s.shipmentNumber" />
                          <button type="button" (click)="openCamera(s.id)" [attr.aria-label]="'Scan forwarder number for ' + s.shipmentNumber"><mat-icon>qr_code_scanner</mat-icon></button>
                        </div></td>
                      }
                      <td><button type="button" class="rm" (click)="remove(s.id)" [attr.aria-label]="'Remove ' + s.shipmentNumber"><mat-icon>close</mat-icon></button></td>
                    </tr>
                  } @empty {
                    <tr><td [attr.colspan]="showFwd() ? 8 : 7" class="empty">No shipment added yet — scan or type one above.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          <div class="acts">
            <span class="tot"><b>{{ picked().length }}</b> shipment(s) · <b>{{ totalQty() }}</b> pcs · <b>{{ totalWt() | number: '1.0-2' }} kg</b></span>
            <button type="button" class="txt" (click)="cancel()">CANCEL</button>
            <app-button variant="stroked" icon="save" [loading]="busy() && !printing()" [disabled]="!canAssign() || busy()" (pressed)="assign(false)">{{ create() === 'manifest' ? 'SAVE MANIFEST' : 'SAVE DRS' }} ({{ picked().length }})</app-button>
            <app-button icon="print" [loading]="busy() && printing()" [disabled]="!canAssign() || busy()" (pressed)="assign(true)">SAVE &amp; PRINT ({{ picked().length }})</app-button>
          </div>
        </main>
      </div>

      @if (camera()) {
        <div class="cam" role="dialog" aria-modal="true" [attr.aria-label]="camFor() ? 'Scan forwarder number' : 'Scan shipment no'">
          <div class="cam__box"><div class="cam__top"><b>{{ camFor() ? 'Scan Forwarder No.' : 'Scan Shipment No' }}</b><button type="button" class="x" (click)="closeCamera()" aria-label="Close">✕</button></div>
            <div class="cam__view"><video id="as-video" playsinline muted></video><div class="cam__frame"></div></div>
            <p class="cam__msg">{{ cameraMsg() }}</p></div>
        </div>
      }
    </div>
  `,
  styles: [`
    .hint { margin:0; font-size:13px; color:var(--content-muted); }
    .ovl { position: fixed; inset: 0; z-index: 1000; background: rgb(15 16 32 / 55%); display: grid; place-items: center; padding: 16px; }
    .dlg { width: min(1240px, 100%); height: min(860px, calc(100vh - 32px)); background: var(--surface); border-radius: 18px; overflow: hidden;
      display: grid; grid-template-columns: 330px minmax(0, 1fr); box-shadow: 0 30px 60px rgb(0 0 0 / 30%); }
    .side { background: var(--surface-muted); border-right: 1px solid var(--surface-border); padding: 20px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
    .dlg__t { margin: 0 0 2px; font: 600 21px var(--font-sans); }
    .grp { background: var(--surface); border: 1px solid var(--surface-border); border-radius: 14px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .grp__h { font: 700 12px var(--font-sans); color: var(--content-muted); text-transform: uppercase; letter-spacing: .04em; }
    .main { padding: 18px 20px; display: grid; grid-template-rows: auto minmax(120px, .8fr) minmax(180px, 1.2fr) auto auto; gap: 12px; min-width: 0; min-height: 0; }
    .f { display: flex; flex-direction: column; gap: 6px; } .f__l { font: 500 14px var(--font-sans); color: var(--content-muted); } .req { color: var(--danger); }
    .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 15px var(--font-sans); min-width: 0; width: 100%; }
    .g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .opt { display: flex; align-items: center; gap: 8px; text-align: left; border: 1.5px solid var(--surface-border); background: var(--surface); color: var(--content-fg);
      border-radius: 12px; padding: 10px; font: 400 14px var(--font-sans); cursor: pointer; }
    .opt b { display: block; font-weight: 600; } .opt small { display: block; color: var(--content-muted); font-size: 12px; }
    .seg--sm .opt { padding: 8px 10px; }
    .dot { flex: none; width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--surface-border); }
    .opt--on { background: var(--brand-50); border-color: var(--brand-600); color: var(--brand-700); }
    .opt--on .dot { border-color: var(--brand-600); box-shadow: inset 0 0 0 3px var(--brand-50); background: var(--brand-600); }
    .scan { display: flex; gap: 10px; min-width: 0; }
    .scan__box { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 0 12px; height: 52px; border: 2px solid var(--brand-600); border-radius: var(--r-field); }
    .scan__box mat-icon { color: var(--brand-600); }
    .scan__box input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: 400 17px var(--font-sans); color: var(--content-fg); }
    .scanbtn { flex: none; display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 10px; padding: 0 16px; background: var(--content-fg); color: #fff; font: 600 14px var(--font-sans); cursor: pointer; }
    .pane { border: 1px solid var(--surface-border); border-radius: 14px; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
    .pane__h { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 9px 12px; border-bottom: 1px solid var(--surface-border); font: 400 13px var(--font-sans); }
    .pane__h b { font: 700 15px var(--font-sans); }
    .pane__r { margin-left: auto; }
    .pane__b { overflow: auto; min-height: 0; flex: 1; }
    .pane--issue { border-color: rgba(179, 18, 58, .35); } .pane--issue .pane__h { background: var(--danger-bg, #fdecee); } .pane--issue .pane__h b { color: var(--danger, #b3123a); }
    .pane--ok .pane__h { background: #f3faf6; } .pane--ok .pane__h b { color: var(--success, #1f8a4c); }
    .sum { background: #e7f5ec; color: var(--success, #1f8a4c); border-radius: 999px; padding: 3px 10px; font-weight: 600; }
    .na__clr { margin-left: auto; border: 0; background: transparent; color: var(--danger, #b3123a); font-weight: 600; cursor: pointer; }
    .na__awb { white-space: nowrap; }
    tr.bad td { background: #fff7f8; }
    .t { width: 100%; border-collapse: collapse; font: 400 14px var(--font-sans); }
    .t th { text-align: left; padding: 8px 10px; background: var(--surface-muted); color: var(--content-muted); font-weight: 600; white-space: nowrap; position: sticky; top: 0; z-index: 1; }
    .t td { padding: 7px 10px; border-top: 1px solid var(--surface-border); vertical-align: middle; }
    tr.just td { animation: just 1.6s ease-out; }
    @keyframes just { from { background: #e7f5ec; } to { background: transparent; } }
    .n { text-align: right; white-space: nowrap; } .mono { font-family: var(--font-mono, monospace); font-weight: 600; white-space: nowrap; }
    .muted { color: var(--content-muted); } .addr { max-width: 220px; } .empty { text-align: center; color: var(--content-muted); padding: 16px; }
    .fwd { display: flex; align-items: center; border: 1px solid var(--surface-border); border-radius: 8px; min-width: 170px; }
    .fwd--miss { border-color: var(--danger); }
    .fwd input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; padding: 7px 8px; font: 400 14px var(--font-sans); color: var(--content-fg); }
    .fwd button, .rm { border: 0; background: none; cursor: pointer; color: var(--content-muted); display: grid; padding: 4px; }
    .fwd mat-icon, .rm mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .err { margin: 0; color: var(--danger); font: 500 14px var(--font-sans); }
    .acts { display: flex; justify-content: flex-end; align-items: center; gap: 16px; }
    .tot { margin-right: auto; font: 400 15px var(--font-sans); } .tot b { font-size: 17px; }
    .txt { border: 0; background: none; font: 600 15px var(--font-sans); color: var(--content-muted); cursor: pointer; }
    .cam { position: fixed; inset: 0; z-index: 1010; background: rgb(15 16 32 / 92%); display: grid; place-items: center; padding: 16px; }
    .cam__box { width: min(420px, 100%); background: #0f1020; border-radius: 20px; overflow: hidden; color: #fff; }
    .cam__top { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: var(--occpl-gradient-brand, #b3123a); }
    .x { border: 0; background: none; color: #fff; font-size: 22px; cursor: pointer; }
    .cam__view { position: relative; aspect-ratio: 3 / 4; background: #000; } .cam__view video { width: 100%; height: 100%; object-fit: cover; }
    .cam__frame { position: absolute; left: 10%; right: 10%; top: 32%; height: 34%; border: 3px solid #fff; border-radius: 18px; box-shadow: 0 0 0 999px rgb(0 0 0 / 35%); }
    .cam__msg { margin: 0; padding: 12px 16px; text-align: center; color: #d5d7ea; }
    @media (max-width: 900px) {
      /* One column that scrolls as a whole: details, then the scan box and both lists at their own height. */
      .dlg { display: block; height: auto; max-height: calc(100vh - 32px); overflow-y: auto; }
      .side { border-right: 0; border-bottom: 1px solid var(--surface-border); overflow: visible; }
      .main { display: flex; flex-direction: column; }
      .pane { overflow: visible; }
      .pane__b { flex: none; max-height: 300px; }
      .acts { flex-wrap: wrap; } .tot { flex-basis: 100%; }
    }
    @media (max-width: 600px) { .na__t th:nth-child(3), .na__t td:nth-child(3) { display: none; } .g2 { grid-template-columns: 1fr; } .opt small { display: none; } .scanbtn { padding: 0 12px; } }
  `]
})
export class OutscanAssignDialog implements OnInit {
  /** Parcels pending outscan at this branch: only these can be assigned. */
  readonly pending = input.required<Shipment[]>();
  /** Ticked in the list: they start in the table. */
  readonly preselected = input<string[]>([]);
  readonly branchId0 = input<string | null>(null, { alias: 'defaultBranchId' });
  readonly branches = input<Opt[]>([]);
  readonly hubIds = input<string[]>([]);
  readonly coLoaders = input<Opt[]>([]);
  readonly vendors = input<Opt[]>([]);
  readonly vehicles = input<Opt[]>([]);
  readonly users = input<Opt[]>([]);
  readonly myBranchId = input.required<string>();
  /** AWBs already refused in the Scan page's box before ASSIGN was pressed: shown here from the start. */
  readonly notAddedBefore = input<NotAdded[]>([]);
  readonly done = output<AssignDone>();
  readonly closed = output<void>();

  private readonly manifests = inject(ManifestService);
  private readonly movement = inject(ShipmentMovementService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly create = signal<AssignCreate>('manifest');
  protected readonly withFwd = signal(false);
  protected readonly branchId = signal('');
  protected readonly coLoaderId = signal('');
  protected readonly vehicleId = signal('');
  protected readonly driverId = signal('');
  /** The dropdowns' controls, kept in step with the signals above (the signals are what saving reads). */
  protected readonly branchCtl = controlFor(this.branchId);
  protected readonly coLoaderCtl = controlFor(this.coLoaderId);
  /** Manifest: the vendor (Pickup-Delivery Partner) the parcels go out with, separate from the co-loader. */
  protected readonly vendorId = signal('');
  protected readonly vendorCtl = controlFor(this.vendorId);
  protected readonly vehicleCtl = controlFor(this.vehicleId);
  protected readonly driverCtl = controlFor(this.driverId);
  protected readonly deliveryBy = signal('');
  /** DRS: who delivers the run, "u:" staff, "c:" co-loader or "v:" vendor; each from its own field, one of the three. */
  protected readonly boyOptions = computed<Opt[]>(() => this.users().map((o) => ({ value: 'u:' + o.value, label: o.label })));
  protected readonly boyCtl = new FormControl<string | null>(null);
  protected readonly drsCoLoaderCtl = new FormControl<string | null>(null);
  protected readonly drsVendorCtl = new FormControl<string | null>(null);
  private readonly boyTyped = this.boyCtl.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => {
    const picked = v && this.boyOptions().some((o) => o.value === v) ? v : '';
    if (picked) { this.drsCoLoaderCtl.setValue(null, { emitEvent: false }); this.drsVendorCtl.setValue(null, { emitEvent: false }); }
    if (picked || this.deliveryBy().startsWith('u:')) this.deliveryBy.set(picked);
  });
  private readonly drsCoLoaderPicked = this.drsCoLoaderCtl.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => {
    if (v) { this.boyCtl.setValue(null, { emitEvent: false }); this.drsVendorCtl.setValue(null, { emitEvent: false }); this.deliveryBy.set('c:' + v); }
    else if (this.deliveryBy().startsWith('c:')) this.deliveryBy.set('');
  });
  private readonly drsVendorPicked = this.drsVendorCtl.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => {
    if (v) { this.boyCtl.setValue(null, { emitEvent: false }); this.drsCoLoaderCtl.setValue(null, { emitEvent: false }); this.deliveryBy.set('v:' + v); }
    else if (this.deliveryBy().startsWith('v:')) this.deliveryBy.set('');
  });
  /** A delivery boy set from outside (e.g. remembered) shows in its own field. */
  private readonly boySync = effect(() => {
    const v = this.deliveryBy();
    const ctl = v.startsWith('u:') ? this.boyCtl : v.startsWith('c:') ? this.drsCoLoaderCtl : v.startsWith('v:') ? this.drsVendorCtl : null;
    const val = ctl === this.boyCtl ? v : v.slice(2);
    if (ctl && untracked(() => ctl.value) !== val) ctl.setValue(val, { emitEvent: false });
  });
  protected readonly bags = signal('');
  protected readonly awbText = signal('');
  protected readonly awbError = signal<string | null>(null);
  /** Every scanned AWB that could not go on the manifest, newest first, with why (kept while the dialog is open). */
  protected readonly notAdded = signal<NotAdded[]>([]);
  private readonly shipmentsApi = inject(ShipmentService);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private readonly pickedIds = signal<string[]>([]);
  /** The shipment just scanned in: highlighted, and scrolled into view in the list. */
  protected readonly lastAdded = signal<string | null>(null);
  private showRow(id: string): void {
    this.lastAdded.set(id);
    setTimeout(() => document.querySelector(`app-outscan-assign-dialog tr[data-row="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
  }
  /** shipment id → the co-loader's number for it ("With Forwarder No."). */
  private readonly fwd = signal<Record<string, string>>({});

  /** Shipments pending outscan here that the loaded list missed, found by looking the scanned number up. */
  private readonly found = signal<Shipment[]>([]);
  /** The Scanned list shows the newest scan on top. */
  protected readonly pickedNewestFirst = computed(() => [...this.picked()].reverse());
  protected dropIssue(awb: string): void { this.notAdded.update((l) => l.filter((n) => n.awb !== awb)); }
  protected readonly picked = computed(() => {
    const byId = new Map([...this.found(), ...this.pending()].map((s) => [s.id, s]));
    return this.pickedIds().map((id) => byId.get(id)).filter((s): s is Shipment => !!s);
  });
  protected readonly showFwd = computed(() => this.withFwd());
  protected readonly totalQty = computed(() => this.picked().reduce((a, s) => a + (s.numberOfPackages ?? 1), 0));
  protected readonly totalWt = computed(() => this.picked().reduce((a, s) => a + Number(s.actualWeight ?? s.chargeableWeight ?? 0), 0));
  protected readonly fwdDone = computed(() => this.picked().filter((s) => this.fwdOf(s.id)).length);
  protected readonly canAssign = computed(() => !!this.picked().length && (!this.showFwd() || this.fwdDone() === this.picked().length));

  protected readonly camera = signal(false);
  /** null: the camera reads AWBs; a shipment id: it reads that row's forwarder number. */
  protected readonly camFor = signal<string | null>(null);
  protected readonly cameraMsg = signal('');
  private stream: MediaStream | null = null;
  private stopScan = false;

  ngOnInit(): void {
    this.pickedIds.set(this.preselected().filter((id) => this.pending().some((s) => s.id === id)));
    if (this.branchId0()) this.branchId.set(this.branchId0()!);
    this.destroyRef.onDestroy(() => this.closeCamera());
    this.notAdded.set([...this.notAddedBefore()]);
    setTimeout(() => document.getElementById('as-awb')?.focus());
  }

  protected setCreate(c: AssignCreate): void { this.create.set(c); this.vehicleId.set(''); this.error.set(null); }
  protected digits(e: Event): string { const el = e.target as HTMLInputElement; el.value = el.value.replace(/\D/g, '').slice(0, 4); return el.value; }
  protected remove(id: string): void { this.pickedIds.update((l) => l.filter((x) => x !== id)); }
  protected fwdOf(id: string): string { return (this.fwd()[id] ?? '').trim(); }
  protected setFwd(id: string, v: string): void { this.fwd.update((m) => ({ ...m, [id]: v.slice(0, 60) })); }
  protected nextFwd(i: number): void {
    const next = document.getElementById('as-fwd-' + (i + 1)) as HTMLInputElement | null;
    (next ?? document.getElementById('as-awb'))?.focus();
  }

  /** One typed / scanned AWB (shipment or tracking number): added if it is pending outscan here. */
  addAwb(raw: string): boolean {
    const v = raw.trim().toUpperCase();
    if (!v) return false;
    const hit = [...this.pending(), ...this.found()]
      .find((s) => s.shipmentNumber?.toUpperCase() === v || s.trackingNumber?.toUpperCase() === v);
    if (!hit) {
      // Not in the loaded list: look it up. One that is pending outscan here after all is added; the rest say why.
      this.awbError.set(`Checking ${v}…`);
      this.notAdded.update((l) => noteNotAdded(l, v, 'Checking…'));
      lookupAwb(this.shipmentsApi, v).subscribe((s) => {
        if (s && isPendingOutscanHere(s, this.myBranchId())) {
          this.found.update((l) => l.some((x) => x.id === s.id) ? l : [...l, s]);
          this.notAdded.update((l) => l.filter((n) => n.awb !== v));
          this.addAwb(v);
          return;
        }
        const why = whyNotPendingOutscan(s, this.myBranchId(), this.branches());
        this.notAdded.update((l) => l.map((n) => n.awb === v ? { ...n, reason: why } : n));
        // Say so only while it is still the latest scan: a correct scan right after keeps its own (clear) message.
        if (this.notAdded()[0]?.awb === v) this.awbError.set(`Shipment ${v}: ${why}`);
      });
      return false;
    }
    if (this.pickedIds().includes(hit.id)) {
      this.awbError.set(`Shipment ${v} is already added.`);
      this.notAdded.update((l) => noteNotAdded(l, v, 'Already added to this manifest (scanned twice).'));
      return false;
    }
    this.pickedIds.update((l) => [...l, hit.id]);
    this.notAdded.update((l) => l.filter((n) => n.awb !== v));
    this.awbError.set(null);
    this.showRow(hit.id);
    return true;
  }
  protected addTyped(): void {
    this.awbText().split(/[\s,;]+/).filter(Boolean).forEach((p) => this.addAwb(p));
    this.awbText.set('');
  }
  protected onPaste(e: ClipboardEvent): void {
    const text = e.clipboardData?.getData('text') ?? '';
    if (/[\s,;]/.test(text.trim())) { e.preventDefault(); text.split(/[\s,;]+/).filter(Boolean).forEach((p) => this.addAwb(p)); }
  }

  protected cancel(): void { this.closeCamera(); this.closed.emit(); }

  // ---- camera scan (the browser's barcode reader): AWBs, or one row's forwarder number (barcode or QR)
  protected openCamera(forRow: string | null): void {
    this.camFor.set(forRow);
    this.camera.set(true);
    this.stopScan = false;
    const Detector = (window as unknown as { BarcodeDetector?: new (o: unknown) => { detect(v: unknown): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      this.cameraMsg.set('This browser cannot read barcodes with the camera. Use Chrome or Edge, a barcode gun, or type it.');
      return;
    }
    this.cameraMsg.set('Starting the camera…');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then((s) => {
      this.stream = s;
      const video = document.getElementById('as-video') as HTMLVideoElement | null;
      if (!video) return;
      video.srcObject = s;
      return video.play().then(() => {
        const det = new Detector({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13', 'codabar', 'itf', 'data_matrix'] });
        this.cameraMsg.set(forRow ? 'Point the camera at the forwarder barcode or QR.' : 'Point the camera at the shipment barcode. Each one read is added.');
        let last = '';
        const loop = () => {
          if (this.stopScan) return;
          det.detect(video).then((codes) => {
            const v = codes[0]?.rawValue?.trim();
            if (v && v !== last) {
              last = v;
              if (forRow) { this.setFwd(forRow, v); this.closeCamera(); return; }
              this.cameraMsg.set(this.addAwb(v) ? `✓ Added ${v}` : (this.awbError() ?? ''));
            }
            setTimeout(loop, 300);
          }).catch(() => setTimeout(loop, 500));
        };
        loop();
      });
    }).catch((e: DOMException) => this.cameraMsg.set(e?.name === 'NotAllowedError'
      ? 'Camera permission was refused. Allow the camera for this site, or type it.' : 'Could not start the camera.'));
  }
  protected closeCamera(): void {
    this.stopScan = true;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.camera.set(false);
  }

  // ---- assign
  /** Whether the save in progress also prints (drives which button spins). */
  protected readonly printing = signal(false);

  protected assign(print = true): void {
    this.printing.set(print);
    this.addTyped();
    const rows = this.picked();
    if (!rows.length) { this.error.set('Add at least one shipment.'); return; }
    this.error.set(null);
    const ids = rows.map((s) => s.id);
    if (this.create() === 'manifest') {
      const dest = this.branchId();
      if (!dest) { this.error.set('Select the branch.'); return; }
      if (!!this.vehicleId() !== !!this.driverId()) { this.error.set('Give both the vehicle and the driver, or neither.'); return; }
      let forwarderNumbers: Record<string, string> | null = null;
      if (this.withFwd()) {
        const missing = rows.filter((s) => !this.fwdOf(s.id));
        if (missing.length) { this.error.set(`Enter the forwarder number for ${missing.map((s) => s.shipmentNumber).join(', ')}.`); return; }
        forwarderNumbers = Object.fromEntries(rows.map((s) => [s.id, this.fwdOf(s.id)]));
      }
      const bags = this.bags() ? Number(this.bags()) : null;
      const printWindow = print ? openPrintWindow() : null;   // at the click, so the browser lets it open; filled once the manifest is saved
      this.busy.set(true);
      let sheet: Manifest | null = null;
      this.manifests.create({ bookingBranchId: this.myBranchId(), deliveryBranchId: dest, deliveryMode: 'BRANCH_DELIVERY', destinationCity: null,
        shipmentIds: ids, remarks: null, hubTransfer: this.hubIds().includes(dest) }).pipe(
        // A draft (Created): trip details and forwarder numbers are saved on it; it leaves only on Dispatch (Manifest tab).
        switchMap((m) => { sheet = m; return this.manifests.updateDraft(m.id, { coLoaderId: this.coLoaderId() || null,
          vendorBranchId: this.vendorId() || null, vehicleId: this.vehicleId() || null, driverUserId: this.driverId() || null, bagsCount: bags }); }),
        switchMap((m) => forwarderNumbers ? this.manifests.setForwarderNumbers(m.id, forwarderNumbers).pipe(map(() => m)) : of(m))
      ).subscribe({
        next: (m) => { this.busy.set(false);
          this.done.emit({ text: `Manifest ${m.manifestNumber} saved with ${rows.length} shipment(s) to ${this.label(this.branches(), dest)}. Dispatch it from the Manifest tab.`,
            manifest: m, printWindow, print }); },
        error: (e: HttpErrorResponse) => {
          this.busy.set(false);
          printWindow?.close();
          const made = sheet as Manifest | null;
          this.error.set(made ? `Manifest ${made.manifestNumber} was created but its details were not saved: ${e.error?.message ?? 'refused'} — open it from the Manifest tab.`
            : e.error?.message ?? 'Could not save the manifest.');
        }
      });
      return;
    }
    const who = this.deliveryBy();
    if (!who) { this.error.set('Select the delivery boy, co-loader or vendor.'); return; }
    let drsForwarderNumbers: Record<string, string> | null = null;
    if (this.withFwd()) {
      const missing = rows.filter((s) => !this.fwdOf(s.id));
      if (missing.length) { this.error.set(`Enter the forwarder number for ${missing.map((s) => s.shipmentNumber).join(', ')}.`); return; }
      drsForwarderNumbers = Object.fromEntries(rows.map((s) => [s.id, this.fwdOf(s.id)]));
    }
    const printWindow = print ? openPrintWindow() : null;   // at the click; filled once the DRS exists
    this.busy.set(true);
    this.movement.outForDelivery({ shipmentIds: ids, deliveryUserId: who.startsWith('u:') ? who.slice(2) : null,
      coLoaderId: who.startsWith('c:') ? who.slice(2) : null, vendorBranchId: who.startsWith('v:') ? who.slice(2) : null, vehicleId: this.vehicleId() || null,
      forwarderNumbers: drsForwarderNumbers }).subscribe({
      next: (r) => {
        this.busy.set(false);
        const bad = r.results.filter((x) => !x.success);
        if (bad.length) this.error.set(`${bad.length} not assigned — ${bad.map((x) => `${x.reference}: ${x.message ?? 'failed'}`).join('; ')}`);
        if (r.successCount) {
          const deliveryUserId = who.startsWith('u:') ? who.slice(2) : null;
          const coLoaderId = who.startsWith('c:') ? who.slice(2) : null;
          this.done.emit({ text: `${r.successCount} shipment(s) out for delivery${r.drsNumber ? ' — DRS ' + r.drsNumber : ''}.`,
            drs: r.drsNumber ? newDrs(r.drsNumber, deliveryUserId, coLoaderId, this.myBranchId(), r.successCount,
              who.startsWith('v:') ? who.slice(2) : null) : undefined,
            printWindow, print });
        } else {
          printWindow?.close();
        }
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); printWindow?.close(); this.error.set(e.error?.message ?? 'Could not create the DRS.'); }
    });
  }

  private label(opts: Opt[], id: string): string { return opts.find((o) => o.value === id)?.label ?? 'the branch'; }
}
