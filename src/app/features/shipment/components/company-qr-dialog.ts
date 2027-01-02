import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { ShipmentPayment } from '@core/models/shipment.model';
import { todayIst } from '@features/reports/today-ist';
import { ShipmentService } from '../shipment.service';

export interface CompanyQrDialogData { shipmentId: string; shipmentNumber: string; amount: number; bookingDate?: string | null; }

/** What to tell the user once saved: Razorpay may turn out to have the money after all, and then that is what is recorded. */
export function companyQrMessage(number: string, p: ShipmentPayment): string {
  return p.method === 'RAZORPAY' ? `Razorpay already received the payment for ${number}, so it is recorded as paid on Razorpay.`
    : `Shipment ${number} is paid by company QR.`;
}

/**
 * A booking made for Razorpay whose customer paid into the company's own QR: takes the UTR and the payment date and marks
 * it paid, at any stage after booking. The branch wallet is not charged. Closes with the saved payment, or nothing.
 */
@Component({
  selector: 'app-company-qr-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, UiButton, DecimalPipe],
  template: `
    <form class="cq" (submit)="$event.preventDefault(); save()">
      <h2 class="cq__t">Received on company QR</h2>
      <p class="cq__s">Shipment <strong>{{ data.shipmentNumber }}</strong> · <strong>₹{{ data.amount | number: '1.2-2' }}</strong></p>
      <p class="cq__s">First check that the full amount is in the company account. The branch wallet is not charged.</p>
      <label class="cq__f"><span>UTR number (UPI reference)</span>
        <input name="utr" maxlength="100" autocomplete="off" placeholder="12-digit number from the payment" [value]="utr()"
               (input)="utr.set($any($event.target).value)" /></label>
      <label class="cq__f"><span>Payment date</span>
        <input name="paidOn" type="date" [max]="today" [value]="paidOn()" (input)="paidOn.set($any($event.target).value)" /></label>
      @if (error()) { <p class="cq__e" role="alert">{{ error() }}</p> }
      <div class="cq__a">
        <app-button variant="stroked" [disabled]="saving()" (pressed)="ref.close()">Cancel</app-button>
        <app-button icon="check" [disabled]="!ready()" [loading]="saving()" (pressed)="save()">Mark as paid</app-button>
      </div>
    </form>
  `,
  styles: [`
    .cq { padding: 24px; width: 420px; max-width: 92vw; display: flex; flex-direction: column; gap: 12px; }
    .cq__t { margin: 0; font: 700 20px var(--font-sans); color: var(--content-fg); }
    .cq__s { margin: 0; font: 400 15px var(--font-sans); color: var(--content-muted); }
    .cq__f { display: flex; flex-direction: column; gap: 4px; font: 500 15px var(--font-sans); color: var(--content-fg); }
    .cq__f input { height: 40px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field, 10px);
      background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); }
    .cq__e { margin: 0; color: var(--danger); font: 500 15px var(--font-sans); }
    .cq__a { display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px; }
  `]
})
export class CompanyQrDialog {
  protected readonly data = inject<CompanyQrDialogData>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<CompanyQrDialog, ShipmentPayment>>(MatDialogRef);
  private readonly shipments = inject(ShipmentService);

  protected readonly today = todayIst();
  protected readonly utr = signal('');
  protected readonly paidOn = signal(this.data.bookingDate?.slice(0, 10) || this.today);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly ready = computed(() => !!this.utr().trim() && !!this.paidOn() && this.paidOn() <= this.today && !this.saving());

  protected save(): void {
    if (!this.ready()) return;
    this.saving.set(true);
    this.error.set(null);
    this.shipments.receivedOnCompanyQr(this.data.shipmentId, { reference: this.utr().trim(), paidOn: this.paidOn() }).subscribe({
      next: (p) => this.ref.close(p),
      error: (e: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(e?.error?.message ?? 'Could not save the payment. Try again.');
      }
    });
  }
}
