import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { MasterOption } from '@core/models/master.model';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSelect } from '@shared/components/ui-select/ui-select';
import { MasterDataService } from '../master-data.service';
import { MASTER_DEFINITIONS, MasterKey } from '../master.config';

/**
 * A new area's code: its name in capitals with the pincode after it (e.g. KOTHRUD_411038), so two places of the same
 * name in different pincodes never clash. Only the characters the Area code allows; at most 50.
 */
export function areaCode(name: string, pincode: string | null): string {
  const pin = /^[0-9]{4,10}$/.test(pincode ?? '') ? `_${pincode}` : '';
  const base = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50 - pin.length).replace(/_+$/, '');
  return (base || 'AREA') + pin;
}

/**
 * Pincode form: choose the pincode's Area by State → District → City → Area, or add a new Area in the
 * chosen city when the locality is not in the master yet. Each list is narrowed by the one before it, so no list hits
 * the server's 100-row page cap. The chosen or new area's id is written to `control` (the form's `areaId`).
 */
@Component({
  selector: 'app-pincode-area-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiButton, UiInput, UiSelect],
  template: `
    <div class="pap">
      <div class="pap__grid">
        <app-select [control]="state" label="State" [options]="states()" placeholder="Select state" />
        <app-select [control]="district" label="District" [options]="districts()"
                    [placeholder]="state.value ? (districts().length ? 'Select district' : 'No districts') : 'Pick a state first'" />
        <app-select [control]="city" label="City" [options]="cities()"
                    [placeholder]="district.value ? (cities().length ? 'Select city' : 'No cities') : 'Pick a district first'" />
        <app-select [control]="control()" label="Area" [options]="areas()"
                    [placeholder]="city.value ? (areas().length ? 'Select area' : 'No areas yet: add one') : 'Pick a city first'" />
      </div>
      @if (city.value) {
        @if (adding()) {
          <div class="pap__new">
            <app-input [control]="name" label="New area name" placeholder="e.g. Kothrud" [required]="true" />
            <span class="pap__code">Code: {{ codePreview() }}</span>
            <div class="pap__actions">
              <app-button variant="stroked" type="button" (pressed)="adding.set(false)">Cancel</app-button>
              <app-button type="button" icon="add" [loading]="saving()" [disabled]="saving() || !name.value.trim()" (pressed)="create()">Add area</app-button>
            </div>
          </div>
        } @else {
          <app-button variant="stroked" type="button" icon="add_location_alt" (pressed)="startAdding()">New area in this city</app-button>
        }
      }
    </div>
  `,
  styles: [`
    .pap { display:flex; flex-direction:column; gap:12px; }
    .pap__grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; }
    .pap__new { display:grid; grid-template-columns:minmax(220px, 1fr) auto; gap:8px 12px; align-items:center;
      padding:12px; border:1px dashed var(--surface-border); border-radius:10px; }
    .pap__code { color:var(--content-muted); font:400 15px var(--font-sans); }
    .pap__actions { grid-column:1 / -1; display:flex; gap:8px; justify-content:flex-end; }
  `]
})
export class PincodeAreaPicker implements OnInit {
  private readonly service = inject(MasterDataService);
  private readonly notify = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  /** The form's `areaId` control. */
  readonly control = input.required<FormControl>();
  /** The pincode being added, for the new area's code. */
  readonly pincode = input<string | null>(null);

  /** Editing: the state and district the pincode is in now, chosen to start with. Without them, Maharashtra. */
  readonly startStateId = input<string | null>(null);
  readonly startDistrictId = input<string | null>(null);

  protected readonly state = new FormControl<string | null>(null);
  protected readonly district = new FormControl<string | null>(null);
  protected readonly city = new FormControl<string | null>(null);
  protected readonly name = new FormControl<string>('', { nonNullable: true });

  protected readonly states = signal<MasterOption[]>([]);
  protected readonly districts = signal<MasterOption[]>([]);
  protected readonly cities = signal<MasterOption[]>([]);
  protected readonly areas = signal<MasterOption[]>([]);
  protected readonly adding = signal(false);
  private lastCity: string | null = null;
  protected readonly saving = signal(false);

  ngOnInit(): void {
    const startState = this.startStateId();
    this.load('states', {}, this.states, (opts) => {
      const first = startState ? opts.find((o) => o.value === startState)
        : opts.find((o) => o.label.toLowerCase().startsWith('maharashtra'));
      if (first && !this.state.value) this.state.setValue(first.value);
    });
    this.cascade(this.state, this.district, this.districts, 'districts', 'stateId', [this.city], (opts) => {
      const start = this.startDistrictId();
      if (start && this.state.value === startState && !this.district.value && opts.some((o) => o.value === start)) this.district.setValue(start);
    });
    this.cascade(this.district, this.city, this.cities, 'cities', 'districtId', []);
    this.city.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => {
      // Only a real change of city clears the area: the cascade resetting an empty city must not drop an area the
      // postal lookup already chose.
      if (id === this.lastCity) return;
      this.lastCity = id;
      this.control().setValue(null);
      this.areas.set([]);
      this.adding.set(false);
      if (id) this.load('areas', { cityId: id }, this.areas);
    });
  }

  protected codePreview(): string {
    return areaCode(this.name.value, this.pincode());
  }

  protected startAdding(): void {
    this.name.setValue('');
    this.adding.set(true);
  }

  protected create(): void {
    const name = this.name.value.trim();
    const cityId = this.city.value;
    if (!name || !cityId) return;
    this.saving.set(true);
    this.service.create(MASTER_DEFINITIONS.areas, {
      code: areaCode(name, this.pincode()), name, description: null, displayOrder: null, cityId
    }).subscribe({
      next: (area) => {
        this.saving.set(false);
        this.adding.set(false);
        this.areas.update((list) => [...list, { value: area.id, label: `${area.name} (${area.code})` }]);
        this.control().setValue(area.id);
        this.control().markAsDirty();
        this.notify.success(`Area ${area.name} added.`);
      },
      error: (e) => {
        this.saving.set(false);
        this.notify.error(e?.error?.message ?? 'Could not add the area.');
      }
    });
  }

  private cascade(parent: FormControl<string | null>, child: FormControl<string | null>, opts: ReturnType<typeof signal<MasterOption[]>>,
                  key: MasterKey, param: string, below: FormControl<string | null>[],
                  then?: (opts: MasterOption[]) => void): void {
    parent.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => {
      child.setValue(null);
      for (const c of below) c.setValue(null);
      opts.set([]);
      if (id) this.load(key, { [param]: id }, opts, then);
    });
  }

  private load(key: MasterKey, params: Record<string, string>, into: ReturnType<typeof signal<MasterOption[]>>,
               then?: (opts: MasterOption[]) => void): void {
    this.service.masterOptionsScoped(key, params).subscribe({
      next: (opts) => { into.set(opts); then?.(opts); },
      error: () => into.set([])
    });
  }
}
