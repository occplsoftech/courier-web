import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { NotificationService } from '@core/services/notification.service';
import { VendorBillingService } from '../../vendor-billing/vendor-billing.service';
import { LinkOption } from '../../vendor-billing/vendor-billing.model';
import { daysBefore } from '../../vendor-billing/cost-line.model';
import { today } from '../../vendor-billing/rate-card-list';
import { PartnerLink, PartnerLinkResult, PartnerRole, PartnerUserService } from '../partner-user.service';

export interface ChangePartnerData { userId: string; displayName: string; current: PartnerLink | null; }

type Kind = 'STAFF' | PartnerRole;
/** The co-loader list's first choice: add one with the typed name. */
export const NEW_CO_LOADER = 'NEW';

/** "Mohan - On Time Express" → "On Time Express": the part after the dash names the firm. */
export function firmOf(displayName: string): string {
  const parts = displayName.split(/\s[-–]\s/);
  return (parts.length > 1 ? parts.slice(1).join(' - ') : displayName).trim();
}

/** What saving did, in one line. */
export function resultText(r: PartnerLinkResult): string {
  const n = r.priced + r.unpriced;
  const kind = r.link.role === 'VENDOR' ? 'vendor' : 'co-loader';
  const head = `Changed to ${kind} ${r.link.partnerName ?? ''}.`;
  const where = ' See the user under Vendor > Partner Master.';
  if (!n) return `${head} New deliveries will show in DRS / Manifest Activities.${where}`;
  return `${head} ${n} past shipment(s) added to DRS / Manifest Activities${r.unpriced ? `, ${r.unpriced} without a rate` : ''}.${where}`;
}

