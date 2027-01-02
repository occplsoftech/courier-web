import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { EMAIL_LABELS, InvoiceMailState } from '@core/models/customer-invoice.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { BusinessBillingService } from './business-billing.service';
import { mailAddresses } from './send-mail-dialog';

export interface SendMailsData { ids: string[]; }
interface Row { id: string; invoiceNumber: string; customerName?: string | null; subject: string; to: FormControl<string>; }

/**
 * "Send mail" for the invoices ticked in the list: one e-mail per invoice to its own customer, with the same Cc and kinds of file. The
 * mails go out in the background; the box shows how each is doing and can be closed meanwhile. Closes with true once they were sent off.
 */
@Component({
  selector: 'app-send-mails-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, MatIconModule, UiButton, UiInput, UiLoader],
  template: `
    <form class="sms" [formGroup]="form" (ngSubmit)="send()">
      <div><h2 class="text-h2">{{ sent() ? 'Sending mails' : 'Send mail' }} — {{ rows().length }} invoice(s)</h2>
        <p class="text-caption sms__p">{{ sent() ? progress() : 'Each invoice goes in its own mail, to its own customer.' }}</p></div>
      @if (loaded()) {
        <div class="sms__body">
          @if (!sent()) {
            <app-input [control]="cc" label="Cc (on every mail)" placeholder="Separate addresses with a comma" />
            <fieldset class="sms__files"><legend>Attach</legend>
              <label><input type="checkbox" [formControl]="pdf" /> PDF</label>
              <label><input type="checkbox" [formControl]="excel" /> Excel</label></fieldset>
          }
          <div class="sms__tw"><table class="sms__t">
            <thead><tr><th>Invoice</th><th>To</th><th>{{ sent() ? 'Status' : '' }}</th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr>
                  <td><strong>{{ r.invoiceNumber }}</strong><div class="sms__sub">{{ r.customerName || '—' }}</div></td>
                  @if (sent()) {
                    <td class="sms__to">{{ r.to.value }}</td>
                    <td [class.sms__bad]="state(r.id)?.emailStatus === 'FAILED'" [class.sms__ok]="state(r.id)?.emailStatus === 'SENT'">
                      {{ statusLabel(r.id) }}@if (state(r.id)?.emailError) { <div class="sms__sub">{{ state(r.id)!.emailError }}</div> }</td>
                  } @else {
                    <td><input class="sms__in" type="text" [formControl]="r.to" [attr.aria-label]="'To, for ' + r.invoiceNumber" placeholder="No e-mail saved: type one" /></td>
                    <td class="sms__act"><button type="button" class="sms__link" (click)="preview(r)">Preview</button>
                      <button type="button" class="sms__x" [attr.aria-label]="'Leave out ' + r.invoiceNumber" title="Leave out" (click)="leaveOut(r)"><mat-icon>close</mat-icon></button></td>
                  }
                </tr>
              }
            </tbody>
          </table></div>
          @if (!sent() && shown(); as p) {
            <h3 class="sms__h">Preview — {{ p.row.invoiceNumber }}</h3>
            <section class="sms__preview" aria-label="Mail preview">
              <p><strong>{{ p.row.subject }}</strong></p>
              <iframe title="Mail preview" sandbox="" [srcdoc]="p.html" (load)="reveal($event)"></iframe>
            </section>
          }
        </div>
      } @else if (!error()) { <app-loader [minHeight]="200" caption="Loading…" /> }
      @if (error()) { <p class="sms__err" role="alert">{{ error() }}</p> }
      <div class="sms__actions">
        <app-button variant="stroked" type="button" [disabled]="sending()" (pressed)="ref.close(sent())">{{ sent() ? 'Close' : 'Cancel' }}</app-button>
        @if (loaded() && !sent()) { <app-button type="submit" icon="send" [loading]="sending()" [disabled]="!rows().length">Send {{ rows().length }} mail(s)</app-button> }
      </div>
    </form>
  `,
  styles: [`
    .sms { box-sizing:border-box; padding:24px; width:860px; max-width:100%; max-height:92vh; display:flex; flex-direction:column; gap:14px; }
    .sms__p { margin:4px 0 0; }
    .sms__body { display:flex; flex-direction:column; gap:14px; min-height:0; overflow-y:auto; margin:0 -8px; padding:2px 8px; }
    .sms__body > * { flex:none; }
    .sms__files { display:flex; gap:24px; margin:0; padding:10px 14px; border:1px solid var(--surface-border); border-radius:var(--r-field); font:500 15px var(--font-sans); }
    .sms__files legend { padding:0 4px; } .sms__files label { display:flex; align-items:center; gap:8px; cursor:pointer; } .sms__files input { width:18px; height:18px; }
    .sms__tw { overflow-x:auto; } .sms__t { width:100%; border-collapse:collapse; font:400 15px var(--font-sans); }
    .sms__t th { text-align:left; padding:6px 8px; color:var(--content-muted); font-weight:600; border-bottom:1px solid var(--surface-border); }
    .sms__t td { padding:8px; border-bottom:1px solid var(--surface-border); vertical-align:top; }
    .sms__sub { color:var(--content-muted); font-size:13px; } .sms__to { overflow-wrap:anywhere; } .sms__bad { color:var(--danger); font-weight:600; } .sms__ok { color:var(--success); font-weight:600; }
    .sms__in { box-sizing:border-box; width:100%; min-width:190px; height:38px; padding:0 10px; border:1px solid var(--surface-border); border-radius:var(--r-field);
      background:var(--surface-muted); color:var(--content-fg); font:400 15px var(--font-sans); }
    .sms__act { white-space:nowrap; text-align:right; width:1%; }
    .sms__link { border:0; background:none; padding:8px 4px; color:var(--brand-700); font:600 14px var(--font-sans); cursor:pointer; text-decoration:underline; }
    .sms__x { border:0; background:none; padding:4px; color:var(--content-muted); cursor:pointer; vertical-align:middle; } .sms__x mat-icon { display:block; }
    .sms__h { margin:4px 0 -6px; font:600 15px var(--font-sans); }
    .sms__preview { border:1px solid var(--surface-border); border-radius:var(--r-field); overflow:hidden; } .sms__preview p { margin:0; padding:10px 14px; background:var(--surface-muted); font:400 14px var(--font-sans); }
    .sms__preview iframe { display:block; width:100%; height:320px; border:0; background:#fff; }
    .sms__err { margin:0; color:var(--danger); font:500 14px var(--font-sans); }
    .sms__actions { display:flex; justify-content:flex-end; gap:10px; }
    @media (max-width: 640px) {
      .sms__t thead { display:none; } .sms__t tr { display:block; padding:8px 0; border-bottom:1px solid var(--surface-border); }
      .sms__t td { display:block; padding:3px 0; border:0; width:auto; } .sms__act { text-align:left; }
    }
  `]
})
export class SendMailsDialog {
  readonly ref = inject(MatDialogRef<SendMailsDialog, boolean>);
  readonly data = inject<SendMailsData>(MAT_DIALOG_DATA);
  private readonly billing = inject(BusinessBillingService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);

