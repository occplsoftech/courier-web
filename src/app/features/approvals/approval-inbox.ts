import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { PermissionService } from '@core/auth/permission.service';
import { AppRole } from '@core/models/role.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { ApprovalRequest, ApprovalStatus, OPEN_LABELS, STATUS_LABELS, SUBJECT_LABELS, roleLabel, subjectLink } from './approval.model';
import { ApprovalService } from './approval.service';

type Tab = 'MINE' | ApprovalStatus | 'ALL';

/**
 * Approvals: changes that need a second person (bank accounts and rate cards now; adjustments and statements later). The
 * person who asked never approves; each step is decided by its role. "Waiting for me" lists only what you may decide.
 */
@Component({
  selector: 'app-approval-inbox',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, UiButton],
  template: `
    <div class="ai">
      <header class="page__head"><div><h1 class="text-h1">Approvals</h1>
        <p class="text-caption">Changes that need someone other than the person who made them.</p></div></header>

      <nav class="tabs" aria-label="Which approvals">
        @for (t of tabs; track t.id) {
          <button type="button" class="tab" [class.on]="tab() === t.id" (click)="show(t.id)">{{ t.label }}</button>
        }
      </nav>

      @if (loading()) { <p class="muted">Loading…</p> }
      @else if (!rows().length) { <p class="muted card">{{ tab() === 'MINE' ? 'Nothing is waiting for you.' : 'No approvals here.' }}</p> }
      @else {
        @for (r of rows(); track r.id) {
          <section class="card req">
            <div class="top">
              <div>
                <div class="kind">{{ subject(r) }} · <span class="st" [attr.data-s]="r.status">{{ status(r) }}</span></div>
                <p class="summary">{{ r.summary }}
                  @if (link(r); as l) { · <a class="open" [routerLink]="l">{{ openLabel[r.subjectType] }}</a> }</p>
                <p class="meta">Asked by {{ r.makerName || 'someone' }} on {{ r.raisedAt | date: 'd MMM y, h:mm a' }}
                  @if (r.closedAt) { · closed {{ r.closedAt | date: 'd MMM y, h:mm a' }} }</p>
              </div>
            </div>
            <ol class="steps">
              @for (role of r.stepRoles; track $index; let i = $index) {
                <li [class.done]="decisionAt(r, i + 1)" [class.now]="r.status === 'PENDING' && r.currentStep === i + 1">
                  <b>Step {{ i + 1 }}: {{ label(role) }}</b>
                  @if (decisionAt(r, i + 1); as d) {
                    · {{ d.decision === 'APPROVE' ? 'approved' : 'rejected' }} by {{ d.deciderName || 'someone' }}
                    @if (d.comment) { · “{{ d.comment }}” }
                  } @else if (r.status === 'PENDING' && r.currentStep === i + 1) { · waiting }
                </li>
              }
            </ol>
            @if (r.status === 'PENDING') {
              @if (r.canDecide) {
                <div class="decide">
                  <input class="in" maxlength="500" [attr.aria-label]="'Comment for ' + r.summary"
                         placeholder="Comment (needed to reject)" [value]="comments()[r.id] ?? ''" (input)="comment(r.id, $any($event.target).value)" />
                  <app-button variant="stroked" icon="close" [disabled]="busy() === r.id" (pressed)="reject(r)">Reject</app-button>
                  <app-button icon="check" [loading]="busy() === r.id" (pressed)="approve(r)">Approve</app-button>
                </div>
              } @else if (r.cannotDecideReason) { <p class="why">{{ r.cannotDecideReason }}</p> }
              @if (r.canCancel) { <div class="acts"><button type="button" class="pill" [disabled]="busy() === r.id" (click)="cancel(r)">Withdraw request</button></div> }
            }
          </section>
        }
      }
    </div>
  `,
  styles: [`
    .ai { display: flex; flex-direction: column; gap: 14px; }
    .tabs { display: flex; gap: 8px; flex-wrap: wrap; }
    .tab { border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 8px 16px; font: 600 14px var(--font-sans); cursor: pointer; }
    .tab.on { background: var(--brand-primary, #1f4fd8); border-color: transparent; color: #fff; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 18px 20px; box-shadow: var(--shadow-clay-sm); }
    .kind { font: 600 14px var(--font-sans); color: var(--content-muted); text-transform: uppercase; letter-spacing: .04em; }
    .summary { margin: 6px 0 4px; font: 500 17px var(--font-sans); overflow-wrap: anywhere; }
    .open { font: 600 15px var(--font-sans); white-space: nowrap; }
    .meta { margin: 0; color: var(--content-muted); font: 400 14px var(--font-sans); }
    .st { padding: 2px 10px; border-radius: 999px; background: var(--surface-muted); text-transform: none; letter-spacing: 0; }
    .st[data-s=PENDING] { background: #fff4e0; color: #8a5300; } .st[data-s=APPROVED] { background: var(--success-bg); color: var(--success); }
    .st[data-s=REJECTED] { background: var(--danger-bg, #fdecee); color: var(--danger, #b3123a); }
    .steps { margin: 12px 0 0; padding-left: 20px; font: 400 15px/1.7 var(--font-sans); color: var(--content-muted); }
    .steps li.done { color: var(--content-fg); } .steps li.now { color: #8a5300; }
    .decide { display: flex; gap: 10px; margin-top: 14px; flex-wrap: wrap; align-items: center; }
    .in { flex: 1 1 260px; height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); }
    .why { margin: 12px 0 0; color: var(--content-muted); font: italic 400 15px var(--font-sans); }
    .acts { display: flex; justify-content: flex-end; margin-top: 10px; }
    .pill { border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); cursor: pointer; }
    .muted { color: var(--content-muted); margin: 0; }
  `]
})
export class ApprovalInbox {
  private readonly service = inject(ApprovalService);
  private readonly notify = inject(NotificationService);
  private readonly perms = inject(PermissionService);
  protected readonly openLabel = OPEN_LABELS;

  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'MINE', label: 'Waiting for me' }, { id: 'PENDING', label: 'All waiting' }, { id: 'APPROVED', label: 'Approved' },
    { id: 'REJECTED', label: 'Rejected' }, { id: 'ALL', label: 'All' }
  ];
  protected readonly tab = signal<Tab>('MINE');
  protected readonly rows = signal<ApprovalRequest[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal<string | null>(null);
  protected readonly comments = signal<Record<string, string | undefined>>({});

  protected readonly label = roleLabel;

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Approvals' }]);
    this.load();
  }

  protected show(t: Tab): void { this.tab.set(t); this.load(); }

  private load(): void {
    const t = this.tab();
    this.loading.set(true);
    const done = (rows: ApprovalRequest[]) => { this.rows.set(rows); this.loading.set(false); };
    const fail = () => { this.loading.set(false); this.notify.error('Could not load the approvals.'); };
    if (t === 'MINE') this.service.mine().subscribe({ next: done, error: fail });
    else this.service.search(t === 'ALL' ? null : t).subscribe({ next: (p) => done(p.content), error: fail });
  }

  protected link(r: ApprovalRequest): string[] | null { return subjectLink(r, this.perms.canAccess({ roles: [AppRole.COMPANY_ADMIN] })); }
  protected subject(r: ApprovalRequest): string { return SUBJECT_LABELS[r.subjectType] ?? r.subjectType; }
  protected status(r: ApprovalRequest): string { return STATUS_LABELS[r.status]; }
  protected decisionAt(r: ApprovalRequest, step: number) { return r.decisions.find((d) => d.stepNo === step) ?? null; }
  protected comment(id: string, v: string): void { this.comments.update((c) => ({ ...c, [id]: v })); }

  private act(r: ApprovalRequest, call: ReturnType<ApprovalService['approve']>, ok: string): void {
    this.busy.set(r.id);
    call.subscribe({
      next: () => { this.busy.set(null); this.notify.success(ok); this.load(); },
      error: (e: HttpErrorResponse) => { this.busy.set(null); this.notify.error(e.error?.message ?? 'Could not record the decision.'); this.load(); }
    });
  }

  protected approve(r: ApprovalRequest): void {
    const last = r.currentStep >= r.stepRoles.length;
    this.act(r, this.service.approve(r.id, this.comments()[r.id]?.trim() || null), last ? 'Approved.' : 'Approved. It moves to the next step.');
  }

  protected reject(r: ApprovalRequest): void {
    const c = this.comments()[r.id]?.trim();
    if (!c) { this.notify.error('Write why you reject it in the comment.'); return; }
    this.act(r, this.service.reject(r.id, c), 'Rejected.');
  }

  protected cancel(r: ApprovalRequest): void { this.act(r, this.service.cancel(r.id), 'Request withdrawn.'); }
}
