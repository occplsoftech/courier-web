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
});
