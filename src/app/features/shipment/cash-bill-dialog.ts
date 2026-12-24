import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ApiService } from '@core/services/api.service';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { AppRole } from '@core/models/role.model';
import { CashBill, CashBillPreview, CashBillState } from '@core/models/cash-bill.model';
import { CompanyProfileService } from '@features/company/company-profile.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { printCashBill } from './cash-bill-print.util';

/** One shipment, or (`shipmentIds`) several for one bill. `created` is called once a bill is made. */
export interface CashBillDialogData { shipmentId: string; shipmentNumber: string; shipmentIds?: string[]; created?: () => void; }

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * GST bill of a cash booking, or one bill for several (any of them can be taken off the list first). No bill yet: the customer's name, address and (optional) GSTIN, whether GST is needed and
 * its rate (CGST + SGST or IGST follows the destination's state), then "Create & Print". The server works out every amount.
 * Already issued: its details, Print, and for the company admin Cancel Bill (so a corrected one can be created).
 */
@Component({
  selector: 'app-cash-bill-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, UiButton, DatePipe, DecimalPipe],
  template: `
    <h2 mat-dialog-title>Cash Bill — {{ title() }}</h2>
    <mat-dialog-content class="cb">
      @if (failed()) {
        <p class="cb__warn" role="alert">{{ failed() }}</p>
      } @else if (!state()) {
        <p>Loading…</p>
      } @else if (bill(); as b) {
        @if (b.changed) { <p class="cb__warn" role="alert" data-changed>{{ b.changed }} The bill below keeps its old figures{{ admin ? '; cancel it to correct it.' : '. Ask the company admin to cancel it.' }}</p> }
        <dl>
          <dt>Bill No.</dt><dd><b>{{ b.billNumber }}</b></dd>
          <dt>Date</dt><dd>{{ b.billDate | date: 'dd-MM-yyyy' }}</dd>
          @if (b.shipments.length > 1) { <dt>Shipments</dt><dd data-billed>{{ numbers(b) }}</dd> }
          <dt>Customer</dt><dd>{{ b.customerName }}@if (b.customerGstin) { · {{ b.customerGstin }} }</dd>
          <dt>Taxable</dt><dd>₹{{ b.taxableAmount | number: '1.2-2' }}</dd>
          <dt>GST</dt><dd>₹{{ b.cgstAmount + b.sgstAmount + b.igstAmount | number: '1.2-2' }}</dd>
          <dt>Total</dt><dd><b>₹{{ b.totalAmount | number: '1.2-2' }}</b></dd>
        </dl>
      } @else {
        @if (preview(); as p) {
          <ul class="cb__list" data-chosen>
            @for (s of p.shipments; track s.shipmentId) {
              <li [class.cb__list--bad]="s.problem">
                <b>{{ s.shipmentNumber }}</b>
                <span class="cb__who">{{ s.customerName }}@if (s.destinationState) { · to {{ s.destinationState }} }
                  @if (s.problem) { <span class="cb__warn">{{ s.problem }}</span> }</span>
                <span>₹{{ s.amount ?? 0 | number: '1.2-2' }}</span>
                <button type="button" class="cb__x" [disabled]="busy() || p.shipments.length < 2" [attr.aria-label]="'Take ' + s.shipmentNumber + ' off the bill'"
                        title="Take off the bill" (click)="remove(s.shipmentId)">×</button>
              </li>
            }
          </ul>
          @if (p.differentCustomers) { <p class="cb__warn" data-different>These bookings have different senders. The bill can have one customer name only.</p> }
        }
        @if (state()!.notAllowed) {
        <p class="cb__warn" role="alert" data-not-allowed>{{ state()!.notAllowed }}</p>
        } @else {
        <label>Customer name <input name="name" maxlength="150" [value]="name()" (input)="name.set(val($event))" /></label>
        <label>Address <textarea name="address" rows="2" maxlength="500" [value]="address()" (input)="address.set(val($event))"></textarea></label>
        <label>Customer GSTIN (optional)
          <input name="gstin" maxlength="15" placeholder="27ABCDE1234F1Z5" [value]="gstin()" (input)="gstin.set(val($event).trim().toUpperCase())" /></label>
        @if (gstinWrong()) { <p class="cb__warn">A GSTIN has 15 characters, like 27ABCDE1234F1Z5.</p> }
        @if (state(); as s) {
          <div class="cb__gst">
            <label class="cb__check"><input type="checkbox" data-gst [checked]="gst()" [disabled]="s.gstCharged || busy()"
                   (change)="setGst($any($event.target).checked)" /> GST required</label>
            @if (gst()) {
              <label class="cb__rate">GST %
                <input name="gstPercent" type="number" min="0.01" max="40" step="0.01" data-gst-percent [value]="s.gstPercent"
                       [disabled]="s.gstCharged || busy()" (change)="setPercent($event)" /></label>
            }
          </div>
          @if (s.gstCharged) { <p class="cb__hint">GST was charged at booking, so the bill must show it.</p> }
          @if (gst()) {
            @if (s.destinationState) { <p class="cb__hint">Destination {{ s.destinationState }}: {{ s.gstType === 'IGST' ? 'another state, so IGST' : 'same state, so CGST + SGST' }}</p> }
          }
          <dl data-amounts>
            <dt>Taxable</dt><dd>₹{{ s.taxableAmount | number: '1.2-2' }}</dd>
            @if (gst()) {
              @if (s.gstType === 'IGST') {
                <dt>IGST {{ s.gstPercent | number: '1.0-2' }}%</dt><dd>₹{{ s.igstAmount | number: '1.2-2' }}</dd>
              } @else {
                <dt>CGST {{ s.gstPercent / 2 | number: '1.0-2' }}%</dt><dd>₹{{ s.cgstAmount | number: '1.2-2' }}</dd>
                <dt>SGST {{ s.gstPercent / 2 | number: '1.0-2' }}%</dt><dd>₹{{ s.sgstAmount | number: '1.2-2' }}</dd>
              }
            }
            @if (s.nonTaxableAmount) { <dt>Without GST</dt><dd>₹{{ s.nonTaxableAmount | number: '1.2-2' }}</dd> }
            @if (s.roundOff) { <dt>Round off</dt><dd>₹{{ s.roundOff | number: '1.2-2' }}</dd> }
            <dt><b>Total</b></dt><dd><b>₹{{ s.totalAmount | number: '1.2-2' }}</b></dd>
          </dl>
          @if (more(); as m) {
            <p class="cb__warn" role="status" data-more>₹{{ m | number: '1.2-2' }} more than the ₹{{ s.bookedTotal | number: '1.2-2' }} charged at booking. The {{ preview() ? 'bookings do' : 'booking does' }} not change.</p>
          }
        }
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <app-button variant="stroked" mat-dialog-close>Close</app-button>
      @if (bill(); as b) {
        @if (admin) { <app-button variant="danger" icon="cancel" [loading]="busy()" (pressed)="cancel()">Cancel Bill</app-button> }
        <app-button icon="print" [disabled]="busy()" (pressed)="print(b)">Print Bill</app-button>
      } @else if (state() && !state()!.notAllowed) {
        <app-button icon="receipt_long" [loading]="busy()" [disabled]="!name().trim() || gstinWrong()" (pressed)="issue()">Create &amp; Print</app-button>
      }
    </mat-dialog-actions>
  `,
  styles: [`
    .cb { display: flex; flex-direction: column; gap: 10px; min-width: min(420px, 80vw); }
    label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
    input, textarea { padding: 8px 10px; border: 1px solid var(--border, #ccc); border-radius: 6px; background: transparent; color: inherit; font: inherit; }
    p { margin: 0; }
    dl { display: grid; grid-template-columns: 110px 1fr; gap: 6px 12px; margin: 0; } dd { margin: 0; }
    label.cb__check { flex-direction: row; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
    .cb__check input { width: 18px; height: 18px; padding: 0; accent-color: var(--brand-600); }
    .cb__gst { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 24px; min-height: 40px; }
    label.cb__rate { flex-direction: row; align-items: center; gap: 8px; font-size: 14px; }
    .cb__rate input { width: 90px; }
    .cb__hint { font-size: 13px; color: var(--content-muted); }
    .cb__list { list-style: none; margin: 0; padding: 0; max-height: 190px; overflow: auto; border: 1px solid var(--border, #ccc); border-radius: 6px; font-size: 14px; }
    .cb__list li { display: grid; grid-template-columns: auto 1fr auto 28px; align-items: center; gap: 10px; padding: 6px 6px 6px 10px; }
    .cb__list li + li { border-top: 1px solid var(--border, #ccc); }
    .cb__list--bad { background: var(--danger-subtle, rgba(179, 18, 58, .08)); }
    .cb__who { min-width: 0; overflow-wrap: anywhere; color: var(--content-muted); } .cb__who .cb__warn { display: block; }
    .cb__x { width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: inherit; font-size: 18px; cursor: pointer; }
    .cb__x:disabled { opacity: .3; cursor: default; }
    .cb__warn { color: var(--danger, #b3123a); }
  `]
})
export class CashBillDialog implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly company = inject(CompanyProfileService);
  private readonly notify = inject(NotificationService);
  private readonly dialogs = inject(DialogService);
  protected readonly data = inject<CashBillDialogData>(MAT_DIALOG_DATA);

  protected readonly admin = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);
  protected readonly state = signal<CashBillState | null>(null);
  /** The chosen shipments, when the bill is for several. */
  protected readonly preview = signal<CashBillPreview | null>(null);
  private readonly chosen = signal<string[] | null>(this.data.shipmentIds ?? null);
  protected readonly title = computed(() => {
    const n = this.bill()?.shipments.length ?? this.chosen()?.length ?? 1;
    return n > 1 ? `${n} shipments` : this.bill()?.shipmentNumber ?? this.preview()?.shipments[0]?.shipmentNumber ?? this.data.shipmentNumber;
  });
  protected readonly failed = signal<string | null>(null);
  protected readonly bill = computed(() => this.state()?.bill ?? null);
  protected readonly name = signal('');
  protected readonly address = signal('');
  protected readonly gstin = signal('');
  protected readonly gstinWrong = computed(() => !!this.gstin() && !GSTIN.test(this.gstin()));
  protected readonly busy = signal(false);
  protected readonly gst = signal(false);
  /** Typed by hand; null = the company's rate. */
  private readonly percent = signal<number | null>(null);
  /** What the bill asks for beyond what was charged at booking. */
  protected readonly more = computed(() => {
    const s = this.state();
    return Math.max(0, Math.round(((s?.totalAmount ?? 0) - (s?.bookedTotal ?? 0)) * 100) / 100);
  });
  private logo: string | null = null;

  ngOnInit(): void { this.load(); }

  protected val(e: Event): string { return (e.target as HTMLInputElement).value; }

  private path(): string { return `/shipments/${this.data.shipmentId}/cash-bill`; }

  protected numbers(b: CashBill): string { return b.shipments.map((s) => s.shipmentNumber).join(', '); }

  /** What a bill would show with this GST choice (left out: as charged at booking). */
  private ask(gst?: boolean, percent?: number | null): Observable<CashBillState> {
    const choice = { ...(gst === undefined ? {} : { gst }), ...(percent ? { gstPercent: percent } : {}) };
    const ids = this.chosen();
    return ids
      ? this.api.post<CashBillPreview>('/cash-bills/preview', { shipmentIds: ids, ...choice }).pipe(
          map((p) => { if (!p.state.notAllowed || !this.preview() || gst === undefined) this.preview.set(p); return p.state; }))
      : this.api.get<CashBillState>(this.path(), choice);
  }

  private load(): void {
    forkJoin({
      state: this.ask(),
      company: this.company.get().pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ state, company }) => {
        this.logo = company?.logo ?? this.auth.companyLogo();
        this.name.set(state.customerName ?? '');
        this.address.set(state.customerAddress ?? '');
        this.gst.set(state.gstCharged);
        this.percent.set(null);
        this.state.set(state);
      },
      error: (e: HttpErrorResponse) => this.failed.set(e.error?.message ?? 'Could not load the bill.')
    });
  }

  protected setGst(on: boolean): void { this.recalculate(on, on ? this.percent() : null); }
  protected setPercent(e: Event): void {
    const input = e.target as HTMLInputElement;
    const rate = Number(input.value);
    if (!(rate > 0 && rate <= 40)) {
      input.value = String(this.state()?.gstPercent ?? '');
      this.notify.error('Enter a GST % above 0, at most 40.');
      return;
    }
    this.recalculate(true, rate);
  }

  /** The amounts for another GST choice; the choice is taken back when it is not possible. */
  private recalculate(on: boolean, percent: number | null): void {
    if (this.busy()) return;
    const before = { on: this.gst(), percent: this.percent() };
    const back = (why: string) => {
      this.gst.set(before.on);
      this.percent.set(before.percent);
      this.state.update((s) => (s ? { ...s } : s));
      this.notify.error(why);
    };
    this.gst.set(on);
    this.percent.set(percent);
    this.busy.set(true);
    this.ask(on, percent).subscribe({
      next: (s) => { this.busy.set(false); if (s.notAllowed) back(s.notAllowed); else this.state.set(s); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); back(e.error?.message ?? 'Could not work out the GST.'); }
    });
  }

  /** Takes a shipment off the list. GST added by hand stays; GST that was only there for that booking goes with it. */
  protected remove(id: string): void {
    const before = this.chosen();
    if (this.busy() || !before || before.length < 2) return;
    const added = this.gst() && !this.state()?.gstCharged;
    this.chosen.set(before.filter((x) => x !== id));
    this.busy.set(true);
    this.ask(added || undefined, added ? this.percent() : null).subscribe({
      next: (s) => {
        this.busy.set(false);
        this.preview.update((p) => (p ? { ...p, shipments: p.shipments.filter((x) => x.shipmentId !== id) } : p));
        if (!added) this.percent.set(null);
        this.gst.set(added || s.gstCharged);
        this.state.set(s);
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        this.chosen.set(before);
        this.notify.error(e.error?.message ?? 'Could not take the shipment off the bill.');
      }
    });
  }

  protected issue(): void {
    if (this.busy()) return;
    this.busy.set(true);
    const ids = this.chosen();
    this.api.post<CashBill>(ids ? '/cash-bills' : this.path(), {
      ...(ids ? { shipmentIds: ids } : {}),
      customerName: this.name().trim(), customerAddress: this.address().trim() || null, customerGstin: this.gstin() || null,
      gst: this.gst(), gstPercent: this.percent()
    }).subscribe({
      next: (bill) => {
        this.busy.set(false);
        this.state.update((s) => (s ? { ...s, bill } : s));
        this.notify.success(`Bill ${bill.billNumber} created.`);
        this.data.created?.();
        this.print(bill);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not create the bill.'); }
    });
  }

  protected print(b: CashBill): void {
    printCashBill(b, this.logo);
  }

  protected cancel(): void {
    this.dialogs.prompt({ title: 'Cancel this bill?', message: `${this.bill()?.billNumber} will be cancelled${this.bill()!.shipments.length > 1 ? ' for all its shipments' : ''} and its number not used again.`,
      label: 'Reason', confirmLabel: 'Cancel Bill', danger: true, maxLength: 255 }).subscribe((reason) => {
      if (!reason?.trim()) return;
      this.busy.set(true);
      this.api.post<void>(`/shipments/${this.bill()!.shipments[0]?.shipmentId ?? this.data.shipmentId}/cash-bill/cancel`, { reason: reason.trim() }).subscribe({
        next: () => { this.busy.set(false); this.notify.success('Bill cancelled.'); this.state.set(null); this.load(); },
        error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not cancel the bill.'); }
      });
    });
  }
}
