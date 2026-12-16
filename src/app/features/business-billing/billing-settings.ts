import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { InvoiceSettings } from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { BusinessBillingService } from './business-billing.service';

/**
 * Invoice settings for business customer billing: where the final invoice series continues from, the default credit
 * period, and the details printed on every tax invoice (MSME number, bank account, SAC code, terms and conditions).
 */
@Component({
  selector: 'app-billing-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, UiButton, UiCard, UiInput],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Invoice settings</h1>
          <p class="text-caption">Numbering and the details printed on every business customer tax invoice.</p></div>
        <div class="page__actions"><app-button variant="stroked" (pressed)="back()">Back</app-button></div>
      </header>

      <form [formGroup]="form" (ngSubmit)="save()">
        <app-card>
          <h2 class="h">Invoice series</h2>
          <p class="note">Final invoices are numbered <strong>FY/MONTH/number</strong> and the number runs on through the financial year
            (April to March), e.g. 2026-27/DEC/104 then 2026-27/JAN/105. A proforma only gets its number when you click Create invoice.
            @if (next()) { <br>Next final invoice today: <strong>{{ next() }}</strong> }</p>
          <div class="g">
            <app-input [control]="c.nextInvoiceNo" label="Next invoice no." type="number" [min]="1" [required]="true" errorMessage="Enter 1 or more" />
            <app-input [control]="c.defaultCreditDays" label="Default credit period (days)" type="number" [min]="0" [max]="365" errorMessage="0 to 365 days" />
          </div>
        </app-card>

        <app-card>
          <h2 class="h">Printed on the invoice</h2>
          <div class="g">
            <app-input [control]="c.msmeRegNo" label="MSME reg. no." [maxLength]="50" />
            <app-input [control]="c.sacCode" label="SAC / HSN code" [maxLength]="10" />
            <app-input [control]="c.serviceDescription" label="Description of service" [maxLength]="100" />
            <app-input [control]="c.bankAccountNo" label="Bank A/C no." [maxLength]="40" />
            <app-input [control]="c.bankIfsc" label="IFSC code" [maxLength]="20" />
            <app-input [control]="c.bankName" label="Bank name" [maxLength]="100" />
            <app-input [control]="c.bankBranch" label="Branch" [maxLength]="150" />
          </div>
          <label class="ta"><span>Terms &amp; conditions (one per line — leave empty for the standard terms)</span>
            <textarea [formControl]="c.terms" rows="7" maxlength="4000"></textarea></label>
        </app-card>

        <div class="actions">
          <app-button type="submit" [loading]="saving()" [disabled]="form.invalid || loading()">Save settings</app-button>
        </div>
      </form>
    </div>
  `,
  styles: [`
    form { display:flex; flex-direction:column; gap:16px; } app-card { display:block; }
    .h { font:600 18px var(--font-sans); margin:0 0 8px; }
    .note { font:400 15px var(--font-sans); color:var(--content-muted); margin:0 0 16px; line-height:1.5; }
    .g { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
    .ta { display:flex; flex-direction:column; gap:6px; margin-top:16px; font:500 14px var(--font-sans); color:var(--content-muted); }
    .ta textarea { font:400 15px var(--font-sans); padding:10px 12px; border:1px solid var(--surface-border); border-radius:10px;
      background:var(--surface); color:var(--content-fg); resize:vertical; }
    .actions { display:flex; justify-content:flex-end; }
    @media (max-width:760px){ .g { grid-template-columns:1fr; } }
  `]
})
export class BillingSettings implements OnInit {
  private readonly billing = inject(BusinessBillingService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly router = inject(Router);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly next = signal<string | null>(null);

  protected readonly c = {
    nextInvoiceNo: new FormControl<number>(1, { nonNullable: true, validators: [Validators.required, Validators.min(1)] }),
    defaultCreditDays: new FormControl<number>(0, { nonNullable: true, validators: [Validators.min(0), Validators.max(365)] }),
    msmeRegNo: text(), sacCode: text(), serviceDescription: text(), bankAccountNo: text(), bankIfsc: text(),
    bankName: text(), bankBranch: text(), terms: text()
  };
  protected readonly form = new FormGroup(this.c);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Billing', route: '/business-customer/billing' }, { label: 'Invoice settings' }]);
    this.billing.settings().subscribe({
      next: (s) => { this.fill(s); this.loading.set(false); },
      error: (e) => { this.loading.set(false); this.notify.error(e?.error?.message ?? 'Could not load the invoice settings.'); }
    });
  }

  protected save(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    const blank = (s: string) => (s.trim() ? s.trim() : null);
    const body: InvoiceSettings = {
      nextInvoiceNo: Number(v.nextInvoiceNo), defaultCreditDays: Number(v.defaultCreditDays || 0),
      msmeRegNo: blank(v.msmeRegNo), sacCode: blank(v.sacCode), serviceDescription: blank(v.serviceDescription),
      bankAccountNo: blank(v.bankAccountNo), bankIfsc: blank(v.bankIfsc)?.toUpperCase() ?? null,
      bankName: blank(v.bankName), bankBranch: blank(v.bankBranch), terms: blank(v.terms)
    };
    this.saving.set(true);
    this.billing.saveSettings(body).subscribe({
      next: (s) => { this.saving.set(false); this.fill(s); this.notify.success('Invoice settings saved.'); },
      error: (e) => { this.saving.set(false); this.notify.error(e?.error?.message ?? 'Could not save the invoice settings.'); }
    });
  }

  protected back(): void { this.router.navigate(['/business-customer/billing']); }

  private fill(s: InvoiceSettings): void {
    this.next.set(s.nextInvoiceNumber ?? null);
    this.form.setValue({
      nextInvoiceNo: s.nextInvoiceNo ?? 1, defaultCreditDays: s.defaultCreditDays ?? 0,
      msmeRegNo: s.msmeRegNo ?? '', sacCode: s.sacCode ?? '', serviceDescription: s.serviceDescription ?? '',
      bankAccountNo: s.bankAccountNo ?? '', bankIfsc: s.bankIfsc ?? '', bankName: s.bankName ?? '',
      bankBranch: s.bankBranch ?? '', terms: s.terms ?? ''
    });
  }
}

function text(): FormControl<string> { return new FormControl<string>('', { nonNullable: true }); }