/** Say who a delivery user works for: our staff, a vendor or a co-loader. The login and roles do not change. */
@Component({
  selector: 'app-change-partner-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, ReactiveFormsModule, UiSelect, UiButton],
  template: `
    <div class="pd">
      <h2 class="text-h2">Change to vendor / co-loader</h2>
      <p class="text-caption">{{ data.displayName }} keeps the same login and can still deliver shipments.</p>
      <div class="kinds" role="group" aria-label="Works for">
        @for (k of kinds; track k.value) {
          <button type="button" class="kind" [class.on]="kind() === k.value" [attr.aria-pressed]="kind() === k.value" (click)="kind.set(k.value)">{{ k.label }}</button>
        }
      </div>
      @if (kind() === 'CO_LOADER') {
        <app-select [control]="coLoader" label="Co-loader" [options]="coLoaders()" />
        @if (isNew()) {
          <label class="fld"><span>New co-loader's name</span>
            <input class="in" type="text" maxlength="150" [formControl]="newName" /></label>
        }
      }
      @if (kind() === 'VENDOR') {
        @if (loaded() && !vendors().length) {
          <p class="note">There is no vendor yet. Add a branch of type Pickup-Delivery Partner first, or choose Co-loader.</p>
        } @else { <app-select [control]="vendor" label="Vendor" [options]="vendors()" /> }
      }
      @if (kind() !== 'STAFF') {
        <label class="fld"><span>Count deliveries from</span>
          <input class="in" type="date" [min]="min" [max]="max" [formControl]="from" /></label>
        <p class="text-caption">Shipments this user delivers from this day show in DRS / Manifest Activities, including those already delivered.
          Amounts need an approved rate card.</p>
      } @else if (data.current) {
        <p class="text-caption">New deliveries count as your own staff's work. Lines already in DRS / Manifest Activities stay.</p>
      }
      <div class="pd__actions">
        <app-button variant="stroked" (pressed)="ref.close(null)">Cancel</app-button>
        <app-button icon="save" [loading]="busy()" (pressed)="save()">Save</app-button>
      </div>
    </div>
  `,
  styles: [`
    .pd { padding:24px; width:480px; max-width:92vw; display:flex; flex-direction:column; gap:16px; }
    .pd__actions { display:flex; justify-content:flex-end; gap:10px; margin-top:4px; }
    .kinds { display:flex; gap:8px; flex-wrap:wrap; }
    .kind { flex:1 1 120px; min-height:44px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface);
      color:var(--content-fg); font:600 16px var(--font-sans); cursor:pointer; }
    .kind.on { background:var(--brand-50); color:var(--brand-700); border-color:var(--brand-600); }
    .fld { display:flex; flex-direction:column; gap:6px; font:500 16px var(--font-sans); color:var(--content-fg); }
    .in { height:44px; padding:0 12px; border:1px solid var(--surface-border); border-radius:var(--r-field); background:var(--surface); color:var(--content-fg); font:400 16px var(--font-sans); }
    .note { margin:0; color:#8a5300; font:400 16px var(--font-sans); }
  `]
})
export class ChangePartnerDialog {
  readonly ref = inject(MatDialogRef<ChangePartnerDialog>);
  readonly data = inject<ChangePartnerData>(MAT_DIALOG_DATA);
  private readonly service = inject(PartnerUserService);
  private readonly billing = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);

  protected readonly kinds: { value: Kind; label: string }[] = [
    { value: 'STAFF', label: 'Our staff' }, { value: 'VENDOR', label: 'Vendor' }, { value: 'CO_LOADER', label: 'Co-loader' }];
  protected readonly max = today();
  protected readonly min = daysBefore(this.max, 62);

  readonly kind = signal<Kind>(this.data.current?.role ?? 'STAFF');
  readonly coLoader = new FormControl<string | null>(this.data.current?.coLoaderId ?? null);
  readonly vendor = new FormControl<string | null>(this.data.current?.vendorBranchId ?? null);
  readonly newName = new FormControl(firmOf(this.data.displayName), { nonNullable: true });
  /** An older start date than the server takes now moves up to the earliest it takes. */
  readonly from = new FormControl(this.startDate(), { nonNullable: true });
  readonly busy = signal(false);
  protected readonly loaded = signal(false);
  protected readonly isNew = signal(false);
  private readonly links = signal<{ vendorBranches: LinkOption[]; coLoaders: LinkOption[] }>({ vendorBranches: [], coLoaders: [] });
  protected readonly coLoaders = computed<SelectOption[]>(() =>
    [{ value: NEW_CO_LOADER, label: '+ Add new co-loader' }, ...this.optionsOf(this.links().coLoaders, this.data.current?.coLoaderId)]);
  protected readonly vendors = computed<SelectOption[]>(() => this.optionsOf(this.links().vendorBranches, this.data.current?.vendorBranchId));

  constructor() {
    this.coLoader.valueChanges.subscribe((v) => this.isNew.set(v === NEW_CO_LOADER));
    this.billing.linkOptions().subscribe({
      next: (l) => { this.links.set(l); this.loaded.set(true); },
      error: () => this.notify.error('Could not load vendors and co-loaders.')
    });
  }

  save(): void {
    if (this.busy()) return;
    const kind = this.kind();
    if (kind === 'STAFF') { this.toStaff(); return; }
    const isNew = kind === 'CO_LOADER' && this.coLoader.value === NEW_CO_LOADER;
    const problem = kind === 'VENDOR' ? (this.vendor.value ? '' : 'Choose the vendor.')
      : !this.coLoader.value ? 'Choose the co-loader.' : isNew && !this.newName.value.trim() ? "Enter the co-loader's name." : '';
    if (problem || !this.from.value) { this.notify.error(problem || 'Choose the start date.'); return; }
    this.busy.set(true);
    this.service.link(this.data.userId, {
      role: kind, from: this.from.value,
      coLoaderId: kind === 'CO_LOADER' && !isNew ? this.coLoader.value : null,
      newCoLoaderName: isNew ? this.newName.value.trim() : null,
      vendorBranchId: kind === 'VENDOR' ? this.vendor.value : null
    }).subscribe({
      next: (r) => { this.busy.set(false); this.notify.success(resultText(r)); this.ref.close(true); },
      error: (e: HttpErrorResponse) => this.failed(e)
    });
  }

  private toStaff(): void {
    if (!this.data.current) { this.ref.close(null); return; }
    this.busy.set(true);
    this.service.unlink(this.data.userId).subscribe({
      next: () => { this.busy.set(false); this.notify.success('Changed back to your own staff.'); this.ref.close(true); },
      error: (e: HttpErrorResponse) => this.failed(e)
    });
  }

  private failed(e: HttpErrorResponse): void {
    this.busy.set(false);
    this.notify.error(e.error?.message ?? 'Could not change the user.');
  }

  private startDate(): string {
    const from = this.data.current?.from ?? this.max;
    return from < this.min ? this.min : from;
  }

  /** Active ones, plus the one held now even if it was switched off. */
  private optionsOf(list: LinkOption[], held?: string | null): SelectOption[] {
    return list.filter((o) => o.active || o.id === held).map((o) => ({ value: o.id, label: o.name }));
  }
}
