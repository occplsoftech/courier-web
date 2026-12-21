import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { SelectOnFocus } from './select-on-focus';

@Component({ standalone: true, imports: [SelectOnFocus], template: `<input type="number" value="250" appSelectOnFocus />` })
class Host {}

describe('SelectOnFocus', () => {
  it('selects the whole value when the field gets focus', () => {
    vi.useFakeTimers();
    try {
      const f = TestBed.createComponent(Host);
      document.body.appendChild(f.nativeElement);
      f.detectChanges();
      const input = (f.nativeElement as HTMLElement).querySelector('input')!;
      const select = vi.spyOn(input, 'select');
      input.focus();
      vi.runAllTimers();
      expect(select).toHaveBeenCalled();
      f.nativeElement.remove();
    } finally { vi.useRealTimers(); }
  });
});
