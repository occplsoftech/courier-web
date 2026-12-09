import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { forkJoin } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { AttendanceService, AttendanceSettings } from './attendance.service';

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const STYLES = `
  .row { display:flex; flex-wrap:wrap; align-items:end; gap:12px 18px; } fieldset { border:0; margin:0 0 14px; padding:0; }
  label, legend { font:500 15px var(--font-sans); color:var(--content-fg); } .time { display:grid; gap:6px; margin-bottom:14px; }
  .hint { font:400 14px var(--font-sans); color:var(--content-muted); margin:-6px 0 14px; }
  .days { display:flex; flex-wrap:wrap; gap:8px 14px; margin-top:6px; } .days label { display:flex; align-items:center; gap:6px; }
  input[type=time] { height:42px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
    border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
`;

/** "Mon" for MONDAY. */
const short = (d: string) => d.charAt(0) + d.slice(1, 3).toLowerCase();
/** A shift whose end is not after its start ends the next day. */
const overnight = (start: string, end: string) => !!start && !!end && end <= start;

/** Company Settings: when the shift starts and ends and which days are off. Company admin only. */
@Component({
  selector: 'app-attendance-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiButton],
  template: `
    @if (loaded()) {
      <app-card title="Attendance" subtitle="Late is counted from the shift start, early going and overtime from the shift end. Earlier days are shown by the new times too.">
        <div class="row">
          <label class="time">Shift starts <input type="time" [value]="shiftStart()" (input)="shiftStart.set(value($event))" /></label>
          <label class="time">Shift ends <input type="time" [value]="shiftEnd()" (input)="shiftEnd.set(value($event))" /></label>
        </div>
        @if (same()) { <p class="hint" role="alert">The shift cannot end at the time it starts.</p> }
        @else if (night()) { <p class="hint">The shift ends the next day.</p> }
        <fieldset><legend>Weekly off</legend><div class="days">
          @for (d of days; track d) {
            <label><input type="checkbox" [checked]="off().includes(d)" (change)="toggle(d)" />{{ short(d) }}</label>
          }
        </div></fieldset>
        <app-button [loading]="saving()" [disabled]="!shiftStart() || !shiftEnd() || same()" (pressed)="save()">Save</app-button>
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
  protected readonly short = short;
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly shiftStart = signal('');
  protected readonly shiftEnd = signal('');
  protected readonly off = signal<string[]>([]);
  protected readonly same = computed(() => !!this.shiftStart() && this.shiftStart() === this.shiftEnd());
  protected readonly night = computed(() => overnight(this.shiftStart(), this.shiftEnd()));

  ngOnInit(): void {
    if (!this.admin) return;
    this.att.settings().subscribe({
      next: (s) => {
        this.shiftStart.set(s.shiftStart); this.shiftEnd.set(s.shiftEnd ?? '18:00'); this.off.set(s.weeklyOff); this.loaded.set(true);
      },
      error: () => undefined
    });
  }

  protected value(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected toggle(day: string): void { this.off.update((o) => o.includes(day) ? o.filter((d) => d !== day) : [...o, day]); }

  protected save(): void {
    this.saving.set(true);
    this.att.saveSettings({ shiftStart: this.shiftStart(), shiftEnd: this.shiftEnd(), weeklyOff: this.off() }).subscribe({
      next: () => { this.saving.set(false); this.notify.success('Attendance settings saved.'); this.att.refresh(); },
      error: () => this.saving.set(false)
    });
  }
}

/** Edit User: this person's own shift times and weekly off. Not shown for logins without attendance, such as a vendor's. */
@Component({
  selector: 'app-user-shift',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiButton],
  template: `
    @if (loaded()) {
      <app-card title="Shift" subtitle="Only for someone whose shift differs from the company's. An empty time is the company's.">
        <div class="row">
          <label class="time">Shift starts <input type="time" [value]="shiftStart()" (input)="shiftStart.set(value($event))" /></label>
          <label class="time">Shift ends <input type="time" [value]="shiftEnd()" (input)="shiftEnd.set(value($event))" /></label>
        </div>
        <p class="hint">Company: {{ company().shiftStart }} to {{ company().shiftEnd }}, off {{ offText(company().weeklyOff) }}.</p>
        @if (same()) { <p class="hint" role="alert">The shift cannot end at the time it starts.</p> }
        @else if (night()) { <p class="hint">The shift ends the next day.</p> }
        <fieldset><legend>Weekly off</legend>
          <div class="days"><label><input type="checkbox" [checked]="off() === null" (change)="toggleOwn()" />Same as company</label></div>
          @if (off(); as own) {
            <div class="days">
              @for (d of days; track d) {
                <label><input type="checkbox" [checked]="own.includes(d)" (change)="toggle(d)" />{{ short(d) }}</label>
              }
            </div>
            @if (!own.length) { <p class="hint">No weekly off: every day counts.</p> }
          }
        </fieldset>
        <app-button variant="stroked" [loading]="saving()" [disabled]="same()" (pressed)="save()">Save shift</app-button>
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
  protected readonly days = DAYS;
  protected readonly short = short;
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly shiftStart = signal('');
  protected readonly shiftEnd = signal('');
  /** Own weekly off; null = the company's. */
  protected readonly off = signal<string[] | null>(null);
  protected readonly company = signal<AttendanceSettings>({ shiftStart: '09:00', shiftEnd: '18:00', weeklyOff: [] });
  private readonly start = computed(() => this.shiftStart() || this.company().shiftStart);
  private readonly end = computed(() => this.shiftEnd() || this.company().shiftEnd);
  protected readonly same = computed(() => this.start() === this.end());
  protected readonly night = computed(() => overnight(this.start(), this.end()));

  ngOnInit(): void {
    if (!this.admin) return;
    forkJoin([this.att.shift(this.userId()), this.att.settings()]).subscribe({
      next: ([s, c]) => {
        this.company.set(c);
        this.shiftStart.set(s?.shiftStart ?? ''); this.shiftEnd.set(s?.shiftEnd ?? '');
        this.off.set(s?.weeklyOff ?? null); this.loaded.set(true);
      },
      error: () => undefined
    });
  }

  protected value(e: Event): string { return (e.target as HTMLInputElement).value; }
  protected offText(days: string[]): string { return days.length ? DAYS.filter((d) => days.includes(d)).map(short).join(', ') : 'none'; }
  /** Own days start from the company's, to change from there. */
  protected toggleOwn(): void { this.off.update((o) => o === null ? [...this.company().weeklyOff] : null); }
  protected toggle(day: string): void { this.off.update((o) => o && (o.includes(day) ? o.filter((d) => d !== day) : [...o, day])); }

  protected save(): void {
    this.saving.set(true);
    const off = this.off();
    this.att.saveShift(this.userId(), {
      shiftStart: this.shiftStart() || null, shiftEnd: this.shiftEnd() || null, weeklyOff: off && DAYS.filter((d) => off.includes(d))
    }).subscribe({
      next: () => { this.saving.set(false); this.notify.success('Shift saved.'); }, error: () => this.saving.set(false)
    });
  }
}
