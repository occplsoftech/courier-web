import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { RoleService } from '@features/roles/role.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { ApprovalPolicy, SUBJECT_LABELS, roleLabel } from './approval.model';
import { ApprovalService } from './approval.service';

interface RoleChoice { code: string; name: string; }
interface Draft { steps: string[]; adminAny: boolean; }

/** Approval Settings: for each kind of change, who approves it, in 1 to 3 steps (company admins). */
@Component({
  selector: 'app-approval-policies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiCard],
  template: `
    <div class="ap">
      <header class="page__head"><div><h1 class="text-h1">Approval Settings</h1>
        <p class="text-caption">Who approves each kind of change. The person who made a change never approves it, and one person decides one step only.</p></div></header>

      @for (p of policies(); track p.subjectType) {
        <app-card [title]="subject(p)" [subtitle]="p.configured ? 'Set by your company.' : 'Default: one step, by a company admin.'">
          @if (drafts()[p.subjectType]; as d) {
            <ol class="steps">
              @for (s of d.steps; track $index; let i = $index) {
                <li>
                  <label class="f"><span class="f__l">Step {{ i + 1 }}: approved by</span>
                    <select class="in" [attr.aria-label]="'Step ' + (i + 1) + ' role'" (change)="setStep(p.subjectType, i, $any($event.target).value)">
                      @for (r of roles(); track r.code) { <option [value]="r.code" [selected]="r.code === s">{{ r.name }}</option> }
                    </select></label>
                  @if (d.steps.length > 1) { <button type="button" class="pill" (click)="removeStep(p.subjectType, i)">Remove</button> }
                </li>
              }
            </ol>
            @if (d.steps.length < 3) { <button type="button" class="pill" (click)="addStep(p.subjectType)">+ Add a step</button> }
            <label class="chk"><input type="checkbox" [checked]="d.adminAny" (change)="setAdminAny(p.subjectType, $any($event.target).checked)" />
              A company admin may decide any step</label>
            <div class="acts"><app-button icon="save" [loading]="busy() === p.subjectType" (pressed)="save(p)">Save</app-button></div>
          }
        </app-card>
      }
    </div>
  `,
  styles: [`
    .ap { display: flex; flex-direction: column; gap: 16px; }
    .steps { margin: 0 0 10px; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; }
    .steps li { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; }
    .f { display: flex; flex-direction: column; gap: 6px; } .f__l { font: 500 14px var(--font-sans); color: var(--content-muted); }
    .in { height: 44px; min-width: 240px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); }
    .pill { border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); cursor: pointer; height: fit-content; }
    .chk { display: flex; gap: 8px; align-items: center; margin-top: 14px; font: 500 15px var(--font-sans); }
    .acts { display: flex; justify-content: flex-end; margin-top: 14px; }
  `]
})
export class ApprovalPolicies {
  private readonly service = inject(ApprovalService);
  private readonly notify = inject(NotificationService);

  protected readonly policies = signal<ApprovalPolicy[]>([]);
  protected readonly drafts = signal<Record<string, Draft>>({});
  protected readonly roles = signal<RoleChoice[]>([{ code: 'COMPANY_ADMIN', name: 'Company Admin' }]);
  protected readonly busy = signal<string | null>(null);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Approvals', route: '/approvals' }, { label: 'Settings' }]);
    inject(RoleService).assignable().subscribe({
      next: (rs) => {
        const list = rs.map((r) => ({ code: r.roleCode, name: r.roleName || roleLabel(r.roleCode) }));
        if (!list.some((r) => r.code === 'COMPANY_ADMIN')) list.unshift({ code: 'COMPANY_ADMIN', name: 'Company Admin' });
        this.roles.set(list);
      },
      error: () => this.notify.error('Could not load the roles.')
    });
    this.service.policies().subscribe({
      next: (ps) => { this.policies.set(ps); this.drafts.set(Object.fromEntries(ps.map((p) => [p.subjectType, { steps: [...p.stepRoles], adminAny: p.adminMayDecideAnyStep }]))); },
      error: () => this.notify.error('Could not load the approval settings.')
    });
  }

  protected subject(p: ApprovalPolicy): string { return SUBJECT_LABELS[p.subjectType] ?? p.subjectType; }

  private edit(type: string, fn: (d: Draft) => Draft): void { this.drafts.update((all) => ({ ...all, [type]: fn(all[type]) })); }
  protected setStep(type: string, i: number, code: string): void { this.edit(type, (d) => ({ ...d, steps: d.steps.map((s, j) => (j === i ? code : s)) })); }
  protected addStep(type: string): void {
    this.edit(type, (d) => ({ ...d, steps: [...d.steps, this.roles().find((r) => !d.steps.includes(r.code))?.code ?? 'COMPANY_ADMIN'] }));
  }
  protected removeStep(type: string, i: number): void { this.edit(type, (d) => ({ ...d, steps: d.steps.filter((_, j) => j !== i) })); }
  protected setAdminAny(type: string, v: boolean): void { this.edit(type, (d) => ({ ...d, adminAny: v })); }

  protected save(p: ApprovalPolicy): void {
    const d = this.drafts()[p.subjectType];
    if (new Set(d.steps).size !== d.steps.length) { this.notify.error('Each step needs a different role.'); return; }
    this.busy.set(p.subjectType);
    this.service.setPolicy(p.subjectType, d.steps, d.adminAny).subscribe({
      next: (saved) => {
        this.busy.set(null);
        this.policies.update((all) => all.map((x) => (x.subjectType === saved.subjectType ? saved : x)));
        this.notify.success('Saved. Requests already waiting keep the steps they started with.');
      },
      error: (e: HttpErrorResponse) => { this.busy.set(null); this.notify.error(e.error?.message ?? 'Could not save.'); }
    });
  }
}
