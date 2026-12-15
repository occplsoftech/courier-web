import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Injectable } from '@angular/core';
import { Observable, debounceTime, distinctUntilChanged, merge } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { emptyPage, Page, PageQuery } from '@core/models/page.model';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { UiTable, TableColumn } from '@shared/components/ui-table/ui-table';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { UiDrawer } from '@shared/components/ui-drawer/ui-drawer';
import { StatusBadge } from '@shared/components/status-badge/status-badge';

export type SentChannel = 'EMAIL' | 'WHATSAPP' | 'SMS';
export type SentStatus = 'SENT' | 'FAILED';

export interface SentMessageRow {
  id: string;
  companyId: string | null;
  channel: SentChannel;
  recipient: string;
  cc: string | null;
  subject: string | null;
  contentHidden: boolean;
  status: SentStatus;
  error: string | null;
  provider: string;
  logOnly: boolean;
  sentAt: string;
}

export interface SentMessageDetail { row: SentMessageRow; content: string | null; providerMessageId: string | null; }

export interface SentMessageFilter {
  channel?: SentChannel; status?: SentStatus; q?: string; from?: string; to?: string;
}

const BASE = '/communication/sent-messages';

/** GET /communication/sent-messages: every e-mail, WhatsApp and SMS sent, from any part of the system. */
@Injectable({ providedIn: 'root' })
export class SentMessageService {
  private readonly api = inject(ApiService);

  search(filter: SentMessageFilter, query: PageQuery): Observable<Page<SentMessageRow>> {
    const clean = Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return this.api.page<SentMessageRow>(BASE, { ...query, ...clean } as PageQuery);
  }

  get(id: string): Observable<SentMessageDetail> {
    return this.api.get<SentMessageDetail>(`${BASE}/${id}`);
  }
}

export const CHANNEL_LABEL: Record<SentChannel, string> = { EMAIL: 'E-mail', WHATSAPP: 'WhatsApp', SMS: 'SMS' };

/** What the Status column says: "Not sent" when the channel only wrote it to the server log. */
export function statusOf(r: Pick<SentMessageRow, 'status' | 'logOnly'>): { label: string; tone: 'success' | 'danger' | 'warning' } {
  if (r.status === 'FAILED') return { label: 'Failed', tone: 'danger' };
  if (r.logOnly) return { label: 'Not sent', tone: 'warning' };
  return { label: 'Sent', tone: 'success' };
}

