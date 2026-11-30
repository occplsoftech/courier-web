import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Subscription, interval, switchMap } from 'rxjs';
import { environment } from '@env/environment';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { ShipmentPayment } from '@core/models/shipment.model';
import { RazorpayService } from '@core/services/razorpay.service';
import { ShipmentService } from '../shipment.service';

export interface RazorpayQrDialogData { shipmentId: string; shipmentNumber: string; }
/** PAID when the customer paid while the dialog was open; PENDING when closed to collect later. */
export type RazorpayQrResult = 'PAID' | 'PENDING';

/** How often the screen asks whether a payment Razorpay has not reported yet has arrived. */
export const POLL_MS = 3000;

/**
 * Takes a booked shipment's final amount through Razorpay Checkout — the same popup as a wallet recharge, where the
 * customer scans the UPI QR or pays by UPI app, card or netbanking. The moment Razorpay has the payment it shows
 * "Payment received" and closes by itself with PAID, so the booking carries on. Checkout closed without paying:
 * pay again, or close and collect later from the shipment.
 */
@Component({
  selector: 'app-razorpay-qr-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, UiButton, DecimalPipe],
  template: `
    <div class="rq">
      <p class="rq__no"><strong>{{ data.shipmentNumber }}</strong> booked</p>
      <p class="rq__sub">Customer pays through Razorpay — scan the UPI QR, or use a UPI app, card or netbanking</p>
      @if (payment(); as p) { <strong class="rq__amt">₹{{ p.amount | number: '1.2-2' }}</strong> }
      @if (paid()) {
        <div class="rq__ok" role="status">✓ Payment received @if (payment()?.reference; as r) {<span>· {{ r }}</span>}</div>
      } @else if (error()) {
        <p class="rq__err" role="alert">{{ error() }}</p>
        <app-button icon="refresh" [loading]="loading()" (pressed)="pay()">Try again</app-button>
      } @else if (confirming()) {
        <div class="rq__wait" role="status">Payment made — waiting for Razorpay to confirm it…</div>
      } @else if (loading()) {
        <div class="rq__wait" role="status">Opening Razorpay…</div>
      } @else {
        <app-button icon="qr_code_2" (pressed)="pay()">Pay with Razorpay</app-button>
      }
      <div class="rq__actions">
        @if (paid()) {
          <app-button icon="check" (pressed)="ref.close('PAID')">Continue</app-button>
        } @else {
          <app-button variant="stroked" (pressed)="ref.close('PENDING')">Close — collect later</app-button>
        }
      </div>
    </div>
  `,
  styles: [`
    .rq { padding: 24px; width: 380px; max-width: 92vw; display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
    .rq__no { margin: 0; font: 500 18px var(--font-sans); color: var(--content-fg); }
    .rq__sub { margin: 0; font: 400 15px var(--font-sans); color: var(--content-muted); }
    .rq__amt { font: 800 32px var(--font-sans); color: var(--content-fg); }
    .rq__wait { width: 100%; padding: 9px; border-radius: 10px; background: #fff6e0; color: #8a5a00; font: 500 15px var(--font-sans); }
    .rq__ok { width: 100%; padding: 12px; border-radius: 10px; background: #e6f6ec; color: #16794a; font: 700 17px var(--font-sans); }
    .rq__err { margin: 0; color: var(--danger); font: 500 15px var(--font-sans); }
    .rq__actions { display: flex; justify-content: center; width: 100%; margin-top: 6px; }
  `]
})
export class RazorpayQrDialog implements OnInit {
  protected readonly data = inject<RazorpayQrDialogData>(MAT_DIALOG_DATA);
  protected readonly ref = inject<MatDialogRef<RazorpayQrDialog, RazorpayQrResult>>(MatDialogRef);
  private readonly shipments = inject(ShipmentService);
  private readonly razorpay = inject(RazorpayService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly payment = signal<ShipmentPayment | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly confirming = signal(false);
  protected readonly paid = computed(() => this.payment()?.status === 'PAID');
  private poll?: Subscription;
  private closeTimer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.pay();
    this.destroyRef.onDestroy(() => { this.poll?.unsubscribe(); clearTimeout(this.closeTimer); });
  }

  /** Opens Razorpay Checkout for the shipment's Razorpay order (opened once, reused while unpaid). */
  protected pay(): void {
    this.loading.set(true);
    this.error.set(null);
    this.shipments.openPaymentCheckout(this.data.shipmentId).subscribe({
      next: (o) => {
        this.show(o.payment);
        if (this.paid() || !o.orderId || !o.publicKey) {
          this.loading.set(false);
          if (!this.paid()) this.error.set('Razorpay is not set up for this company.');
          return;
        }
        this.razorpay.pay({ publicKey: o.publicKey, amountMinor: o.amountMinor, currency: o.currency, orderId: o.orderId,
          description: `Shipment ${o.shipmentNumber}` }, environment.appName).then((r) => {
          this.loading.set(false);
          this.confirming.set(true);
          this.shipments.confirmPaymentCheckout(this.data.shipmentId, {
            gatewayOrderId: r.razorpay_order_id, paymentReference: r.razorpay_payment_id, signature: r.razorpay_signature
          }).subscribe({
            next: (p) => { this.show(p); if (!this.paid()) this.startPolling(); },
            // The money may still have moved: keep asking Razorpay (through the backend) rather than give up.
            error: () => this.startPolling()
          });
        }).catch((e: unknown) => {
          this.loading.set(false);
          if (e instanceof Error && e.message === 'DISMISSED') {
            // Closed without paying — or paid by UPI and closed before Razorpay told the popup: check once.
            this.shipments.payment(this.data.shipmentId).subscribe({ next: (p) => { if (p) this.show(p); } });
            return;
          }
          this.error.set(e instanceof Error ? e.message
            : (e as { error?: { description?: string } })?.error?.description ?? 'The payment did not go through.');
        });
      },
      error: (e: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set((e.status >= 400 && e.status < 500 ? e.error?.message : null) ?? 'Could not open Razorpay.');
      }
    });
  }

  private startPolling(): void {
    if (this.poll || this.paid()) return;
    this.confirming.set(true);
    this.poll = interval(POLL_MS).pipe(switchMap(() => this.shipments.payment(this.data.shipmentId)))
      .subscribe({ next: (p) => { if (p) this.show(p); }, error: () => { this.poll = undefined; } });
  }

  private show(p: ShipmentPayment): void {
    this.payment.set(p);
    if (p.status === 'PAID') {
      this.poll?.unsubscribe();
      this.confirming.set(false);
      // Paid: carry on by itself after a moment, so staff see the confirmation.
      this.closeTimer = setTimeout(() => this.ref.close('PAID'), 1500);
    }
  }
}
