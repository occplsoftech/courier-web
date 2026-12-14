import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { MasterDataService } from '@features/masters/master-data.service';
import { MASTER_DEFINITIONS } from '@features/masters/master.config';
import { PartnerApiService, PartnerArea, PartnerEvent, PartnerKey, PartnerSettings } from './partner-api.service';

/**
 * Business Customer → ⋮ → API & Webhooks (company admin): what the customer's own system may do through the partner API.
 * Settings (on/off, pickup hub, AWB series), access keys (the secret is shown once), the pincodes / cities they may book
 * to, and status updates (URL, signing secret, test, and the log of updates sent with Resend).
 */
@Component({
  selector: 'app-partner-api-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, ReactiveFormsModule, MatIconModule, UiButton, UiCard, UiSelect],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">API &amp; Webhooks{{ s() ? ' — ' + s()!.customerName : '' }}</h1>
          <p class="text-caption">The customer's own system books with an access key and secret, gets the Shipment No. at once, and receives every status change.</p></div>
      </header>

      @if (shown(); as sh) {
        <div class="once" role="alert">
          <mat-icon>key</mat-icon>
          <div class="once__b">
            <b>{{ sh.title }}</b>
            <p>Copy it now and send it to the customer over a safe channel. It is not shown again.</p>
            @for (row of sh.rows; track row.label) {
              <div class="once__row"><span>{{ row.label }}</span><code data-secret>{{ row.value }}</code>
                <button type="button" class="pill" (click)="copy(row.value)"><mat-icon>content_copy</mat-icon>Copy</button></div>
            }
          </div>
          <button type="button" class="x" (click)="shown.set(null)" aria-label="Close">✕</button>
        </div>
      }

      <app-card title="1 · Access" [subtitle]="s()?.configured ? (s()!.enabled ? 'On: the customer can call the API.' : 'Off: every call is refused.') : 'Not set up yet: pick the pickup hub and save.'">
        <div class="grid">
          <div><app-select [control]="hubCtl" label="Pickup hub (every API booking is booked here) *" [options]="branchOpts()" placeholder="Select the hub" /></div>
          <label class="f"><span class="f__l">Shipment No. prefix</span>
            <input class="in" id="pa-prefix" maxlength="12" [value]="prefix()" (input)="prefix.set($any($event.target).value.toUpperCase())" /></label>
          <label class="f"><span class="f__l">Next Shipment No.</span>
            <input class="in" id="pa-next" inputmode="numeric" [value]="next()" (input)="next.set($any($event.target).value)" /></label>
          <div class="f"><span class="f__l">Next Shipment No. will be</span><div class="in in--ro mono" data-next-awb>{{ nextAwb() }}</div></div>
        </div>
        <label class="chk"><input type="checkbox" id="pa-enabled" [checked]="enabled()" (change)="enabled.set($any($event.target).checked)" /> API access on</label>
        <div class="acts"><app-button icon="save" [loading]="busy()" (pressed)="saveSettings()">Save</app-button></div>
      </app-card>

      <app-card title="2 · Access keys" subtitle="One key per system. Revoke a key to stop it at once; the customer can keep using another.">
        <div class="bar">
          <input class="in" id="pa-key-name" placeholder="Key name, e.g. GrandSpeed live" [value]="keyName()" (input)="keyName.set($any($event.target).value)" />
          <app-button icon="add" [disabled]="!s()?.configured" (pressed)="createKey()">Create key</app-button>
        </div>
        @if (keys().length) {
          <div class="tw"><table class="t">
            <thead><tr><th>Name</th><th>Access key</th><th>Status</th><th>Created</th><th>Last used</th><th></th></tr></thead>
            <tbody>@for (k of keys(); track k.id) {
              <tr [class.off]="k.status !== 'ACTIVE'"><td>{{ k.name }}</td><td class="mono">{{ k.accessKey }}</td>
                <td><span class="st" [class.st--ok]="k.status === 'ACTIVE'">{{ k.status === 'ACTIVE' ? 'Active' : 'Revoked' }}</span></td>
                <td>{{ k.createdAt | date: 'd MMM y, HH:mm' }}</td><td>{{ k.lastUsedAt ? (k.lastUsedAt | date: 'd MMM y, HH:mm') : '—' }}</td>
                <td>@if (k.status === 'ACTIVE') { <button type="button" class="pill pill--rm" (click)="revoke(k)">Revoke</button> }</td></tr>
            }</tbody></table></div>
        } @else { <p class="muted">No keys yet.</p> }
      </app-card>

      <app-card title="3 · Serviceable pincodes" [subtitle]="(s()?.serviceablePincodes ?? 0) + ' serviceable pincode(s) the customer can book to: the pincodes and cities below.'">
        <div class="grid grid--2">
          <label class="f"><span class="f__l">Add pincodes (comma, space or one per line)</span>
            <textarea class="in ta" id="pa-pins" rows="3" [value]="pins()" (input)="pins.set($any($event.target).value)"></textarea></label>
          <div class="f"><span class="f__l">Add a whole city</span>
            <div class="bar"><input class="in" id="pa-city" placeholder="Type a city name" [value]="cityQ()" (input)="searchCity($any($event.target).value)" /></div>
            @if (cityHits().length) {
              <div class="hits">@for (c of cityHits(); track c.value) {
                <button type="button" class="pill" (click)="addCity(c)"><mat-icon>add</mat-icon>{{ c.label }}</button> }</div>
            }
          </div>
        </div>
        <div class="acts"><app-button icon="add" [disabled]="!pins().trim()" (pressed)="addPins()">Add pincodes</app-button></div>
        @if (areas().length) {
          <div class="chips">@for (a of areas(); track a.id) {
            <span class="chip" [attr.data-kind]="a.kind">{{ a.kind === 'CITY' ? 'City: ' + (a.cityName || '?') : a.pincode }}
              <button type="button" (click)="removeArea(a)" [attr.aria-label]="'Remove ' + (a.pincode || a.cityName)">✕</button></span> }</div>
        } @else { <p class="muted">Nothing assigned: every pincode is refused until you add some.</p> }
      </app-card>

      <app-card title="4 · Status updates (webhooks)" subtitle="Every status change is POSTed to this URL, signed (X-OCCPL-Signature); a delivered update carries the POD.">
        <div class="grid grid--2">
          <label class="f"><span class="f__l">Customer's URL (https)</span>
            <input class="in" id="pa-url" placeholder="https://api.grandspeed.example/occpl/status" [value]="url()" (input)="url.set($any($event.target).value)" /></label>
          <div class="f"><span class="f__l">Signing secret</span>
            <div class="bar"><span class="muted">{{ s()?.webhookSecretSet ? 'Set' : 'Not set' }}</span>
              <button type="button" class="pill" id="pa-secret" [disabled]="!s()?.configured" (click)="newSecret()"><mat-icon>vpn_key</mat-icon>{{ s()?.webhookSecretSet ? 'Replace secret' : 'Create secret' }}</button></div></div>
        </div>
        <label class="chk"><input type="checkbox" id="pa-wh-on" [checked]="webhookOn()" (change)="webhookOn.set($any($event.target).checked)" /> Send status updates</label>
        <div class="acts">
          <app-button icon="save" [loading]="busy()" (pressed)="saveWebhook()">Save</app-button>
          <app-button variant="stroked" icon="send" [disabled]="!s()?.webhookUrl || !s()?.webhookSecretSet" (pressed)="test()">Send test</app-button>
          <app-button variant="stroked" icon="refresh" (pressed)="loadEvents()">Refresh log</app-button>
        </div>
        @if (events().length) {
          <div class="tw tw--log"><table class="t">
            <thead><tr><th>When</th><th>Shipment No.</th><th>Update</th><th>Result</th><th>Tries</th><th>Answer</th><th></th></tr></thead>
            <tbody>@for (e of events(); track e.id) {
              <tr><td>{{ e.occurredAt | date: 'd MMM, HH:mm:ss' }}</td><td class="mono">{{ e.awb || '—' }}</td><td>{{ e.event }}</td>
                <td><span class="st" [class.st--ok]="e.state === 'SENT'" [class.st--bad]="e.state === 'FAILED'">{{ stateLabel(e) }}</span></td>
                <td class="n">{{ e.attempts }}</td><td class="wrap">{{ e.lastHttpStatus ? 'HTTP ' + e.lastHttpStatus : '' }} {{ e.lastError || '' }}</td>
                <td>@if (e.state !== 'SENT') { <button type="button" class="pill" (click)="resend(e)">Resend</button> }</td></tr>
            }</tbody></table></div>
        } @else { <p class="muted">No status updates sent yet.</p> }
      </app-card>
    </div>
  `,
  styles: [`
    .grid { display:grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap:14px; align-items:end; }
    .grid--2 { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items:start; }
    .f { display:flex; flex-direction:column; gap:6px; } .f__l { font:500 15px var(--font-sans); color:var(--content-fg); }
    .in { height:44px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 15px var(--font-sans); min-width:0; width:100%; }
    .in--ro { display:flex; align-items:center; background:var(--surface-muted); }
    .ta { height:auto; padding:10px 12px; resize:vertical; }
    .mono { font-family: var(--font-mono, monospace); font-weight:600; }
    .chk { display:flex; align-items:center; gap:8px; margin-top:14px; font:500 15px var(--font-sans); }
    .acts { display:flex; gap:12px; flex-wrap:wrap; margin-top:14px; }
    .bar { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
    .bar .in { flex:1; min-width:200px; }
    .muted { color:var(--content-muted); }
    .tw { overflow:auto; border:1px solid var(--surface-border); border-radius:12px; margin-top:14px; }
    .tw--log { max-height:420px; }
    .t { width:100%; border-collapse:collapse; font:400 14px var(--font-sans); }
    .t th { text-align:left; padding:8px 10px; background:var(--surface-muted); color:var(--content-muted); font-weight:600; position:sticky; top:0; }
    .t td { padding:8px 10px; border-top:1px solid var(--surface-border); vertical-align:middle; }
    .t tr.off td { color:var(--content-muted); }
    .n { text-align:right; } .wrap { overflow-wrap:anywhere; max-width:320px; }
    .st { padding:3px 10px; border-radius:999px; background:var(--surface-muted); font-weight:600; font-size:13px; }
    .st--ok { background:#e7f5ec; color:#1f8a4c; } .st--bad { background:var(--danger-bg, #fdecee); color:var(--danger, #b3123a); }
    .pill { display:inline-flex; align-items:center; gap:6px; border:1px solid var(--surface-border); background:var(--surface); border-radius:999px; padding:6px 12px; font:600 13px var(--font-sans); cursor:pointer; color:var(--content-fg); }
    .pill mat-icon { font-size:16px; width:16px; height:16px; }
    .pill--rm { color:var(--danger, #b3123a); }
    .hits { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; }
    .chips { display:flex; flex-wrap:wrap; gap:8px; margin-top:14px; max-height:220px; overflow:auto; }
    .chip { display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:999px; background:var(--surface-muted); font:600 13px var(--font-sans); }
    .chip[data-kind=CITY] { background:var(--brand-50); color:var(--brand-700); }
    .chip button { border:0; background:none; cursor:pointer; color:var(--content-muted); }
    .once { display:flex; gap:12px; align-items:flex-start; padding:16px; border-radius:14px; background:#fff4e0; border:1px solid #f0d199; margin-bottom:16px; }
    .once__b { flex:1; min-width:0; } .once__b p { margin:4px 0 8px; color:#8a5300; }
    .once__row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-top:6px; }
    .once__row span { min-width:110px; font-weight:600; }
    .once__row code { background:#fff; padding:6px 10px; border-radius:8px; border:1px solid #f0d199; overflow-wrap:anywhere; font-size:14px; }
    .x { border:0; background:none; font-size:18px; cursor:pointer; color:var(--content-muted); }
    @media (max-width: 900px) { .grid, .grid--2 { grid-template-columns: 1fr; } }
  `]
})
export class PartnerApiPage implements OnInit {
  private readonly service = inject(PartnerApiService);
  private readonly masters = inject(MasterDataService);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';

  protected readonly s = signal<PartnerSettings | null>(null);
  protected readonly keys = signal<PartnerKey[]>([]);
  protected readonly areas = signal<PartnerArea[]>([]);
  protected readonly events = signal<PartnerEvent[]>([]);
  protected readonly branchOpts = signal<SelectOption[]>([]);
  protected readonly busy = signal(false);
  /** A secret just created: shown once, here. */
  protected readonly shown = signal<{ title: string; rows: { label: string; value: string }[] } | null>(null);

  protected readonly hubCtl = new FormControl<string | null>(null);
  protected readonly prefix = signal('');
  protected readonly next = signal('1');
  protected readonly enabled = signal(true);
  protected readonly keyName = signal('');
  protected readonly pins = signal('');
  protected readonly cityQ = signal('');
  protected readonly cityHits = signal<SelectOption[]>([]);
  protected readonly url = signal('');
  protected readonly webhookOn = signal(false);
  protected readonly nextAwb = computed(() => {
    const n = Number(this.next()) || 1;
    return `${this.prefix() || '?'}-${String(n).padStart(6, '0')}`;
  });
  private citySearch?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.masters.branchDirectory().subscribe((list) =>
      this.branchOpts.set(list.filter((b) => b.status === 'ACTIVE').map((b) => ({ value: b.id, label: `${b.branchName} (${b.branchCode})` }))));
    this.load();
  }

  private load(): void {
    this.service.settings(this.id).subscribe({
      next: (s) => {
        this.s.set(s);
        this.breadcrumb.set([{ label: 'Business Customer' }, { label: 'Customer', route: '/business-customer/customers' }, { label: 'API & Webhooks' }]);
        this.hubCtl.setValue(s.bookingBranchId);
        this.prefix.set(s.awbPrefix);
        this.next.set(String(s.awbNext));
        this.enabled.set(s.configured ? s.enabled : true);
        this.url.set(s.webhookUrl ?? '');
        this.webhookOn.set(s.webhookEnabled);
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not load the API settings.')
    });
    this.service.keys(this.id).subscribe({ next: (k) => this.keys.set(k), error: () => undefined });
    this.service.areas(this.id).subscribe({ next: (a) => this.areas.set(a), error: () => undefined });
    this.loadEvents();
  }

  protected loadEvents(): void {
    this.service.events(this.id).subscribe({ next: (e) => this.events.set(e), error: () => undefined });
  }

  protected saveSettings(): void {
    this.busy.set(true);
    this.service.save(this.id, { enabled: this.enabled(), bookingBranchId: this.hubCtl.value, awbPrefix: this.prefix().trim(),
      awbNext: Number(this.next()) || undefined }).subscribe({
      next: (s) => { this.s.set(s); this.busy.set(false); this.notify.success('Saved.'); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not save.'); }
    });
  }

  protected saveWebhook(): void {
    this.busy.set(true);
    this.service.save(this.id, { webhookUrl: this.url().trim(), webhookEnabled: this.webhookOn() }).subscribe({
      next: (s) => { this.s.set(s); this.busy.set(false); this.notify.success('Saved.'); },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not save.'); }
    });
  }

  protected createKey(): void {
    this.service.createKey(this.id, this.keyName().trim()).subscribe({
      next: (k) => {
        this.keys.update((l) => [k.key, ...l]);
        this.keyName.set('');
        this.shown.set({ title: `New key for ${this.s()?.customerName ?? 'the customer'}`,
          rows: [{ label: 'Access key', value: k.key.accessKey }, { label: 'Secret key', value: k.secret }] });
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not create the key.')
    });
  }

  protected revoke(k: PartnerKey): void {
    if (!confirm(`Revoke ${k.name} (${k.accessKey})? Calls with it stop at once.`)) return;
    this.service.revokeKey(this.id, k.id).subscribe({
      next: (r) => this.keys.update((l) => l.map((x) => x.id === r.id ? r : x)),
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not revoke the key.')
    });
  }

  protected addPins(): void {
    const list = this.pins().split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
    this.service.addAreas(this.id, list, []).subscribe({
      next: (r) => {
        this.pins.set('');
        this.notify.success(`${r.added} added${r.alreadyThere ? `, ${r.alreadyThere} already there` : ''}${r.unknownPincodes.length ? `; not pincodes we know: ${r.unknownPincodes.join(', ')}` : ''}.`);
        this.reloadAreas();
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not add the pincodes.')
    });
  }

  protected searchCity(q: string): void {
    this.cityQ.set(q);
    clearTimeout(this.citySearch);
    if (q.trim().length < 2) { this.cityHits.set([]); return; }
    this.citySearch = setTimeout(() => this.masters.list(MASTER_DEFINITIONS['cities'], { page: 0, size: 10, search: q.trim() }).subscribe({
      next: (p) => this.cityHits.set(p.content.map((c) => ({ value: String(c['id']), label: String(c['name']) }))),
      error: () => this.cityHits.set([])
    }), 250);
  }

  protected addCity(c: SelectOption): void {
    this.service.addAreas(this.id, [], [c.value]).subscribe({
      next: (r) => { this.notify.success(r.added ? `${c.label} added.` : `${c.label} is already there.`); this.cityHits.set([]); this.cityQ.set(''); this.reloadAreas(); },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not add the city.')
    });
  }

  protected removeArea(a: PartnerArea): void {
    this.service.removeArea(this.id, a.id).subscribe({ next: () => this.reloadAreas(), error: () => this.notify.error('Could not remove it.') });
  }

  private reloadAreas(): void {
    this.service.areas(this.id).subscribe((a) => this.areas.set(a));
    this.service.settings(this.id).subscribe((s) => this.s.set(s));
  }

  protected newSecret(): void {
    if (this.s()?.webhookSecretSet && !confirm('Replace the signing secret? The customer must switch to the new one, or they will reject our updates.')) return;
    this.service.newWebhookSecret(this.id).subscribe({
      next: (r) => {
        this.shown.set({ title: 'Status update signing secret', rows: [{ label: 'Signing secret', value: r.secret }] });
        this.service.settings(this.id).subscribe((s) => this.s.set(s));
      },
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not create the secret.')
    });
  }

  protected test(): void {
    this.service.testWebhook(this.id).subscribe({
      next: (a) => a.ok ? this.notify.success(`The customer's URL answered ${a.httpStatus}.`) : this.notify.error(`Test failed: ${a.error ?? 'HTTP ' + a.httpStatus}`),
      error: (e: HttpErrorResponse) => this.notify.error(e.error?.message ?? 'Could not send the test.')
    });
  }

  protected resend(e: PartnerEvent): void {
    this.service.resend(this.id, e.id).subscribe({
      next: (a) => { a.ok ? this.notify.success('Sent.') : this.notify.error(`Not sent: ${a.error ?? 'HTTP ' + a.httpStatus}`); this.loadEvents(); },
      error: (err: HttpErrorResponse) => this.notify.error(err.error?.message ?? 'Could not resend.')
    });
  }

  protected stateLabel(e: PartnerEvent): string {
    return e.state === 'SENT' ? 'Sent' : e.state === 'FAILED' ? 'Failed' : e.attempts ? 'Retrying' : 'Waiting';
  }

  protected copy(v: string): void {
    navigator.clipboard?.writeText(v).then(() => this.notify.success('Copied.'), () => undefined);
  }
}
