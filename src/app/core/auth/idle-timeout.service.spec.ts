import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdleTimeoutService, LAST_ACTIVITY_KEY } from './idle-timeout.service';
import { AuthService } from './auth.service';

const HOUR = 60 * 60_000;

describe('IdleTimeoutService: sign out only after 2 hours with no activity in any tab', () => {
  let logout: ReturnType<typeof vi.fn>;
  let svc: IdleTimeoutService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T10:00:00Z'));
    localStorage.clear();
    logout = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: { logout } }, { provide: Router, useValue: { navigateByUrl: vi.fn() } }]
    });
    svc = TestBed.inject(IdleTimeoutService);
  });

  afterEach(() => { svc.stop(); vi.useRealTimers(); });

  it('keeps the session while the user works, then signs out after 2 idle hours', () => {
    svc.start();
    vi.advanceTimersByTime(1.5 * HOUR);
    document.dispatchEvent(new Event('keydown'));         // working
    vi.advanceTimersByTime(1.5 * HOUR);                    // 3 h since start, 1.5 h since the keystroke
    expect(logout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0.6 * HOUR);                    // now over 2 h since the keystroke
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('work in another tab keeps this (background) tab from signing the shared session out', () => {
    svc.start();
    vi.advanceTimersByTime(1.9 * HOUR);
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));   // the other tab was just used
    vi.advanceTimersByTime(0.5 * HOUR);                    // 2.4 h since this tab's own activity
    expect(logout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1.6 * HOUR);                    // 2.1 h since the other tab's activity
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('back after more than 2 hours away (browser closed): asks to sign in again', () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now() - 3 * HOUR));
    svc.start();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('back within 2 hours: carries on', () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now() - HOUR));
    svc.start();
    expect(logout).not.toHaveBeenCalled();
  });
});
