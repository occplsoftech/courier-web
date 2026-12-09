import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable, of, switchMap } from 'rxjs';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { NotificationService } from '@core/services/notification.service';
import { CashHandover, HandoverRecipient, UpiApp, UserPerformanceService } from './user-performance.service';

/** How the money was sent, in the order shown. */
const UPI_APPS: { value: UpiApp; label: string }[] = [
  { value: 'GOOGLE_PAY', label: 'Google Pay' },
  { value: 'PHONEPE', label: 'PhonePe' },
  { value: 'PAYTM', label: 'Paytm' },
  { value: 'OTHER_UPI', label: 'Other UPI' }
];

export interface GiveCashDialogData {
  branchId: string | null;
  /** Set when the admin has not picked a branch yet: the dialog asks for one. */
  branchOptions?: { value: string; label: string }[];
  /** Preselect this user (e.g. from their row). */
  userId?: string | null;
  today: string;
}

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * A company admin records money sent to a user by Google Pay / PhonePe / UPI (V247). Saved as approved at once; the
 * amount adds to that user's outstanding cash on the Petty Cash report. Closes with the saved entry.
 */
@Component({
  selector: 'app-give-cash-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, UiInput, UiButton],
  template: `
    <div class="md">
      <h2 class="text-h2">Money sent to user</h2>
      <p class="text-caption">Money you sent to a user by Google Pay, PhonePe or UPI. It is added to their cash in hand
        (outstanding) at once; they hand it over or spend it like any other cash.</p>
      <form [formGroup]="form" (ngSubmit)="save()" class="md__form">
        @if (askBranch) {
          <label class="fld">
            <span class="fld__l">Branch<i>*</i></span>
            <select formControlName="branchId" aria-label="Branch" (change)="loadUsers()">
              <option value="">Choose a branch</option>
              @for (b of data.branchOptions; track b.value) { <option [value]="b.value">{{ b.label }}</option> }
            </select>
            @if (invalid('branchId')) { <span class="fld__err">Choose the branch.</span> }
          </label>
        }
        <label class="fld">
          <span class="fld__l">Sent to<i>*</i></span>
          <select formControlName="userId" aria-label="Sent to" data-give-user>
            <option value="">{{ usersLoading() ? 'Loading…' : 'Choose a user' }}</option>
            @for (u of users(); track u.userId) { <option [value]="u.userId">{{ u.name }}</option> }
          </select>
          @if (invalid('userId')) { <span class="fld__err">Choose who got the money.</span> }
        </label>
        <label class="amt">
          <span class="fld__l">Amount<i>*</i></span>
          <div class="amt__wrap" [class.amt__wrap--err]="invalid('amount')">
            <span class="amt__cur">₹</span>
            <input class="amt__i" type="number" min="0.01" step="0.01" formControlName="amount" placeholder="0.00" aria-label="Amount" />
          </div>
          @if (invalid('amount')) { <span class="fld__err">Enter an amount greater than zero.</span> }
        </label>
        <div class="row2">
          <label class="fld">
            <span class="fld__l">Sent by<i>*</i></span>
            <select formControlName="app" aria-label="Sent by">
              @for (a of apps; track a.value) { <option [value]="a.value">{{ a.label }}</option> }
            </select>
          </label>
          <label class="fld">
            <span class="fld__l">Date<i>*</i></span>
            <input type="date" formControlName="givenOn" [max]="data.today" aria-label="Date sent" />
          </label>
        </div>
        <app-input [control]="c('reference')" label="UTR / transaction id" [maxLength]="100" placeholder="Optional" />
        <div class="proof">
          <span class="fld__l">Screenshot</span>
          <label class="proof__pick" [class.proof__pick--err]="proofError()">
            <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" aria-label="Screenshot" (change)="onProof($event)" />
            @if (preview()) { <img [src]="preview()" alt="Selected screenshot" class="proof__img" /> }
            @else { <span class="proof__empty">Optional — tap to choose the payment screenshot</span> }
          </label>
          @if (proofError()) { <span class="fld__err">{{ proofError() }}</span> }
        </div>
        <app-input [control]="c('remarks')" label="Remarks" [maxLength]="450" placeholder="Optional, e.g. for petrol / branch float" />
        <div class="md__actions">
          <app-button variant="stroked" (pressed)="ref.close(null)">Cancel</app-button>
          <app-button type="submit" icon="send_to_mobile" [loading]="busy()">Save</app-button>
        </div>
      </form>
    </div>
  `,
  styles: [`
    .md { padding:24px; width:500px; max-width:92vw; max-height:90vh; overflow-y:auto; display:flex; flex-direction:column; gap:8px; }
    .md__form { display:flex; flex-direction:column; gap:16px; margin-top:8px; }
    .md__actions { display:flex; justify-content:flex-end; gap:10px; margin-top:4px; }
    .row2 { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
    .fld, .amt, .proof { display:flex; flex-direction:column; gap:6px; }
    .fld__l { font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld__l i { color:var(--danger); margin-left:2px; font-style:normal; }
    .fld select, .fld input { height:46px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
    .fld__err { font:500 15px var(--font-sans); color:var(--danger); }
    .amt__wrap { display:flex; align-items:center; gap:8px; height:46px; padding:0 14px; background:var(--surface);
      border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .amt__wrap:focus-within { border-color:var(--brand-500); box-shadow:0 0 0 3px var(--brand-100); }
    .amt__wrap--err { border-color:var(--danger); }
    .amt__cur { font:600 16px var(--font-sans); color:var(--content-muted); }
    .amt__i { border:0; outline:0; background:transparent; flex:1; font:700 23px var(--font-sans); color:var(--content-fg); }
    .proof__pick { position:relative; display:flex; align-items:center; justify-content:center; min-height:96px;
      border:1px dashed var(--surface-border); border-radius:var(--r-field); background:var(--surface); cursor:pointer; overflow:hidden; }
    .proof__pick--err { border-color:var(--danger); }
    .proof__pick input { position:absolute; inset:0; opacity:0; cursor:pointer; }
    .proof__img { max-height:200px; max-width:100%; object-fit:contain; }
    .proof__empty { font:500 15px var(--font-sans); color:var(--content-muted); padding:0 12px; text-align:center; }
    @media (max-width: 520px) { .row2 { grid-template-columns:1fr; } }
  `]
})
export class GiveCashDialog implements OnInit, OnDestroy {
  readonly ref = inject(MatDialogRef<GiveCashDialog>);
  readonly data = inject<GiveCashDialogData>(MAT_DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly service = inject(UserPerformanceService);
  private readonly notify = inject(NotificationService);

  protected readonly apps = UPI_APPS;
  protected readonly askBranch = !this.data.branchId && !!this.data.branchOptions;
  readonly busy = signal(false);
  readonly users = signal<HandoverRecipient[]>([]);
  readonly usersLoading = signal(false);
  readonly file = signal<File | null>(null);
  readonly preview = signal<string | null>(null);
  readonly proofError = signal<string | null>(null);

  protected readonly form: FormGroup = this.fb.group({
    branchId: [this.data.branchId ?? '', this.askBranch ? Validators.required : []],
    userId: [this.data.userId ?? '', Validators.required],
    amount: [null as number | null, [Validators.required, Validators.min(0.01)]],
    app: ['GOOGLE_PAY' as UpiApp, Validators.required],
    givenOn: [this.data.today, Validators.required],
    reference: ['', Validators.maxLength(100)],
    remarks: ['', Validators.maxLength(450)]
  });

  ngOnInit(): void { this.loadUsers(); }
  ngOnDestroy(): void { this.revokePreview(); }

  /** The chosen branch's active users. */
  loadUsers(): void {
    const branchId = this.form.getRawValue().branchId || this.data.branchId;
    if (!branchId && this.askBranch) { this.users.set([]); return; }
    this.usersLoading.set(true);
    this.service.giveTargets(branchId || null).subscribe({
      next: (list) => {
        this.usersLoading.set(false);
        this.users.set(list);
        if (!list.some((u) => u.userId === this.form.getRawValue().userId)) this.c('userId').setValue('');
      },
      error: () => { this.usersLoading.set(false); this.users.set([]); }
    });
  }

  protected c(name: string): FormControl { return this.form.get(name) as FormControl; }
  protected invalid(name: string): boolean { const ct = this.c(name); return ct.invalid && (ct.touched || ct.dirty); }

  onProof(event: Event): void {
    const f = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.revokePreview();
    this.file.set(null);
    this.proofError.set(null);
    if (!f) return;
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|heic)$/i.test(f.name)) { this.proofError.set('Choose a JPEG, PNG, WEBP or HEIC image.'); return; }
    if (f.size > MAX_BYTES) { this.proofError.set('The image is too large; keep it under 10 MB.'); return; }
    this.file.set(f);
    this.preview.set(typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : null);
  }

  private revokePreview(): void {
    const url = this.preview();
    if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    this.preview.set(null);
  }

  save(): void {
    if (this.busy()) return;
    if (this.form.invalid || this.proofError()) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    const proof = this.file();
    this.busy.set(true);
    const uploaded$: Observable<{ url: string } | null> = proof ? this.service.uploadHandoverProof(proof) : of(null);
    uploaded$.pipe(switchMap((uploaded) => this.service.giveCash({
      branchId: v.branchId || this.data.branchId,
      userId: v.userId,
      amount: Number(v.amount),
      app: v.app,
      givenOn: v.givenOn || null,
      reference: v.reference?.trim() || null,
      remarks: v.remarks?.trim() || null,
      proofImageUrl: uploaded?.url ?? null
    }))).subscribe({
      next: (h: CashHandover) => {
        this.busy.set(false);
        const name = this.users().find((u) => u.userId === v.userId)?.name ?? 'the user';
        this.notify.success(`Added to ${name}'s cash in hand.`);
        this.ref.close(h);
      },
      error: (e) => { this.busy.set(false); this.notify.error(e?.error?.message ?? 'Could not save it.'); }
    });
  }
}
