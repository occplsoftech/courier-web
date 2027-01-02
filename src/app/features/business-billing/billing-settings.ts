import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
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
 * period, and the details printed on every tax invoice (MSME number, bank account, SAC code, terms and conditions,
 * footer contact and the company stamp).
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
          <p class="note">Final invoices are numbered <strong>FY/MONTH/number</strong> and the number starts again at 001 every month,
            e.g. 2026-27/DEC/158 then 2026-27/JAN/001. <strong>Next invoice no.</strong> is for the current month. A proforma only gets
            its number when you click Create invoice.
            @if (next()) { <br>Next final invoice today: <strong>{{ next() }}</strong> }</p>
          <div class="g">
            <app-input [control]="c.nextInvoiceNo" label="Next invoice no." type="number" [min]="1" [required]="true" errorMessage="Enter 1 or more" />
            <app-input [control]="c.defaultCreditDays" label="Default credit period (days)" type="number" [min]="0" [max]="365" errorMessage="0 to 365 days" />
          </div>
        </app-card>

        <app-card>
          <h2 class="h">Printed on the invoice</h2>
          <p class="note">Printed on proformas and tax invoices. Leave the GST no. or PAN empty to print the company profile's.</p>
          <div class="g">
            <app-input [control]="c.gstNumber" label="Company GST no." placeholder="27AAAAA0000A1Z5" [maxLength]="15"
              errorMessage="15 characters, like 27AAAAA0000A1Z5" />
            <app-input [control]="c.panNumber" label="Company PAN no." placeholder="AAAAA0000A" [maxLength]="10"
              errorMessage="10 characters, like AAAAA0000A" />
            <app-input [control]="c.msmeRegNo" label="MSME reg. no." [maxLength]="50" />
            <app-input [control]="c.sacCode" label="SAC / HSN code" [maxLength]="10" />
            <app-input [control]="c.serviceDescription" label="Description of service" [maxLength]="100" />
            <app-input [control]="c.bankAccountNo" label="Bank A/C no." [maxLength]="40" />
            <app-input [control]="c.bankIfsc" label="IFSC code" [maxLength]="20" />
            <app-input [control]="c.bankName" label="Bank name" [maxLength]="100" />
            <app-input [control]="c.bankBranch" label="Branch" [maxLength]="150" />
          </div>
          @if (bankMissing()) {
            <p class="warn" role="note">Bank details are empty: the invoice prints “—” for A/C no., IFSC, bank and branch until you fill them here.</p>
          }
          <label class="ta"><span>Terms &amp; conditions (one per line — leave empty for the standard terms)</span>
            <textarea [formControl]="c.terms" rows="7" maxlength="4000"></textarea></label>
        </app-card>

        <app-card>
          <h2 class="h">Invoice footer contact</h2>
          <p class="note">Printed at the foot of every invoice. Leave a field empty to print the company profile's.</p>
          <div class="g">
            <app-input [control]="c.invoicePhone" label="Phone" [maxLength]="30" />
            <app-input [control]="c.invoiceEmail" label="E-mail" type="email" [maxLength]="150" errorMessage="Enter a valid e-mail" />
            <app-input [control]="c.invoiceWebsite" label="Website" [maxLength]="150" />
          </div>
        </app-card>

        <app-card>
          <h2 class="h">Company stamp</h2>
          <p class="note">Printed above “Authorised Signature” on proformas and tax invoices. PNG, JPEG or WebP, at most 150 KB.</p>
          <div class="stamp">
            @if (stamp()) { <img class="stamp__img" [src]="stamp()" alt="Company stamp" /> }
            @else { <span class="stamp__none">No stamp uploaded</span> }
            <div class="stamp__actions">
              <input #stampFile type="file" accept="image/png,image/jpeg,image/webp" hidden (change)="pickStamp($event)" />
              <app-button variant="stroked" type="button" [loading]="stampBusy()" (pressed)="stampFile.click()">
                {{ stamp() ? 'Replace stamp' : 'Upload stamp' }}</app-button>
              @if (stamp()) {
                <app-button variant="stroked" type="button" [disabled]="stampBusy()" (pressed)="removeStamp()">Remove</app-button>
              }
            </div>
          </div>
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
    .warn { margin:12px 0 0; padding:10px 12px; border-radius:10px; background:var(--warning-subtle, #fff7e6);
      color:var(--warning-fg, #8a5a00); font:500 14px var(--font-sans); }
    .stamp { display:flex; align-items:center; gap:16px; flex-wrap:wrap; }
    .stamp__img { max-width:160px; max-height:110px; object-fit:contain; border:1px dashed var(--surface-border); border-radius:8px; padding:6px; background:#fff; }
    .stamp__none { color:var(--content-muted); font:400 15px var(--font-sans); }
    .stamp__actions { display:flex; gap:8px; }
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
  protected readonly stamp = signal<string | null>(null);
  protected readonly stampBusy = signal(false);
  /** The bank fields as last loaded / saved: the invoice prints only what is stored. */
  private readonly saved = signal<InvoiceSettings | null>(null);
  protected readonly bankMissing = computed(() => {
    const s = this.saved();
    return !!s && !s.bankAccountNo && !s.bankIfsc && !s.bankName && !s.bankBranch;
  });

  protected readonly c = {
    nextInvoiceNo: new FormControl<number>(1, { nonNullable: true, validators: [Validators.required, Validators.min(1)] }),
    defaultCreditDays: new FormControl<number>(0, { nonNullable: true, validators: [Validators.min(0), Validators.max(365)] }),
    gstNumber: new FormControl<string>('', { nonNullable: true, validators: [Validators.pattern(/^\s*$|^\s*[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z]\s*$/)] }),
    panNumber: new FormControl<string>('', { nonNullable: true, validators: [Validators.pattern(/^\s*$|^\s*[A-Za-z]{5}[0-9]{4}[A-Za-z]\s*$/)] }),
    msmeRegNo: text(), sacCode: text(), serviceDescription: text(), bankAccountNo: text(), bankIfsc: text(),
    bankName: text(), bankBranch: text(), terms: text(),
    invoicePhone: text(), invoiceEmail: new FormControl<string>('', { nonNullable: true, validators: [Validators.email] }),
    invoiceWebsite: text()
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
      gstNumber: blank(v.gstNumber)?.toUpperCase() ?? null, panNumber: blank(v.panNumber)?.toUpperCase() ?? null, msmeRegNo: blank(v.msmeRegNo), sacCode: blank(v.sacCode), serviceDescription: blank(v.serviceDescription),
      bankAccountNo: blank(v.bankAccountNo), bankIfsc: blank(v.bankIfsc)?.toUpperCase() ?? null,
      bankName: blank(v.bankName), bankBranch: blank(v.bankBranch), terms: blank(v.terms),
      invoicePhone: blank(v.invoicePhone), invoiceEmail: blank(v.invoiceEmail), invoiceWebsite: blank(v.invoiceWebsite)
    };
    this.saving.set(true);
    this.billing.saveSettings(body).subscribe({
      next: (s) => { this.saving.set(false); this.fill(s); this.notify.success('Invoice settings saved.'); },
      error: (e) => { this.saving.set(false); this.notify.error(e?.error?.message ?? 'Could not save the invoice settings.'); }
    });
  }

  protected pickStamp(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 150 * 1024) { this.notify.error('The stamp is larger than 150 KB. Use a smaller image.'); return; }
    this.stampBusy.set(true);
    this.billing.uploadStamp(file).subscribe({
      next: (s) => { this.stampBusy.set(false); this.stamp.set(s.stampDataUrl ?? null); this.notify.success('Stamp saved.'); },
      error: (e) => { this.stampBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not save the stamp.'); }
    });
  }

  protected removeStamp(): void {
    this.stampBusy.set(true);
    this.billing.removeStamp().subscribe({
      next: () => { this.stampBusy.set(false); this.stamp.set(null); this.notify.success('Stamp removed.'); },
      error: (e) => { this.stampBusy.set(false); this.notify.error(e?.error?.message ?? 'Could not remove the stamp.'); }
    });
  }

  protected back(): void { this.router.navigate(['/business-customer/billing']); }

  private fill(s: InvoiceSettings): void {
    this.next.set(s.nextInvoiceNumber ?? null);
    this.saved.set(s);
    this.stamp.set(s.stampDataUrl ?? null);
    this.form.setValue({
      nextInvoiceNo: s.nextInvoiceNo ?? 1, defaultCreditDays: s.defaultCreditDays ?? 0,
      gstNumber: s.gstNumber ?? '', panNumber: s.panNumber ?? '', msmeRegNo: s.msmeRegNo ?? '', sacCode: s.sacCode ?? '', serviceDescription: s.serviceDescription ?? '',
      bankAccountNo: s.bankAccountNo ?? '', bankIfsc: s.bankIfsc ?? '', bankName: s.bankName ?? '',
      bankBranch: s.bankBranch ?? '', terms: s.terms ?? '',
      invoicePhone: s.invoicePhone ?? '', invoiceEmail: s.invoiceEmail ?? '', invoiceWebsite: s.invoiceWebsite ?? ''
    });
  }
}

function text(): FormControl<string> { return new FormControl<string>('', { nonNullable: true }); }
