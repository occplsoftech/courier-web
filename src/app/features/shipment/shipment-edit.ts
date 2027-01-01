import { isLaptopLabel } from '@shared/utils/package-kind';
import { ChangeDetectionStrategy, Component, Injector, OnInit, Type, computed, inject, signal } from '@angular/core';
import { DecimalPipe, NgComponentOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, catchError, forkJoin, from, map, of, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { BookingScreen, ShipmentEditForm, ShipmentResponse, UpdateShipmentRequest } from '@core/models/shipment.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { ManifestService } from '@features/manifest/manifest.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult } from './components/razorpay-qr-dialog';
import { EditLockNote, EditSave, SHIPMENT_EDIT, ShipmentEditContext, moneyMayChange, splitRemarks, toUpdateRequest } from './shipment-edit-context';
import { QueuePosition, ShipmentEditQueue } from './shipment-edit-queue';
import { ShipmentService } from './shipment.service';

const SCREEN_NAMES: Record<BookingScreen, string> = {
  SHIPMENT_BOOKING: 'Shipment Booking', BUSINESS_BOOKING: 'Business Customer Booking', MSRTC: 'MSRTC Shipment Booking',
  QUICK: 'Quick Booking', CASH: 'Domestic (CASH) Shipment', CREDIT: 'Credit Shipment'
};

function loadScreen(screen: BookingScreen): Promise<Type<unknown>> {
  switch (screen) {
    case 'QUICK': return import('./quick-booking').then((m) => m.QuickBooking);
    case 'CASH': case 'CREDIT': return import('./domestic-cash-booking').then((m) => m.DomesticCashBooking);
    default: return import('./shipment-create').then((m) => m.ShipmentCreate);
  }
}

/**
 * The screen a shipment is edited on: Credit Shipment (owner, 2026-12-29). One not billed to a business customer (paid, to pay,
 * COD) gets the same page with its payment section, since Credit Shipment needs a client and would bill it to them.
 */
export function editScreen(f: ShipmentEditForm, paymentLabel: string | null | undefined): 'CASH' | 'CREDIT' {
  if (f.screen === 'QUICK' || f.screen === 'CREDIT') return 'CREDIT';
  return f.businessCustomerId && /\(TBB\)$|credit|to be billed/i.test(paymentLabel ?? '') ? 'CREDIT' : 'CASH';
}

/** Shipment Booking alone shows the e-way bill, crossing route, appointment and bus details. */
const FULL_SCREENS: readonly BookingScreen[] = ['SHIPMENT_BOOKING', 'BUSINESS_BOOKING', 'MSRTC'];

/**
 * Edit Shipment — opens the shipment on Credit Shipment, whichever screen booked it (see {@link editScreen}; one booked on
 * Shipment Booking can be moved there for its extra details), filled with what is saved, and saves what that screen would book as a change to this shipment.
 * This page loads it, shows what no booking screen has (booking branch, and the date and remarks where the screen lacks
 * them), the fields that stay locked and the warnings, and does the saving: `version`, the edit queue and the manifest return.
 */
