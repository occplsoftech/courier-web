import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable, of, switchMap } from 'rxjs';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { NotificationService } from '@core/services/notification.service';
import {
  CashHandover, CashHandoverKind, CashHandoverMode, ExpenseCategory, HandoverRecipient, ShipmentDue, SubmitCashHandoverRequest,
  UserPerformanceService
} from './user-performance.service';

/** What cash in hand may be spent on (V206), in the order shown. */
export const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'PETROL', label: 'Petrol / Fuel' },
  { value: 'REFRESHMENTS', label: 'Tea & Refreshments' },
  { value: 'STATIONERY', label: 'Stationery' },
  { value: 'LOCAL_CONVEYANCE', label: 'Local Conveyance' },
  { value: 'REPAIRS', label: 'Repairs & Maintenance' },
  { value: 'UTILITIES', label: 'Electricity / Phone' },
  { value: 'OTHER', label: 'Other' }
];

/** Everyday spends approved on the spot by the backend (owner, 2026-12-09). */
export const AUTO_APPROVED_EXPENSES: ReadonlySet<ExpenseCategory> = new Set<ExpenseCategory>(['PETROL', 'REFRESHMENTS']);

export const HANDOVER_MODES: { value: CashHandoverMode; label: string }[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_DEPOSIT', label: 'Bank deposit' },
  { value: 'UPI', label: 'UPI' }
];

export interface CashHandoverDialogData {
  branchId: string | null;
  /** Set when a company-wide user has not picked a branch yet: the dialog asks for one. */
  branchOptions?: { value: string; label: string }[];
  /** The signed-in user's cash not yet handed over (approved) nor already sent for approval. */
  outstanding: number;
  today: string;
  /** EXPENSE: money spent from the cash in hand for the branch (petrol, tea ...). Default HANDOVER. */
  kind?: CashHandoverKind;
}

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * The signed-in user hands over their collected cash: amount (prefilled with what they still hold), how, when, and a
 * proof image — deposit slip, UPI screenshot or a photo of the counted cash. Uploads the image, then submits; the
 * branch manager / accounts desk approves it after viewing the proof. Closes with the submitted handover.
 * With {@code kind: 'EXPENSE'} (V206) it records money spent from that cash for the branch instead: what on (category),
 * amount, date, an optional bill photo and a note (required for Other); the accounts desk or a company admin approves.
 */
