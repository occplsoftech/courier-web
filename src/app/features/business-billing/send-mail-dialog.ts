import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Invoice, InvoiceMailDraft } from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { blobErrorMessage, saveBlob } from '@shared/utils/blob-download.util';
import { BusinessBillingService } from './business-billing.service';

export interface SendMailData { id: string; invoiceNumber: string; }

/** The addresses in a box, separated by commas, semicolons or spaces; {@code wrong} = the first that is not an e-mail address. */
export function mailAddresses(typed: string): { list: string[]; wrong?: string } {
  const list = [...new Set(typed.split(/[,;\s]+/).filter(Boolean))];
  return { list, wrong: list.find((a) => !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(a)) };
}

/**
 * "Send mail" on the invoice page: To (the customer's e-mail), Cc (the daily booking e-mail's) and the standard subject, all of which can
 * be changed, which files go with it, and the e-mail and its files as the customer will get them. Closes with the invoice once sent.
 */
@Component({
  selector: 'app-send-mail-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, MatIconModule, UiButton, UiInput, UiLoader],
  template: `
    <form class="smd" [formGroup]="form" (ngSubmit)="send()">
      <h2 class="text-h2">Send mail — {{ data.invoiceNumber }}</h2>
      @if (draft(); as d) {
        <div class="smd__body">
        <app-input [control]="form.controls.to" label="To" [required]="true" placeholder="name@company.com" />
        @if (!d.to) { <p class="text-caption smd__note">This customer has no e-mail address saved. Type one here.</p> }
        <app-input [control]="form.controls.cc" label="Cc" placeholder="Separate addresses with a comma" />
        <app-input [control]="form.controls.subject" label="Subject" [maxLength]="200" />
        <fieldset class="smd__files">
          <legend>Attach</legend>
          <div><label><input type="checkbox" [formControl]="form.controls.pdf" /> PDF</label>
            <button type="button" class="smd__link" [disabled]="!!opening()" (click)="openFile('pdf')">{{ opening() === 'pdf' ? 'Opening…' : 'Preview PDF' }}</button></div>
          <div><label><input type="checkbox" [formControl]="form.controls.excel" /> Excel</label>
            <button type="button" class="smd__link" [disabled]="!!opening()" (click)="openFile('excel')">{{ opening() === 'excel' ? 'Downloading…' : 'Download Excel to check' }}</button></div>
        </fieldset>
        <h3 class="smd__h">Preview</h3>
        <section class="smd__preview" aria-label="Mail preview">
          <dl><dt>To</dt><dd>{{ value().to || '—' }}</dd>
            @if (value().cc) { <dt>Cc</dt><dd>{{ value().cc }}</dd> }
            <dt>Subject</dt><dd><strong>{{ value().subject || d.subject }}</strong></dd>
            <dt>Files</dt><dd>{{ files() || 'None' }}</dd></dl>
          <iframe title="Mail preview" sandbox="" [srcdoc]="body()"></iframe>
        </section>
        </div>
      } @else if (!error()) { <app-loader [minHeight]="240" caption="Loading…" /> }
      @if (error()) { <p class="smd__err" role="alert">{{ error() }}</p> }
      <div class="smd__actions">
        <app-button variant="stroked" type="button" (pressed)="ref.close()">Cancel</app-button>
        @if (draft()) { <app-button type="submit" icon="send" [loading]="sending()">Send</app-button> }
      </div>
    </form>
  `,
  styles: [`
    /* The box stays within the screen: its middle scrolls, the title and the buttons stay in view. */
    .smd { box-sizing:border-box; padding:24px; width:760px; max-width:100%; max-height:92vh; display:flex; flex-direction:column; gap:14px; }
    .smd__body { display:flex; flex-direction:column; gap:14px; min-height:0; overflow-y:auto; margin:0 -8px; padding:2px 8px; }
    .smd__h { margin:4px 0 -6px; font:600 15px var(--font-sans); }
    .smd__note { margin:-8px 0 0; }
    .smd__files { display:flex; flex-wrap:wrap; gap:10px 32px; margin:0; padding:10px 14px; border:1px solid var(--surface-border); border-radius:var(--r-field);
      font:500 15px var(--font-sans); } .smd__files legend { padding:0 4px; } .smd__files div { display:flex; align-items:center; gap:12px; }
    .smd__files label { display:flex; align-items:center; gap:8px; cursor:pointer; } .smd__files input { width:18px; height:18px; }
    .smd__link { border:0; background:none; padding:4px 0; color:var(--brand-700); font:600 14px var(--font-sans); cursor:pointer; text-decoration:underline; }
    .smd__link:disabled { opacity:.6; cursor:default; }
    .smd__preview { flex:none; border:1px solid var(--surface-border); border-radius:var(--r-field); overflow:hidden; }
    .smd__preview dl { display:grid; grid-template-columns:auto 1fr; gap:4px 14px; margin:0; padding:10px 14px; background:var(--surface-muted); font:400 14px var(--font-sans); }
    .smd__preview dt { color:var(--content-muted); } .smd__preview dd { margin:0; overflow-wrap:anywhere; }
    .smd__preview iframe { display:block; width:100%; height:340px; border:0; background:#fff; }
    .smd__err { margin:0; color:var(--danger); font:500 14px var(--font-sans); }
    .smd__actions { display:flex; justify-content:flex-end; gap:10px; }
  `]
})
export class SendMailDialog {
  readonly ref = inject(MatDialogRef<SendMailDialog, Invoice | undefined>);
  readonly data = inject<SendMailData>(MAT_DIALOG_DATA);
  private readonly billing = inject(BusinessBillingService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly form = new FormGroup({
    to: new FormControl('', { nonNullable: true }), cc: new FormControl('', { nonNullable: true }), subject: new FormControl('', { nonNullable: true }),
    pdf: new FormControl(true, { nonNullable: true }), excel: new FormControl(false, { nonNullable: true })
  });
  protected readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.value });
  protected readonly draft = signal<InvoiceMailDraft | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly sending = signal(false);
  protected readonly opening = signal<'pdf' | 'excel' | null>(null);
  private readonly fileName = this.data.invoiceNumber.replace(/[^A-Za-z0-9-]+/g, '-');
  protected readonly files = computed(() =>
    [this.value().pdf && `${this.fileName}.pdf`, this.value().excel && `${this.fileName}.xlsx`].filter(Boolean).join(', '));
  /** The server's own HTML, with names escaped there; the sandboxed frame runs no script, so its styles may be kept. */
  protected readonly body = computed(() => this.sanitizer.bypassSecurityTrustHtml(this.draft()?.html ?? ''));

  constructor() {
    this.billing.mailDraft(this.data.id).subscribe({
      next: (d) => { this.draft.set(d); this.form.patchValue({ to: d.to, cc: d.cc, subject: d.subject }); },
      error: (e) => this.error.set(e?.error?.message ?? 'The mail could not be prepared. Please try again.')
    });
  }

  /** The PDF opens in a new tab; the Excel file is downloaded, as browsers cannot show it. */
  protected openFile(kind: 'pdf' | 'excel'): void {
    // Opened at once: a tab opened after the download is blocked as a pop-up.
    const tab = kind === 'pdf' ? window.open('', '_blank') : null;
    this.opening.set(kind);
    this.error.set(null);
    (kind === 'pdf' ? this.billing.pdf(this.data.id) : this.billing.excel(this.data.id)).subscribe({
      next: (b) => {
        this.opening.set(null);
        if (!tab) { saveBlob(b, `${this.fileName}.${kind === 'pdf' ? 'pdf' : 'xlsx'}`); return; }
        const url = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
        tab.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: (e) => {
        this.opening.set(null);
        tab?.close();
        void blobErrorMessage(e, 'The file could not be opened. Please try again.').then((m) => this.error.set(m));
      }
    });
  }

  send(): void {
    if (this.sending() || !this.draft()) return;
    const v = this.form.getRawValue();
    const to = mailAddresses(v.to);
    const cc = mailAddresses(v.cc);
    const wrong = to.wrong ?? cc.wrong;
    if (!to.list.length) { this.error.set('Enter the e-mail address to send to.'); return; }
    if (wrong) { this.error.set(`"${wrong}" is not an e-mail address.`); return; }
    this.error.set(null);
    this.sending.set(true);
    this.ref.disableClose = true;
    this.billing.sendMail(this.data.id, { to: to.list, cc: cc.list, subject: v.subject.trim(), pdf: v.pdf, excel: v.excel }).subscribe({
      next: (i) => this.ref.close(i),
      error: (e) => {
        this.sending.set(false);
        this.ref.disableClose = false;
        this.error.set(e?.error?.message ?? 'The mail could not be sent. Please try again.');
      }
    });
  }
}
