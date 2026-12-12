import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '@core/auth/auth.service';
import { PermissionService } from '@core/auth/permission.service';
import { AttendanceService } from './attendance.service';
import { hours } from './attendance.util';

/**
 * The small attendance button of the top bar. It only opens the Attendance page, so nobody marks In or Out by accident.
 * Not shown to an admin acting as someone else: that person's attendance is not theirs to mark.
 */
@Component({
  selector: 'app-attendance-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink],
  template: `
    @if (shown()) {
      <a class="att" routerLink="/attendance" [class.att--in]="!!att.me()!.open" [attr.aria-label]="'Attendance: ' + text()" title="Attendance">
        <mat-icon>schedule</mat-icon><span>{{ text() }}</span>
      </a>
    }
  `,
  styles: [`
    .att { display:flex; align-items:center; gap:6px; height:38px; padding:0 14px; border-radius:999px; white-space:nowrap;
      text-decoration:none; font:700 15px var(--font-sans); background:#fde7ec; color:#a8123a; }
    .att--in { background:#ddf8e4; color:#0d7030; }
    .att:hover { filter:brightness(.97); }
    .att:focus-visible { outline:3px solid var(--brand-500); outline-offset:2px; }
    .att mat-icon { width:18px; height:18px; font-size:18px; }
    @media (max-width:640px) { .att { padding:0 10px; } .att span { display:none; } }
  `]
})
export class AttendanceButton {
  protected readonly att = inject(AttendanceService);
  private readonly auth = inject(AuthService);
  protected readonly shown = computed(() => !!this.att.me() && !this.auth.isImpersonating());

  protected readonly text = computed(() => {
    const me = this.att.me()!;
    if (me.open) return `In · ${hours(this.att.minutesSoFar())}`;
    if (this.att.today()?.in) return 'Out';
    return me.viaDuty ? 'Attendance' : 'Mark In';
  });

  constructor() {
    this.att.clear();   // a new sign-in must not show the person before
    // The hours keep moving whenever the button shows, even when the Attendance page loaded them (owner, 2026-12-12).
    const timer = setInterval(() => this.att.tick(), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    if (!inject(PermissionService).isCompanyStaff()) return;
    this.att.refresh();
    // The same person may have marked on the phone, or a new day may have begun, while this tab was in the background.
    const onShow = () => { if (document.visibilityState === 'visible') this.att.refresh(); };
    document.addEventListener('visibilitychange', onShow);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', onShow));
  }
}
