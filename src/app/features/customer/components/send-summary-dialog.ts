import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ApiService } from '@core/services/api.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';

export interface SendSummaryDialogData { customerId: string; customerName: string; email: string | null; }
export interface SendSummaryResult { to: string; subject: string; bookings: number; day: string; }

/** Today in India, yyyy-MM-dd — the day the nightly e-mail is cut in. */
export function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * Business Customer → ⋮ → Send booking summary now: sends the customer's nightly booking e-mail at once (same subject,
 * logo, table and closing), to the address typed here, for the chosen day. The 11:30 PM e-mail still goes out.
 */
@Component({
  selector: 'app-send-summary-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, UiButton, UiInput],
  template: `
    <!-- Native submit: this form has no [formGroup], so Angular's (ngSubmit) would never fire. Enter or Send both submit. -->
    <form class="ssd" (submit)="$event.preventDefault(); send()">
      <h2 class="text-h2">Send booking summary now</h2>
      <p class="ssd__hint">{{ data.customerName }}'s daily booking e-mail, sent at once. Tonight's 11:30 PM e-mail still goes out.</p>
      <app-input [control]="to" label="Send to" type="email" placeholder="name@company.com" />
      <app-input [control]="day" label="Bookings of" type="date" />
      <p class="ssd__hint">The day's window: 11:30 PM the day before up to 11:30 PM (or now).</p>
      @if (error(); as e) { <p class="ssd__error" role="alert">{{ e }}</p> }
      <div class="ssd__actions">
        <app-button type="button" variant="stroked" (pressed)="close()">Cancel</app-button>
        <app-button type="submit" icon="send" [loading]="sending()" [disabled]="to.invalid || day.invalid">Send</app-button>
      </div>
    </form>
  `,
  styles: [`
    .ssd { display:flex; flex-direction:column; gap:12px; padding:24px; width:440px; max-width:92vw; }
    .ssd__hint { margin:0; font:400 14px var(--font-sans); color:var(--content-muted); }
    .ssd__error { margin:0; font:500 14px var(--font-sans); color:var(--danger-600, #c62828); }
    .ssd__actions { display:flex; justify-content:flex-end; gap:8px; margin-top:6px; }
  `]
})
export class SendSummaryDialog {
  private readonly api = inject(ApiService);
  private readonly ref = inject(MatDialogRef<SendSummaryDialog, SendSummaryResult>);
  readonly data = inject<SendSummaryDialogData>(MAT_DIALOG_DATA);

  readonly to = new FormControl(this.data.email ?? '', { nonNullable: true, validators: [Validators.required, Validators.email] });
  readonly day = new FormControl(todayIst(), { nonNullable: true, validators: [Validators.required] });
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);

  close(): void { this.ref.close(); }

  send(): void {
    if (this.to.invalid || this.day.invalid || this.sending()) return;
    this.sending.set(true);
    this.error.set(null);
    this.api.post<SendSummaryResult>(`/booking-summary-email/${this.data.customerId}/send-now`,
      { to: this.to.value.trim(), day: this.day.value }).subscribe({
      next: (r) => { this.sending.set(false); this.ref.close(r); },
      error: (e: HttpErrorResponse) => {
        this.sending.set(false);
        this.error.set((e.error?.message as string | undefined) ?? 'The e-mail could not be sent.');
      }
    });
  }
}
