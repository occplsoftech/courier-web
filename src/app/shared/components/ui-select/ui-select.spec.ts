import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { describe, expect, it } from 'vitest';
import { SEARCHABLE_ABOVE, SelectOption, UiSelect } from './ui-select';

const opts = (n: number): SelectOption[] => Array.from({ length: n }, (_, i) => ({ value: 'v' + i, label: `Boy ${i} ${i === 7 ? 'Mohan' : ''}`.trim() }));

function make(n: number, value: string | null = null, allowEmpty = false) {
  TestBed.configureTestingModule({ providers: [provideNoopAnimations()] });
  const f = TestBed.createComponent(UiSelect);
  const control = new FormControl<string | null>(value);
  f.componentRef.setInput('control', control);
  f.componentRef.setInput('options', opts(n));
  f.componentRef.setInput('label', 'Delivery Boy');
  f.componentRef.setInput('allowEmpty', allowEmpty);
  f.detectChanges();
  return { f, control, el: f.nativeElement as HTMLElement, c: f.componentInstance as unknown as Record<string, any> };
}

describe('UiSelect: type-to-search above 25 options', () => {
  it(`up to ${SEARCHABLE_ABOVE} options: a plain dropdown`, () => {
    const { el } = make(SEARCHABLE_ABOVE);
    expect(el.querySelector('mat-select')).not.toBeNull();
    expect(el.querySelector('input.sel__search')).toBeNull();
  });

  it('more than 25: a search box that filters; the value changes only on a pick, and shows the picked name', () => {
    const { f, el, c, control } = make(SEARCHABLE_ABOVE + 15, 'v3');
    const box = el.querySelector('input.sel__search') as HTMLInputElement;
    expect(box).not.toBeNull();
    expect(el.querySelector('mat-select')).toBeNull();
    expect(box.value).toBe('Boy 3');                             // the current value's name

    c['query'].set('mohan');
    expect(c['filtered']().map((o: SelectOption) => o.value)).toEqual(['v7']);
    expect(control.value).toBe('v3');                           // typing is not the value

    c['pick']({ option: { value: 'v7' } });
    f.detectChanges();
    expect(control.value).toBe('v7');
    expect(box.value).toBe('Boy 7 Mohan');
  });

  it('a value set from code shows its name; at most 50 are listed, with how many more', () => {
    const { f, el, c, control } = make(120);
    control.setValue('v100');
    f.detectChanges();
    expect((el.querySelector('input.sel__search') as HTMLInputElement).value).toBe('Boy 100');
    expect(c['filtered']()).toHaveLength(50);
    expect(c['more']()).toBe(70);
  });

  it('multiple choice stays a dropdown however long', () => {
    TestBed.configureTestingModule({ providers: [provideNoopAnimations()] });
    const f = TestBed.createComponent(UiSelect);
    f.componentRef.setInput('control', new FormControl<string[]>([]));
    f.componentRef.setInput('options', opts(80));
    f.componentRef.setInput('multiple', true);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('mat-select')).not.toBeNull();
  });
});
