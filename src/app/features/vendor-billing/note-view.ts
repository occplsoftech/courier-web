import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { BILLING_CSS } from './billing-styles';
import { NOTE_STATUS_LABEL, NOTE_TYPE_LABEL, NoteRow } from './statement.model';
import { StatementService } from './statement.service';
import { gstLabel } from './vendor-billing.model';

/** One adjustment note, read-only: what an approver opens from the Approvals inbox. */
@Component({
  selector: 'app-note-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, RouterLink],
  template: `
    <div class="pg">
      @if (n(); as n) {
        <header class="page__head"><div><h1 class="text-h1">{{ n.noteNo }} · {{ n.partnerName }}</h1>
          <p class="text-caption">{{ typeLabel[n.type] }} · <span class="st" [attr.data-s]="n.status">{{ statusLabel[n.status] }}</span></p></div></header>
        <section class="card">
          <dl class="sum">
            <dt>Amount before GST</dt><dd><b>₹{{ n.amount | number: '1.2-2' }}</b></dd>
            <dt>GST</dt><dd>{{ gst(n.gstType, n.gstRate) }}</dd>
            <dt>For their work as</dt><dd>{{ n.role === 'VENDOR' ? 'Vendor' : 'Co-loader' }}</dd>
            @if (n.lineRef) { <dt>Line</dt><dd>{{ n.lineRef }}</dd> }
            <dt>Reason</dt><dd>{{ n.reason }}</dd>
            <dt>Raised</dt><dd>{{ n.createdAt | date: 'd MMM y, h:mm a' }}</dd>
            @if (n.statementNo) { <dt>Billed on</dt><dd>{{ n.statementNo }}</dd> }
          </dl>
          @if (n.status === 'PENDING_APPROVAL') { <p class="sub"><a routerLink="/approvals">Back to Approvals</a> to approve or reject it.</p> }
        </section>
      } @else if (failed()) { <p class="muted">{{ failed() }}</p> } @else { <p class="muted">Loading…</p> }
    </div>
  `,
  styles: [BILLING_CSS, `.sum { display: grid; grid-template-columns: max-content 1fr; gap: 6px 20px; margin: 0 0 10px; font: 400 15px var(--font-sans); }
    .sum dt { color: var(--content-muted); } .sum dd { margin: 0; }`]
})
export class NoteView {
  protected readonly typeLabel = NOTE_TYPE_LABEL;
  protected readonly statusLabel = NOTE_STATUS_LABEL;
  protected readonly gst = gstLabel;
  protected readonly n = signal<NoteRow | null>(null);
  protected readonly failed = signal<string | null>(null);

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor Billing' }, { label: 'Adjustment Note' }]);
    inject(StatementService).note(inject(ActivatedRoute).snapshot.paramMap.get('id')!).subscribe({
      next: (n) => this.n.set(n),
      error: (e: HttpErrorResponse) => this.failed.set(e.error?.message ?? 'Could not open the note.')
    });
  }
}
