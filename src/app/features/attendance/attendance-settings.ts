import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { AttendanceService } from './attendance.service';

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const STYLES = `
  .row { display:flex; flex-wrap:wrap; align-items:end; gap:12px 18px; } fieldset { border:0; margin:0 0 14px; padding:0; }
  label, legend { font:500 15px var(--font-sans); color:var(--content-fg); } .time { display:grid; gap:6px; margin-bottom:14px; }
  .days { display:flex; flex-wrap:wrap; gap:8px 14px; margin-top:6px; } .days label { display:flex; align-items:center; gap:6px; }
  input[type=time] { height:42px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
    border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
`;

/** Company Settings: when the shift starts and which days are off. Company admin only. */
@Component({
  selector: 'app-attendance-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiButton],
  template: `
    @if (loaded()) {
      <app-card title="Attendance" subtitle="Late time is counted from the shift start. Earlier days are shown by the new times too.">
        <label class="time">Shift starts <input type="time" [value]="shiftStart()" (input)="shiftStart.set(value($event))" /></label>
        <fieldset><legend>Weekly off</legend><div class="days">
          @for (d of days; track d) {
            <label><input type="checkbox" [checked]="off().includes(d)" (change)="toggle(d)" />{{ d.charAt(0) + d.slice(1, 3).toLowerCase() }}</label>
          }
        </div></fieldset>
        <app-button [loading]="saving()" [disabled]="!shiftStart()" (pressed)="save()">Save</app-button>
      </app-card>
    }
  `,
  styles: [STYLES]
})
export class AttendanceSettingsCard implements OnInit {
  private readonly att = inject(AttendanceService);
  private readonly notify = inject(NotificationService);
  private readonly admin = inject(AuthService).hasAnyRole([AppRole.COMPANY_ADMIN]);
  protected readonly days = DAYS;
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly shiftStart = signal('');
  protected readonly off = signal<string[]>([]);

  ngOnInit(): void {
    if (!this.admin) return;
    this.att.settings().subscribe({
      next: (s) => { this.shiftStart.set(s.shiftStart); this.off.set(s.weeklyOff); this.loaded.set(true); }, error: () => undefined
    });
  }

  protected value(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected toggle(day: string): void { this.off.update((o) => o.includes(day) ? o.filter((d) => d !== day) : [...o, day]); }

  protected save(): void {
    this.saving.set(true);
    this.att.saveSettings({ shiftStart: this.shiftStart(), weeklyOff: this.off() }).subscribe({
      next: () => { this.saving.set(false); this.notify.success('Attendance settings saved.'); this.att.refresh(); },
      error: () => this.saving.set(false)
    });
  }
}

/** Edit User: this person's own shift start. Not shown for logins without attendance, such as a vendor's. */
@Component({
  selector: 'app-user-shift',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiButton],
  template: `
    @if (loaded()) {
      <app-card title="Shift" subtitle="Only for someone who starts at another time than the company. Leave empty for the company's time.">
        <div class="row">
          <label class="time" style="margin:0">Shift starts <input type="time" [value]="shiftStart()" (input)="shiftStart.set(value($event))" /></label>
          <app-button variant="stroked" [loading]="saving()" (pressed)="save()">Save shift</app-button>
        </div>
      </app-card>
    }
  `,
  styles: [STYLES]
})
export class UserShiftCard implements OnInit {
  private readonly att = inject(AttendanceService);
  private readonly notify = inject(NotificationService);
  private readonly admin = inject(AuthService).hasAnyRole([AppRole.COMPANY_ADMIN]);
  readonly userId = input.required<string>();
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly shiftStart = signal('');

  ngOnInit(): void {
    if (!this.admin) return;
    this.att.shift(this.userId()).subscribe({ next: (s) => { this.shiftStart.set(s?.shiftStart ?? ''); this.loaded.set(true); }, error: () => undefined });
  }

  protected value(e: Event): string { return (e.target as HTMLInputElement).value; }

  protected save(): void {
    this.saving.set(true);
    this.att.saveShift(this.userId(), this.shiftStart() || null).subscribe({
      next: () => { this.saving.set(false); this.notify.success('Shift saved.'); }, error: () => this.saving.set(false)
    });
  }
}
