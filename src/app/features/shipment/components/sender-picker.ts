import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';

export interface CustomerOption { id: string; name: string; code: string; }

const MAX_VISIBLE = 50;

/** Customers whose name or code has every typed word: names starting with the text first, then other names, then codes. */
export function matchCustomers(all: CustomerOption[], query: string): CustomerOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return all;
  const words = q.split(/\s+/);
  const rank = (c: CustomerOption): number => {
    const name = c.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (words.every((w) => name.includes(w))) return 1;
    return words.every((w) => `${name} ${c.code.toLowerCase()}`.includes(w)) ? 2 : -1;
  };
  return all.map((c) => ({ c, r: rank(c) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r).map((x) => x.c);
}

/** The sender cell of the edit table: type to search the business customers and pick one, or type any other name. */
@Component({
  selector: 'app-sender-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatAutocompleteModule],
  template: `
    <input #el type="text" autocomplete="off" placeholder="Type a customer's name or code" [attr.aria-label]="label()" [class.changed]="changed()"
           [matAutocomplete]="list" [disabled]="disabled()" [value]="value()" (focus)="query.set('')"
           (input)="query.set(el.value); typed.emit(el.value)" />
    <mat-autocomplete #list="matAutocomplete" [panelWidth]="340" (optionSelected)="el.value = value(); picked.emit($event.option.value)">
      @for (o of shown(); track o.id) { <mat-option [value]="o.id">{{ o.name }} ({{ o.code }})</mat-option> }
      @if (hidden() > 0) { <mat-option disabled>{{ hidden() }} more: type to narrow the list</mat-option> }
      @if (query() && !shown().length) { <mat-option disabled>No customer matches; saved as typed</mat-option> }
    </mat-autocomplete>
  `,
  styles: [`
    input { width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid var(--surface-border); border-radius:8px;
      background:var(--surface); font:400 16px var(--font-sans); color:var(--content-fg); }
    input:focus { outline:0; border-color:var(--brand-500); box-shadow:0 0 0 3px var(--brand-100); }
    input:disabled { background:var(--surface-muted); color:var(--content-muted); }
    input.changed { background:var(--warning-bg); border-color:var(--warning); }
  `]
})
export class SenderPicker {
  readonly value = input('');
  readonly options = input<CustomerOption[]>([]);
  readonly label = input('');
  readonly disabled = input(false);
  readonly changed = input(false);
  /** Every keystroke: the name as typed. */
  readonly typed = output<string>();
  /** The id of the customer picked. */
  readonly picked = output<string>();

  protected readonly query = signal('');
  private readonly matches = computed(() => matchCustomers(this.options(), this.query()));
  protected readonly shown = computed(() => this.matches().slice(0, MAX_VISIBLE));
  protected readonly hidden = computed(() => this.matches().length - this.shown().length);
}
