import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { downloadCsv } from '@shared/utils/csv-export.util';
import { ShipmentFieldChange, ShipmentService } from './shipment.service';

/**
 * Change history of one shipment as a table: every field an edit changed (Edit page, edit table, bulk booking date),
 * old → new, who and when. The first row of each save shows when and who. Hidden when the user may not see it.
 */
@Component({
  selector: 'app-shipment-change-history',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, UiCard, UiLoader, UiButton],
  template: `
    @if (!hidden()) {
      <app-card title="Change history" [subtitle]="subtitle()">
        @if (loading()) {
          <app-loader [minHeight]="100" caption="Loading changes…" />
        } @else if (!rows().length) {
          <p class="ch__empty">No details changed since booking.</p>
        } @else {
          <div class="ch__bar"><app-button variant="stroked" icon="download" (pressed)="download()">Excel (CSV)</app-button></div>
          <div class="ch__wrap app-scroll">
            <table class="ch" aria-label="Change history">
              <thead><tr><th>Date &amp; time</th><th>Updated by</th><th>How</th><th>Field</th><th>Old value</th><th>New value</th></tr></thead>
              <tbody>
                @for (r of rows(); track $index; let i = $index) {
                  <tr [class.ch__first]="firstOfSet(i)">
                    <td class="nowrap">@if (firstOfSet(i)) { {{ r.changedAt | date: 'd MMM y, h:mm a' }} }</td>
                    <td>@if (firstOfSet(i)) { {{ r.changedByName || '—' }} }</td>
                    <td class="muted">@if (firstOfSet(i)) { {{ how(r.source) }} }</td>
                    <td class="field">{{ r.field }}</td>
                    <td class="old">{{ r.oldValue ?? '—' }}</td>
                    <td class="new">{{ r.newValue ?? '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </app-card>
    }
  `,
  styles: [`
    .ch__empty { color:var(--content-muted); margin:0; }
    .ch__bar { display:flex; justify-content:flex-end; margin-bottom:10px; }
    .ch__wrap { overflow:auto; }
    .ch { width:100%; border-collapse:collapse; font:400 16px var(--font-sans); }
    .ch th { text-align:left; background:var(--surface-muted); color:var(--content-muted); font:600 14px var(--font-sans);
      text-transform:uppercase; letter-spacing:.04em; padding:10px 12px; white-space:nowrap; }
    .ch td { padding:9px 12px; border-bottom:1px solid var(--surface-border); vertical-align:top; color:var(--content-fg); }
    .ch__first td { border-top:2px solid var(--surface-border); }
    .nowrap { white-space:nowrap; }
    .muted { color:var(--content-muted); }
    .field { font-weight:600; white-space:nowrap; }
    .old { color:var(--danger); text-decoration:line-through; text-decoration-color:rgba(200,0,0,.35); }
    .new { color:var(--success, #15803d); font-weight:500; }
  `]
})
export class ShipmentChangeHistory implements OnInit {
  readonly shipmentId = input.required<string>();
  readonly shipmentNumber = input('');
  private readonly service = inject(ShipmentService);

  readonly loading = signal(true);
  readonly hidden = signal(false);
  readonly rows = signal<ShipmentFieldChange[]>([]);
  readonly subtitle = computed(() => {
    const saves = new Set(this.rows().map((r) => r.changeSet)).size;
    return saves ? `${this.rows().length} field change(s) in ${saves} save(s), newest first` : 'Every edit, field by field';
  });

  ngOnInit(): void {
    this.service.changes(this.shipmentId()).subscribe({
      next: (r) => { this.rows.set(r); this.loading.set(false); },
      error: () => { this.hidden.set(true); this.loading.set(false); }
    });
  }

  firstOfSet(i: number): boolean { const r = this.rows(); return i === 0 || r[i - 1].changeSet !== r[i].changeSet; }

  how(source: string): string {
    return source === 'BULK_DATE' ? 'Bulk booking date' : source === 'RECALC_CHARGES' ? 'Recalculate charges'
      : source === 'INVOICE_EDIT' ? 'Edited from proforma' : source === 'INTERNATIONAL' ? 'International edit'
      : source === 'ASSIGN_CUSTOMER' ? 'Assign customers' : source === 'PAYMENT' ? 'Payment received' : 'Edit';
  }

  download(): void {
    downloadCsv(`changes-${this.shipmentNumber() || this.shipmentId()}.csv`,
      ['changedAt', 'updatedBy', 'how', 'field', 'oldValue', 'newValue'],
      this.rows().map((r) => [r.changedAt, r.changedByName ?? '', this.how(r.source), r.field, r.oldValue ?? '', r.newValue ?? '']));
  }
}
