import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { ApiService } from '@core/services/api.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';

export type UserImportAction = 'CREATE' | 'EXISTS' | 'ERROR';
export interface UserImportLine {
  row: number; username: string | null; name: string | null; email: string | null; emailNote: string | null;
  mobile: string | null; role: string | null; branch: string | null; action: UserImportAction; message: string | null;
}
export interface UserImportReport {
  applied: boolean; rows: number; create: number; exists: number; errors: number; defaultPassword: string; lines: UserImportLine[];
}

const BASE = '/users/import';
function form(file: File): FormData { const f = new FormData(); f.append('file', file); return f; }

/**
 * Users → Import Users: upload the user list (Username, Name, Email, Contact No, UserType, Branch Code), see every
 * row checked, then create them all — each at their own branch, signing in with their username and the default
 * password, which they replace at their first sign-in.
 */
@Component({
  selector: 'app-user-import',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiCard],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Import Users</h1>
          <p class="text-caption">Create your staff from one Excel list, each at their own branch.</p></div>
        <div class="page__actions"><app-button variant="stroked" icon="arrow_back" (pressed)="back()">Users</app-button></div>
      </header>

      <app-card title="1 · File" subtitle="Columns: Username, Name, Email, Contact No, UserType, Branch Code (e.g. BC0001--HO PUNE).">
        <div class="file">
          <input #f type="file" accept=".xlsx" hidden (change)="choose(f.files); f.value = ''" />
          <app-button icon="upload" [disabled]="busy()" (pressed)="f.click()">{{ file() ? 'Choose another file' : 'Choose file' }}</app-button>
          @if (file(); as fl) { <span class="fname">{{ fl.name }}</span> }
        </div>
        <ul class="rules">
          <li>UserType: Delivery Boy → <b>Delivery Operator</b>, Staff → <b>Booking Operator</b>, Admin → <b>Branch Manager</b>. Each user works at their own branch only.</li>
          <li>They sign in with their <b>username</b> (spaces become dots, e.g. "MANAS BHALERAO" → manas.bhalerao) and the default password <b>Pass&#64;12345</b>.</li>
          <li>At their first sign-in they must set their own password.</li>
          <li>A user without their own email (shared or blank) gets a placeholder address that never receives mail.</li>
          <li>Upload again any time: users that already exist are left as they are.</li>
        </ul>
      </app-card>

      @if (preview(); as p) {
        <app-card title="2 · Check" [subtitle]="p.rows + ' row(s) in the list'">
          <div class="stats">
            <button type="button" class="stat" [class.on]="filter() === 'CREATE'" (click)="setFilter('CREATE')"><b>{{ p.create }}</b> new</button>
            <button type="button" class="stat" [class.on]="filter() === 'EXISTS'" (click)="setFilter('EXISTS')"><b>{{ p.exists }}</b> already there</button>
            <button type="button" class="stat stat--err" [class.on]="filter() === 'ERROR'" (click)="setFilter('ERROR')"><b>{{ p.errors }}</b> with errors</button>
            <button type="button" class="stat" [class.on]="filter() === 'ALL'" (click)="setFilter('ALL')">All</button>
          </div>
          <div class="scroll">
            <table>
              <thead><tr><th>Row</th><th>Username</th><th>Name</th><th>Role</th><th>Branch</th><th>Email</th><th>Mobile</th><th>Result</th></tr></thead>
              <tbody>
                @for (l of shown(); track l.row) {
                  <tr [class.err]="l.action === 'ERROR'">
                    <td>{{ l.row }}</td><td class="u">{{ l.username }}</td><td>{{ l.name }}</td><td>{{ l.role }}</td><td>{{ l.branch }}</td>
                    <td class="wrap">{{ l.email }}@if (l.emailNote) { <small class="note">{{ l.emailNote }}</small> }</td>
                    <td>{{ l.mobile || '—' }}</td>
                    <td class="wrap" [class.msg]="l.action === 'ERROR'">{{ result(l.action) }}@if (l.message) { · {{ l.message }} }</td>
                  </tr>
                } @empty { <tr><td colspan="8" class="empty">No rows here.</td></tr> }
              </tbody>
            </table>
          </div>
          @if (p.errors > 0) { <p class="warn">Rows with errors are skipped. Fix them in the list and upload again.</p> }
          <div class="actions">
            <app-button icon="group_add" [loading]="busy()" [disabled]="p.create === 0" (pressed)="apply()">Create {{ p.create }} user(s)</app-button>
          </div>
        </app-card>
      }

      @if (done(); as d) {
        <app-card title="Done">
          <p class="okmsg">{{ d.create }} user(s) created · {{ d.exists }} already there · {{ d.errors }} skipped with errors.</p>
          <p class="text-caption">Tell each person their username and the password <b>{{ d.defaultPassword }}</b>; they set their own at their first sign-in.</p>
          @if (d.errors) {
            <ul class="errs">@for (l of failed(); track l.row) { <li>Row {{ l.row }} · {{ l.username }}: {{ l.message }}</li> }</ul>
          }
          <div class="actions">
            <app-button (pressed)="back()">View users</app-button>
            <app-button variant="stroked" (pressed)="reset()">Import another list</app-button>
          </div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .file { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .fname { font:500 16px var(--font-sans); color:var(--content-muted); }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:980px; border-collapse:collapse; font:400 15px var(--font-sans); }
    th, td { padding:9px 12px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; }
    tbody tr:last-child td { border-bottom:0; }
    td.u { font-weight:600; white-space:nowrap; }
    td.wrap { overflow-wrap:anywhere; }
    .note { display:block; color:var(--content-muted); }
    tr.err td { background:var(--danger-bg, #fdecee); }
    td.msg { color:var(--danger, #b3123a); }
    td.empty { text-align:center; color:var(--content-muted); }
    .stats { display:flex; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
    .stat { border:1px solid var(--surface-border); background:var(--surface, #fff); border-radius:999px; padding:6px 14px; font:400 15px var(--font-sans); cursor:pointer; color:inherit; }
    .stat.on { border-color:var(--primary, #1b5fd1); box-shadow:inset 0 0 0 1px var(--primary, #1b5fd1); }
    .stat--err b { color:var(--danger, #b3123a); }
    .warn { margin:14px 0 0; padding:10px 14px; border-radius:10px; background:#fff4e0; color:#8a5300; font:500 15px var(--font-sans); }
    .okmsg { margin:0 0 8px; font:500 17px var(--font-sans); }
    .errs { margin:8px 0 0; padding-left:20px; color:var(--danger, #b3123a); }
    .actions { display:flex; gap:12px; margin-top:16px; flex-wrap:wrap; }
  `]
})
export class UserImport implements OnInit {
  private readonly api = inject(ApiService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  protected readonly file = signal<File | null>(null);
  protected readonly preview = signal<UserImportReport | null>(null);
  protected readonly done = signal<UserImportReport | null>(null);
  protected readonly busy = signal(false);
  protected readonly filter = signal<'ALL' | UserImportAction>('ALL');

  protected readonly shown = computed(() => {
    const p = this.preview();
    const f = this.filter();
    return !p ? [] : f === 'ALL' ? p.lines : p.lines.filter((l) => l.action === f);
  });
  protected readonly failed = computed(() => (this.done()?.lines ?? []).filter((l) => l.action === 'ERROR'));

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Users', route: '/users' }, { label: 'Import Users' }]);
  }

  protected choose(files: FileList | null): void {
    const f = files?.[0];
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.xlsx')) { this.notify.error('Choose an Excel (.xlsx) file.'); return; }
    this.file.set(f);
    this.done.set(null);
    this.busy.set(true);
    this.api.post<UserImportReport>(`${BASE}/preview`, form(f)).subscribe({
      next: (p) => { this.preview.set(p); this.busy.set(false); },
      error: (e: HttpErrorResponse) => { this.preview.set(null); this.busy.set(false); this.notify.error(e.error?.message ?? 'The list could not be checked.'); }
    });
  }

  protected apply(): void {
    const f = this.file();
    if (!f) return;
    this.busy.set(true);
    this.api.post<UserImportReport>(BASE, form(f)).subscribe({
      next: (r) => { this.done.set(r); this.preview.set(null); this.busy.set(false); this.notify.success(`${r.create} user(s) created.`); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'The users could not be created.'); }
    });
  }

  protected setFilter(f: 'ALL' | UserImportAction): void { this.filter.set(this.filter() === f ? 'ALL' : f); }
  protected result(a: UserImportAction): string { return { CREATE: 'New', EXISTS: 'Already there', ERROR: 'Error' }[a]; }
  protected reset(): void { this.file.set(null); this.preview.set(null); this.done.set(null); this.filter.set('ALL'); }
  protected back(): void { this.router.navigate(['/users']); }
}
