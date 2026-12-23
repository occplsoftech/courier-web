import { Injectable, signal } from '@angular/core';
import { storage } from '../utils/storage.util';

const KEY = 'cs.rider';
const QUERY = '(hover: hover) and (pointer: fine) and (min-width: 1025px) and (prefers-reduced-motion: no-preference)';

/** Whether the delivery rider rides along the footer. Each person can hide him from the account menu. */
@Injectable({ providedIn: 'root' })
export class RiderService {
  /** Needs a mouse and a wide window, and never shows to people who asked for less motion. */
  readonly possible = signal(false);
  readonly shown = signal(storage.get(KEY) !== 'off');

  constructor() {
    const query = window.matchMedia?.(QUERY);
    if (!query) return;
    this.possible.set(query.matches);
    query.addEventListener?.('change', (e) => this.possible.set(e.matches));
  }

  toggle(): void {
    this.shown.update((on) => !on);
    storage.set(KEY, this.shown() ? 'on' : 'off');
  }
}
