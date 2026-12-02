import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, input, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatInputModule } from '@angular/material/input';

export interface SelectOption { value: string; label: string; }

/** Above this many options a single-choice dropdown becomes type-to-search (owner, 2026-12-02). */
export const SEARCHABLE_ABOVE = 25;
const MAX_SHOWN = 50;

/**
 * Labelled dropdown over a FormControl. Options are plain {value,label}.
 *
 * With more than {@link SEARCHABLE_ABOVE} options (and not `multiple`) it is a type-to-search box instead: typing filters
 * the list, and the control's value changes only when an option is picked — typed text is never the value. Leaving the
 * box puts the picked option's name back; clearing it (with `allowEmpty`) sets the value to null.
 */
@Component({
  selector: 'app-select',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatSelectModule, MatFormFieldModule, MatAutocompleteModule, MatInputModule],
  template: `
    <label class="sel">
      @if (label()) { <span class="sel__label">{{ label() }}</span> }
      <mat-form-field appearance="outline" class="sel__field" subscriptSizing="dynamic">
        @if (searchable()) {
          <input #searchEl matInput class="sel__search" [placeholder]="searchPlaceholder()" [matAutocomplete]="auto" [disabled]="control().disabled"
                 (focus)="onFocus($event)" (input)="query.set($any($event.target).value)" (blur)="onBlur()" autocomplete="off" />
          <mat-autocomplete #auto="matAutocomplete" (optionSelected)="pick($event)">
            @if (allowEmpty()) { <mat-option [value]="null">{{ emptyLabel() }}</mat-option> }
            @for (opt of filtered(); track opt.value) {
              <mat-option [value]="opt.value">{{ opt.label }}</mat-option>
            }
            @if (more() > 0) { <mat-option disabled class="sel__more">{{ more() }} more — type to narrow</mat-option> }
            @if (!filtered().length) { <mat-option disabled>No match</mat-option> }
          </mat-autocomplete>
        } @else {
          <mat-select [formControl]="control()" [placeholder]="placeholder()" [multiple]="multiple()">
            @if (allowEmpty()) { <mat-option [value]="null">{{ emptyLabel() }}</mat-option> }
            @for (opt of options(); track opt.value) {
              <mat-option [value]="opt.value">{{ opt.label }}</mat-option>
            }
          </mat-select>
        }
      </mat-form-field>
    </label>
  `,
  styles: [`
    .sel { display:flex; flex-direction:column; gap:6px; }
    .sel__label { font:500 16px var(--font-sans); color:var(--content-fg); }
    .sel__field { width:100%; }
    // Material's outline appearance, restyled into a clay "well" to match app-input —
    // ::ng-deep since the outline/wrapper are Material internals, not this component's own DOM.
    .sel__field ::ng-deep .mdc-notched-outline > * { border-color:transparent !important; }
    .sel__field ::ng-deep .mat-mdc-text-field-wrapper {
      background:var(--surface-muted); border-radius:var(--r-field); box-shadow:var(--shadow-clay-inset);
    }
    .sel__field ::ng-deep .mat-mdc-form-field-flex { min-height:44px; align-items:center; }
    .sel__field.mat-focused ::ng-deep .mat-mdc-text-field-wrapper { box-shadow:var(--shadow-clay-inset), 0 0 0 3px var(--brand-100); }
  `]
})
export class UiSelect {
  readonly control = input.required<FormControl>();
  readonly options = input<SelectOption[]>([]);
  readonly label = input('');
  readonly placeholder = input('Select…');
  readonly multiple = input(false);
  readonly allowEmpty = input(false);
  readonly emptyLabel = input('All');
  /** Type-to-search above this many options; 0 = always a plain dropdown. */
  readonly searchAbove = input(SEARCHABLE_ABOVE);

  protected readonly searchable = computed(() => !this.multiple() && this.searchAbove() > 0 && this.options().length > this.searchAbove());
  protected readonly searchPlaceholder = computed(() => this.placeholder() === 'Select…' ? 'Type to search…' : this.placeholder());
  protected readonly query = signal('');
  private readonly matches = computed(() => {
    const q = this.query().trim().toLowerCase();
    return q ? this.options().filter((o) => o.label.toLowerCase().includes(q)) : this.options();
  });
  protected readonly filtered = computed(() => this.matches().slice(0, MAX_SHOWN));
  protected readonly more = computed(() => Math.max(0, this.matches().length - MAX_SHOWN));

  private readonly searchEl = viewChild<ElementRef<HTMLInputElement>>('searchEl');

  constructor() {
    // The box shows the picked option's name: on every value change, and once the options arrive.
    effect((onCleanup) => {
      const el = this.searchEl()?.nativeElement;
      const ctrl = this.control();
      this.options();
      if (!el) return;
      const sync = () => { if (document.activeElement !== el) el.value = this.labelOf(ctrl.value); };
      sync();
      const sub = ctrl.valueChanges.subscribe(sync);
      onCleanup(() => sub.unsubscribe());
    });
  }

  private labelOf(value: unknown): string {
    if (value === null || value === undefined || value === '') return '';
    return this.options().find((o) => o.value === value)?.label ?? '';
  }

  protected onFocus(e: FocusEvent): void {
    this.query.set('');
    (e.target as HTMLInputElement).select();
  }

  protected pick(e: MatAutocompleteSelectedEvent): void {
    const v = e.option.value as string | null;
    this.control().setValue(v);
    this.control().markAsDirty();
    this.query.set('');
    const el = this.searchEl()?.nativeElement;
    if (el) el.value = this.labelOf(v);
  }

  /** Leaving the box: a cleared box empties the value (when allowed); anything else shows the picked option again. */
  protected onBlur(): void {
    const el = this.searchEl()?.nativeElement;
    if (!el) return;
    // The panel's click lands after blur: let a pick finish first.
    setTimeout(() => {
      if (document.activeElement === el) return;
      if (!el.value.trim() && this.allowEmpty() && this.control().value !== null) {
        this.control().setValue(null);
        this.control().markAsDirty();
      }
      el.value = this.labelOf(this.control().value);
      this.query.set('');
    }, 150);
  }
}
