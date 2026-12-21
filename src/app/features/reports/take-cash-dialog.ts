import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { NotificationService } from '@core/services/notification.service';
import { CashHandover, HandoverRecipient, UserPerformanceService } from './user-performance.service';

export interface TakeCashDialogData {
  branchId: string | null;
  /** Set when the admin has not picked a branch yet: the dialog asks for one. */
  branchOptions?: { value: string; label: string }[];
  /** Preselect this user (e.g. from their row). */
  userId?: string | null;
  /** What each user holds now, to show next to the amount; optional. */
  outstanding?: Record<string, number>;
  today: string;
}

/**
 * A company admin takes an amount off a user's petty cash (V279), e.g. cash handed or sent to the wrong user by
 * mistake. A reason is required. Saved as approved at once; voiding it puts the amount back. Closes with the saved entry.
 */
@Component({
  selector: 'app-take-cash-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatDialogModule, UiButton],
  template: `
    <div class="md">
      <h2 class="text-h2">Debit petty cash</h2>
      <p class="text-caption">Take an amount off a user's cash in hand, for example cash credited to the wrong user by
        mistake. It comes off their outstanding at once. To put it on the right user, use "Money sent to user" or ask them
        to hand it over.</p>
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
          <span class="fld__l">Debit from<i>*</i></span>
          <select formControlName="userId" aria-label="Debit from" data-take-user>
            <option value="">{{ usersLoading() ? 'Loading…' : 'Choose a user' }}</option>
            @for (u of users(); track u.userId) { <option [value]="u.userId">{{ u.name }}</option> }
          </select>
          @if (invalid('userId')) { <span class="fld__err">Choose whose petty cash to debit.</span> }
          @if (holds() != null) { <span class="fld__hint" data-holds>Holds {{ money(holds()!) }} now</span> }
        </label>
        <div class="row2">
          <label class="amt">
            <span class="fld__l">Amount<i>*</i></span>
            <div class="amt__wrap" [class.amt__wrap--err]="invalid('amount')">
              <span class="amt__cur">₹</span>
              <input class="amt__i" type="number" min="0.01" step="0.01" formControlName="amount" placeholder="0.00" aria-label="Amount" />
            </div>
            @if (invalid('amount')) { <span class="fld__err">Enter an amount greater than zero.</span> }
          </label>
          <label class="fld">
            <span class="fld__l">Date<i>*</i></span>
            <input type="date" formControlName="takenOn" [max]="data.today" aria-label="Date" />
          </label>
        </div>
        <label class="fld">
          <span class="fld__l">Reason<i>*</i></span>
          <textarea formControlName="reason" rows="3" maxlength="450" aria-label="Reason"
                    placeholder="e.g. ₹500 handover from Suresh approved on Ravi by mistake"></textarea>
          @if (invalid('reason')) { <span class="fld__err">Give a reason; the user sees it.</span> }
        </label>
        <div class="md__actions">
          <app-button variant="stroked" (pressed)="ref.close(null)">Cancel</app-button>
          <app-button type="submit" icon="remove_circle" [loading]="busy()">Debit</app-button>
        </div>
      </form>
    </div>
  `,
  styles: [`
    .md { padding:24px; width:500px; max-width:92vw; max-height:90vh; overflow-y:auto; display:flex; flex-direction:column; gap:8px; }
    .md__form { display:flex; flex-direction:column; gap:16px; margin-top:8px; }
    .md__actions { display:flex; justify-content:flex-end; gap:10px; margin-top:4px; }
    .row2 { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
    .fld, .amt { display:flex; flex-direction:column; gap:6px; }
    .fld__l { font:500 16px var(--font-sans); color:var(--content-fg); }
    .fld__l i { color:var(--danger); margin-left:2px; font-style:normal; }
    .fld select, .fld input { height:46px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
    .fld textarea { padding:10px 12px; background:var(--surface); border:1px solid var(--surface-border); resize:vertical;
      border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
    .fld__err { font:500 15px var(--font-sans); color:var(--danger); }
    .fld__hint { font:500 14px var(--font-sans); color:var(--content-muted); }
    .amt__wrap { display:flex; align-items:center; gap:8px; height:46px; padding:0 14px; background:var(--surface);
      border:1px solid var(--surface-border); border-radius:var(--r-field); }
    .amt__wrap:focus-within { border-color:var(--brand-500); box-shadow:0 0 0 3px var(--brand-100); }
    .amt__wrap--err { border-color:var(--danger); }
    .amt__cur { font:600 16px var(--font-sans); color:var(--content-muted); }
    .amt__i { border:0; outline:0; background:transparent; flex:1; min-width:0; font:700 23px var(--font-sans); color:var(--content-fg); }
    @media (max-width: 520px) { .row2 { grid-template-columns:1fr; } }
  `]
})
export class TakeCashDialog implements OnInit {
  readonly ref = inject(MatDialogRef<TakeCashDialog>);
  readonly data = inject<TakeCashDialogData>(MAT_DIALOG_DATA);
  private readonly fb = inject(FormBuilder);
  private readonly service = inject(UserPerformanceService);
  private readonly notify = inject(NotificationService);

  protected readonly askBranch = !this.data.branchId && !!this.data.branchOptions;
  readonly busy = signal(false);
  readonly users = signal<HandoverRecipient[]>([]);
  readonly usersLoading = signal(false);
  private readonly picked = signal<string>(this.data.userId ?? '');

  protected readonly form: FormGroup = this.fb.group({
    branchId: [this.data.branchId ?? '', this.askBranch ? Validators.required : []],
    userId: [this.data.userId ?? '', Validators.required],
    amount: [null as number | null, [Validators.required, Validators.min(0.01)]],
    takenOn: [this.data.today, Validators.required],
    reason: ['', [Validators.required, Validators.maxLength(450), Validators.pattern(/\S/)]]
  });

  ngOnInit(): void {
    this.c('userId').valueChanges.subscribe((v) => this.picked.set(v ?? ''));
    this.loadUsers();
  }

  /** What the chosen user holds now, when the report knows it. */
  protected holds(): number | null {
    const id = this.picked();
    return id && this.data.outstanding && id in this.data.outstanding ? this.data.outstanding[id] : null;
  }

  /** The chosen branch's active users (the admin left out). */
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
  protected money(v: number): string {
    return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  save(): void {
    if (this.busy()) return;
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    this.busy.set(true);
    this.service.takeCash({
      branchId: v.branchId || this.data.branchId,
      userId: v.userId,
      amount: Number(v.amount),
      reason: v.reason.trim(),
      takenOn: v.takenOn || null
    }).subscribe({
      next: (h: CashHandover) => {
        this.busy.set(false);
        const name = this.users().find((u) => u.userId === v.userId)?.name ?? 'the user';
        this.notify.success(`Debited ${this.money(Number(v.amount))} from ${name}'s petty cash.`);
        this.ref.close(h);
      },
      error: (e) => { this.busy.set(false); this.notify.error(e?.error?.message ?? 'Could not debit it.'); }
    });
  }
}
