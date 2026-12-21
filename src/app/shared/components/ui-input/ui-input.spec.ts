import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { describe, expect, it, vi } from 'vitest';
import { UiInput } from './ui-input';

function focusField(type: 'number' | 'text') {
  const f = TestBed.createComponent(UiInput);
  f.componentRef.setInput('control', new FormControl(type === 'number' ? 250 : 'abc'));
  f.componentRef.setInput('type', type);
  document.body.appendChild(f.nativeElement);
  f.detectChanges();
  const input = (f.nativeElement as HTMLElement).querySelector('input')!;
  const select = vi.spyOn(input, 'select');
  input.focus();
  vi.runAllTimers();
  f.nativeElement.remove();
  return select;
}

describe('UiInput', () => {
  it('a number field selects its value on focus so typing replaces it; a text field does not', () => {
    vi.useFakeTimers();
    try {
      expect(focusField('number')).toHaveBeenCalled();
      expect(focusField('text')).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('a digitsOnly field drops non-digits and anything past maxLength (IS021)', () => {
    const f = TestBed.createComponent(UiInput);
    const control = new FormControl('');
    f.componentRef.setInput('control', control);
    f.componentRef.setInput('type', 'tel');
    f.componentRef.setInput('maxLength', 12);
    f.componentRef.setInput('digitsOnly', true);
    f.detectChanges();
    const input = (f.nativeElement as HTMLElement).querySelector('input')!;
    expect(input.getAttribute('maxlength')).toBe('12');
    expect(input.getAttribute('inputmode')).toBe('numeric');

    input.value = '+91 98765-43210 99';
    input.dispatchEvent(new Event('input'));
    expect(input.value).toBe('919876543210');
    expect(control.value).toBe('919876543210');
    expect(control.dirty).toBe(true);
  });

  it('a plain field keeps what was typed', () => {
    const f = TestBed.createComponent(UiInput);
    const control = new FormControl('');
    f.componentRef.setInput('control', control);
    f.detectChanges();
    const input = (f.nativeElement as HTMLElement).querySelector('input')!;
    input.value = '+91 98765';
    input.dispatchEvent(new Event('input'));
    expect(control.value).toBe('+91 98765');
  });
});
