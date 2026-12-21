import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { BranchImportAction, BranchImportLine, BranchImportReport, LegacyBranchImportService } from './legacy-branch-import.service';

/**
 * Import old branches: upload the old software's branch master; each old branch is matched to a branch here (or the
 * admin picks one, or "new"), shown with its city / district / state from the pincode master; then import. New branches
 * get their branch login, shown once. Running it again adds nothing twice.
 */
@Component({
  selector: 'app-legacy-branch-import',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiCard],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Import Old Branches</h1>
          <p class="text-caption">Bring the old software's branches in with their old codes. Do this before importing old shipments.</p></div>
        <div class="page__actions"><app-button icon="download" variant="stroked" (pressed)="downloadTemplate()">Download template</app-button></div>
      </header>

      <app-card title="1 · File" subtitle="The old software's branch master, or the template filled in (.xlsx: Branch Name, Branch Code, Email, Contact No, Address, City, State, Pincode, GST Number, Contact Person).">
        <div class="file">
          <input #f type="file" accept=".xlsx" hidden (change)="choose(f.files); f.value = ''" />
          <app-button icon="upload" [disabled]="busy()" (pressed)="f.click()">{{ file() ? 'Choose another file' : 'Choose file' }}</app-button>
          @if (file(); as fl) {
            <span class="fchip"><span class="fname">{{ fl.name }}</span>
              <button type="button" class="fclear" [disabled]="busy()" (click)="removeFile(f)"
                      [attr.aria-label]="'Remove ' + fl.name" title="Remove file">×</button></span>
          }
        </div>
        <ul class="rules">
          <li>Each old branch is matched to a branch here (same code, else same name), or you pick one, or it is created new with its branch login.</li>
          <li>The <b>old code</b> becomes the branch code, also on a matched branch (new shipment numbers use it; old ones keep theirs). A matched branch keeps its name; only its empty fields are filled.</li>
          <li>City, district and state come from the <b>pincode master</b> (the old sheet's city is often wrong). PAN from the GST.</li>
          <li>A new branch signs in with its <b>Email</b> or its <b>Contact No</b>. No Email, or one that is already a login: a login address is made from the branch code.</li>
          <li><b>Contact Person</b> is the login user's name. Every new login is a <b>Branch Manager</b> with the default password, changed at first sign-in.</li>
        </ul>
      </app-card>

      @if (preview(); as p) {
        <app-card title="2 · Check" [subtitle]="p.rows + ' branch(es): ' + p.create + ' new, ' + p.update + ' matched, ' + p.unchanged + ' unchanged, ' + p.errors + ' with errors'">
          <div class="scroll">
            <table>
              <thead><tr><th>Old code</th><th>Old name</th><th>Goes to</th><th>City · District · State</th><th>Result</th><th>Warnings</th></tr></thead>
              <tbody>
                @for (l of p.lines; track l.row) {
                  <tr [class.err]="l.action === 'ERROR'">
                    <td class="code">{{ l.oldCode }}</td><td>{{ l.oldName }}</td>
                    <td>
                      <select [attr.aria-label]="'Branch for ' + l.oldCode" [value]="pick(l)" (change)="choose2(l.oldCode, $any($event.target).value)">
                        <option value="NEW" [selected]="pick(l) === 'NEW'">New branch</option>
                        @for (b of p.branches; track b.id) { <option [value]="b.id" [selected]="pick(l) === b.id">{{ b.name }} ({{ b.code }})</option> }
                      </select>
                    </td>
                    <td>{{ geo(l) }}</td>
                    <td class="wrap" [class.msg]="l.action === 'ERROR'">{{ result(l.action) }}@if (l.message) { · {{ l.message }} }</td>
                    <td class="wrap warns">@for (w of l.warnings; track $index) { <div>{{ w }}</div> }</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (p.create && p.defaultPassword) {
            <p class="text-caption" data-default-password>New branch logins: role <b>Branch Manager</b>, password <b class="code">{{ p.defaultPassword }}</b>. Each branch must set its own password at first sign-in.</p>
          }
          <div class="actions">
            <app-button icon="done_all" [loading]="busy()" [disabled]="p.create + p.update === 0" (pressed)="apply()">Import: {{ p.create }} new, {{ p.update }} matched</app-button>
          </div>
        </app-card>
      }

      @if (done(); as d) {
        <app-card title="Imported" [subtitle]="d.create + ' branch(es) added · ' + d.update + ' matched · ' + d.errors + ' with errors'">
          @if (logins().length) {
            <p class="warn">Branch logins (role Branch Manager). Hand them over; each branch must set its own password at first sign-in.</p>
            <div class="scroll"><table>
              <thead><tr><th>Branch</th><th>Login</th><th>Password</th></tr></thead>
              <tbody>@for (l of logins(); track l.row) { <tr><td>{{ l.oldName }} ({{ l.oldCode }})</td><td>{{ l.login }}</td><td class="code">{{ l.temporaryPassword || d.defaultPassword }}</td></tr> }</tbody>
            </table></div>
          }
          <p class="text-caption">Next: Business Customer → Import Old Customers, then Import Old Shipments.</p>
          <div class="actions"><app-button variant="stroked" (pressed)="reset()">Import another file</app-button></div>
        </app-card>
      }
    </div>
  `,
  styles: [`
    .file { display:flex; align-items:center; gap:14px; flex-wrap:wrap; }
    .fchip { display:inline-flex; align-items:center; gap:6px; min-width:0; }
    .fname { font:500 16px var(--font-sans); color:var(--content-muted); overflow-wrap:anywhere; }
    .fclear { display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; padding:0;
      border:0; border-radius:50%; background:var(--surface-muted); color:var(--content-muted); font:600 18px/1 var(--font-sans); cursor:pointer; }
    .fclear:hover:not(:disabled) { background:var(--danger-bg, #fdecee); color:var(--danger, #b3123a); }
    .fclear:disabled { opacity:.5; cursor:default; }
    .rules { margin:14px 0 0; padding-left:20px; color:var(--content-muted); font:400 15px/1.6 var(--font-sans); }
    .scroll { overflow-x:auto; border:1px solid var(--surface-border); border-radius:10px; }
    table { width:100%; min-width:960px; border-collapse:collapse; font:400 15px var(--font-sans); }
    th, td { padding:9px 12px; text-align:left; vertical-align:top; border-bottom:1px solid var(--surface-border); }
    th { background:var(--surface-muted); color:var(--content-muted); font-weight:600; }
    tbody tr:last-child td { border-bottom:0; }
    td.code { font-weight:600; white-space:nowrap; }
    td.wrap { overflow-wrap:anywhere; }
    td.warns { color:#8a5300; font-size:14px; }
    tr.err td { background:var(--danger-bg, #fdecee); }
    td.msg { color:var(--danger, #b3123a); }
    select { min-width:220px; padding:8px 10px; border:1px solid var(--surface-border); border-radius:8px; font:400 15px var(--font-sans); background:var(--surface, #fff); color:inherit; }
    .warn { margin:0 0 12px; padding:10px 14px; border-radius:10px; background:#fff4e0; color:#8a5300; font:500 15px var(--font-sans); }
    .actions { display:flex; gap:12px; margin-top:16px; flex-wrap:wrap; }
  `]
})
export class LegacyBranchImport implements OnInit {
  private readonly service = inject(LegacyBranchImportService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);

  protected readonly file = signal<File | null>(null);
  protected readonly preview = signal<BranchImportReport | null>(null);
  protected readonly done = signal<BranchImportReport | null>(null);
  protected readonly busy = signal(false);
  /** Old code → our branch id or "NEW", picked on this screen. */
  protected readonly choices = signal<Record<string, string>>({});
  protected readonly logins = signal<BranchImportLine[]>([]);

  ngOnInit(): void { this.breadcrumb.set([{ label: 'Administration' }, { label: 'Branches', route: '/branches' }, { label: 'Import Old Branches' }]); }

  protected choose(files: FileList | null): void {
    const f = files?.[0];
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.xlsx')) { this.notify.error('Choose an Excel (.xlsx) file.'); return; }
    this.file.set(f); this.choices.set({}); this.done.set(null); this.check();
  }

  /** What the row's picker shows: the admin's pick, else the matched branch, else "NEW". */
  protected pick(l: BranchImportLine): string {
    return (l.oldCode && this.choices()[l.oldCode]) || (l.action !== 'CREATE' && l.branchId) || 'NEW';
  }
  protected choose2(oldCode: string | null, value: string): void {
    if (!oldCode) return;
    this.choices.update((c) => ({ ...c, [oldCode]: value }));
    this.check();
  }

  protected geo(l: BranchImportLine): string {
    return [l.city, l.district, l.state].filter((x) => !!x).join(' · ') || '—';
  }

  protected result(a: BranchImportAction): string {
    return { CREATE: 'New', UPDATE: 'Matched', UNCHANGED: 'Unchanged', ERROR: 'Error' }[a];
  }

  protected check(): void {
    const f = this.file();
    if (!f) return;
    this.busy.set(true);
    this.service.preview(f, this.choices()).subscribe({
      next: (p) => { this.preview.set(p); this.busy.set(false); },
      error: (e: HttpErrorResponse) => { this.preview.set(null); this.busy.set(false); this.notify.error(e.error?.message ?? 'The file could not be checked.'); }
    });
  }

  protected apply(): void {
    const f = this.file();
    if (!f) return;
    this.busy.set(true);
    this.service.apply(f, this.choices()).subscribe({
      next: (r) => {
        this.done.set(r); this.preview.set(null); this.busy.set(false);
        this.logins.set(r.lines.filter((l) => !!l.login));
        this.notify.success(`${r.create} branch(es) added, ${r.update} matched.`);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'The import failed. Nothing was saved.'); }
    });
  }

  /** The × beside the file name: drops the file, its check and any picks, and empties the picker so any file
   *  (the same one included) can be chosen again. */
  protected removeFile(input?: HTMLInputElement): void {
    if (input) input.value = '';
    this.reset();
  }

  protected downloadTemplate(): void {
    this.service.template().subscribe({
      next: (b) => {
        const url = URL.createObjectURL(b);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'old-branches-template.xlsx';
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => this.notify.error('The template could not be downloaded.')
    });
  }

  protected reset(): void { this.file.set(null); this.preview.set(null); this.done.set(null); this.choices.set({}); this.logins.set([]); }
}
