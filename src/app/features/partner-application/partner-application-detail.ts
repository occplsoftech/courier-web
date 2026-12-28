import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { PermissionService } from '@core/auth/permission.service';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { apiMessage } from '@features/communication/api-error';
import { FranchiseOnboarding } from './franchise-onboarding';
import { PartnerApplicationService } from './partner-application.service';
import {
  AREA_TYPE_LABELS, ApprovalStepView, CLIENT_SERVICE_LABELS, KIND_LABELS, VEHICLE_LABELS, WORK_LABELS, FRANCHISE_LABELS, FranchiseOwnership, FranchiseType, LocationTier, OFFERED_TYPES, Onboarding, OWNERSHIP_LABELS,
  PartnerApplication, PartnerApplicationHistory, PartnerApplicationStatus, PartnerService, SERVICE_LABELS, STATUS_LABELS, TIERS, TIER_LABELS, cutoff, needsReason, nextStatuses, statusTone
} from './partner-application.models';

/**
 * One application. A delivery partner or business client: their answers, status, and a link to create the user or customer.
 * A franchise: the applicant's answers, PIN codes, the three department approvals in order (Accounts,
 * IT & Tech, Operation), the onboarding steps, ownership, tier and type, the branch made from it, status change, notes and timeline.
 */
