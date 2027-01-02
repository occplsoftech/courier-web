import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import {
  EMAIL_LABELS, INVOICE_STATUS_LABELS, Invoice, InvoiceLine, InvoicePayment, PAYMENT_METHODS, PAYMENT_METHOD_LABELS,
  PaymentMethod
} from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { AuthService } from '@core/auth/auth.service';
import { CompanyProfileService } from '@features/company/company-profile.service';
import { BusinessBillingService } from './business-billing.service';
import { blobErrorMessage, saveBlob } from '@shared/utils/blob-download.util';
import { TaxInvoiceSheet } from './tax-invoice-sheet';
import { MatDialog } from '@angular/material/dialog';
import { eInvoiceDifferences, readEInvoiceFile, readSignedQr } from './e-invoice';
import { SendMailData, SendMailDialog } from './send-mail-dialog';
import { LineEditData, LineEditResult, ProformaLineEditDialog } from './proforma-line-edit-dialog';

const METHOD_OPTS: SelectOption[] = PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }));

/**
 * One invoice: the printable bill (customer, period, a line per shipment, totals) with the
 * receipts against it, a record-payment form and cancel. Print uses the browser's print on this
 * page — `.inv-sheet` is the only thing left visible, so there is no popup window.
 */
@Component({
  selector: 'app-billing-invoice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [NgTemplateOutlet, ReactiveFormsModule, DatePipe, DecimalPipe, UiButton, UiCard, UiInput, UiSelect, UiLoader, TaxInvoiceSheet],
  template: `
    <div class="page inv-page">
      <header class="page__head inv-noprint">
        <div><h1 class="text-h1">{{ inv()?.proforma ? 'Proforma ' : '' }}{{ inv()?.invoiceNumber || 'Invoice' }}</h1>
          <p class="text-caption">{{ inv()?.customer?.name }} — {{ inv() ? (inv()!.periodFrom | date: 'dd MMM') + ' to ' + (inv()!.periodTo | date: 'dd MMM yyyy') : '' }}</p>
          @if (inv()?.remarks) { <p class="text-caption">{{ inv()!.remarks }}</p> }</div>
        <div class="page__actions">
          <app-button variant="stroked" (pressed)="back()">Back</app-button>
          @if (inv()) { <app-button variant="stroked" icon="download" [loading]="downloading()" (pressed)="downloadExcel()" data-excel>Download Excel</app-button> }
          @if (inv() && inv()!.status !== 'CANCELLED') {
            @if (canApprove() && inv()!.approvalStatus === 'PENDING_APPROVAL') {
              <app-button variant="stroked" icon="edit" (pressed)="openEdit()">Edit</app-button>
              <app-button variant="stroked" icon="refresh" [loading]="refreshing()" (pressed)="refresh(true)">Refresh from bookings</app-button>
              <app-button icon="task_alt" [loading]="approving()" (pressed)="approve()">Create invoice</app-button>
            }
            @if (canApprove()) {
              <app-button variant="stroked" icon="forward_to_inbox" (pressed)="sendMail()">Send mail</app-button>
            }
            <app-button variant="stroked" icon="print" (pressed)="print()">Print</app-button>
            @if (canCancel() && inv()!.payments.length === 0) { <app-button variant="stroked" icon="block" (pressed)="cancel()">Cancel invoice</app-button> }
          }
        </div>
      </header>

      @if (loading()) {
        <app-loader [minHeight]="240" caption="Loading…" />
      } @else if (!inv()) {
        <app-card><p class="inv-empty">Invoice not found or outside your scope.</p></app-card>
      } @else {
        @if (inv()!.status !== 'CANCELLED') {
          <div class="inv-banner inv-noprint" [class.inv-banner--warn]="inv()!.approvalStatus === 'PENDING_APPROVAL' || inv()!.emailStatus === 'FAILED' || inv()!.emailStatus === 'NO_EMAIL'">
            @if (inv()!.approvalStatus === 'PENDING_APPROVAL') {
              @if (savedDiffs().length) { <p class="inv-qr__warn" role="alert"><strong>The e-invoice QR code does not match this invoice:</strong> {{ savedDiffs().join('; ') }}. Correct it before you create the invoice.</p> }
              <strong>Proforma invoice.</strong> Edit sets the final invoice number and date; click a shipment number or ✎ to change
              its consignee, destination, weight, pieces or any charge — GST is worked out again and this proforma follows the change. <strong>Create invoice</strong> makes it final as
              <strong>{{ inv()!.suggestedInvoiceNumber }}</strong> dated {{ inv()!.invoiceDate | date: 'dd MMM yyyy' }}. Payments can be recorded once it is final. It is e-mailed to the customer only if
              that is switched on in Company Settings → Notification; otherwise use Send mail.
              @if (inv()!.emailStatus !== 'NOT_SENT') { <br /><ng-container [ngTemplateOutlet]="mailLine" /> }
            } @else {
              <strong>Final invoice</strong>@if (inv()!.proformaNumber && inv()!.proformaNumber !== inv()!.invoiceNumber) { (proforma {{ inv()!.proformaNumber }}) }
              created {{ (inv()!.finalizedAt || inv()!.approvedAt) | date: 'dd MMM yyyy, HH:mm' }} ·
              <ng-container [ngTemplateOutlet]="mailLine" />
            }
            <ng-template #mailLine>{{ inv()!.emailStatus === 'NOT_SENT' ? 'Not e-mailed' : emailLabel() }}@if (inv()!.emailTo) { to {{ inv()!.emailTo }} }@if (inv()!.emailSentAt) { on {{ inv()!.emailSentAt | date: 'dd MMM yyyy, HH:mm' }} }
              @if (inv()!.emailError) { — {{ inv()!.emailError }} }</ng-template>
          </div>
        }
        @if (editing()) {
          <app-card class="inv-noprint" title="Edit proforma" subtitle="The final invoice number and date are filled in; change them if needed. The number follows the series FY/MON/No.">
            <div class="inv-edit">
              <app-input [control]="eNumber" label="Invoice series (final invoice no.)" [maxLength]="40" placeholder="e.g. 2026-27/DEC/005" />
              <app-input [control]="eDate" label="Invoice date" type="date" />
              <app-input [control]="eCredit" label="Credit period (days)" type="number" [min]="0" />
              <app-input [control]="ePo" label="PO number" [maxLength]="50" />
              <app-input [control]="ePoDate" label="PO Date" type="date" />
              <app-input [control]="eVendor" label="Vendor code" [maxLength]="50" />
              <app-input class="inv-edit__full" [control]="eIrn" label="IRN No." [maxLength]="100" placeholder="64 letters and numbers from the e-invoice portal" />
              <div class="inv-edit__pair">
                <app-input [control]="eAckNo" label="Ack No." [maxLength]="30" />
                <app-input [control]="eAckDate" label="Ack Date" type="date" />
              </div>
              <div class="inv-edit__full inv-qr">
                <label class="inv-upload inv-qr__pick">{{ eQr() ? 'Change the e-invoice file' : 'Add e-invoice file (fills IRN, Ack and QR code)' }}
                  <input type="file" accept=".json,application/json,image/*" (change)="readEInvoice($any($event.target))" /></label>
                <span class="inv-file__n">The JSON file from the e-invoice portal, or a screenshot of its QR code (type the Ack No. yourself then).</span>
                @if (eQr()) { <span class="inv-qr__ok">✓ QR code added</span> <button type="button" class="inv-qr__x" (click)="eQr.set(null)">Remove QR code</button> }
                @if (editDiffs(); as d) { @if (d.length) { <p class="inv-qr__warn" role="alert">Check this file: {{ d.join('; ') }}.</p> } }
              </div>
              <app-input class="inv-edit__wide" [control]="eRemarks" label="Remarks" [maxLength]="255" />
              <div class="inv-pay__actions">
                <app-button icon="save" [loading]="savingEdit()" (pressed)="saveEdit()">Save</app-button>
                <app-button variant="stroked" (pressed)="editing.set(false)">Close</app-button>
              </div>
            </div>
          </app-card>
        }
        <div class="inv-sheet">
          <app-tax-invoice-sheet [invoice]="inv()!" [logo]="logo()" [editable]="!!inv()!.proforma && canApprove()"
            (remove)="removeLine($event)" (edit)="editLine($event)" />
          <div class="inv-totals inv-noprint">
            <p><span>Invoice total</span><strong>₹{{ inv()!.totalAmount | number: '1.2-2' }}</strong></p>
            <p><span>Paid at booking</span><strong>− ₹{{ inv()!.prepaidAmount | number: '1.2-2' }}</strong></p>
            <p><span>Received since</span><strong>− ₹{{ inv()!.amountPaid | number: '1.2-2' }}</strong></p>
            <p class="inv-bal"><span>Balance due</span><strong>₹{{ inv()!.balance | number: '1.2-2' }}</strong></p>
          </div>
        </div>

        <app-card class="inv-noprint" title="Payments" subtitle="Receipts recorded against this invoice, with proof of payment.">
          @if (!inv()!.payments.length) { <p class="inv-empty">No payment recorded yet.</p> }
          @else {
            <table class="inv-t inv-t--plain"><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Proof</th><th class="n">Amount</th><th></th></tr></thead>
              <tbody>@for (p of inv()!.payments; track p.id) {
                <tr><td>{{ p.paidOn | date: 'dd MMM yyyy' }}</td><td>{{ methodLabel(p.method) }}</td><td>{{ p.reference || '—' }}</td>
                  <td>
                    @if (p.proofLink) { <a class="inv-link" [href]="p.proofLink" target="_blank" rel="noopener">{{ p.proofName || 'View proof' }}</a> }
                    @else if (canPay()) {
                      <label class="inv-upload">Upload proof<input type="file" accept="image/*,application/pdf" (change)="attach(p, $any($event.target).files?.[0])" hidden /></label>
                    } @else { — }
                  </td>
                  <td class="n">₹{{ p.amount | number: '1.2-2' }}</td>
                  <td class="n">@if (canPay()) { <button type="button" class="inv-x" title="Reverse this payment" (click)="reverse(p)">✕</button> }</td></tr>
              }</tbody></table>
          }
          @if (canPay() && inv()!.approvalStatus === 'APPROVED' && inv()!.balance > 0) {
            <div class="inv-pay">
              <app-input [control]="amount" label="Amount received" type="number" [min]="0" [step]="0.01" />
              <app-input [control]="paidOn" label="Received on" type="date" />
              <app-select [control]="method" label="Method" [options]="methodOpts" />
              <app-input [control]="reference" label="Reference (UTR / cheque no.)" [maxLength]="100" />
              <label class="inv-file">Proof of payment (image / PDF)
                <input type="file" accept="image/*,application/pdf" (change)="proof.set($any($event.target).files?.[0] ?? null)" />
                @if (proof(); as f) { <span class="inv-file__n">{{ f.name }}</span> }
              </label>
              <div class="inv-pay__actions">
                <app-button icon="payments" [loading]="paying()" (pressed)="pay(false)">Record payment</app-button>
                <app-button variant="stroked" icon="task_alt" [loading]="paying()" (pressed)="pay(true)">Mark as paid (full balance)</app-button>
              </div>
            </div>
          } @else if (inv()!.approvalStatus === 'PENDING_APPROVAL') {
            <p class="inv-empty">Create the final invoice to start recording payments.</p>
          }
        </app-card>
      }
    </div>
  `,
  styles: [`
    .inv-edit { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px 16px; align-items:end; }
    .inv-edit__wide { grid-column:span 2; }
    .inv-edit__full { grid-column:1 / -1; }
    .inv-qr { display:flex; flex-wrap:wrap; align-items:center; gap:6px 14px; }
    .inv-qr__pick { position:relative; font:600 14px var(--font-sans); } .inv-qr__pick input { position:absolute; inset:0; opacity:0; cursor:pointer; }
    .inv-qr__pick:focus-within { outline:2px solid var(--brand-600); outline-offset:3px; border-radius:4px; }
    .inv-qr__ok { color:var(--success); font:600 13px var(--font-sans); }
    .inv-qr__x { border:0; background:none; padding:0; color:var(--danger); font:600 13px var(--font-sans); cursor:pointer; }
    .inv-qr__warn { flex-basis:100%; margin:0 0 6px; color:var(--danger); font:500 13px var(--font-sans); }
    .inv-edit__pair { grid-column:1 / -1; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px 16px; }
    @media (max-width:960px){ .inv-edit { grid-template-columns:1fr; } .inv-edit__wide { grid-column:auto; } }
    .inv-sheet { background:#fff; border:1px solid var(--surface-border); border-radius:var(--r-field); padding:16px; margin-bottom:16px; overflow-x:auto; }
    .inv-head { display:flex; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:16px; }
    .inv-head h2 { margin:0; font:700 22px var(--font-sans); letter-spacing:.04em; }
    .inv-right { text-align:right; } .inv-right p { margin:4px 0 0; font:400 14px var(--font-sans); }
    .inv-muted { font:400 13px var(--font-sans); color:var(--content-muted); margin:4px 0 0; }
    .inv-bill { display:flex; flex-direction:column; gap:2px; margin-bottom:16px; font:400 14px var(--font-sans); }
    .inv-t { width:100%; border-collapse:collapse; font:400 13px var(--font-sans); }
    .inv-t th { text-align:left; font:600 11px var(--font-sans); color:var(--content-muted); text-transform:uppercase; letter-spacing:.04em; padding:8px 8px; border-bottom:1px solid var(--surface-border); }
    .inv-t td { padding:8px; border-bottom:1px solid var(--surface-border); } .inv-t .n { text-align:right; }
    .inv-t tfoot td { font-weight:700; border-top:2px solid var(--surface-border); border-bottom:0; }
    .inv-t--plain td, .inv-t--plain th { font-size:14px; }
    .inv-totals { margin:16px 0 0 auto; width:min(340px,100%); display:flex; flex-direction:column; gap:6px; }
    .inv-totals p { display:flex; justify-content:space-between; margin:0; font:400 14px var(--font-sans); }
    .inv-bal { border-top:2px solid var(--surface-border); padding-top:8px; font-size:16px !important; } .inv-bal strong { color:var(--danger); }
    .inv-empty { font:400 14px var(--font-sans); color:var(--content-muted); text-align:center; padding:12px; margin:0; }
    .inv-pay { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:12px 16px; align-items:end; margin-top:16px; }
    .inv-pay__actions { grid-column:1 / -1; display:flex; gap:10px; flex-wrap:wrap; }
    .inv-file { display:flex; flex-direction:column; gap:6px; font:500 13px var(--font-sans); grid-column:span 2; }
    .inv-file__n { font:400 12px var(--font-sans); color:var(--content-muted); }
    .inv-banner { background:var(--success-bg); color:var(--success); border-radius:var(--r-field); padding:10px 14px; margin-bottom:12px; font:400 14px var(--font-sans); }
    .inv-banner--warn { background:var(--warning-bg); color:var(--content-fg); }
    .inv-link { color:var(--brand-700); font-weight:600; } .inv-upload { color:var(--brand-700); font-weight:600; cursor:pointer; }
    .inv-x { border:0; background:transparent; color:var(--content-muted); cursor:pointer; font-size:15px; } .inv-x:hover { color:var(--danger); }
    @media (max-width:960px){ .inv-pay { grid-template-columns:1fr 1fr; } .inv-file { grid-column:1 / -1; } }
    /* No page margin: the browser then prints no header or footer of its own (date, "Customer Invoice", web address).
       The margin is the sheet's padding, repeated on every page. */
    @page { size:A4; margin:0; }
    @media print {
      body * { visibility:hidden !important; }
      .inv-sheet, .inv-sheet * { visibility:visible !important; }
      .inv-sheet { position:absolute; left:0; top:0; width:100%; box-sizing:border-box; border:0; border-radius:0; margin:0; padding:10mm; overflow:visible;
        -webkit-box-decoration-break:clone; box-decoration-break:clone; }
      .inv-noprint { display:none !important; }
    }
  `]
})
export class BillingInvoice implements OnInit {
  private readonly billing = inject(BusinessBillingService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  private readonly confirm = inject(DialogService);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly companyProfile = inject(CompanyProfileService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly letterhead = signal<import('@features/company/company-profile.service').CompanyLetterhead | null>(null);
  protected readonly logo = computed(() => this.letterhead()?.logo ?? this.auth.companyLogo() ?? null);
  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  /** The booking editor comes back here after a shipment is corrected from the proforma. */
  protected readonly returnUrl = `/business-customer/billing/${this.id}`;
  protected readonly inv = signal<Invoice | null>(null);
  protected readonly loading = signal(true);
  protected readonly paying = signal(false);
  protected readonly approving = signal(false);
  protected readonly refreshing = signal(false);
  protected readonly downloading = signal(false);
  protected readonly editing = signal(false);
  protected readonly savingEdit = signal(false);
  protected readonly eNumber = new FormControl<string>('', { nonNullable: true });
  protected readonly eDate = new FormControl<string>('', { nonNullable: true });
  protected readonly eCredit = new FormControl<number | null>(0);
  protected readonly ePo = new FormControl<string>('', { nonNullable: true });
  protected readonly ePoDate = new FormControl<string>('', { nonNullable: true });
  protected readonly eVendor = new FormControl<string>('', { nonNullable: true });
  protected readonly eIrn = new FormControl<string>('', { nonNullable: true });
  protected readonly eAckNo = new FormControl<string>('', { nonNullable: true });
  protected readonly eAckDate = new FormControl<string>('', { nonNullable: true });
  protected readonly eQr = signal<string | null>(null);
  private readonly eNumberNow = toSignal(this.eNumber.valueChanges, { initialValue: '' });
  private readonly eDateNow = toSignal(this.eDate.valueChanges, { initialValue: '' });
  /** Where the file chosen on Edit differs from what is typed there. */
  protected readonly editDiffs = computed(() => {
    const i = this.inv();
    this.eNumberNow(); this.eDateNow(); this.editing();
    return i ? eInvoiceDifferences(this.eQr(), i, this.eNumber.value.trim() || i.suggestedInvoiceNumber || '', this.eDate.value || i.invoiceDate) : [];
  });
  /** The same for the saved proforma: a charge edited after the IRN was generated shows up here. */
  protected readonly savedDiffs = computed(() => {
    const i = this.inv();
    return i ? eInvoiceDifferences(i.signedQr, i, i.plannedInvoiceNumber || i.suggestedInvoiceNumber || '', i.invoiceDate) : [];
  });
  protected readonly eRemarks = new FormControl<string>('', { nonNullable: true });
  protected readonly proof = signal<File | null>(null);
  protected readonly methodOpts = METHOD_OPTS;
  protected readonly amount = new FormControl<number | null>(null, [Validators.required, Validators.min(0.01)]);
  protected readonly paidOn = new FormControl<string>(new Date().toISOString().slice(0, 10), { nonNullable: true });
  protected readonly method = new FormControl<string>('BANK_TRANSFER', { nonNullable: true });
  protected readonly reference = new FormControl<string>('', { nonNullable: true });
  protected readonly statusLabel = computed(() => INVOICE_STATUS_LABELS[this.inv()!.status]);
  protected readonly canPay = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_UPDATE'] }));
  protected readonly canApprove = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_UPDATE'] }));
  protected readonly emailLabel = computed(() => EMAIL_LABELS[this.inv()!.emailStatus]);
  protected readonly canCancel = computed(() => this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN], permissions: ['CUSTOMER_BILLING_DELETE'] }));

  ngOnInit(): void {
    this.companyProfile.get().subscribe({ next: (c) => this.letterhead.set(c), error: () => this.letterhead.set(null) });
    this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Billing', route: '/business-customer/billing' }, { label: 'Invoice' }]);
    this.load();
    // Date changed on Edit: the number follows it (FY and month), unless the series was typed by hand.
    // A new date suggests the next number of that date's month (the series starts again every month: a December date gives
    // 2026-27/DEC/159, a January one 2026-27/JAN/002). A number typed for the same month is kept.
    this.eDate.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((d) => {
      if (!this.editing() || !d || (this.numberTyped && seriesMonthMatches(this.eNumber.value, d))) return;
      this.billing.nextNumber(d).subscribe({ next: (r) => {
        this.eNumber.setValue(r.invoiceNumber, { emitEvent: false });
        this.numberTyped = false;
      } });
    });
    this.eNumber.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => { this.numberTyped = true; });
  }

  private numberTyped = false;

  private load(): void {
    this.billing.invoice(this.id).subscribe({
      next: (i) => {
        this.set(i); this.loading.set(false);
        if (i.emailStatus === 'SENDING') this.followMail();
        // A proforma follows its bookings: pick up any edit made since it was generated.
        if (i.proforma && i.status !== 'CANCELLED' && this.canApprove()) this.refresh(false);
      },
      error: () => { this.inv.set(null); this.loading.set(false); }
    });
  }

  protected refresh(announce: boolean): void {
    this.refreshing.set(true);
    this.billing.refresh(this.id).subscribe({
      next: (i) => { this.refreshing.set(false); this.set(i); if (announce) this.notify.success('Proforma updated from its bookings.'); },
      error: (e) => { this.refreshing.set(false); if (announce) this.notify.error(e?.error?.message ?? 'Could not refresh the proforma.'); }
    });
  }

  /** Edit opens with the final number and date filled in: the one chosen before, else the next in the series. */
  protected openEdit(): void {
    const i = this.inv();
    if (!i) return;
    this.eDate.setValue(i.invoiceDate, { emitEvent: false });
    this.eNumber.setValue(i.plannedInvoiceNumber || i.suggestedInvoiceNumber || '', { emitEvent: false });
    this.numberTyped = !!i.plannedInvoiceNumber;
    this.eCredit.setValue(i.creditDays ?? 0);
    this.ePo.setValue(i.poNumber ?? '');
    this.ePoDate.setValue(i.poDate ?? '');
    this.eVendor.setValue(i.vendorCode ?? '');
    this.eIrn.setValue(i.irn ?? '');
    this.eAckNo.setValue(i.ackNo ?? '');
    this.eAckDate.setValue(i.ackDate ?? '');
    this.eQr.set(i.signedQr ?? null);
    this.eRemarks.setValue(i.remarks ?? '');
    this.editing.set(true);
  }

  /** The portal's JSON file or a picture of its QR code: fills the IRN, Ack No., Ack Date and the QR code. Saved with Save. */
  protected async readEInvoice(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';   // the same file can be chosen again
    if (!file) return;
    try {
      const e = await readEInvoiceFile(file, this.eNumber.value.trim());
      // A picture has no Ack No.: one typed for the same IRN stays, one of another IRN does not.
      const same = this.eIrn.value.replace(/\s+/g, '').toLowerCase() === e.irn.toLowerCase();
      this.eIrn.setValue(e.irn);
      if (e.ackNo || !same) this.eAckNo.setValue(e.ackNo ?? '');
      if (e.ackDate || !same) this.eAckDate.setValue(e.ackDate ?? '');
      this.eQr.set(e.signedQr);
      this.notify.success(e.ackNo ? 'E-invoice details filled in. Check them and save.' : 'QR code read. Type the Ack No. and save.');
    } catch (err) {
      this.notify.error((err as Error).message);
    }
  }

  protected saveEdit(): void {
    // Copied from the portal or a PDF it can carry spaces; the box is longer than 64 so none of the code is cut off.
    const irn = this.eIrn.value.replace(/\s+/g, '');
    if (!/^[0-9A-Za-z]{0,64}$/.test(irn)) {
      this.notify.error(`The IRN can have letters and numbers only, at most 64 (this one has ${irn.length} characters).`);
      return;
    }
    const qr = this.eQr();
    if (qr && readSignedQr(qr)?.irn.toLowerCase() !== irn.toLowerCase()) {
      this.notify.error('The QR code belongs to a different IRN. Add the e-invoice file again, or remove the QR code.');
      return;
    }
    this.savingEdit.set(true);
    this.billing.updateProforma(this.id, {
      invoiceNumber: this.eNumber.value.trim() || null, invoiceDate: this.eDate.value || null,
      creditDays: this.eCredit.value == null ? null : Number(this.eCredit.value),
      poNumber: this.ePo.value.trim() || null, poDate: this.ePoDate.value || null,
      vendorCode: this.eVendor.value.trim() || null, remarks: this.eRemarks.value.trim() || null,
      irn: irn || null, ackNo: this.eAckNo.value.trim() || null, ackDate: this.eAckDate.value || null,
      signedQr: qr
    }).subscribe({
      next: (i) => { this.savingEdit.set(false); this.editing.set(false); this.set(i); this.notify.success('Proforma updated.'); },
      error: (e) => { this.savingEdit.set(false); this.notify.error(e?.error?.message ?? 'Could not save the proforma.'); }
    });
  }

  private set(i: Invoice): void {
    this.inv.set(i);
    this.amount.setValue(i.balance > 0 ? i.balance : null);
  }

  protected methodLabel(m: PaymentMethod): string { return PAYMENT_METHOD_LABELS[m] ?? m; }
  protected back(): void { this.router.navigate(['/business-customer/billing']); }
  protected print(): void { window.print(); }

  /** Everything on this invoice as one Excel file, named after its number ("2026-27-DEC-105.xlsx"). */
  protected downloadExcel(): void {
    const i = this.inv();
    if (!i || this.downloading()) return;
    this.downloading.set(true);
    this.billing.excel(i.id).subscribe({
      next: (b) => { this.downloading.set(false); saveBlob(b, `${i.invoiceNumber.replace(/[^A-Za-z0-9-]+/g, '-')}.xlsx`); },
      error: (e) => {
        this.downloading.set(false);
        void blobErrorMessage(e, 'The Excel file could not be downloaded. Please try again.').then((m) => this.notify.error(m));
      }
    });
  }

  /** Uploads the chosen proof (if any) first, then records the receipt — `full` takes the whole balance. */
  protected pay(full: boolean): void {
    if (!full) {
      this.amount.markAsTouched();
      if (this.amount.invalid) return;
    }
    this.paying.set(true);
    const file = this.proof();
    const send = (proofUrl: string | null, proofName: string | null) => {
      const common = {
        paidOn: this.paidOn.value || null, method: this.method.value as PaymentMethod,
        reference: this.reference.value.trim() || null, proofUrl, proofName
      };
      const call = full ? this.billing.markPaid(this.id, common) : this.billing.pay(this.id, { ...common, amount: Number(this.amount.value) });
      call.subscribe({
        next: (i) => {
          this.paying.set(false); this.reference.setValue(''); this.proof.set(null); this.set(i);
          this.notify.success(full ? 'Invoice marked as paid.' : 'Payment recorded.');
        },
        error: (e) => { this.paying.set(false); this.notify.error(e?.error?.message ?? 'Could not record the payment.'); }
      });
    };
    if (!file) { send(null, null); return; }
    this.billing.uploadProof(this.id, file).subscribe({
      next: (up) => send(up.url, up.name),
      error: (e) => { this.paying.set(false); this.notify.error(e?.error?.message ?? 'Could not upload the proof file.'); }
    });
  }

  protected attach(p: InvoicePayment, file: File | undefined): void {
    if (!file) return;
    this.billing.uploadProof(this.id, file).subscribe({
      next: (up) => this.billing.attachProof(this.id, p.id, up.url, up.name).subscribe({
        next: (i) => { this.set(i); this.notify.success('Proof attached.'); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not attach the proof.')
      }),
      error: (e) => this.notify.error(e?.error?.message ?? 'Could not upload the proof file.')
    });
  }

  protected reverse(p: InvoicePayment): void {
    this.confirm.confirm({
      title: 'Reverse this payment?', message: `₹${p.amount} will go back on the balance and the invoice status will follow.`,
      confirmLabel: 'Reverse payment', danger: true
    }).subscribe((ok) => {
      if (!ok) return;
      this.billing.reversePayment(this.id, p.id).subscribe({
        next: (i) => { this.set(i); this.notify.success('Payment reversed.'); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not reverse the payment.')
      });
    });
  }

  /** "Create invoice": the proforma becomes the final tax invoice under its number (e-mailed only when Company Settings says so). */
  protected approve(): void {
    const i = this.inv();
    this.confirm.confirm({
      title: 'Create the final invoice?',
      message: `Proforma ${i?.invoiceNumber} becomes tax invoice ${i?.suggestedInvoiceNumber ?? ''} dated ${i?.invoiceDate}. `
        + 'A final invoice cannot be edited afterwards.',
      confirmLabel: 'Create invoice'
    }).subscribe((ok) => {
      if (!ok) return;
      this.approving.set(true);
      this.editing.set(false);
      this.billing.approve(this.id).subscribe({
        next: (r) => { this.approving.set(false); this.set(r);
          this.notify.success(r.emailStatus === 'SENT' ? `Invoice ${r.invoiceNumber} created and e-mailed to ${r.emailTo}.`
            : r.emailStatus === 'NOT_SENT' ? `Invoice ${r.invoiceNumber} created.`
            : `Invoice ${r.invoiceNumber} created. ${EMAIL_LABELS[r.emailStatus]}${r.emailError ? ' — ' + r.emailError : ''}`); },
        error: (e) => { this.approving.set(false); this.notify.error(e?.error?.message ?? 'Could not create the invoice.'); }
      });
    });
  }

  /** "Send mail": the box with To, Cc, the files to attach and the preview. */
  protected sendMail(): void {
    const i = this.inv();
    if (!i) return;
    this.dialog.open<SendMailDialog, SendMailData, Invoice | undefined>(SendMailDialog,
      { data: { id: i.id, invoiceNumber: i.invoiceNumber }, autoFocus: false, panelClass: 'app-dialog', maxWidth: '95vw' }).afterClosed().subscribe((sent) => {
      if (!sent) return;
      this.set(sent);
      if (sent.emailStatus === 'SENDING') this.followMail();
    });
  }

  /** The mail goes out in the background: shows on the page, and says once, how it ended. */
  private followMail(): void {
    this.billing.watchMails([this.id]).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(([s]) => {
      if (!s) return;
      this.inv.update((i) => i && { ...i, emailStatus: s.emailStatus, emailTo: s.emailTo, emailSentAt: s.emailSentAt, emailError: s.emailError });
      if (s.emailStatus === 'SENT') this.notify.success(`Mail sent to ${s.emailTo}.`);
      if (s.emailStatus === 'FAILED') this.notify.error(`The mail was not sent: ${s.emailError ?? 'please try again.'}`);
    });
  }

  /** ✎ on a proforma line (IS015): edit its booking in a small form; saving changes the booking and this proforma follows. */
  protected editLine(line: InvoiceLine, again: Pick<LineEditData, 'values' | 'error'> = {}): void {
    this.dialog.open<ProformaLineEditDialog, LineEditData, LineEditResult | undefined>(ProformaLineEditDialog,
      { data: { line, tax: this.inv()?.tax, returnUrl: this.returnUrl, ...again }, autoFocus: false, panelClass: 'app-dialog' }).afterClosed().subscribe((r) => {
      if (!r) return;
      this.billing.editLineBooking(this.id, line.id, r.body).subscribe({
        next: (i) => { this.set(i); this.notify.success(`Booking ${line.shipmentNumber} updated; the proforma follows it.`); },
        // Refused (e.g. past the company's amount limits): the form opens again with what was typed and the reason.
        error: (e) => this.editLine(line, { values: r.values, error: e?.error?.message ?? 'Could not update the booking.' })
      });
    });
  }

  /** ✕ on a proforma line: the shipment comes off this proforma and is billed on a later invoice. */
  protected removeLine(line: InvoiceLine): void {
    this.confirm.confirm({
      title: `Remove ${line.shipmentNumber} from this proforma?`,
      message: 'It becomes unbilled again and goes on a later invoice. The totals and GST are worked out again.',
      confirmLabel: 'Remove shipment', danger: true
    }).subscribe((ok) => {
      if (!ok) return;
      this.billing.removeLine(this.id, line.id).subscribe({
        next: (i) => { this.set(i); this.notify.success(`${line.shipmentNumber} removed from the proforma.`); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not remove the shipment.')
      });
    });
  }

  protected cancel(): void {
    this.confirm.confirm({
      title: 'Cancel this invoice?', message: 'Its bookings become billable again, and a final invoice\'s number is given to the next invoice. An invoice with payments recorded cannot be cancelled.',
      confirmLabel: 'Cancel invoice', danger: true
    }).subscribe((ok) => {
      if (!ok) return;
      this.billing.cancel(this.id).subscribe({
        next: (i) => { this.set(i); this.notify.success('Invoice cancelled.'); },
        error: (e) => this.notify.error(e?.error?.message ?? 'Could not cancel the invoice.')
      });
    });
  }
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** True when a series number (2026-27/DEC/159) is for the month of {@code date} (yyyy-MM-dd). */
export function seriesMonthMatches(number: string, date: string): boolean {
  const m = /^\d{4}-\d{2}\/([A-Za-z]{3})\//.exec((number ?? '').trim());
  const month = Number(date?.slice(5, 7));
  return !!m && month >= 1 && month <= 12 && m[1].toUpperCase() === MONTHS[month - 1];
}
