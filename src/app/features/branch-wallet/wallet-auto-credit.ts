import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { forkJoin } from 'rxjs';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { AutoCreditBranch, AutoCreditConfig } from '@core/models/wallet.model';
import { BranchService } from '@features/branch/branch.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { BranchWalletService } from './branch-wallet.service';

type OnOff = '' | 'ON' | 'OFF';

/** A branch row as edited on screen; blank fields fall back to the company's values. */
interface Draft { enabled: OnOff; below: string; target: string; }

/**
 * Wallet Auto Credit (`finance/branch-wallet/auto-credit`). When a booking or any debit would leave a branch wallet
 * below "credit below" (7,000 by default), the company first credits it back up to "keep balance at" (10,000). The
 * branch owes that credit; its next recharge pays it back first. A company admin sets the company's values and, per
 * branch, its own; finance users see them.
 */
@Component({
  selector: 'app-wallet-auto-credit',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, UiButton, UiCard],
  template: `
    <div class="page">
      <header class="head">
        <h1 class="text-h1">Wallet Auto Credit</h1>
        <p class="text-caption">Keep every branch wallet topped up: when a booking would take the balance below the limit, the
          company credits it back up. The branch owes this credit, and its next recharge pays it back first.</p>
      </header>

      @if (config(); as c) {
        <app-card title="Company setting" subtitle="Applies to every branch that has no setting of its own.">
          <div class="form">
            <label class="chk"><input type="checkbox" aria-label="Auto credit on" [checked]="c.enabled" [disabled]="!isAdmin"
                   (change)="patch({ enabled: $any($event.target).checked })" /> Auto credit on</label>
            <label class="fld">Credit when balance goes below (₹)
              <input type="number" min="0" aria-label="Credit below" [value]="c.below" [disabled]="!isAdmin"
                     (input)="patch({ below: num($event) ?? 0 })" /></label>
            <label class="fld">Keep balance at (₹)
              <input type="number" min="0" aria-label="Keep balance at" [value]="c.target" [disabled]="!isAdmin"
                     (input)="patch({ target: num($event) ?? 0 })" /></label>
            <label class="fld">Most a branch may owe (₹, blank = no limit)
              <input type="number" min="0" aria-label="Most a branch may owe" [value]="c.maxDue ?? ''" [disabled]="!isAdmin"
                     (input)="patch({ maxDue: num($event) })" /></label>
          </div>
          <p class="eg">Example: balance {{ c.target | number }} and a booking of
            {{ (c.target - c.below + 500) | number }} would leave {{ (c.below - 500) | number }}, so
            {{ (c.target - c.below + 500) | number }} is credited first and the balance stays at {{ c.target | number }}.</p>
          @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
          @if (isAdmin) {
            <div class="acts"><app-button icon="save" [disabled]="saving()" (pressed)="saveCompany()">Save</app-button></div>
          }
        </app-card>

        <app-card title="Branches" subtitle="A branch's own values; leave blank to use the company setting.">
          <div class="tbl">
            <table>
              <thead><tr>
                <th>Branch</th><th>Auto credit</th><th class="num">Credit below</th><th class="num">Keep at</th>
                <th>Applies</th><th class="num">Owed</th><th></th>
              </tr></thead>
              <tbody>
                @for (b of branches(); track b.branchId) {
                  <tr>
                    <td>{{ branchName(b.branchId) }}</td>
                    <td>
                      <select [attr.aria-label]="'Auto credit for ' + branchName(b.branchId)" [disabled]="!isAdmin"
                              [value]="draft(b).enabled" (change)="edit(b, { enabled: $any($event.target).value })">
                        <option value="">Company ({{ c.enabled ? 'on' : 'off' }})</option>
                        <option value="ON">On</option>
                        <option value="OFF">Off</option>
                      </select>
                    </td>
                    <td class="num"><input type="number" min="0" [placeholder]="c.below" [value]="draft(b).below" [disabled]="!isAdmin"
                               [attr.aria-label]="'Credit below for ' + branchName(b.branchId)" (input)="edit(b, { below: $any($event.target).value })" /></td>
                    <td class="num"><input type="number" min="0" [placeholder]="c.target" [value]="draft(b).target" [disabled]="!isAdmin"
                               [attr.aria-label]="'Keep at for ' + branchName(b.branchId)" (input)="edit(b, { target: $any($event.target).value })" /></td>
                    <td>{{ b.effective.enabled ? ('Below ' + (b.effective.below | number) + ' → ' + (b.effective.target | number)) : 'Off' }}</td>
                    <td class="num" [class.owed]="b.due > 0">{{ b.due | number: '1.2-2' }}</td>
                    <td>@if (isAdmin && dirty(b)) {
                      <button type="button" class="lnk" [disabled]="saving()" (click)="saveBranch(b)">Save</button>
                    }</td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="empty">No branch wallets yet.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </app-card>
      } @else {
        <p class="empty">{{ error() || 'Loading…' }}</p>
      }
    </div>
  `,
  styles: [`
    .page { display:flex; flex-direction:column; gap:16px; }
    .form { display:flex; flex-wrap:wrap; gap:16px; align-items:flex-end; }
    .fld { display:flex; flex-direction:column; gap:6px; font:500 15px var(--font-sans); color:var(--content-fg); }
    .fld input, td input, td select { height:38px; padding:0 10px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 15px var(--font-sans); color:var(--content-fg); }
    .fld input { width:200px; }
    td input { width:120px; text-align:right; }
    .chk { display:flex; align-items:center; gap:8px; height:38px; font:600 15px var(--font-sans); }
    .chk input { width:18px; height:18px; accent-color:var(--brand-600); }
    .eg { margin:12px 0 0; color:var(--content-muted); font:400 14px var(--font-sans); }
    .err { color:var(--danger); margin:8px 0 0; }
    .acts { display:flex; justify-content:flex-end; margin-top:12px; }
    .tbl { overflow:auto; }
    table { border-collapse:collapse; width:100%; font:400 15px var(--font-sans); color:var(--content-fg); }
    th, td { padding:8px 10px; border-bottom:1px solid var(--surface-border); white-space:nowrap; text-align:left; }
    thead th { font:600 14px var(--font-sans); color:var(--content-muted); }
    .num { text-align:right; }
    .owed { color:var(--warning, #b45309); font-weight:700; }
    .empty { padding:24px; text-align:center; color:var(--content-muted); }
    .lnk { border:0; background:transparent; color:var(--brand-600); font:600 15px var(--font-sans); cursor:pointer; }
  `]
})
export class WalletAutoCredit implements OnInit {
  private readonly service = inject(BranchWalletService);
  private readonly branchService = inject(BranchService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly auth = inject(AuthService);

  protected readonly isAdmin = this.auth.hasAnyRole([AppRole.COMPANY_ADMIN]);
  protected readonly config = signal<AutoCreditConfig | null>(null);
  protected readonly branches = signal<AutoCreditBranch[]>([]);
  protected readonly names = signal<Record<string, string>>({});
  protected readonly drafts = signal<Record<string, Draft>>({});
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Finance' }, { label: 'Wallet Auto Credit' }]);
    forkJoin({ config: this.service.autoCredit(), branches: this.service.autoCreditBranches() }).subscribe({
      next: ({ config, branches }) => {
        this.config.set(config);
        this.branches.set(branches);
      },
      error: (e) => this.error.set(e?.error?.message ?? 'Could not load the auto credit setting.')
    });
    this.branchService.list({ page: 0, size: 200, sort: 'branchName,asc' }).subscribe({
      next: (p) => {
        const names: Record<string, string> = {};
        for (const b of p.content) names[b.id] = `${b.branchName} (${b.branchCode})`;
        this.names.set(names);
        const order = p.content.map((b) => b.id);
        this.branches.update((rows) => [...rows].sort((a, b) => order.indexOf(a.branchId) - order.indexOf(b.branchId)));
      },
      error: () => this.names.set({})
    });
  }