@Component({
  selector: 'app-partner-application-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, FranchiseOnboarding, RouterLink, UiCard, UiLoader],
  template: `
    <div class="page">
      <a class="back" routerLink="/partner-applications" [queryParams]="backParams()">← Partner Applications</a>
      @if (error()) {
        <app-card><p class="err" role="alert">{{ error() }}</p></app-card>
      } @else if (app(); as a) {
        <header class="head">
          <div>
            <h1 class="text-h1">{{ a.kind === 'BUSINESS_CLIENT' ? a.firmName : a.ownerName }} <span class="ref">{{ a.referenceNo }}</span></h1>
            <p class="text-caption">{{ a.franchiseType ? typeLabels[a.franchiseType] : kindLabels[a.kind] }} · received {{ a.createdAt | date: 'd MMM y, h:mm a' }}</p>
          </div>
          <span class="badge" [attr.data-tone]="tone(a.status)">{{ statusLabels[a.status] }}</span>
        </header>

        <div class="grid">
          <div class="col">
            <app-card>
              <h2 class="h2">{{ a.kind === 'BUSINESS_CLIENT' ? 'Company and contact' : 'Applicant' }}</h2>
              <dl>
                @if (a.kind === 'BUSINESS_CLIENT') {
                  <dt>Company</dt><dd>{{ a.firmName }}</dd>
                  <dt>Contact person</dt><dd>{{ a.ownerName }}@if (a.designation) { · {{ a.designation }} }</dd>
                  <dt>GST</dt><dd>{{ a.gstNumber || '—' }}</dd>
                } @else {
                  <dt>Name</dt><dd>{{ a.ownerName }}</dd>
                  @if (a.kind === 'FRANCHISE') { <dt>Firm</dt><dd>{{ a.firmName || '—' }}</dd> }
                }
                <dt>Mobile</dt><dd><a [href]="'tel:+91' + a.mobile">{{ a.mobile }}</a> @if (a.mobileVerifiedAt) { <span class="ok">✓ verified</span> } @else { <span class="unv">not verified</span> }</dd>
                <dt>WhatsApp</dt><dd>@if (a.whatsapp) { <a [href]="'https://wa.me/91' + a.whatsapp" target="_blank" rel="noopener">{{ a.whatsapp }}</a> } @else { — }</dd>
                <dt>E-mail</dt><dd>@if (a.email) { <a [href]="'mailto:' + a.email">{{ a.email }}</a> } @else { — }</dd>
              </dl>
            </app-card>

            <app-card>
              <h2 class="h2">{{ a.kind === 'RIDER' ? 'Home' : a.kind === 'BUSINESS_CLIENT' ? 'Pickup from' : 'Office' }}</h2>
              <dl>
                <dt>Address</dt><dd>{{ a.officeAddress || '—' }}</dd>
                <dt>PIN code</dt><dd>{{ a.officePincode || '—' }}</dd>
                <dt>Area</dt><dd>{{ a.officeArea || '—' }}</dd>
                <dt>Taluka</dt><dd>{{ a.officeTaluka || a.officeCity || '—' }}</dd>
                <dt>District</dt><dd>{{ a.officeDistrict || '—' }}</dd>
                <dt>State</dt><dd>{{ a.officeState || '—' }}</dd>
                <dt>Zone</dt><dd>{{ a.officeZone || '—' }}</dd>
                @if (a.kind === 'FRANCHISE') {
                  <dt>Map</dt><dd>@if (a.mapLink) { <a [href]="a.mapLink" target="_blank" rel="noopener noreferrer">Open in Google Maps</a> } @else { — }</dd>
                }
              </dl>
            </app-card>

            @if (a.kind === 'RIDER') {
              <app-card>
                <h2 class="h2">Work</h2>
                <dl data-rider>
                  <dt>Vehicle</dt><dd>{{ a.vehicleType ? vehicleLabels[a.vehicleType] : '—' }}</dd>
                  <dt>Driving licence</dt><dd>{{ yesNo(a.hasDrivingLicence) }}</dd>
                  <dt>Android phone</dt><dd>{{ yesNo(a.hasSmartphone) }}@if (a.hasSmartphone === false) { <span class="unv">needed for the rider app</span> }</dd>
                  <dt>Wants to work</dt><dd>{{ a.workType ? workLabels[a.workType] : '—' }}</dd>
                  <dt>Delivery experience</dt><dd>{{ a.businessExperience || '—' }}</dd>
                  <dt>Can start</dt><dd>{{ a.canStart || '—' }}</dd>
                  <dt>Heard of us from</dt><dd>{{ a.leadSource || '—' }}</dd>
                </dl>
              </app-card>
            }
            @if (a.kind === 'BUSINESS_CLIENT') {
              <app-card>
                <h2 class="h2">Shipping</h2>
                <dl data-client>
                  <dt>Ships</dt><dd>{{ a.goodsType || '—' }}</dd>
                  <dt>Shipments per day</dt><dd>{{ a.shipmentsPerDay ?? '—' }}</dd>
                  <dt>Usual weight</dt><dd>{{ a.usualWeight || '—' }}</dd>
                  <dt>Services needed</dt><dd>{{ needs(a) }}</dd>
                  <dt>Ships to</dt><dd>{{ a.shipsTo || '—' }}</dd>
                  <dt>Courier used now</dt><dd>{{ a.existingTieUps || '—' }}</dd>
                  <dt>Heard of us from</dt><dd>{{ a.leadSource || '—' }}</dd>
                </dl>
              </app-card>
            }

            @if (a.kind === 'FRANCHISE') {
            <app-card>
              <h2 class="h2">Business</h2>
              <dl>
                <dt>Business experience</dt><dd>{{ a.businessExperience || '—' }}</dd>
                <dt>Logistics experience</dt><dd>{{ a.logisticsExperience === null ? '—' : (a.logisticsExperience ? 'Yes' : 'No') }}</dd>
                <dt>Monthly turnover</dt><dd>{{ a.monthlyTurnover || '—' }}</dd>
                <dt>Annual income</dt><dd>{{ a.annualIncome || '—' }}</dd>
                <dt>GST</dt><dd>{{ a.gstNumber || '—' }}</dd>
                <dt>Udyam</dt><dd>{{ a.udyamNumber || '—' }}</dd>
              </dl>
            </app-card>

            <app-card>
              <h2 class="h2">Office, vehicles &amp; staff</h2>
              <dl>
                <dt>Office</dt><dd>{{ yesNo(a.hasOffice) }}@if (a.hasOffice && a.officeAreaSqft) { · {{ a.officeAreaSqft }} sq ft }</dd>
                <dt>Vehicles</dt><dd>{{ yesNo(a.hasVehicles) }}@if (a.hasVehicles) { · 2-wheelers {{ a.twoWheelers ?? 0 }}, 3-wheelers {{ a.threeWheelers ?? 0 }}, 4-wheelers {{ a.fourWheelers ?? 0 }} }</dd>
                <dt>Staff now</dt><dd>{{ a.staffCount ?? '—' }}</dd>
              </dl>
            </app-card>

            <app-card>
              <h2 class="h2">Area &amp; business potential</h2>
              <dl>
                <dt>Area type</dt><dd>{{ a.areaType ? areaLabels[a.areaType] : '—' }}</dd>
                <dt>Industry served</dt><dd>{{ a.industryServed || '—' }}</dd>
                <dt>Nearest airport</dt><dd>{{ a.nearestAirport || '—' }}@if (a.airportDistanceKm != null) { · {{ a.airportDistanceKm }} km away }</dd>
                <dt>Shipments per day</dt><dd>{{ a.shipmentsPerDay ?? '—' }}</dd>
                <dt>Key shippers</dt><dd>{{ a.keyShippers || '—' }}</dd>
                <dt>Existing tie-ups</dt><dd>{{ a.existingTieUps || '—' }}</dd>
                <dt>Heard of us from</dt><dd>{{ a.leadSource || '—' }}</dd>
              </dl>
            </app-card>

            }

            @if (a.reason) {
              <app-card>
                <h2 class="h2">{{ a.kind === 'FRANCHISE' ? 'Why OCCPL and this franchise type' : 'Message' }}</h2>
                <p class="reason">{{ a.reason }}</p>
              </app-card>
            }

            @if (a.kind !== 'BUSINESS_CLIENT') {
            <app-card>
              <h2 class="h2">{{ a.kind === 'RIDER' ? 'PIN codes where they want to work' : 'PIN codes they can serve' }} ({{ a.pincodes?.length ?? 0 }})</h2>
              <div class="wrap">
                <table>
                  <thead><tr><th>PIN</th><th>Area</th><th>Taluka</th><th>District</th><th>State</th><th>Zone</th>@if (a.kind === 'FRANCHISE') { <th>Services</th><th>Cut-offs</th> }</tr></thead>
                  <tbody>
                    @for (p of a.pincodes ?? []; track p.pincode) {
                      <tr><td><strong>{{ p.pincode }}</strong></td><td>{{ p.area || '—' }}</td><td>{{ p.taluka || '—' }}</td><td>{{ p.district || '—' }}</td><td>{{ p.state || '—' }}</td><td>{{ p.zone || '—' }}</td>
                        @if (a.kind === 'FRANCHISE') {
                        <td>{{ services(p.services) }}</td>
                        <td class="nowrap">@if (p.firstCutoff) { 1st {{ cutoff(p.firstCutoff) }}@if (p.secondCutoff) {<br />2nd {{ cutoff(p.secondCutoff) }}} } @else { — }</td>
                        }</tr>
                    }
                  </tbody>
                </table>
              </div>
            </app-card>
            }
          </div>

          <div class="col">
            @if (a.kind !== 'FRANCHISE' && a.status === 'APPROVED') {
              <app-card>
                <h2 class="h2">Next step</h2>
                @if (a.kind === 'RIDER') {
                  <p class="muted">Approved. Create the login. Name, mobile and e-mail are filled in; choose the branch and the delivery role.</p>
                  @if (canCreateUser()) { <a class="btn link" data-create-user routerLink="/users/new" [queryParams]="{ application: a.id }">Create user</a> }
                } @else {
                  <p class="muted">Approved. Create the business customer. Company, contact, GST and address are filled in.</p>
                  @if (canCreateCustomer()) { <a class="btn link" data-create-customer routerLink="/customers/new" [queryParams]="{ type: 'BUSINESS', application: a.id }">Create business customer</a> }
                }
              </app-card>
            }

            @if (a.kind === 'FRANCHISE') {
            <app-franchise-onboarding [applicationId]="a.id" [branchId]="a.branchId ?? null" [canUpdate]="canUpdate()" [version]="onboardingVersion()"
              (loaded)="onboarding.set($event)" (changed)="onOnboardingChanged()" />

            @if (a.status === 'APPROVED') {
              <app-card>
                <h2 class="h2">Branch</h2>
                @if (a.branchId) {
                  <p class="done" data-branch>Created: <a [routerLink]="['/branches', a.branchId]">{{ a.branchName || 'Open branch' }}{{ a.branchCode ? ' (' + a.branchCode + ')' : '' }}</a></p>
                  @if (isAdmin()) {
                    <a class="btn link" data-pincodes [routerLink]="['/partner-applications', a.id, 'pincodes', a.branchId]">PIN codes and cut-offs</a>
                  }
                } @else {
                  @if (setupBlocker(); as why) {
                    <p class="muted" data-blocker>{{ why }}</p>
                  } @else {
                    <p class="muted">Approved by all three departments. Assign PIN codes or areas and create its branch and login.</p>
                    <a class="btn link" data-create-branch [routerLink]="['/partner-applications', a.id, 'create-branch']">Assign PIN codes and create branch</a>
                  }
                }
              </app-card>
            }

            <app-card>
              <h2 class="h2">Franchise details</h2>
              @if (canUpdate() && !a.branchId) {
                <label class="lbl" for="pa-own">Owned by</label>
                <select id="pa-own" [(ngModel)]="ownership">
                  <option ngValue="SELF">Self (our own company)</option>
                  <option ngValue="OTHER">Other (outside owner)</option>
                </select>
                <label class="lbl" for="pa-tier">Location tier</label>
                <select id="pa-tier" [(ngModel)]="tier">
                  <option [ngValue]="null">Not chosen</option>
                  @for (t of tiers; track t) { <option [ngValue]="t">{{ tierLabels[t] }}</option> }
                </select>
                @if (a.suggestedTier && a.suggestedTier !== tier) {
                  <p class="muted suggest" data-suggested-tier>The applicant's area type points to {{ tierLabels[a.suggestedTier] }}.</p>
                }
                <label class="lbl" for="pa-type">Franchise type</label>
                <select id="pa-type" [(ngModel)]="type">
                  @for (t of typeOptions(); track t) { <option [ngValue]="t">{{ typeLabels[t] }}</option> }
                </select>
                <button type="button" class="btn" data-save-details [disabled]="busy() || !type || !detailsChanged()" (click)="saveDetails()">Save details</button>
              } @else {
                <dl>
                  <dt>Owned by</dt><dd>{{ ownershipLabels[a.ownership] }}</dd>
                  <dt>Location tier</dt><dd>{{ a.locationTier ? tierLabels[a.locationTier] : '—' }}</dd>
                  <dt>Franchise type</dt><dd>{{ a.franchiseType ? typeLabels[a.franchiseType] : '—' }}</dd>
                </dl>
              }
            </app-card>

            <app-card>
              <h2 class="h2">Approvals</h2>
              <p class="text-caption hint">In order: Accounts, then IT &amp; Tech, then Operation. Any one rejecting rejects it.</p>
              @if (onboarding()?.termsPending) {
                <p class="muted" data-terms-pending>Approvals open once the Commercial terms step is finished.</p>
              }
              @if (approvals() === null) {
                <p class="muted">Loading…</p>
              } @else {
                <ol class="steps">
                  @for (s of approvals(); track s.step) {
                    <li class="step" [attr.data-step]="s.step" [attr.data-decision]="s.decision || 'PENDING'">
                      <div class="step__head">
                        <span class="step__name">{{ s.label }}</span>
                        <span class="pill" [attr.data-tone]="s.decision === 'APPROVED' ? 'ok' : s.decision === 'REJECTED' ? 'bad' : 'wait'">
                          {{ s.decision === 'APPROVED' ? 'Approved' : s.decision === 'REJECTED' ? 'Rejected' : 'Pending' }}
                        </span>
                      </div>
                      @if (s.decision) {
                        <div class="tl__meta" data-decided-by>{{ s.decidedByName || '—' }} · {{ s.decidedAt | date: 'd MMM y, h:mm a' }}</div>
                        @if (s.remarks) { <div class="tl__note">{{ s.remarks }}</div> }
                      } @else if (s.canDecide && canUpdate()) {
                        <div class="step__acts">
                          <button type="button" class="btn sm" data-approve [disabled]="busy()" (click)="approveStep(s)">Approve</button>
                          <button type="button" class="btn sm danger" data-reject [disabled]="busy()" (click)="rejectStep(s)">Reject</button>
                        </div>
                      }
                    </li>
                  }
                </ol>
              }
            </app-card>

            }

            @if (canUpdate()) {
              <app-card>
                <h2 class="h2">Status</h2>
                @if (options().length === 0) {
                  <p class="muted">This application is approved. Its status can no longer change.</p>
                } @else {
                  <label class="lbl" for="pa-status">Move to</label>
                  <select id="pa-status" [(ngModel)]="nextStatus">
                    <option [ngValue]="null" disabled>Choose a status</option>
                    @for (s of options(); track s) { <option [ngValue]="s">{{ statusLabels[s] }}</option> }
                  </select>
                  <label class="lbl" for="pa-note">{{ nextStatus && reasonNeeded(nextStatus) ? 'Reason (required)' : 'Note (optional)' }}</label>
                  <textarea id="pa-note" rows="3" maxlength="1000" [(ngModel)]="statusNote"></textarea>
                  <button type="button" class="btn" [disabled]="!nextStatus || busy()" (click)="saveStatus()">Update status</button>
                }
              </app-card>

              <app-card>
                <h2 class="h2">Add a note</h2>
                <textarea rows="3" maxlength="1000" [(ngModel)]="note" aria-label="Note" placeholder="e.g. Called, will visit the office on Monday"></textarea>
                <button type="button" class="btn ghost" [disabled]="!note.trim() || busy()" (click)="saveNote()">Add note</button>
              </app-card>
            }

            <app-card>
              <h2 class="h2">Timeline</h2>
              @if (history() === null) {
                <p class="muted">Loading…</p>
              } @else {
                <ol class="tl">
                  @for (h of history(); track h.id) {
                    <li>
                      <div class="tl__what">{{ describe(h) }}</div>
                      @if (h.note) { <div class="tl__note">{{ h.note }}</div> }
                      <div class="tl__meta">{{ h.changedByName || (h.action === 'SUBMITTED' ? 'Applicant' : '—') }} · {{ h.createdAt | date: 'd MMM y, h:mm a' }}</div>
                    </li>
                  }
                </ol>
              }
            </app-card>
          </div>
        </div>
      } @else {
        <app-card><app-loader [minHeight]="220" caption="Loading…" /></app-card>
      }
    </div>
  `,
  styles: [`
    .back { font:600 17px var(--font-sans); color:var(--brand-700); text-decoration:none; }
    .head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; }
    .ref { font:600 18px var(--font-mono, monospace); color:var(--content-muted); margin-left:8px; }
    .grid { display:grid; grid-template-columns:minmax(0, 3fr) minmax(0, 2fr); gap:16px; align-items:start; }
    @media (max-width: 960px) { .grid { grid-template-columns:1fr; } }
    .col { display:flex; flex-direction:column; gap:16px; min-width:0; }
    .h2 { font:700 18px var(--font-sans); margin:0 0 12px; }
    dl { display:grid; grid-template-columns:180px 1fr; gap:8px 12px; margin:0; font:400 16px var(--font-sans); }
    @media (max-width: 600px) { dl { grid-template-columns:1fr; } dt { margin-top:6px; } }
    dt { color:var(--content-muted); } dd { margin:0; word-break:break-word; }
    a { color:var(--brand-700); font-weight:600; text-decoration:none; }
    .ok { color:var(--success); font-size:14px; margin-left:6px; } .unv { color:var(--content-muted); font-size:14px; margin-left:6px; }
    .wrap { overflow-x:auto; }
    table { width:100%; border-collapse:collapse; font:400 15px var(--font-sans); }
    th { text-align:left; font:700 13px var(--font-sans); letter-spacing:.06em; text-transform:uppercase; color:var(--content-muted); padding:8px 12px; background:var(--surface-muted); }
    td { padding:10px 12px; border-top:1px solid var(--surface-border); }
    .lbl { display:block; font:600 15px var(--font-sans); margin:10px 0 6px; }
    select, textarea { width:100%; box-sizing:border-box; padding:9px 12px; border:1px solid var(--surface-border); border-radius:10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content); }
    .btn { margin-top:12px; padding:9px 18px; border:0; border-radius:10px; background:var(--brand-700); color:#fff; font:700 16px var(--font-sans); cursor:pointer; }
    .btn.link { display:inline-block; color:#fff; text-decoration:none; }
    .done { margin:0; font:400 16px var(--font-sans); }
    .btn.ghost { background:var(--surface-muted); color:var(--brand-700); }
    .btn.sm { margin-top:0; padding:7px 14px; font-size:15px; }
    .btn.danger { background:var(--danger); }
    .suggest { margin:6px 0 0; font:400 15px var(--font-sans); }
    .hint { margin:-6px 0 12px; }
    .steps { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:12px; }
    .step { border:1px solid var(--surface-border); border-radius:12px; padding:10px 12px; }
    .step__head { display:flex; justify-content:space-between; align-items:center; gap:8px; }
    .step__name { font:600 16px var(--font-sans); }
    .step__acts { display:flex; gap:8px; margin-top:10px; }
    .pill { padding:3px 10px; border-radius:999px; font:700 13px var(--font-sans); background:var(--surface-muted); color:var(--content-muted); }
    .pill[data-tone=ok] { background:var(--success-bg); color:var(--success); }
    .pill[data-tone=bad] { background:var(--danger-bg, var(--surface-muted)); color:var(--danger); }
    .btn:disabled { opacity:.5; cursor:not-allowed; }
    .badge { padding:5px 14px; border-radius:999px; font:700 15px var(--font-sans); background:var(--info-bg); color:var(--info); }
    .badge[data-tone=ok] { background:var(--success-bg); color:var(--success); }
    .badge[data-tone=warn] { background:var(--warning-bg); color:var(--warning); }
    .badge[data-tone=bad] { background:var(--danger-bg, var(--surface-muted)); color:var(--danger); }
    .badge[data-tone=new] { background:var(--brand-700); color:#fff; }
    .reason { margin:0; white-space:pre-wrap; font:400 16px var(--font-sans); }
    .nowrap { white-space:nowrap; }
    .tl { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:14px; }
    .tl li { border-left:3px solid var(--surface-border); padding-left:12px; }
    .tl__what { font:600 16px var(--font-sans); }
    .tl__note { margin-top:4px; white-space:pre-wrap; font:400 15px var(--font-sans); }
    .tl__meta { margin-top:4px; font:400 14px var(--font-sans); color:var(--content-muted); }
    .muted { color:var(--content-muted); } .err { color:var(--danger); }
  `]
})
export class PartnerApplicationDetail implements OnInit {
  readonly id = input.required<string>();
  private readonly service = inject(PartnerApplicationService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly permissions = inject(PermissionService);
  private readonly dialogs = inject(DialogService);
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly typeLabels = FRANCHISE_LABELS;
  protected readonly ownershipLabels = OWNERSHIP_LABELS;
  protected readonly tiers = TIERS;
  protected readonly tierLabels = TIER_LABELS;
  protected readonly areaLabels = AREA_TYPE_LABELS;
  protected readonly tone = statusTone;
  protected readonly kindLabels = KIND_LABELS;
  protected readonly vehicleLabels = VEHICLE_LABELS;
  protected readonly workLabels = WORK_LABELS;
  protected readonly reasonNeeded = needsReason;
  protected readonly cutoff = cutoff;

  readonly app = signal<PartnerApplication | null>(null);
  readonly history = signal<PartnerApplicationHistory[] | null>(null);
  readonly approvals = signal<ApprovalStepView[] | null>(null);
  readonly onboarding = signal<Onboarding | null>(null);
  /** Raised to make the onboarding card read its steps again. */
  readonly onboardingVersion = signal(0);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly options = computed(() => { const a = this.app(); return a ? nextStatuses(a.status, a.kind) : []; });
  /** Only a company admin may open another branch's PIN codes. */
  readonly isAdmin = computed(() => this.permissions.hasRole('COMPANY_ADMIN'));
  readonly canUpdate = computed(() => this.permissions.hasPermission('PARTNER_APPLICATION_UPDATE'));
  /** The same roles as the routes these lead to. */
  readonly canCreateUser = computed(() => this.permissions.hasAnyRole(['COMPANY_ADMIN', 'BRANCH_MANAGER']));
  readonly canCreateCustomer = computed(() => this.permissions.hasAnyRole(['COMPANY_ADMIN', 'BRANCH_MANAGER', 'BOOKING_OPERATOR', 'CUSTOMER_SERVICE']));
  readonly backParams = computed(() => { const k = this.app()?.kind; return k && k !== 'FRANCHISE' ? { kind: k } : {}; });
  /** An older application's own type stays listed until one of the three is chosen. */
  readonly typeOptions = computed<FranchiseType[]>(() => {
    const t = this.app()?.franchiseType;
    return t && !OFFERED_TYPES.includes(t) ? [t, ...OFFERED_TYPES] : OFFERED_TYPES;
  });
  /** Why the branch cannot be created yet, or null when it can. */
  readonly setupBlocker = computed(() => {
    const a = this.app();
    if (!a?.franchiseType || !OFFERED_TYPES.includes(a.franchiseType)) return 'To create the branch, first choose Super, Booking or Delivery as the franchise type below.';
    if (!a.locationTier) return 'To create the branch, first choose the location tier below.';
    if (!this.permissions.hasRole('COMPANY_ADMIN')) return 'A company admin can now assign PIN codes and create the branch.';
    return null;
  });
  ownership: FranchiseOwnership = 'OTHER';
  tier: LocationTier | null = null;
  type: FranchiseType | null = null;
  nextStatus: PartnerApplicationStatus | null = null;
  statusNote = '';
  note = '';

  ngOnInit(): void {
    this.service.get(this.id()).subscribe({
      next: (a) => {
        this.show(a);
        this.loadApprovals();
        this.breadcrumb.set([{ label: 'Administration' }, { label: 'Partner Applications', route: '/partner-applications' },
          { label: a.referenceNo }]);
      },
      error: (e) => this.error.set(apiMessage(e, 'Could not load this application.'))
    });
    this.loadHistory();
  }

  needs(a: PartnerApplication): string {
    return (a.clientServices ?? []).map((s) => CLIENT_SERVICE_LABELS[s] ?? s).join(', ') || '—';
  }

  yesNo(v: boolean | null | undefined): string {
    return v === true ? 'Yes' : v === false ? 'No' : '—';
  }

  services(s: PartnerService[]): string {
    return (s ?? []).map((x) => SERVICE_LABELS[x] ?? x).join(', ') || '—';
  }

  describe(h: PartnerApplicationHistory): string {
    switch (h.action) {
      case 'SUBMITTED': return 'Application submitted';
      case 'NOTE': return 'Note';
      case 'APPROVAL': return 'Approval';
      case 'DETAILS_CHANGED': return 'Franchise details changed';
      case 'ONBOARDING': return 'Onboarding';
      case 'AREAS_CHANGED': return 'PIN codes changed';
      case 'BRANCH_CREATED': return 'Branch created';
      default: return `Status: ${h.fromStatus ? STATUS_LABELS[h.fromStatus] : '—'} → ${h.toStatus ? STATUS_LABELS[h.toStatus] : '—'}`;
    }
  }

  /** Shows the application and starts the details form from it. */
  private show(a: PartnerApplication): void {
    this.app.set(a);
    this.ownership = a.ownership;
    // The server leaves unset fields out of its answer.
    this.tier = a.locationTier ?? null;
    this.type = a.franchiseType ?? null;
  }

  detailsChanged(): boolean {
    const a = this.app();
    return !!a && (this.ownership !== a.ownership || this.tier !== (a.locationTier ?? null) || this.type !== (a.franchiseType ?? null));
  }

  saveDetails(): void {
    if (!this.type) return;
    this.busy.set(true);
    this.service.changeDetails(this.id(), this.ownership, this.tier, this.type).subscribe({
      next: (a) => { this.busy.set(false); this.show(a); this.notify.success('Details saved.'); this.loadHistory(); this.loadApprovals(); this.refreshOnboarding(); },
      error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not save the details.')); }
    });
  }

  saveStatus(): void {
    const next = this.nextStatus;
    if (!next) return;
    const note = this.statusNote.trim();
    if (needsReason(next) && !note) {
      this.notify.error(`Give a reason for ${next === 'REJECTED' ? 'rejecting' : 'putting on hold'} this application.`);
      return;
    }
    this.busy.set(true);
    this.service.changeStatus(this.id(), next, note || null).subscribe({
      next: (a) => {
        this.busy.set(false);
        this.app.update((cur) => ({ ...a, pincodes: a.pincodes ?? cur?.pincodes ?? null }));
        this.nextStatus = null;
        this.statusNote = '';
        this.notify.success(`Moved to ${STATUS_LABELS[a.status]}.`);
        this.loadHistory();
        this.loadApprovals();
        this.refreshOnboarding();
      },
      error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not change the status.')); }
    });
  }

  approveStep(s: ApprovalStepView): void {
    this.dialogs.confirm({
      title: `Approve for ${s.label}`, confirmLabel: 'Approve',
      message: `Approve this application for ${s.label}? Once all three departments approve, it moves to Approved.`
    }).subscribe((ok) => { if (ok) this.decide(s, 'APPROVED', null); });
  }

  rejectStep(s: ApprovalStepView): void {
    this.dialogs.prompt({
      title: `Reject for ${s.label}`, danger: true, confirmLabel: 'Reject', maxLength: 1000, label: 'Reason',
      message: 'Rejecting at any step rejects the whole application. It can be reopened later.'
    }).subscribe((reason) => { if (reason) this.decide(s, 'REJECTED', reason); });
  }

  private decide(s: ApprovalStepView, decision: 'APPROVED' | 'REJECTED', remarks: string | null): void {
    this.busy.set(true);
    this.service.decide(this.id(), s.step, decision, remarks).subscribe({
      next: (steps) => {
        this.busy.set(false);
        this.approvals.set(steps);
        this.notify.success(decision === 'APPROVED' ? `Approved for ${s.label}.` : `Rejected for ${s.label}.`);
        this.reloadApp();
        this.loadHistory();
        this.refreshOnboarding();
      },
      error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not save the decision.')); }
    });
  }

  saveNote(): void {
    const text = this.note.trim();
    if (!text) return;
    this.busy.set(true);
    this.service.addNote(this.id(), text).subscribe({
      next: () => { this.busy.set(false); this.note = ''; this.notify.success('Note added.'); this.loadHistory(); },
      error: (e) => { this.busy.set(false); this.notify.error(apiMessage(e, 'Could not add the note.')); }
    });
  }

  /** A step was finished or reopened: the status, approvals and timeline may have moved with it. */
  onOnboardingChanged(): void {
    this.reloadApp();
    this.loadApprovals();
    this.loadHistory();
  }

  private refreshOnboarding(): void {
    this.onboardingVersion.update((v) => v + 1);
  }

  private reloadApp(): void {
    this.service.get(this.id()).subscribe({ next: (a) => this.app.set(a), error: () => undefined });
  }

  /** Only a franchise is approved by the departments. */
  private loadApprovals(): void {
    if (this.app()?.kind !== 'FRANCHISE') return;
    this.service.approvals(this.id()).subscribe({
      next: (a) => this.approvals.set(a),
      error: () => this.approvals.set([])
    });
  }

  private loadHistory(): void {
    this.service.history(this.id()).subscribe({
      next: (h) => this.history.set(h),
      error: () => this.history.set([])
    });
  }
}