@Component({
  selector: 'app-cash-handover-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, DecimalPipe, UiInput, UiButton],
  template: `
    <div class="md">
      @if (expense) {
        <h2 class="text-h2">Add expense</h2>
        <p class="text-caption">Money you spent from the ₹{{ data.outstanding | number: '1.2-2' }} cash you hold, for the branch.
          Petrol / fuel and tea &amp; refreshments are approved at once; anything else waits for the accounts desk or a
          company admin. Once approved it comes off your outstanding cash.</p>
      } @else {
        <h2 class="text-h2">Hand over cash</h2>
        <p class="text-caption">You hold ₹{{ data.outstanding | number: '1.2-2' }} not yet handed over.
          @if (toColleague()) { {{ toName() }} approves it once they have the cash; it then moves from your outstanding cash to theirs. }
          @else { Attach proof — your branch manager or the accounts desk approves it after checking. }</p>
      }
      <form [formGroup]="form" (ngSubmit)="save()" class="md__form">
        <label class="amt">
          <span class="fld__l">Amount<i>*</i></span>
          <div class="amt__wrap" [class.amt__wrap--err]="invalid('amount')">
            <span class="amt__cur">₹</span>
            <input class="amt__i" type="number" min="0.01" step="0.01" formControlName="amount" placeholder="0.00"
                   aria-label="Amount" />
          </div>
          @if (invalid('amount')) { <span class="fld__err">Enter an amount greater than zero.</span> }
          @if (overOutstanding()) {
            <span class="fld__warn">More than the ₹{{ data.outstanding | number: '1.2-2' }} you hold — check before sending.</span>
          }
        </label>
        @if (askBranch) {
          <label class="fld">
            <span class="fld__l">Branch<i>*</i></span>
            <select formControlName="branchId" aria-label="Branch">
              <option value="">Choose a branch</option>
              @for (b of data.branchOptions; track b.value) { <option [value]="b.value">{{ b.label }}</option> }
            </select>
            @if (invalid('branchId')) { <span class="fld__err">Choose the branch.</span> }
          </label>
        }
        @if (!expense) {
          <label class="fld">
            <span class="fld__l">Hand over to</span>
            <select formControlName="toUserId" aria-label="Hand over to" data-to-user>
              <option value="">Branch desk (manager / accounts approve)</option>
              @for (u of recipients(); track u.userId) { <option [value]="u.userId">{{ u.name }}</option> }
            </select>
          </label>
        }
        <div class="row2">
          @if (expense) {
            <label class="fld">
              <span class="fld__l">Spent on<i>*</i></span>
              <select formControlName="category" aria-label="Spent on">
                <option value="">Choose</option>
                @for (k of categories; track k.value) { <option [value]="k.value">{{ k.label }}</option> }
              </select>
              @if (invalid('category')) { <span class="fld__err">Choose what the money was spent on.</span> }
              @if (autoApproved()) { <span class="fld__hint" data-auto-approved>Approved automatically — no approval needed.</span> }
            </label>
          } @else {
            <label class="fld">
              <span class="fld__l">Mode<i>*</i></span>
              <select formControlName="mode" aria-label="Mode">
                @for (m of modes; track m.value) { <option [value]="m.value">{{ m.label }}</option> }
              </select>
            </label>
          }
          <label class="fld">
            <span class="fld__l">Date<i>*</i></span>
            <input type="date" formControlName="handoverDate" [max]="data.today" [attr.aria-label]="expense ? 'Expense date' : 'Handover date'" />
          </label>
        </div>
        @if (!expense) {
          <label class="fld">
            <span class="fld__l">Shipment no.</span>
            <div class="shp">
              <input formControlName="shipmentNumber" aria-label="Shipment number" data-shipment
                     placeholder="Optional — for a shipment whose payment is pending" (blur)="checkShipment()"
                     (keydown.enter)="$event.preventDefault(); checkShipment()" />
              @if (dueChecking()) { <span class="text-caption">Checking…</span> }
            </div>
            @if (due()) {
              <span class="fld__ok" data-shipment-due>₹{{ due()!.amount | number: '1.2-2' }} due on {{ due()!.shipmentNumber }} —
                marked <b>Paid</b> once this handover is approved.</span>
            }
            @if (dueError()) { <span class="fld__err" data-shipment-error>{{ dueError() }}</span> }
          </label>
          <app-input [control]="c('reference')" label="Reference" [maxLength]="100"
                     [placeholder]="form.value.mode === 'CASH' ? 'Optional' : 'Deposit slip no. / UPI UTR'" />
        }

        <div class="proof">
          <span class="fld__l">{{ expense ? 'Bill photo' : 'Proof image' }}@if (proofRequired()) {<i>*</i>}</span>
          <span class="text-caption">{{ proofHint() }}</span>
          <label class="proof__pick" [class.proof__pick--err]="proofError()">
            <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" [attr.aria-label]="expense ? 'Bill photo' : 'Proof image'"
                   (change)="onProof($event)" />
            @if (preview()) {
              <img [src]="preview()" alt="Selected proof" class="proof__img" />
            } @else {
              <span class="proof__empty">Tap to choose or take a photo</span>
            }
          </label>
          @if (file()) { <span class="text-caption">{{ file()!.name }}</span> }
          @if (proofError()) { <span class="fld__err">{{ proofError() }}</span> }
        </div>

        <app-input [control]="c('remarks')" [label]="expense ? 'Note' : 'Remarks'" [maxLength]="500"
                   [placeholder]="expense ? (otherChosen() ? 'What was it for? (required for Other)' : 'Optional, e.g. bike MH12 AB 1234') : 'Optional note'" />
        @if (expense && otherChosen() && invalid('remarks')) { <span class="fld__err">Write what the money was spent on.</span> }
        <div class="md__actions">
          <app-button variant="stroked" (pressed)="ref.close(null)">Cancel</app-button>
          <app-button type="submit" icon="send" [loading]="busy()">{{ autoApproved() ? 'Save expense' : 'Send for approval' }}</app-button>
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
    .fld__ok { font:500 15px var(--font-sans); color:var(--success, #047857); }
    .fld__hint { font:500 15px var(--font-sans); color:var(--success, #047857); }
    .fld__warn { font:500 15px var(--font-sans); color:var(--warning, #b45309); }
    .amt__wrap { display:flex; align-items:center; gap:8px; height:46px; padding:0 14px; background:var(--surface);
      border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .amt__wrap:focus-within { border-color:var(--brand-500); box-shadow:0 0 0 3px var(--brand-100); }
    .amt__wrap--err { border-color:var(--danger); }
    .amt__cur { font:600 16px var(--font-sans); color:var(--content-muted); }
    .amt__i { border:0; outline:0; background:transparent; flex:1; font:700 23px var(--font-sans); color:var(--content-fg); }
    .proof__pick { position:relative; display:flex; align-items:center; justify-content:center; min-height:120px;
      border:1px dashed var(--surface-border); border-radius:var(--r-field); background:var(--surface); cursor:pointer; overflow:hidden; }
    .proof__pick--err { border-color:var(--danger); }
    .proof__pick input { position:absolute; inset:0; opacity:0; cursor:pointer; }
    .proof__img { max-height:200px; max-width:100%; object-fit:contain; }
    .proof__empty { font:500 15px var(--font-sans); color:var(--content-muted); }
    @media (max-width: 520px) { .row2 { grid-template-columns:1fr; } }
  `]
})
export class CashHandoverDialog implements OnInit, OnDestroy {
  readonly ref = inject(MatDialogRef<CashHandoverDialog>);
  readonly data = inject<CashHandoverDialogData>(MAT_DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly service = inject(UserPerformanceService);
  private readonly notify = inject(NotificationService);

  readonly busy = signal(false);
  readonly file = signal<File | null>(null);
  readonly preview = signal<string | null>(null);
  readonly proofError = signal<string | null>(null);
  protected readonly modes = HANDOVER_MODES;
  protected readonly categories = EXPENSE_CATEGORIES;
  /** Recording money spent from cash in hand, rather than handing cash over. */
  protected readonly expense = this.data.kind === 'EXPENSE';
  /** A company-wide user with no branch chosen picks one here. */
  protected readonly askBranch = !this.data.branchId && !!this.data.branchOptions;

  protected readonly form: FormGroup = this.fb.group({
    // A handover starts with everything held; an expense with nothing.
    amount: [!this.expense && this.data.outstanding > 0 ? Math.round(this.data.outstanding * 100) / 100 : null,
      [Validators.required, Validators.min(0.01)]],
    branchId: [this.data.branchId ?? '', this.askBranch ? Validators.required : []],
    category: ['' as ExpenseCategory | '', this.expense ? Validators.required : []],
    mode: ['CASH' as CashHandoverMode, Validators.required],
    handoverDate: [this.data.today, Validators.required],
    reference: ['', Validators.maxLength(100)],
    remarks: ['', Validators.maxLength(500)],
    toUserId: [''],
    shipmentNumber: ['', Validators.maxLength(40)]
  });
  /** The shipment named, checked with the server (V232); null until checked. */
  protected readonly due = signal<ShipmentDue | null>(null);
  protected readonly dueError = signal<string | null>(null);
  protected readonly dueChecking = signal(false);
  private checkedNumber = '';
  /** Colleagues of the branch the cash can be handed to (V230). */
  protected readonly recipients = signal<HandoverRecipient[]>([]);

  private readonly values = signal(this.form.getRawValue());
  protected readonly overOutstanding = computed(() => {
    const amount = Number(this.values().amount);
    return amount > 0 && amount > this.data.outstanding + 0.005;
  });
  protected readonly otherChosen = computed(() => this.values().category === 'OTHER');
  protected readonly autoApproved = computed(() =>
    this.expense && AUTO_APPROVED_EXPENSES.has(this.values().category as ExpenseCategory));
  /** Handed to a colleague: they confirm it themselves, so no proof is needed. */
  protected readonly toColleague = computed(() => !this.expense && !!this.values().toUserId);
  protected readonly toName = computed(() => this.recipients().find((u) => u.userId === this.values().toUserId)?.name ?? 'They');
  protected readonly proofRequired = computed(() => !this.expense && !this.toColleague());
  protected readonly proofHint = computed(() => {
    if (this.expense) return 'Optional: a photo of the bill or receipt, when there is one.';
    if (this.toColleague()) return 'Optional: they confirm the cash themselves.';
    const mode = this.values().mode as CashHandoverMode;
    return mode === 'BANK_DEPOSIT' ? 'Photo of the stamped deposit slip.'
      : mode === 'UPI' ? 'Screenshot of the UPI payment showing the UTR.'
      : 'Photo of the counted cash, or the receipt the receiver signed.';
  });

  constructor() {
    this.form.valueChanges.subscribe(() => this.values.set(this.form.getRawValue()));
    // "Other" needs a note saying what the money went on.
    this.c('category').valueChanges.subscribe((v) => {
      this.c('remarks').setValidators(this.expense && v === 'OTHER' ? [Validators.required, Validators.maxLength(500)] : Validators.maxLength(500));
      this.c('remarks').updateValueAndValidity({ emitEvent: false });
    });
  }

  ngOnInit(): void {
    if (this.expense) return;
    this.service.handoverRecipients(this.data.branchId).subscribe({ next: (list) => this.recipients.set(list), error: () => this.recipients.set([]) });
  }

  ngOnDestroy(): void { this.revokePreview(); }

  /** Looks up the shipment named: what is due, or why it cannot be settled here. Raises the amount to cover it. */
  checkShipment(): void {
    const number = String(this.form.getRawValue().shipmentNumber ?? '').trim().toUpperCase();
    if (number === this.checkedNumber) return;
    this.checkedNumber = number;
    this.due.set(null);
    this.dueError.set(null);
    if (!number) return;
    this.dueChecking.set(true);
    this.service.shipmentDue(this.form.getRawValue().branchId || this.data.branchId, number).subscribe({
      next: (d) => {
        if (this.checkedNumber !== number) return;
        this.dueChecking.set(false);
        this.due.set(d);
        if (!(Number(this.form.getRawValue().amount) >= d.amount)) this.c('amount').setValue(d.amount);
      },
      error: (e) => {
        if (this.checkedNumber !== number) return;
        this.dueChecking.set(false);
        this.dueError.set(e?.error?.message ?? 'Could not find that shipment.');
      }
    });
  }

  protected c(name: string): FormControl { return this.form.get(name) as FormControl; }
  protected invalid(name: string): boolean { const ct = this.c(name); return ct.invalid && (ct.touched || ct.dirty); }

  onProof(event: Event): void {
    const f = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.revokePreview();
    this.file.set(null);
    if (!f) return;
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|heic)$/i.test(f.name)) {
      this.proofError.set('Choose a JPEG, PNG, WEBP or HEIC image.');
      return;
    }
    if (f.size > MAX_BYTES) {
      this.proofError.set('The image is too large; keep it under 10 MB.');
      return;
    }
    this.proofError.set(null);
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
    const proof = this.file();
    const needsProof = this.proofRequired();
    if (needsProof && !proof && !this.proofError()) this.proofError.set('Attach a proof image before sending.');
    if (this.form.invalid || (needsProof && !proof)) { this.form.markAllAsTouched(); return; }
    if (!this.expense && String(this.form.getRawValue().shipmentNumber ?? '').trim() && !this.due()) {
      this.checkShipment();
      if (!this.dueError()) this.dueError.set('Wait for the shipment to be checked, then send again.');
      return;
    }
    const v = this.form.getRawValue();
    this.busy.set(true);
    // The bill photo is optional for an expense: upload only when one was chosen.
    const uploaded$: Observable<{ url: string } | null> = proof ? this.service.uploadHandoverProof(proof) : of(null);
    uploaded$.pipe(
      switchMap((uploaded) => {
        const body: SubmitCashHandoverRequest = this.expense ? {
          branchId: v.branchId || this.data.branchId,
          amount: Number(v.amount),
          kind: 'EXPENSE',
          category: v.category as ExpenseCategory,
          handoverDate: v.handoverDate || null,
          remarks: v.remarks?.trim() || null,
          proofImageUrl: uploaded?.url ?? null
        } : {
          branchId: v.branchId || this.data.branchId,
          amount: Number(v.amount),
          mode: v.mode,
          handoverDate: v.handoverDate || null,
          reference: v.reference?.trim() || null,
          remarks: v.remarks?.trim() || null,
          proofImageUrl: uploaded?.url ?? null,
          toUserId: v.toUserId || null,
          shipmentNumber: this.due()?.shipmentNumber ?? null
        };
        return this.service.submitHandover(body);
      })
    ).subscribe({
      next: (h: CashHandover) => { this.busy.set(false); this.notify.success(h.status === 'APPROVED' ? 'Expense saved and approved.' : 'Sent for approval.'); this.ref.close(h); },
      error: (e) => {
        this.busy.set(false);
        this.notify.error(e?.error?.message ?? (this.expense ? 'Could not send the expense.' : 'Could not send the handover.'));
      }
    });
  }
}
