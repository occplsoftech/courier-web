import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { PermissionService } from '@core/auth/permission.service';
import { NotificationService } from '@core/services/notification.service';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { apiMessage } from '@features/communication/api-error';
import { CoLoaderLaneService, LaneRoute } from '@features/co-loader-lanes/co-loader-lane.service';
import { PartnerApplicationService } from './partner-application.service';
import { Onboarding, OnboardingStep, OnboardingStepView, SaveOnboardingStep } from './partner-application.models';

/** What is being typed for the open step. */
export interface StepForm {
  checked: Record<string, boolean>;
  /** "yyyy-MM-ddTHH:mm" in the browser's own time. */
  scheduledAt: string;
  note: string;
  margin: number | null;
  deposit: number | null;
  signedOn: string;
  validTill: string;
}

/** Steps with a call, visit or session to plan. */
const PLANNED: Partial<Record<OnboardingStep, string>> = {
  SCREENING: 'Call planned for', INTERVIEW: 'Meeting planned for', KYC_SITE_CHECK: 'Visit planned for',
  TRAINING: 'Training planned for', GO_LIVE: 'Go-live planned for'
};

/** An instant as a datetime-local value, in the browser's own time. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function stepForm(s: OnboardingStepView, o: Onboarding): StepForm {
  return {
    checked: Object.fromEntries(s.items.map((i) => [i.code, i.checked])), scheduledAt: toLocalInput(s.scheduledAt),
    note: s.note ?? '', margin: o.marginPercent ?? null, deposit: o.depositAmount ?? null,
    signedOn: o.agreementSignedOn ?? '', validTill: o.agreementValidTill ?? ''
  };
}

export function stepBody(f: StepForm, complete: boolean): SaveOnboardingStep {
  return {
    checkedItems: Object.keys(f.checked).filter((k) => f.checked[k]),
    scheduledAt: f.scheduledAt ? new Date(f.scheduledAt).toISOString() : null, note: f.note.trim() || null,
    marginPercent: f.margin, depositAmount: f.deposit, agreementSignedOn: f.signedOn || null, agreementValidTill: f.validTill || null,
    complete
  };
}

/** The onboarding steps of one application: which is done, open or waiting, and the open one's checklist to fill in. */
@Component({
  selector: 'app-franchise-onboarding',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, FormsModule, RouterLink, UiCard],
  template: `
    <app-card>
      <h2 class="h2">Onboarding @if (data(); as d) { <span class="count" data-count>{{ doneCount() }} of {{ d.steps.length }} done</span> }</h2>
      @if (error()) {
        <p class="err" role="alert">{{ error() }}</p>
      } @else if (data(); as d) {
        <ol class="steps">
          @for (s of d.steps; track s.step) {
            <li class="step" [attr.data-onboarding]="s.step" [attr.data-state]="s.state">
              <button type="button" class="step__head" [attr.aria-expanded]="open() === s.step" (click)="toggle(s)">
                <span class="step__name">{{ s.label }}</span>
                <span class="pill" [attr.data-tone]="s.state === 'DONE' ? 'ok' : s.state === 'READY' ? 'open' : 'wait'">
                  {{ s.state === 'DONE' ? 'Done' : s.state === 'READY' ? 'To do' : 'Waiting' }}
                </span>
              </button>
              @if (open() === s.step) {
                <div class="step__body">
                  @if (s.state === 'WAITING') { <p class="muted" data-waiting>{{ s.waitingFor }}</p> }
                  @if (s.step === 'KYC_SITE_CHECK' && branchId()) {
                    <p class="line" data-kyc>Branch KYC: <strong>{{ kycText() }}</strong>
                      @if (companyAdmin()) { · <a [routerLink]="['/kyc/review', 'BRANCH', branchId()]">Open KYC</a> }</p>
                  }
                  @if (s.step === 'GO_LIVE' && branchId() && route(); as r) {
                    <div class="line" data-route>
                      @if (!r.hub) { Co-loader lane: no hub is set for this branch. Set it under Masters → Assign Hub to Branch. }
                      @else if (!r.lanes.length) { Co-loader lane: none into {{ r.hub }} yet. }
                      @else {
                        Co-loader lanes into {{ r.hub }}:
                        <ul>@for (l of r.lanes; track l.fromHub) {
                          <li>From {{ l.fromHub }}: <strong>{{ l.status === 'LIVE' ? 'live' : l.status === 'PAUSED' ? 'paused' : 'on trial, ' + l.trialTrips + ' of ' + l.trialTripsNeeded + ' trips' }}</strong>@if (l.coLoader) {, {{ l.coLoader }}, {{ l.transitDays === 0 ? 'same day' : l.transitDays === 1 ? '1 day' : l.transitDays + ' days' }}, departs {{ l.departsAt }}}</li>
                        }</ul>
                      }
                    </div>
                  }
                  @if (s.state === 'READY' && canUpdate() && form(); as f) {
                    @for (i of s.items; track i.code) {
                      <label class="check"><input type="checkbox" [attr.data-item]="i.code" [(ngModel)]="f.checked[i.code]" /> <span>{{ i.label }}</span></label>
                    }
                    @if (s.step === 'COMMERCIAL_TERMS') {
                      <div class="two">
                        <label class="lbl">Franchise margin (%)<input type="number" min="0" max="100" step="0.01" data-margin [(ngModel)]="f.margin" placeholder="0 if none" /></label>
                        <label class="lbl">Security deposit (₹)<input type="number" min="0" step="0.01" data-deposit [(ngModel)]="f.deposit" placeholder="0 if none" /></label>
                      </div>
                    }
                    @if (s.step === 'AGREEMENT') {
                      <div class="two">
                        <label class="lbl">Signed on<input type="date" data-signed [(ngModel)]="f.signedOn" /></label>
                        <label class="lbl">Valid till (optional)<input type="date" data-valid [(ngModel)]="f.validTill" /></label>
                      </div>
                    }
                    @if (planned[s.step]; as p) {
                      <label class="lbl">{{ p }} (optional)<input type="datetime-local" [(ngModel)]="f.scheduledAt" /></label>
                    }
                    <label class="lbl">Note (optional)<textarea rows="2" maxlength="1000" [(ngModel)]="f.note"></textarea></label>
                    <div class="acts">
                      <button type="button" class="btn" data-finish [disabled]="busy()" (click)="save(s, true)">Finish step</button>
                      <button type="button" class="btn ghost" data-save [disabled]="busy()" (click)="save(s, false)">Save progress</button>
                    </div>
                  } @else {
                    <ul class="items">
                      @for (i of s.items; track i.code) { <li [class.on]="i.checked">{{ i.checked ? '✓' : '○' }} {{ i.label }}</li> }
                    </ul>
                    @if (s.step === 'COMMERCIAL_TERMS' && d.marginPercent != null) {
                      <p class="line" data-terms>Margin {{ d.marginPercent | number: '1.0-2' }}%, deposit ₹{{ d.depositAmount ?? 0 | number: '1.0-2' : 'en-IN' }}</p>
                    }
                    @if (s.step === 'AGREEMENT' && d.agreementSignedOn) {
                      <p class="line">Signed {{ d.agreementSignedOn | date: 'd MMM y' }}@if (d.agreementValidTill) {, valid till {{ d.agreementValidTill | date: 'd MMM y' }}}</p>
                    }
                    @if (planned[s.step] && s.scheduledAt) { <p class="line">{{ planned[s.step] }} {{ s.scheduledAt | date: 'd MMM y, h:mm a' }}</p> }
                    @if (s.note) { <p class="line note">{{ s.note }}</p> }
                    @if (s.completedAt) { <p class="muted" data-done-by>{{ s.completedByName || '—' }} · {{ s.completedAt | date: 'd MMM y, h:mm a' }}</p> }
                    @if (s.canReopen && canUpdate()) {
                      <button type="button" class="btn ghost" data-reopen [disabled]="busy()" (click)="reopen(s)">Reopen</button>
                    }
                  }
                </div>
              }
            </li>
          }
        </ol>
      } @else {
        <p class="muted">Loading…</p>
      }
    </app-card>
  `,
  styles: [`
    .h2 { font:700 18px var(--font-sans); margin:0 0 12px; display:flex; justify-content:space-between; gap:8px; align-items:baseline; }
    .count { font:600 15px var(--font-sans); color:var(--content-muted); }
    .steps { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:10px; }
    .step { border:1px solid var(--surface-border); border-radius:12px; }
    .step__head { width:100%; display:flex; justify-content:space-between; align-items:center; gap:8px; padding:11px 12px; border:0; background:none; color:var(--content); text-align:left; cursor:pointer; border-radius:12px; }
    .step__name { font:600 16px var(--font-sans); }
    .step__body { padding:2px 12px 14px; }
    .pill { padding:3px 10px; border-radius:999px; font:700 13px var(--font-sans); background:var(--surface-muted); color:var(--content-muted); white-space:nowrap; }
    .pill[data-tone=ok] { background:var(--success-bg); color:var(--success); }
    .pill[data-tone=open] { background:var(--info-bg); color:var(--info); }
    .line ul { margin:4px 0 0; padding-left:20px; }
    .check { display:flex; gap:10px; align-items:flex-start; padding:6px 0; font:400 16px var(--font-sans); cursor:pointer; }
    .check input { width:18px; height:18px; margin:2px 0 0; flex:none; }
    .two { display:grid; grid-template-columns:1fr 1fr; gap:0 12px; }
    @media (max-width: 600px) { .two { grid-template-columns:1fr; } }
    .lbl { display:block; font:600 15px var(--font-sans); margin:10px 0 0; }
    .lbl input, .lbl textarea { width:100%; box-sizing:border-box; margin-top:6px; padding:9px 12px; border:1px solid var(--surface-border); border-radius:10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content); }
    .acts { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
    .btn { padding:9px 18px; border:0; border-radius:10px; background:var(--brand-700); color:#fff; font:700 16px var(--font-sans); cursor:pointer; }
    .btn.ghost { background:var(--surface-muted); color:var(--brand-700); }
    .btn:disabled { opacity:.5; cursor:not-allowed; }
    .items { list-style:none; margin:0; padding:0; font:400 16px var(--font-sans); color:var(--content-muted); }
    .items li { padding:3px 0; } .items .on { color:var(--content); }
    .line { margin:8px 0 0; font:400 16px var(--font-sans); } .note { white-space:pre-wrap; }
    a { color:var(--brand-700); font-weight:600; text-decoration:none; }
    .muted { margin:8px 0; color:var(--content-muted); font:400 15px var(--font-sans); } .err { color:var(--danger); }
  `]
})
export class FranchiseOnboarding {
  readonly applicationId = input.required<string>();
  readonly branchId = input<string | null>(null);
  readonly canUpdate = input(false);
  /** Changing it reads the steps again. */
  readonly version = input(0);
  readonly loaded = output<Onboarding>();
  /** A step was finished or reopened. */
  readonly changed = output<void>();