  protected num(e: Event): number | null {
    const v = (e.target as HTMLInputElement).value;
    return v === '' ? null : Number(v);
  }

  protected patch(p: Partial<AutoCreditConfig>): void {
    const c = this.config();
    if (c) this.config.set({ ...c, ...p });
  }

  protected branchName(id: string): string {
    return this.names()[id] ?? id;
  }

  protected draft(b: AutoCreditBranch): Draft {
    return this.drafts()[b.branchId] ?? {
      enabled: b.enabled === null ? '' : b.enabled ? 'ON' : 'OFF',
      below: b.below === null ? '' : String(b.below),
      target: b.target === null ? '' : String(b.target)
    };
  }

  protected dirty(b: AutoCreditBranch): boolean {
    return !!this.drafts()[b.branchId];
  }

  protected edit(b: AutoCreditBranch, p: Partial<Draft>): void {
    this.drafts.update((d) => ({ ...d, [b.branchId]: { ...this.draft(b), ...p } }));
  }

  protected saveCompany(): void {
    const c = this.config();
    if (!c) return;
    if (!(c.target > c.below)) {
      this.error.set('Keep balance at must be more than the credit-below amount.');
      return;
    }
    this.error.set(null);
    this.saving.set(true);
    this.service.saveAutoCredit(c).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.config.set(saved);
        this.notify.success('Auto credit saved.');
        this.service.autoCreditBranches().subscribe((rows) => this.branches.set(rows));
      },
      error: (e) => { this.saving.set(false); this.error.set(e?.error?.message ?? 'Could not save.'); }
    });
  }

  protected saveBranch(b: AutoCreditBranch): void {
    const d = this.draft(b);
    const body = {
      enabled: d.enabled === '' ? null : d.enabled === 'ON',
      below: d.below === '' ? null : Number(d.below),
      target: d.target === '' ? null : Number(d.target)
    };
    this.saving.set(true);
    this.service.saveAutoCreditBranch(b.branchId, body).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.branches.update((rows) => rows.map((r) => (r.branchId === saved.branchId ? saved : r)));
        this.drafts.update(({ [b.branchId]: _, ...rest }) => rest);
        this.notify.success(`Saved for ${this.branchName(b.branchId)}.`);
      },
      error: (e) => { this.saving.set(false); this.notify.error(e?.error?.message ?? 'Could not save.'); }
    });
  }
}
