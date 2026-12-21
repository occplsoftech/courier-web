import { Directive, ElementRef, inject } from '@angular/core';

/**
 * Selects a field's whole value when it gets focus, so typing replaces the old number
 * instead of adding to it (a "0" or a rate already there). Deferred one tick: a mouse
 * click would otherwise drop the selection on mouseup.
 */
@Directive({
  selector: 'input[appSelectOnFocus]',
  standalone: true,
  host: { '(focus)': 'select()' }
})
export class SelectOnFocus {
  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef);

  protected select(): void {
    const input = this.el.nativeElement;
    setTimeout(() => { if (document.activeElement === input) input.select(); });
  }
}