  private readonly service = inject(PartnerApplicationService);
  private readonly notify = inject(NotificationService);
  private readonly dialogs = inject(DialogService);
  private readonly permissions = inject(PermissionService);
  private readonly lanes = inject(CoLoaderLaneService);
  protected readonly planned = PLANNED;
  protected readonly companyAdmin = computed(() => this.permissions.hasRole('COMPANY_ADMIN'));

  readonly data = signal<Onboarding | null>(null);
  readonly open = signal<OnboardingStep | null>(null);
  readonly form = signal<StepForm | null>(null);
  readonly error = signal<string | null>(null);
  /** Co-loader lanes into the hub that serves the branch; null until the go-live step is opened. */
  readonly route = signal<LaneRoute | null>(null);
  readonly busy = signal(false);
  readonly doneCount = computed(() => this.data()?.steps.filter((s) => s.state === 'DONE').length ?? 0);
  readonly kycText = computed(() => {
    switch (this.data()?.kycStatus) {
      case 'COMPLETE': return 'approved';
      case 'UNDER_REVIEW': return 'waiting for review';
      case 'PENDING': return 'documents pending from the franchise';
      default: return 'not started by the franchise';
    }
  });

  constructor() {
    effect(() => {
      const id = this.applicationId();
      this.version();
      untracked(() => this.load(id));
    });
  }

