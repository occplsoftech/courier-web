import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { environment } from '@env/environment';
import { AuthService } from './auth.service';

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
/** The last moment of real activity in any open tab of the app (epoch millis), shared through localStorage. */
export const LAST_ACTIVITY_KEY = 'cs.lastActivity';
/** Activity is written at most this often (every keystroke would hammer storage). */
const WRITE_EVERY_MS = 15_000;

/**
 * Signs the user out after {@link environment}.idleTimeoutMinutes (2 hours) with no real activity (mouse, keyboard,
 * scroll, touch) in ANY open tab of the app. While someone is working in one tab, a tab left in the background does
 * not sign the shared session out: every tab reads the same last-activity time before it acts. Independent of the
 * access/refresh-token lifecycle. Started/stopped by `AdminLayout`, the authenticated shell.
 */
@Injectable({ providedIn: 'root' })
export class IdleTimeoutService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastWrite = 0;
  private readonly onActivity = () => this.touch();
  /** Another tab was active: re-arm from its time. */
  private readonly onStorage = (e: StorageEvent) => { if (e.key === LAST_ACTIVITY_KEY) this.schedule(); };

  private get windowMs(): number { return environment.idleTimeoutMinutes * 60_000; }

  start(): void {
    for (const type of ACTIVITY_EVENTS) {
      document.addEventListener(type, this.onActivity, { passive: true });
    }
    window.addEventListener('storage', this.onStorage);
    // Back after more than 2 hours away (e.g. the browser was closed): sign in again rather than carry on.
    if (this.lastActivity() > 0 && Date.now() - this.lastActivity() >= this.windowMs) { this.expire(); return; }
    this.touch(true);
  }

  stop(): void {
    for (const type of ACTIVITY_EVENTS) {
      document.removeEventListener(type, this.onActivity);
    }
    window.removeEventListener('storage', this.onStorage);
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
  }

  /** Records activity in this tab (shared with the others) and re-arms the timer. */
  private touch(force = false): void {
    const now = Date.now();
    if (force || now - this.lastWrite >= WRITE_EVERY_MS) {
      this.lastWrite = now;
      try { localStorage.setItem(LAST_ACTIVITY_KEY, String(now)); } catch { /* storage blocked: this tab's clock only */ }
    }
    this.schedule();
  }

  /** The latest activity in any tab: the shared time, or this tab's own when storage is unavailable. */
  private lastActivity(): number {
    let shared = 0;
    try { shared = Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0; } catch { /* ignore */ }
    return Math.max(shared, this.lastWrite);
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    const left = this.lastActivity() + this.windowMs - Date.now();
    this.timer = setTimeout(() => this.check(), Math.max(1_000, left));
  }

  /** Fires when this tab's window runs out: signs out only if no tab has been active within it. */
  private check(): void {
    if (Date.now() - this.lastActivity() < this.windowMs) { this.schedule(); return; }
    this.expire();
  }

  private expire(): void {
    this.stop();
    // Best-effort server-side revoke; navigate regardless of whether it lands.
    this.auth.logout().subscribe({ complete: () => this.toLogin(), error: () => this.toLogin() });
  }

  private toLogin(): void {
    this.router.navigateByUrl('/login');
  }
}
