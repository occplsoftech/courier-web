import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { CompanyAddress, CompanyProfileService } from '../company-profile.service';

type Field = keyof CompanyAddress;

const FIELDS: { key: Field; label: string; max: number; wide?: boolean }[] = [
  { key: 'addressLine1', label: 'Address line 1', max: 255, wide: true },
  { key: 'addressLine2', label: 'Address line 2', max: 255, wide: true },
  { key: 'city', label: 'City', max: 100 },
  { key: 'state', label: 'State', max: 100 },
  { key: 'postalCode', label: 'PIN code', max: 6 }
];

const EMPTY: CompanyAddress = { addressLine1: null, addressLine2: null, city: null, state: null, postalCode: null };

/** A PIN code is blank or exactly 6 digits. */
export function pinOk(pin: string | null): boolean {
  const p = (pin ?? '').trim();
  return !p || /^\d{6}$/.test(p);
}

/** Company Settings: the company address printed on the bilty, DRS and manifest letterheads. Company admin only. */
@Component({
  selector: 'app-company-address',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiButton],
  template: `
    @if (loaded()) {
      <app-card title="Company Address" subtitle="Printed on the bilty (consignment note), DRS, manifest and every other company print.">
        <div class="addr">
          @for (f of fields; track f.key) {
            <label class="addr__f" [class.addr__f--wide]="f.wide">{{ f.label }}
              <input [attr.maxlength]="f.max" [attr.inputmode]="f.key === 'postalCode' ? 'numeric' : null"
                     [value]="form()[f.key] ?? ''" (input)="set(f.key, $event)" />
            </label>
          }
        </div>
        @if (!pinValid()) { <p class="hint" role="alert">PIN code must be 6 digits.</p> }
        <app-button [loading]="saving()" [disabled]="!pinValid()" (pressed)="save()">Save</app-button>
      </app-card>
    }
  `,
  styles: [`
    .addr { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px 16px; margin-bottom:14px; }
    .addr__f { display:grid; gap:6px; font:500 15px var(--font-sans); color:var(--content-fg); }
    .addr__f--wide { grid-column:1 / -1; }
    .addr__f input { height:42px; padding:0 12px; background:var(--surface); border:1px solid var(--surface-border);
      border-radius:var(--r-field); font:400 16px var(--font-sans); color:var(--content-fg); }
    .hint { font:400 14px var(--font-sans); color:var(--danger); margin:-6px 0 14px; }
  `]
})
export class CompanyAddressCard implements OnInit {
  private readonly profile = inject(CompanyProfileService);
  private readonly notify = inject(NotificationService);
  private readonly admin = inject(AuthService).hasAnyRole([AppRole.COMPANY_ADMIN]);
  protected readonly fields = FIELDS;
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly form = signal<CompanyAddress>({ ...EMPTY });
  protected readonly pinValid = computed(() => pinOk(this.form().postalCode));

  ngOnInit(): void {
    if (!this.admin) return;
    this.profile.get().subscribe({
      next: (c) => {
        this.form.set({ addressLine1: c?.addressLine1 ?? null, addressLine2: c?.addressLine2 ?? null, city: c?.city ?? null,
          state: c?.state ?? null, postalCode: c?.postalCode ?? null });
        this.loaded.set(true);
      },
      error: () => undefined
    });
  }

  protected set(key: Field, e: Event): void {
    const v = (e.target as HTMLInputElement).value;
    this.form.update((f) => ({ ...f, [key]: v }));
  }

  protected save(): void {
    if (!this.pinValid()) return;
    const f = this.form();
    const clean = (s: string | null) => (s ?? '').trim() || null;
    const body: CompanyAddress = { addressLine1: clean(f.addressLine1), addressLine2: clean(f.addressLine2), city: clean(f.city),
      state: clean(f.state), postalCode: clean(f.postalCode) };
    this.saving.set(true);
    this.profile.updateAddress(body).subscribe({
      next: () => { this.saving.set(false); this.form.set(body); this.notify.success('Company address saved. Prints use it from now on.'); },
      error: (e) => { this.saving.set(false); this.notify.error(e?.error?.message ?? 'Could not save the address.'); }
    });
  }
}