@Component({
  selector: 'app-shipment-edit',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, NgComponentOutlet, MatIconModule, UiButton, UiCard, UiLoader, EditLockNote],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">Editing shipment @if (shipment(); as s) { <span data-edit-number>{{ s.shipmentNumber }}</span> }</h1>
          @if (form(); as f) {
            <p class="text-caption" data-edit-screen>{{ screenName(f) }} · status {{ shipment()!.status }}{{ showAmount() ? ' · saved amount ₹' + (f.netAmount | number: '1.2-2') : '' }}.
              {{ f.priceKept ? 'Its price is kept.' : 'Saving works out the charges again.' }}</p>
          }
        </div>
        <div class="queue__acts">
          @if (fullScreen(); as name) {
            <app-button variant="stroked" icon="open_in_full" data-edit-full (pressed)="openFull()"
                        title="For the e-way bill, crossing route, appointment or bus details. Changes not saved here are lost.">Open in {{ name }}</app-button>
          }
          <app-button variant="stroked" icon="close" (pressed)="cancel()">Cancel</app-button>
        </div>
      </header>
      @if (queue(); as q) {
        <div class="queue" role="status">
          <span>Editing selected shipments: <b>{{ q.index }} of {{ q.total }}</b> · <span class="mono">{{ q.current.number }}</span>
            @if (q.next) { <span class="queue__next">Next: {{ q.next.number }}</span> }</span>
          <span class="queue__acts">
            <app-button variant="stroked" icon="skip_next" (pressed)="skip()">{{ q.next ? 'Skip' : 'Skip & finish' }}</app-button>
            <app-button variant="stroked" icon="close" (pressed)="stopQueue()">Stop</app-button>
          </span>
        </div>
      }

      @if (loading()) {
        <app-loader [minHeight]="280" caption="Loading…" />
      } @else if (loadError(); as e) {
        <app-card><p class="empty" role="alert">{{ e }}</p></app-card>
      } @else {
        @if (form(); as f) {
          @if (f.warnings.length) {
            <div class="warn" role="note" data-edit-warnings>
              <mat-icon>warning</mat-icon>
              <ul>@for (w of f.warnings; track w) { <li>{{ w }}</li> }</ul>
            </div>
          }
          @if (f.locks.amount; as reason) { <p class="warn warn--lock" data-lock="amount"><mat-icon>lock</mat-icon>{{ reason }}</p> }

          <section class="top" aria-label="Booking">
            <label class="fld"><span class="fld__l">Booking Branch</span>
              <select class="fld__i" data-edit-branch [disabled]="!!f.locks.bookingBranchId" [value]="branchId()" (change)="branchId.set(val($event))">
                @for (b of branchOptions(); track b.value) { <option [value]="b.value" [selected]="b.value === branchId()">{{ b.label }}</option> }
              </select>
              <app-edit-lock field="bookingBranchId" [locks]="f.locks" />
            </label>
            @if (!ownDate(f)) {
              <label class="fld"><span class="fld__l">Booking Date</span>
                <input class="fld__i" type="date" data-edit-date [value]="bookingDate()" (input)="bookingDate.set(val($event))" /></label>
              <label class="fld fld--wide"><span class="fld__l">Remarks</span>
                <input class="fld__i" data-edit-remarks maxlength="500" [value]="remarks()" (input)="remarks.set(val($event))" /></label>
            }
            @if (f.priceKept && !amountsHidden()) {
              @if (savedFreight() !== null) {
                <label class="fld"><span class="fld__l">Freight (₹)</span>
                  <input class="fld__i" inputmode="decimal" data-kept-freight [disabled]="!!f.locks.finalAmount" [value]="keptFreight()" (input)="keptFreight.set(val($event))" />
                  @if (freightChanged()) { <span class="fld__h">GST and the final amount are worked out from it when you save.</span> }</label>
              }
              <label class="fld"><span class="fld__l">Final Amount (₹)</span>
                <input class="fld__i" inputmode="decimal" data-kept-amount [disabled]="!!f.locks.finalAmount || freightChanged()" [value]="keptAmount()" (input)="keptAmount.set(val($event))" />
                <app-edit-lock field="finalAmount" [locks]="f.locks" /></label>
              @if (keptChanged() || freightChanged()) {
                <label class="fld fld--wide"><span class="fld__l">Reason for changing the amount</span>
                  <input class="fld__i" maxlength="255" data-kept-reason [value]="keptReason()" (input)="keptReason.set(val($event))" /></label>
              }
            }
          </section>
        }
        <ng-container *ngComponentOutlet="screen(); injector: screenInjector()" />
      }
    </div>
  `,
  styles: [`
    .queue { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:10px 14px;
      margin-bottom:12px; background:var(--surface); border:1px solid var(--surface-border); border-left:4px solid var(--brand-600);
      border-radius:var(--r-card); font:400 17px var(--font-sans); color:var(--content-fg); }
    .mono { font-family:var(--font-mono, ui-monospace); }
    .queue__next { margin-left:10px; color:var(--content-muted); }
    .queue__acts { display:flex; gap:8px; }
    .warn { display:flex; align-items:flex-start; gap:10px; margin:0 0 12px; padding:12px 14px; border-radius:var(--r-field);
      border:1px solid var(--warning, #b45309); background:var(--surface); font:500 16px var(--font-sans); color:var(--content-fg); }
    .warn mat-icon { flex:none; color:var(--warning, #b45309); }
    .warn ul { margin:0; padding-left:18px; }
    .warn--lock { border-color:var(--surface-border); }
    .warn--lock mat-icon { color:var(--content-muted); }
    .top { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:14px 20px; padding:16px; margin-bottom:16px;
      background:var(--surface); border:1px solid var(--surface-border); border-radius:var(--r-card); }
    .fld { display:flex; flex-direction:column; gap:6px; min-width:0; }
    .fld__l { font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld__i { width:100%; box-sizing:border-box; height:42px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 17px var(--font-sans); color:var(--content-fg); }
    .fld__h { font:400 15px var(--font-sans); color:var(--content-muted); }
    .fld__i:disabled { background:var(--surface-muted); color:var(--content-muted); }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:24px; }
  `]
})
export class ShipmentEdit implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly service = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly dialogs = inject(DialogService);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly manifests = inject(ManifestService);
  private readonly editQueue = inject(ShipmentEditQueue);
  private readonly injector = inject(Injector);

  /** Set while walking shipments picked on the list ("Edit one by one"). */
  protected readonly queue = signal<QueuePosition | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly shipment = signal<ShipmentResponse | null>(null);
  readonly form = signal<ShipmentEditForm | null>(null);
  protected readonly screen = signal<Type<unknown> | null>(null);
  protected readonly screenInjector = signal<Injector | undefined>(undefined);

  protected readonly branchOptions = signal<SelectOption[]>([]);
  protected readonly branchId = signal('');
  protected readonly bookingDate = signal('');
  protected readonly remarks = signal('');
  /** A shipment that keeps its price: the final amount as typed, and why it differs. */
  protected readonly keptAmount = signal('');
  protected readonly keptReason = signal('');
  /** Its freight, which can be typed instead of the final amount; null when there is no charge to read it from. */
  protected readonly savedFreight = signal<number | null>(null);
  protected readonly keptFreight = signal('');
  protected readonly freightChanged = computed(() => this.savedFreight() !== null
    && (!this.keptFreight().trim() || !(Math.abs(Number(this.keptFreight()) - this.savedFreight()!) < 0.005)));
  protected readonly keptChanged = computed(() => Math.abs(Number(this.keptAmount()) - (this.form()?.netAmount ?? 0)) >= 0.005
    || !this.keptAmount().trim());
  /** Branch staff book Credit and Quick shipments without seeing the client's rates; nor any credit (To Be Billed)
   *  shipment's amount, whichever screen booked it (the server withholds its charges: amountsHidden). */
  protected readonly amountsHidden = signal(false);
  protected readonly showAmount = computed(() => {
    const f = this.form();
    return f?.netAmount != null && !this.amountsHidden()
      && (this.auth.hasAnyRole(['COMPANY_ADMIN']) || !['CREDIT', 'QUICK'].includes(f.screen));
  });

  /** The screen it was booked on, and whether it was asked for ("Open in Shipment Booking"). */
  private readonly bookedOn = signal<BookingScreen | null>(null);
  private readonly full = signal(false);
  protected readonly fullScreen = computed(() => {
    const on = this.bookedOn();
    return on && !this.full() && this.form() && FULL_SCREENS.includes(on) ? SCREEN_NAMES[on] : null;
  });
  protected openFull(): void { this.full.set(true); this.load(); }

  private id = '';
  private loadSub?: Subscription;

  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected screenName(f: ShipmentEditForm): string { return SCREEN_NAMES[f.screen]; }
  /** Shipment Booking has its own Booking Date and Remarks. */
  protected ownDate(f: ShipmentEditForm): boolean { return ['SHIPMENT_BOOKING', 'BUSINESS_BOOKING', 'MSRTC'].includes(f.screen); }

  ngOnInit(): void {
    this.masters.options('branches').subscribe((o) => this.branchOptions.set(o));
    // Edit one by one reuses this page for the next shipment: reload whenever the id in the address changes.
    this.route.paramMap.subscribe((p) => {
      const id = p.get('id') ?? '';
      if (id === this.id && this.shipment()) return;
      this.id = id;
      this.full.set(false);
      this.queue.set(this.editQueue.position(id));
      this.load();
    });
  }

  private load(): void {
    this.loadSub?.unsubscribe();
    this.loading.set(true);
    this.loadError.set(null);
    this.shipment.set(null);
    this.form.set(null);
    this.screen.set(null);
    this.loadSub = forkJoin({
      s: this.service.get(this.id), f: this.service.editForm(this.id),
      charge: this.service.charges(this.id).pipe(catchError(() => of(null))),
      packageTypes: this.masters.options('package-types').pipe(catchError(() => of([] as SelectOption[]))),
      paymentModes: this.masters.options('payment-modes').pipe(catchError(() => of([] as SelectOption[])))
    }).pipe(map((r) => {
      this.bookedOn.set(r.f.screen);
      if (this.full()) return r;
      return { ...r, f: { ...r.f, screen: editScreen(r.f, r.paymentModes.find((o) => o.value === r.s.paymentModeId)?.label) } };
    }), switchMap((r) => from(loadScreen(r.f.screen)).pipe(map((screen) => ({ ...r, screen }))))).subscribe({
      next: ({ s, f, charge, packageTypes, screen }) => {
        this.loading.set(false);
        if (s.status === 'CANCELLED' || (s.status !== 'BOOKED' && !this.auth.hasAnyRole(['COMPANY_ADMIN']))) {
          this.loadError.set(s.status === 'CANCELLED' ? `Shipment ${s.shipmentNumber} is cancelled and cannot be edited.`
            : `Shipment ${s.shipmentNumber} is ${s.status}. After BOOKED only the company admin can edit it.`);
          return;
        }
        this.breadcrumb.set([{ label: 'Shipments', route: '/shipments' }, { label: s.shipmentNumber, route: `/shipments/${this.id}` }, { label: 'Edit' }]);
        this.branchId.set(s.bookingBranchId);
        this.bookingDate.set(s.bookingDate);
        this.remarks.set(f.screen === 'CASH' || f.screen === 'CREDIT' ? splitRemarks(s.remarks).rest : s.remarks ?? '');
        this.amountsHidden.set(!!charge?.amountsHidden);
        this.keptAmount.set(f.netAmount == null ? '' : String(f.netAmount));
        this.keptReason.set('');
        this.savedFreight.set(charge?.freight ?? null);
        this.keptFreight.set(charge?.freight == null ? '' : String(charge.freight));
        const label = packageTypes.find((o) => o.value === s.packageTypeId)?.label ?? '';
        const context: ShipmentEditContext = {
          laptop: isLaptopLabel(label),
          shipment: s, form: f, charge, document: label ? /^\s*doc/i.test(label) && !/non/i.test(label) : s.shipmentType === 'DOCUMENT',
          branchId: this.branchId, bookingDate: this.bookingDate, remarks: this.remarks, saving: this.saving,
          saveLabel: computed(() => this.queue()?.next ? 'Save & next' : 'Save Changes'), save: (edit) => this.save(edit)
        };
        this.shipment.set(s);
        this.form.set(f);
        this.screenInjector.set(Injector.create({ providers: [{ provide: SHIPMENT_EDIT, useValue: context }], parent: this.injector }));
        this.screen.set(screen);
      },
      error: (e: HttpErrorResponse) => {
        this.loading.set(false);
        this.loadError.set(e?.status === 404 ? 'Shipment not found, or outside your scope.' : e?.error?.message ?? 'Could not open this shipment for editing.');
      }
    });
  }

  /** Saves what the booking screen holds as a change to this shipment, after the warnings are confirmed where money may change. */
  private save(edit: EditSave): void {
    const s = this.shipment();
    const f = this.form();
    if (!s || !f || this.saving()) return;
    if (!edit.body.bookingDate && !this.bookingDate()) { this.notify.error('Enter the booking date.'); return; }
    let kept: { amount: number; freight?: number; reason: string } | null = null;
    if (f.priceKept && this.freightChanged()) {
      if (!/^\d+(\.\d{1,2})?$/.test(this.keptFreight().trim())) { this.notify.error('Enter the freight as an amount, e.g. 850 or 850.50.'); return; }
      if (!this.keptReason().trim()) { this.notify.error('Enter the reason for changing the freight.'); return; }
      kept = { amount: 0, freight: Number(this.keptFreight()), reason: this.keptReason().trim() };
    } else if (f.priceKept && this.keptChanged()) {
      const amount = Number(this.keptAmount());
      if (!/^\d+(\.\d{1,2})?$/.test(this.keptAmount().trim()) || !(amount > 0)) { this.notify.error('Enter a final amount above 0, e.g. 850 or 850.50.'); return; }
      if (!this.keptReason().trim()) { this.notify.error('Enter the reason for changing the amount.'); return; }
      kept = { amount, reason: this.keptReason().trim() };
    }
    const context = { shipment: s, form: f, branchId: this.branchId, bookingDate: this.bookingDate };
    const body = toUpdateRequest(context, edit.body, kept, edit.chargeableWeight);
    if (!f.warnings.length || !moneyMayChange(context, edit, body)) { this.send(body, edit); return; }
    this.dialogs.confirm({ title: 'Save these changes?', message: f.warnings.join(' '), confirmLabel: 'Save', danger: true })
      .subscribe((ok) => { if (ok) this.send(body, edit); });
  }

  private send(body: UpdateShipmentRequest, edit: EditSave): void {
    const f = this.form()!;
    this.saving.set(true);
    this.service.update(this.id, body).subscribe({
      next: (saved) => {
        edit.afterSave?.(saved);
        // Changed to Razorpay here: take the payment now, as booking does.
        if (body.form?.paymentMethod === 'RAZORPAY' && f.paymentMethod !== 'RAZORPAY') {
          this.dialog.open<RazorpayQrDialog, RazorpayQrDialogData, RazorpayQrResult>(RazorpayQrDialog,
            { data: { shipmentId: saved.id, shipmentNumber: saved.shipmentNumber }, disableClose: true, autoFocus: false })
            .afterClosed().subscribe(() => this.saved(saved));
          return;
        }
        this.saved(saved);
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        if (err.status === 409 && err.error?.errorCode !== 'CONCURRENT_MODIFICATION') {
          // A duplicate (e.g. a mobile number already on another record): say so, keep what was typed.
          this.notify.error(err.error?.message ?? 'This conflicts with an existing record.');
        } else if (err.status === 409) { this.notify.error('This shipment changed since you opened it. Reloading the latest version.'); this.load(); }
        else if (err.status >= 400 && err.status < 500) this.notify.error(err.error?.message ?? 'Please correct the highlighted fields.');
        else this.notify.error('Could not update the shipment.');
      }
    });
  }

  private saved(saved: ShipmentResponse): void {
    // Opened from a draft manifest's Qty / Wt: the AWB goes back onto that manifest, then back to Scan → Manifest.
    const manifestId = this.route.snapshot.queryParamMap.get('manifest');
    if (manifestId) {
      this.manifests.addShipments(manifestId, [this.id]).subscribe({
        next: () => { this.saving.set(false); this.notify.success('Shipment updated and put back on the manifest.');
          this.router.navigate(['/movement/scan'], { queryParams: { tab: 'man' } }); },
        error: (e: HttpErrorResponse) => { this.saving.set(false);
          this.notify.error(`Shipment updated, but it could not go back on the manifest: ${e.error?.message ?? 'refused'}. Add it from Scan → Manifest → Edit.`);
          this.router.navigate(['/movement/scan'], { queryParams: { tab: 'man' } }); }
      });
      return;
    }
    this.saving.set(false);
    if (this.queue()) { this.advance(true); return; }
    const before = this.shipment();
    const reprint = before && (before.shipmentNumber !== saved.shipmentNumber || before.bookingBranchId !== saved.bookingBranchId);
    this.notify.success(`Shipment ${saved.shipmentNumber} updated.${reprint ? ' Print its label again.' : ''}`);
    if (this.goBack()) return;
    this.router.navigate(['/shipments', this.id]);
  }

  /** Opened from another page (a proforma invoice's shipment link): back there after saving or cancelling. */
  private goBack(): boolean {
    const back = this.route.snapshot.queryParamMap.get('returnUrl');
    // Only an in-app path: never an absolute or protocol-relative URL.
    if (!back || !back.startsWith('/') || back.startsWith('//')) return false;
    this.router.navigateByUrl(back);
    return true;
  }

  /** Next shipment of the queue, or back to the list when this was the last one. */
  private advance(savedThis: boolean): void {
    const q = this.queue();
    if (q?.next) {
      if (savedThis) this.notify.success(`${q.current.number} updated. Now ${q.next.number} (${q.index + 1} of ${q.total}).`);
      this.router.navigate(['/shipments', q.next.id, 'edit']);
      return;
    }
    this.editQueue.clear();
    this.queue.set(null);
    this.notify.success(savedThis ? `${q?.current.number ?? 'Shipment'} updated. All ${q?.total ?? ''} selected shipments done.`
      : 'Finished the selected shipments.');
    this.router.navigate(['/shipments']);
  }

  skip(): void { this.advance(false); }

  stopQueue(): void { this.editQueue.clear(); this.queue.set(null); this.router.navigate(['/shipments']); }

  cancel(): void {
    const manifestId = this.route.snapshot.queryParamMap.get('manifest');
    if (manifestId) {
      // Cancelled from a draft manifest's Qty / Wt: unchanged, but it still goes back onto the manifest.
      this.manifests.addShipments(manifestId, [this.id]).subscribe({
        next: () => this.router.navigate(['/movement/scan'], { queryParams: { tab: 'man' } }),
        error: () => this.router.navigate(['/movement/scan'], { queryParams: { tab: 'man' } })
      });
      return;
    }
    if (this.queue()) { this.stopQueue(); return; }
    if (this.goBack()) return;
    this.router.navigate(['/shipments', this.id]);
  }
}
