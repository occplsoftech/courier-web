import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { apiMessage } from '@features/communication/api-error';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { PartnerApplicationService } from './partner-application.service';
import {
  FRANCHISE_LABELS, FranchiseAreas as Areas, Place, SERVICES, SERVICE_LABELS, SetupRow, deliveredBy, pincodeOutcome, rowProblem,
  rowServices, setupRow
} from './partner-application.models';

const SHOWN = 50;

/**
 * A franchise's own PIN codes: it adds more, picks the services at each and sets their two cut-off times. The office opens the
 * same page for any franchise branch, and alone may remove a PIN code. Only what changed is sent.
 */
@Component({
  selector: 'app-franchise-areas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, UiCard, UiLoader],
  template: `
    <div class="page">
      @if (id(); as app) { <a class="back" [routerLink]="['/partner-applications', app]">← Back to application</a> }
      @if (error()) {
        <app-card><p class="err" role="alert">{{ error() }}</p></app-card>
      } @else if (areas(); as a) {
        <header>
          <h1 class="text-h1">{{ a.office ? 'Franchise PIN codes' : 'My PIN codes' }}</h1>
          <p class="text-caption">{{ a.branchName }} ({{ a.branchCode }}) · {{ typeLabels[a.franchiseType] }}</p>
        </header>

        <app-card>
          <h2 class="h2">Add PIN codes or areas</h2>
          <form class="find" (ngSubmit)="find()">
            <input name="q" [(ngModel)]="q" placeholder="PIN code, area, taluka or district" aria-label="Find PIN codes to add" />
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
                      <span class="tag" [attr.data-tone]="toAdd(p).tone">{{ toAdd(p).text }}</span>
                    </span>
                    @if (has(p.pincode)) { <span class="muted">Added</span> }
                    @else if (toAdd(p).tone !== 'bad') { <button type="button" class="btn ghost sm" (click)="add(p)">Add</button> }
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
          <p class="hint">Tick a service and enter its 1st and 2nd cut-off, then set them on every PIN code{{ filter().trim() ? ' that matches the filter' : '' }}. Each PIN code can still be changed below.</p>
          <div class="find filter"><input name="filter" [ngModel]="filter()" (ngModelChange)="filter.set($event); shown.set(page)" placeholder="Filter this list by PIN code or area" aria-label="Filter this list" /></div>
          @if (matching().length === 0) {
            <p class="muted">{{ rows().length ? 'Nothing matches the filter.' : 'No PIN codes yet. Find and add them above.' }}</p>
          } @else {
            <div class="wrap">
              <table>
                <thead><tr><th>PIN code</th><th>Status</th>@for (s of services; track s) { <th>{{ serviceLabels[s] }}</th> }</tr></thead>
                <tbody>
                  @for (r of matching().slice(0, shown()); track r.pincode) {
                    <tr [attr.data-pin]="r.pincode">
                      <td><strong>{{ r.pincode }}</strong><br /><span class="muted">{{ r.place ? where(r.place) : '' }}</span>
                        @if (a.office || isNew(r)) { <br /><button type="button" class="btn ghost sm" [attr.aria-label]="'Remove ' + r.pincode" (click)="remove(r.pincode)">Remove</button> }</td>
                      <td><span class="tag" [attr.data-tone]="status(r).tone">{{ status(r).text }}</span>
                        @if (r.place && !r.place.serviceable) { <br /><span class="tag" data-tone="info">Switched off in PIN code master</span> }
                        @if (isNew(r)) { <br /><span class="tag">New, not saved</span> } @else if (isChanged(r)) { <br /><span class="tag">Changed, not saved</span> }
                        @if (needsWork(r); as why) { <br /><span class="tag" data-tone="bad">{{ why }}</span> }</td>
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
            @if (matching().length > shown()) {
              <p><button type="button" class="btn ghost" data-more (click)="shown.set(shown() + page)">Show more ({{ matching().length - shown() }} left)</button></p>
            }
          }
        </app-card>

        @if (pending(); as n) {
          <div class="foot">
            @if (tried() && stopper(); as why) { <span class="err" role="alert">{{ why }}</span> }
            <span class="muted" data-pending>{{ n }} PIN {{ n === 1 ? 'code' : 'codes' }} not saved{{ removed().length ? ' (' + removed().length + ' to remove)' : '' }}</span>
            <button type="button" class="btn ghost" data-undo [disabled]="saving()" (click)="show(a)">Undo changes</button>
            <button type="button" class="btn" data-save [disabled]="saving()" (click)="save()">{{ saving() ? 'Saving…' : 'Save changes' }}</button>
          </div>
        }
      } @else {
        <app-card><app-loader [minHeight]="220" caption="Loading…" /></app-card>
      }
    </div>
  `,
  styles: [`
    .back { font:600 17px var(--font-sans); color:var(--brand-700); text-decoration:none; }
    .h2 { font:700 18px var(--font-sans); margin:0 0 12px; }
    input:not([type=checkbox]), select { box-sizing:border-box; padding:9px 12px; border:1px solid var(--surface-border); border-radius:10px; font:400 16px var(--font-sans); background:var(--surface); color:var(--content); }
    input[type=time] { padding:6px 8px; width:124px; }
    input[type=checkbox] { width:18px; height:18px; accent-color:var(--brand-700); }
    .find { display:flex; gap:10px; flex-wrap:wrap; } .find input { flex:1 1 280px; }
    .filter { margin:12px 0; }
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
    .foot { position:sticky; bottom:0; padding:12px 16px; background:var(--surface); border-top:1px solid var(--surface-border); display:flex; justify-content:flex-end; align-items:center; gap:14px; flex-wrap:wrap; }
  `]
})
export class FranchiseAreas implements OnInit {
  /** Both only when the office opens the page from an application. */
  readonly id = input<string>();
  readonly branchId = input<string>();
  private readonly service = inject(PartnerApplicationService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  protected readonly typeLabels = FRANCHISE_LABELS;
  protected readonly services = SERVICES;
  protected readonly page = SHOWN;
  protected readonly serviceLabels = SERVICE_LABELS;

  readonly areas = signal<Areas | null>(null);
  readonly rows = signal<SetupRow[]>([]);
  /** Saved PIN codes taken off the list, still to be saved. */
  readonly removed = signal<string[]>([]);
  readonly found = signal<Place[] | null>(null);
  readonly more = signal(false);
  readonly finding = signal(false);
  readonly saving = signal(false);
  readonly tried = signal(false);
  readonly error = signal<string | null>(null);
  readonly filter = signal('');
  readonly shown = signal(SHOWN);
  readonly matching = computed(() => {
    const f = this.filter().trim().toLowerCase();
    return !f ? this.rows() : this.rows().filter((r) => r.pincode.startsWith(f) || (!!r.place && this.where(r.place).toLowerCase().includes(f)));
  });
  readonly addable = computed(() => (this.found() ?? []).filter((p) => !this.has(p.pincode) && this.toAdd(p).tone !== 'bad'));

  q = '';
  readonly all = setupRow('', null).cells;
  /** Each saved PIN code as the server has it. */
  private saved = new Map<string, string>();

  ngOnInit(): void {
    this.service.areas(this.branchId()).subscribe({
      next: (a) => {
        const app = this.id();
        this.breadcrumb.set(app
          ? [{ label: 'Administration' }, { label: 'Partner Applications', route: '/partner-applications' },
            { label: 'Application', route: `/partner-applications/${app}` }, { label: 'PIN codes' }]
          : [{ label: 'My PIN Codes' }]);
        this.show(a);
      },
      error: (e) => this.error.set(apiMessage(e, 'Could not load the PIN codes.'))
    });
  }

  /** The list as the server has it: at first, after a save, and to undo. */
  show(a: Areas): void {
    this.areas.set(a);
    const rows = a.pincodes.map((p) => setupRow(p.pincode, p.place ?? null, p.services));
    this.saved = new Map(rows.map((r) => [r.pincode, this.key(r)]));
    this.rows.set(rows);
    this.removed.set([]);
    this.tried.set(false);
  }

  has(pincode: string): boolean {
    return this.rows().some((r) => r.pincode === pincode);
  }

  isNew(r: SetupRow): boolean {
    return !this.saved.has(r.pincode);
  }

  isChanged(r: SetupRow): boolean {
    return !this.isNew(r) && this.saved.get(r.pincode) !== this.key(r);
  }

  /** What would happen to a PIN code that is added now. One just taken off this list only comes back. */
  toAdd(p: Place): ReturnType<typeof pincodeOutcome> {
    const a = this.areas();
    return this.saved.has(p.pincode) ? deliveredBy(a?.franchiseType ?? null, p, a?.branchId ?? '')
      : pincodeOutcome(a?.franchiseType ?? null, p, a?.hubId ?? null);
  }

  status(r: SetupRow): ReturnType<typeof pincodeOutcome> {
    const a = this.areas();
    return this.isNew(r) ? pincodeOutcome(a?.franchiseType ?? null, r.place, a?.hubId ?? null)
      : deliveredBy(a?.franchiseType ?? null, r.place, a?.branchId ?? '');
  }

  /** A row the office gave without services always says so; a missing entry elsewhere once Save was pressed. */
  needsWork(r: SetupRow): string | null {
    const problem = rowProblem(r);
    return problem && (this.tried() || (!this.isNew(r) && !this.isChanged(r))) ? problem : null;
  }

  where(p: Place): string {
    return [p.area, p.taluka, p.district].filter((x, i, l) => !!x && l.indexOf(x) === i).join(', ');
  }

  find(): void {
    const q = this.q.trim();
    if (q.length < 3 || this.finding()) return;
    this.finding.set(true);
    this.service.areaPlaces(q, this.branchId()).subscribe({
      next: (r) => { this.finding.set(false); this.found.set(r.places); this.more.set(r.more); },
      error: (e) => { this.finding.set(false); this.notify.error(apiMessage(e, 'Could not search.')); }
    });
  }

  /** New rows go on top, with the services and times ticked in the "all PIN codes" strip. */
  add(...places: Place[]): void {
    const back = new Set(places.map((p) => p.pincode));
    this.removed.update((r) => r.filter((p) => !back.has(p)));
    this.rows.update((rows) => [...places.map((p) => {
      const was = this.areas()?.pincodes.find((x) => x.pincode === p.pincode);
      if (was) return setupRow(p.pincode, p, was.services);
      const row = setupRow(p.pincode, p);
      SERVICES.forEach((s) => { if (this.all[s].on) row.cells[s] = { ...this.all[s] }; });
      return row;
    }), ...rows]);
  }

  addAll(): void {
    this.add(...this.addable());
  }

  remove(pincode: string): void {
    this.rows.update((rows) => rows.filter((r) => r.pincode !== pincode));
    if (this.saved.has(pincode)) this.removed.update((r) => [...r, pincode]);
  }

  /** On the rows the filter shows, all of them when it is empty. */
  applyAll(): void {
    const chosen = new Set(this.matching());
    this.rows.update((rows) => rows.map((r) => {
      if (!chosen.has(r)) return r;
      const cells = { ...r.cells };
      SERVICES.forEach((s) => { if (this.all[s].on) cells[s] = { ...this.all[s] }; });
      return { ...r, cells };
    }));
  }

  pending(): number {
    return this.rows().filter((r) => this.isNew(r) || this.isChanged(r)).length + this.removed().length;
  }

  /** The first thing that stops the save, or null. */
  stopper(): string | null {
    const mine = this.rows().filter((r) => this.isNew(r) || this.isChanged(r));
    if (mine.filter((r) => this.isNew(r)).length > 500) return 'Add at most 500 PIN codes at a time.';
    const bad = mine.find((r) => rowProblem(r));
    return bad ? `PIN code ${bad.pincode}: ${rowProblem(bad)}.` : null;
  }

  save(): void {
    this.tried.set(true);
    if (this.saving() || !this.pending() || this.stopper()) return;
    this.saving.set(true);
    const rows = this.rows();
    this.service.saveAreas({
      added: rows.filter((r) => this.isNew(r)).map(rowServices), changed: rows.filter((r) => this.isChanged(r)).map(rowServices),
      removed: this.removed()
    }, this.branchId()).subscribe({
      next: (a) => { this.saving.set(false); this.found.set(null); this.show(a); this.notify.success('Changes saved.'); },
      error: (e) => { this.saving.set(false); this.notify.error(apiMessage(e, 'Could not save the changes.')); }
    });
  }

  private key(r: SetupRow): string {
    return JSON.stringify(rowServices(r).services);
  }
}
