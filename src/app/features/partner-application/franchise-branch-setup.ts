import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { Branch } from '@core/models/branch.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { BranchCredentialsDialog } from '@features/branch/components/branch-credentials-dialog';
import { apiMessage } from '@features/communication/api-error';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { PartnerApplicationService } from './partner-application.service';
import {
  FRANCHISE_LABELS, FranchiseBranch, OWNERSHIP_LABELS, PartnerApplication, PartnerService, Place, SERVICES, SERVICE_LABELS, SetupRow,
  TIER_LABELS, pincodeOutcome, rowProblem, setupRow
} from './partner-application.models';

/**
 * An approved franchise application becomes a branch: its PIN codes (starting with those the applicant asked for, more found
 * by PIN code, area, taluka or district), the services at each with two cut-off times, then the branch and its login.
 */
@Component({
  selector: 'app-franchise-branch-setup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, UiCard, UiLoader],
  template: `
    <div class="page">
      <a class="back" [routerLink]="['/partner-applications', id()]">← Back to application</a>
      @if (error()) {
        <app-card><p class="err" role="alert">{{ error() }}</p></app-card>
      } @else if (app(); as a) {
        <header>
          <h1 class="text-h1">Create franchise branch</h1>
          <p class="text-caption">{{ a.ownerName }} · {{ a.referenceNo }} · {{ a.franchiseType ? typeLabels[a.franchiseType] : '' }} · Owned by {{ ownershipLabels[a.ownership] }} · {{ a.locationTier ? tierLabels[a.locationTier] : '' }}</p>
        </header>

        <app-card>
          <h2 class="h2">Branch and login</h2>
          <div class="fields">
            <label>Branch code *<input name="code" [(ngModel)]="branchCode" maxlength="50" autocomplete="off" placeholder="e.g. PUN_BANER" /></label>
            <label>Branch name *<input name="name" [(ngModel)]="branchName" maxlength="150" autocomplete="off" /></label>
            <label>Login e-mail<input name="email" type="email" [(ngModel)]="loginEmail" maxlength="255" autocomplete="off" placeholder="Empty: made from the branch code" /></label>
            <label>GST number<input name="gst" [(ngModel)]="gst" maxlength="15" autocomplete="off" /></label>
            @if (a.franchiseType !== 'SUPER') {
              <label>Works under hub
                <select name="hub" [ngModel]="hubId()" (ngModelChange)="hubId.set($event)">
                  <option [ngValue]="null">No hub</option>
                  @for (h of hubs(); track h.id) { <option [ngValue]="h.id">{{ h.branchName }} ({{ h.branchCode }})</option> }
                </select>
              </label>
            }
          </div>
          @if (emailTaken()) { <p class="hint">The applicant's e-mail is already used by another login. Enter a different one or leave it empty.</p> }
        </app-card>

        <app-card>
          <h2 class="h2">Add PIN codes or areas</h2>
          <form class="find" (ngSubmit)="find()">
            <input name="q" [(ngModel)]="q" placeholder="PIN code, area, taluka or district" aria-label="Find PIN codes" />
            <button type="submit" class="btn" [disabled]="finding() || q.trim().length < 3">{{ finding() ? 'Finding…' : 'Find' }}</button>
          </form>
          @if (found(); as f) {
            @if (f.length === 0) {
              <p class="muted">No PIN code found.</p>
            } @else {
              <div class="found__head">
                <span>{{ f.length }} found{{ more() ? ' (only the first ' + f.length + ' shown, type more to narrow)' : '' }}</span>
                <button type="button" class="btn ghost sm" data-add-all [disabled]="!addable().length" (click)="addAll()">Add all {{ addable().length }}</button>
              </div>
              <ul class="found">
                @for (p of f; track p.pincode) {
                  <li>
                    <span><strong>{{ p.pincode }}</strong> {{ where(p) }}
                      <span class="tag" [attr.data-tone]="outcome(p).tone">{{ outcome(p).text }}</span>
                    </span>
                    @if (has(p.pincode)) { <span class="muted">Added</span> }
                    @else { <button type="button" class="btn ghost sm" (click)="add(p)">Add</button> }
                  </li>
                }
              </ul>
            }
          }
        </app-card>

        <app-card>
          <h2 class="h2">PIN codes, services and cut-off times ({{ rows().length }})</h2>
          <div class="all">
            @for (s of services; track s) {
              <div class="all__one">
                <label class="tick"><input type="checkbox" [(ngModel)]="all[s].on" [name]="'all-' + s" /> {{ serviceLabels[s] }}</label>
                <label class="time">1st cut-off<input type="time" [(ngModel)]="all[s].first" [name]="'all1-' + s" [attr.aria-label]="serviceLabels[s] + ' 1st cut-off for all'" /></label>
                <label class="time">2nd cut-off<input type="time" [(ngModel)]="all[s].second" [name]="'all2-' + s" [attr.aria-label]="serviceLabels[s] + ' 2nd cut-off for all'" /></label>
              </div>
            }
            <button type="button" class="btn ghost" data-apply-all [disabled]="!rows().length || !(all.DOCUMENT.on || all.PARCEL.on || all.REVERSE_PICKUP.on)" (click)="applyAll()">Set on all PIN codes</button>
          </div>
          <p class="hint">Tick a service and enter its 1st and 2nd cut-off, then set them on every PIN code. Each PIN code can still be changed below.</p>
          @if (rows().length === 0) {
            <p class="muted">No PIN codes yet. Find and add them above.</p>
          } @else {
            <div class="wrap">
              <table>
                <thead><tr><th>PIN code</th><th>Status</th>@for (s of services; track s) { <th>{{ serviceLabels[s] }}</th> }</tr></thead>
                <tbody>
                  @for (r of rows(); track r.pincode) {
                    <tr [attr.data-pin]="r.pincode">
                      <td><strong>{{ r.pincode }}</strong><br /><span class="muted">{{ r.place ? where(r.place) : '' }}</span><br />
                        <button type="button" class="btn ghost sm" [attr.aria-label]="'Remove ' + r.pincode" (click)="remove(r.pincode)">Remove</button></td>
                      <td><span class="tag" [attr.data-tone]="outcome(r.place).tone">{{ outcome(r.place).text }}</span>
                        @if (r.place && !r.place.serviceable) { <br /><span class="tag" data-tone="info">Switched off in PIN code master</span> }
                        @if (tried() && problem(r); as why) { <br /><span class="tag" data-tone="bad">{{ why }}</span> }</td>
                      @for (s of services; track s) {
                        <td><div class="cell">
                          <input type="checkbox" [(ngModel)]="r.cells[s].on" [attr.aria-label]="serviceLabels[s] + ' at ' + r.pincode" />
                          @if (r.cells[s].on) {
                            <div class="cell__times">
                              <label>1st <input type="time" [(ngModel)]="r.cells[s].first" [attr.aria-label]="serviceLabels[s] + ' 1st cut-off at ' + r.pincode" /></label>
                              <label>2nd <input type="time" [(ngModel)]="r.cells[s].second" [attr.aria-label]="serviceLabels[s] + ' 2nd cut-off at ' + r.pincode" /></label>
                            </div>
                          }
                        </div></td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </app-card>

        <div class="foot">
          @if (tried() && stopper(); as why) { <span class="err" role="alert">{{ why }}</span> }
          <button type="button" class="btn" data-create [disabled]="saving()" (click)="create()">{{ saving() ? 'Creating…' : 'Create branch and login' }}</button>
        </div>
      } @else {
        <app-card><app-loader [minHeight]="220" caption="Loading…" /></app-card>
      }
    </div>
  `,
  styles: [`
    .back { font:600 17px var(--font-sans); color:var(--brand-700); text-decoration:none; }
    .h2 { font:700 18px var(--font-sans); margin:0 0 12px; }
    .fields { display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:14px; }
    .fields label { display:flex; flex-direction:column; gap:6px; font:600 15px var(--font-sans); }
    input:not([type=checkbox]), select { box-sizing:border-box; padding:9px 12px; border:1px solid var(--surface-border); border-radius:10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content); }
    input[type=time] { padding:6px 8px; width:124px; }
    input[type=checkbox] { width:18px; height:18px; accent-color:var(--brand-700); }
    .find { display:flex; gap:10px; flex-wrap:wrap; } .find input { flex:1 1 280px; }
    .btn { padding:9px 18px; border:0; border-radius:10px; background:var(--brand-700); color:#fff; font:700 16px var(--font-sans); cursor:pointer; }
    .btn.ghost { background:var(--surface-muted); color:var(--brand-700); } .btn.sm { padding:6px 12px; font-size:15px; }
    .btn:disabled { opacity:.5; cursor:not-allowed; }
    .found__head { display:flex; justify-content:space-between; align-items:center; gap:10px; margin:14px 0 6px; font:600 15px var(--font-sans); }
    .found { list-style:none; margin:0; padding:0; max-height:300px; overflow-y:auto; border:1px solid var(--surface-border); border-radius:10px; }
    .found li { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px 12px; border-top:1px solid var(--surface-border); font:400 16px var(--font-sans); }
    .found li:first-child { border-top:0; }
    .all { display:flex; gap:18px; flex-wrap:wrap; align-items:flex-end; }
    .all__one { display:flex; gap:6px; flex-wrap:wrap; align-items:center; } .all__one .tick { flex-basis:100%; }
    .tick { display:flex; gap:8px; align-items:center; font:600 15px var(--font-sans); }
    .wrap { overflow-x:auto; }
    table { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    th { text-align:left; font:700 13px var(--font-sans); letter-spacing:.06em; text-transform:uppercase; color:var(--content-muted); padding:8px 12px; background:var(--surface-muted); white-space:nowrap; }
    td { padding:10px 12px; border-top:1px solid var(--surface-border); vertical-align:top; }
    td:first-child { min-width:150px; } td:nth-child(2) { min-width:150px; } td .btn { margin-top:6px; }
    .cell { display:flex; gap:8px; align-items:flex-start; }
    .cell__times { display:flex; flex-direction:column; gap:6px; }
    .cell__times label { display:flex; gap:6px; align-items:center; font:400 15px var(--font-sans); color:var(--content-muted); }
    .time { display:flex; flex-direction:column; gap:4px; font:400 14px var(--font-sans); color:var(--content-muted); }
    .tag { display:inline-block; margin-top:2px; padding:2px 10px; border-radius:10px; font:600 14px var(--font-sans); background:var(--info-bg); color:var(--info); }
    .tag[data-tone=ok] { background:var(--success-bg); color:var(--success); }
    .tag[data-tone=bad] { background:var(--danger-bg, var(--surface-muted)); color:var(--danger); }
    .hint { margin:10px 0; font:400 15px var(--font-sans); color:var(--content-muted); }
    .muted { color:var(--content-muted); } .err { color:var(--danger); font:600 16px var(--font-sans); }
    .foot { display:flex; justify-content:flex-end; align-items:center; gap:14px; flex-wrap:wrap; }
  `]
})
export class FranchiseBranchSetup implements OnInit {
  readonly id = input.required<string>();
  private readonly service = inject(PartnerApplicationService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly auth = inject(AuthService);
  protected readonly typeLabels = FRANCHISE_LABELS;
  protected readonly ownershipLabels = OWNERSHIP_LABELS;
  protected readonly tierLabels = TIER_LABELS;
  protected readonly services = SERVICES;
  protected readonly serviceLabels = SERVICE_LABELS;
  protected readonly problem = rowProblem;

  readonly app = signal<PartnerApplication | null>(null);
  readonly rows = signal<SetupRow[]>([]);
  readonly hubs = signal<Branch[]>([]);
  readonly hubId = signal<string | null>(null);
  readonly emailTaken = signal(false);
  readonly found = signal<Place[] | null>(null);
  readonly more = signal(false);
  readonly finding = signal(false);
  readonly saving = signal(false);
  /** Set by the first press of Create: only then are missing entries pointed out. */
  readonly tried = signal(false);
  readonly error = signal<string | null>(null);
  readonly addable = computed(() => (this.found() ?? []).filter((p) => !this.has(p.pincode)
    && pincodeOutcome(this.app()?.franchiseType ?? null, p, this.hubId()).tone !== 'bad'));

  branchCode = '';
  branchName = '';
  loginEmail = '';
  gst = '';
  q = '';
  readonly all = setupRow('', null).cells;

  ngOnInit(): void {
    this.service.get(this.id()).subscribe({
      next: (a) => {
        this.breadcrumb.set([{ label: 'Administration' }, { label: 'Partner Applications', route: '/partner-applications' },
          { label: a.referenceNo, route: `/partner-applications/${a.id}` }, { label: 'Create branch' }]);
        this.service.branchSetup(this.id()).subscribe({
          next: (s) => {
            this.branchName = s.branchName;
            this.loginEmail = s.loginEmail ?? '';
            this.emailTaken.set(s.loginEmailTaken);
            this.gst = s.gstNumber ?? '';
            this.rows.set(s.pincodes.map((p) => setupRow(p.pincode, p.place, p.services)));
            this.app.set(a);
          },
          error: (e) => this.error.set(apiMessage(e, 'Could not open this page.'))
        });
        if (a.franchiseType !== 'SUPER') {
          this.service.hubs().subscribe({
            next: (p) => this.hubs.set(p.content),
            error: () => this.notify.error('Could not load the hubs. Reload the page to choose one.')
          });
        }
      },
      error: (e) => this.error.set(apiMessage(e, 'Could not load this application.'))
    });
  }

  has(pincode: string): boolean {
    return this.rows().some((r) => r.pincode === pincode);
  }

  outcome(p: Place | null): ReturnType<typeof pincodeOutcome> {
    return pincodeOutcome(this.app()?.franchiseType ?? null, p, this.hubId());
  }

  where(p: Place): string {
    return [p.area, p.taluka, p.district].filter((x, i, l) => !!x && l.indexOf(x) === i).join(', ');
  }

  find(): void {
    const q = this.q.trim();
    if (q.length < 3 || this.finding()) return;
    this.finding.set(true);
    this.service.places(this.id(), q).subscribe({
      next: (r) => { this.finding.set(false); this.found.set(r.places); this.more.set(r.more); },
      error: (e) => { this.finding.set(false); this.notify.error(apiMessage(e, 'Could not search.')); }
    });
  }

  /** A new row starts with the services and times ticked in the "all PIN codes" strip. */
  add(...places: Place[]): void {
    this.rows.update((rows) => [...rows, ...places.map((p) => {
      const row = setupRow(p.pincode, p);
      SERVICES.forEach((s) => { if (this.all[s].on) row.cells[s] = { ...this.all[s] }; });
      return row;
    })]);
  }

  addAll(): void {
    this.add(...this.addable());
  }

  remove(pincode: string): void {
    this.rows.update((rows) => rows.filter((r) => r.pincode !== pincode));
  }

  applyAll(): void {
    this.rows.update((rows) => rows.map((r) => {
      const cells = { ...r.cells };
      SERVICES.forEach((s) => { if (this.all[s].on) cells[s] = { ...this.all[s] }; });
      return { ...r, cells };
    }));
  }

  /** The first thing that stops the save, or null. */
  stopper(): string | null {
    if (!this.branchCode.trim()) return 'Enter a branch code.';
    if (!this.branchName.trim()) return 'Enter a branch name.';
    const rows = this.rows();
    if (!rows.length) return 'Add at least one PIN code.';
    if (rows.length > 500) return 'At most 500 PIN codes at a time. More can be added to the branch later.';
    const held = rows.filter((r) => this.outcome(r.place).tone === 'bad');
    if (held.length) return `Remove ${held.map((r) => r.pincode).slice(0, 5).join(', ')}${held.length > 5 ? ` and ${held.length - 5} more` : ''}: see Status.`;
    const bad = rows.find((r) => rowProblem(r));
    return bad ? `PIN code ${bad.pincode}: ${rowProblem(bad)}.` : null;
  }

  create(): void {
    this.tried.set(true);
    if (this.saving() || this.stopper()) return;
    this.saving.set(true);
    this.service.createBranch(this.id(), {
      branchCode: this.branchCode.trim(), branchName: this.branchName.trim(), loginEmail: this.loginEmail.trim() || null,
      gstNumber: this.gst.trim() || null, hubId: this.hubId(),
      pincodes: this.rows().map((r) => ({
        pincode: r.pincode,
        services: SERVICES.filter((s) => r.cells[s].on).map((s) => ({ service: s, firstCutoff: r.cells[s].first, secondCutoff: r.cells[s].second }))
      }))
    }).subscribe({
      next: (b) => { this.saving.set(false); this.notify.success(`Branch ${b.branchName} created.`); this.showLogin(b); },
      error: (e) => { this.saving.set(false); this.notify.error(apiMessage(e, 'Could not create the branch.')); }
    });
  }

  /** The password is readable only now, so the dialog stays until dismissed. */
  private showLogin(b: FranchiseBranch): void {
    this.dialog.open(BranchCredentialsDialog, {
      data: {
        branchCode: b.branchCode, branchName: b.branchName, companyCode: this.auth.companyCode,
        user: { email: b.loginEmail, temporaryPassword: b.temporaryPassword, assignedAsManager: true, roleCode: 'BRANCH_MANAGER' }
      },
      autoFocus: false, disableClose: true, panelClass: 'app-dialog'
    }).afterClosed().subscribe(() => this.router.navigate(['/partner-applications', this.id()]));
  }
}
