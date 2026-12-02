import { WritableSignal, effect } from '@angular/core';
import { FormControl } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

/**
 * A FormControl kept in step with a string signal, for an `app-select` (which needs a control) over state a component keeps
 * in a signal: picking sets the signal; setting the signal shows in the control. '' in the signal is null in the control.
 * Call it in an injection context (a field initializer or the constructor).
 */
export function controlFor(sig: WritableSignal<string>): FormControl<string | null> {
  const ctl = new FormControl<string | null>(sig() || null);
  ctl.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => sig.set(v ?? ''));
  effect(() => { const v = sig(); if ((ctl.value ?? '') !== v) ctl.setValue(v || null, { emitEvent: false }); });
  return ctl;
}