  toggle(s: OnboardingStepView): void {
    this.show(this.open() === s.step ? null : s.step);
  }

  save(s: OnboardingStepView, complete: boolean): void {
    const f = this.form();
    if (!f) return;
    this.busy.set(true);
    this.service.saveOnboardingStep(this.applicationId(), s.step, stepBody(f, complete)).subscribe({
      next: (o) => {
        this.busy.set(false);
        this.take(o, complete ? this.firstReady(o) : s.step);
        this.notify.success(complete ? `${s.label} finished.` : 'Saved.');
        if (complete) this.changed.emit();
      },
      error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not save this step.')); }
    });
  }

  reopen(s: OnboardingStepView): void {
    this.dialogs.prompt({
      title: `Reopen ${s.label}`, confirmLabel: 'Reopen', maxLength: 900, label: 'Reason',
      message: 'What was filled in stays; the step has to be finished again.'
    }).subscribe((reason) => {
      if (!reason) return;
      this.busy.set(true);
      this.service.reopenOnboardingStep(this.applicationId(), s.step, reason).subscribe({
        next: (o) => { this.busy.set(false); this.take(o, s.step); this.notify.success(`${s.label} reopened.`); this.changed.emit(); },
        error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not reopen this step.')); }
      });
    });
  }

  private load(id: string): void {
    const first = this.data() === null;
    this.service.onboarding(id).subscribe({
      next: (o) => { this.error.set(null); this.take(o, first ? this.firstReady(o) : this.open()); },
      error: (e) => this.error.set(apiMessage(e, 'Could not load the onboarding steps.'))
    });
  }

  private firstReady(o: Onboarding): OnboardingStep | null {
    return o.steps.find((s) => s.state === 'READY')?.step ?? null;
  }

  private take(o: Onboarding, open: OnboardingStep | null): void {
    this.data.set(o);
    this.show(open);
    this.loaded.emit(o);
  }

  private show(step: OnboardingStep | null): void {
    const o = this.data();
    const s = o?.steps.find((x) => x.step === step);
    this.open.set(s?.step ?? null);
    this.form.set(o && s ? stepForm(s, o) : null);
    const branch = this.branchId();
    if (s?.step === 'GO_LIVE' && branch) {
      // Only extra information: without it the step works as before.
      this.lanes.route(branch).subscribe({ next: (r) => this.route.set(r), error: () => this.route.set(null) });
    }
  }
}