/** Every e-mail, WhatsApp and SMS the system sent, newest first, with its text on click. */
@Component({
  selector: 'app-sent-messages',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DatePipe, UiCard, UiButton, UiInput, UiSelect, UiTable, UiPagination, UiDrawer, StatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Sent Messages</h1>
          <p class="text-caption">Every e-mail, WhatsApp and SMS sent: notifications, reports, invoices, account e-mails and one-time codes.</p></div>
      </header>

      <app-card>
        <div class="filters">
          <app-select [control]="channelControl" label="Channel" [options]="channelOptions" [allowEmpty]="true" />
          <app-select [control]="statusControl" label="Status" [options]="statusOptions" [allowEmpty]="true" />
          <app-input [control]="searchControl" label="To or subject" placeholder="e-mail, mobile or subject" />
          <app-input [control]="fromControl" label="From" type="date" />
          <app-input [control]="toControl" label="To" type="date" />
        </div>
      </app-card>

      <app-table
        [columns]="columns" [rows]="page().content" [loading]="loading()"
        [startIndex]="page().page * page().size"
        emptyTitle="No messages" emptyHint="Nothing sent matches these filters.">
        <ng-template #row let-m>
          <td class="text-caption nowrap">{{ m.sentAt | date: 'dd MMM yyyy, HH:mm' }}</td>
          <td>{{ channelLabel(m.channel) }}</td>
          <td class="mono">{{ m.recipient }}@if (m.cc) {<div class="text-caption">Cc {{ m.cc }}</div>}</td>
          <td>{{ m.contentHidden ? 'Hidden (code / sign-in)' : (m.subject || '—') }}</td>
          <td><app-status-badge [value]="m.status" [label]="status(m).label" [tone]="status(m).tone" />
            @if (m.error) { <div class="text-caption err">{{ m.error }}</div> }
            @else if (m.logOnly) { <div class="text-caption">Channel not set up</div> }</td>
          <td><app-button variant="stroked" icon="visibility" (pressed)="open(m)">View</app-button></td>
        </ng-template>
      </app-table>

      <app-pagination [page]="page()" (pageChange)="goToPage($event)" />

      <app-drawer [open]="!!opened()" [width]="720" [title]="opened() ? channelLabel(opened()!.row.channel) + ' to ' + opened()!.row.recipient : ''"
        [subtitle]="opened() ? ((opened()!.row.sentAt | date: 'dd MMM yyyy, HH:mm:ss') ?? '') : ''" (closed)="opened.set(null)">
        @if (opened(); as d) {
          <dl class="meta">
            <dt>Status</dt><dd>{{ status(d.row).label }}@if (d.row.error) { — {{ d.row.error }} }
              @else if (d.row.logOnly) { — the channel is not set up, so it was only written to the server log }</dd>
            @if (d.row.cc) { <dt>Cc</dt><dd>{{ d.row.cc }}</dd> }
            <dt>{{ d.row.channel === 'WHATSAPP' ? 'Template' : 'Subject' }}</dt><dd>{{ d.row.subject || '—' }}</dd>
            <dt>Provider</dt><dd>{{ d.row.provider }}@if (d.providerMessageId) { · {{ d.providerMessageId }} }</dd>
          </dl>
          @if (d.row.contentHidden) {
            <p class="hidden-note">The text is not stored: it held a one-time code or a sign-in link.</p>
          } @else if (d.row.channel === 'EMAIL') {
            <iframe class="mail" title="E-mail as sent" sandbox="" [attr.srcdoc]="d.content ?? ''"></iframe>
          } @else {
            <pre class="text">{{ d.content || '—' }}</pre>
          }
        } @else if (detailLoading()) { <p class="text-caption">Loading…</p> }
      </app-drawer>
    </div>
  `,
  styles: [`
    .filters { display:flex; gap:16px; flex-wrap:wrap; }
    .filters > * { min-width:170px; flex:1 1 170px; }
    .mono { font-family:var(--font-mono, ui-monospace); }
    .nowrap { white-space:nowrap; }
    .err { color:var(--danger); max-width:220px; overflow-wrap:anywhere; }
    .meta { display:grid; grid-template-columns:110px 1fr; gap:6px 12px; margin:0 0 14px; font:400 14px var(--font-sans); }
    .meta dt { color:var(--content-muted); }
    .meta dd { margin:0; overflow-wrap:anywhere; }
    .mail { width:100%; height:60vh; border:1px solid var(--surface-border); border-radius:8px; background:#fff; }
    .text { white-space:pre-wrap; font:400 14px var(--font-mono, ui-monospace); background:var(--surface-muted, #f6f6f8); padding:12px; border-radius:8px; margin:0; }
    .hidden-note { font:400 14px var(--font-sans); color:var(--content-muted); }
  `]
})
export class SentMessages implements OnInit {
  private readonly service = inject(SentMessageService);
  private readonly breadcrumb = inject(BreadcrumbService);

  readonly loading = signal(true);
  readonly page = signal(emptyPage<SentMessageRow>());
  readonly opened = signal<SentMessageDetail | null>(null);
  readonly detailLoading = signal(false);

  readonly channelOptions: SelectOption[] = (Object.keys(CHANNEL_LABEL) as SentChannel[]).map((c) => ({ value: c, label: CHANNEL_LABEL[c] }));
  readonly statusOptions: SelectOption[] = [{ value: 'SENT', label: 'Sent' }, { value: 'FAILED', label: 'Failed' }];
  readonly channelControl = new FormControl<SentChannel | null>(null);
  readonly statusControl = new FormControl<SentStatus | null>(null);
  readonly searchControl = new FormControl<string>('', { nonNullable: true });
  readonly fromControl = new FormControl<string>('', { nonNullable: true });
  readonly toControl = new FormControl<string>('', { nonNullable: true });

  readonly columns: TableColumn<SentMessageRow>[] = [
    { key: 'sentAt', header: 'Sent' },
    { key: 'channel', header: 'Channel' },
    { key: 'recipient', header: 'To' },
    { key: 'subject', header: 'Subject / Template' },
    { key: 'status', header: 'Status' },
    { key: 'actions', header: '' }
  ];

  private pageIndex = 0;

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Communication' }, { label: 'Sent Messages' }]);
    const refresh = () => { this.pageIndex = 0; this.load(); };
    merge(this.channelControl.valueChanges, this.statusControl.valueChanges, this.fromControl.valueChanges,
      this.toControl.valueChanges).subscribe(refresh);
    this.searchControl.valueChanges.pipe(debounceTime(350), distinctUntilChanged()).subscribe(refresh);
    this.load();
  }

  goToPage(index: number): void { this.pageIndex = index; this.load(); }
  channelLabel(c: SentChannel): string { return CHANNEL_LABEL[c] ?? c; }
  status(m: SentMessageRow) { return statusOf(m); }

  open(m: SentMessageRow): void {
    this.opened.set(null);
    this.detailLoading.set(true);
    this.service.get(m.id).subscribe({
      next: (d) => { this.opened.set(d); this.detailLoading.set(false); },
      error: () => this.detailLoading.set(false)
    });
  }

  private load(): void {
    this.loading.set(true);
    this.service.search({
      channel: this.channelControl.value ?? undefined,
      status: this.statusControl.value ?? undefined,
      q: this.searchControl.value.trim() || undefined,
      from: this.fromControl.value || undefined,
      to: this.toControl.value || undefined
    }, { page: this.pageIndex, size: 25, sort: 'sentAt,desc' }).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: () => { this.page.set(emptyPage()); this.loading.set(false); }
    });
  }
}