  readonly cc = new FormControl('', { nonNullable: true });
  readonly pdf = new FormControl(true, { nonNullable: true });
  readonly excel = new FormControl(false, { nonNullable: true });
  /** Without it the browser would submit the form itself and reload the page. */
  readonly form = new FormGroup({ cc: this.cc, pdf: this.pdf, excel: this.excel });
  readonly rows = signal<Row[]>([]);
  protected readonly loaded = signal(false);
  protected readonly sending = signal(false);
  protected readonly sent = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly shown = signal<{ row: Row; html: ReturnType<DomSanitizer['bypassSecurityTrustHtml']> } | null>(null);
  private readonly states = signal<ReadonlyMap<string, InvoiceMailState>>(new Map());
  protected readonly progress = computed(() => {
    const all = [...this.states().values()];
    const ok = all.filter((s) => s.emailStatus === 'SENT').length;
    const bad = all.filter((s) => s.emailStatus === 'FAILED').length;
    const left = this.rows().length - ok - bad;
    return `${ok} sent${bad ? `, ${bad} failed` : ''}${left ? `, ${left} to go. You can close this box; sending continues.` : '. Finished.'}`;
  });

  constructor() {
    this.billing.mailDrafts(this.data.ids).subscribe({
      next: (d) => {
        this.cc.setValue(d.cc);
        this.rows.set(d.invoices.map((i) => ({ ...i, to: new FormControl(i.to, { nonNullable: true }) })));
        this.loaded.set(true);
      },
      error: (e) => this.error.set(e?.error?.message ?? 'The mails could not be prepared. Please try again.')
    });
  }

  protected state(id: string): InvoiceMailState | undefined { return this.states().get(id); }
  protected statusLabel(id: string): string { return EMAIL_LABELS[this.state(id)?.emailStatus ?? 'SENDING']; }

  protected leaveOut(r: Row): void {
    this.rows.update((l) => l.filter((x) => x !== r));
    if (this.shown()?.row === r) this.shown.set(null);
  }

  protected preview(row: Row): void {
    this.error.set(null);
    this.billing.mailDraft(row.id).subscribe({
      // The server's own HTML, with names escaped there; the sandboxed frame runs no script.
      next: (d) => this.shown.set({ row, html: this.sanitizer.bypassSecurityTrustHtml(d.html) }),
      error: (e) => this.error.set(e?.error?.message ?? 'The preview could not be opened. Please try again.')
    });
  }

  /** The preview opens below the list, often out of sight. */
  protected reveal(e: Event): void { (e.target as HTMLElement).scrollIntoView?.({ behavior: 'smooth', block: 'end' }); }

  send(): void {
    if (this.sending() || this.sent() || !this.rows().length) return;
    const cc = mailAddresses(this.cc.value);
    if (cc.wrong) { this.error.set(`Cc: "${cc.wrong}" is not an e-mail address.`); return; }
    const invoices: { id: string; to: string[] }[] = [];
    for (const r of this.rows()) {
      const to = mailAddresses(r.to.value);
      if (!to.list.length) { this.error.set(`${r.invoiceNumber} has no e-mail address. Type one, or leave it out.`); return; }
      if (to.wrong) { this.error.set(`${r.invoiceNumber}: "${to.wrong}" is not an e-mail address.`); return; }
      invoices.push({ id: r.id, to: to.list });
    }
    this.error.set(null);
    this.sending.set(true);
    this.ref.disableClose = true;
    this.billing.sendMails({ invoices, cc: cc.list, pdf: this.pdf.value, excel: this.excel.value }).subscribe({
      next: () => {
        // Stays disableClose: Close tells the list to load the new statuses, a click outside would not.
        this.sending.set(false);
        this.sent.set(true);
        this.billing.watchMails(invoices.map((i) => i.id)).pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe((s) => this.states.set(new Map(s.map((x) => [x.id, x]))));
      },
      error: (e) => {
        this.sending.set(false);
        this.ref.disableClose = false;
        this.error.set(e?.error?.message ?? 'The mails could not be sent. Please try again.');
      }
    });
  }
}
