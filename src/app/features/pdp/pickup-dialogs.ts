import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { PickupRequest, pickupRef } from '@core/models/pdp.model';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiInput } from '@shared/components/ui-input/ui-input';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';

/** Pick the Pickup-Delivery Partner a request is assigned to. */
@Component({
  selector: 'app-pickup-assign-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, ReactiveFormsModule, UiButton, UiSelect],
  template: `
    <h2 mat-dialog-title>Assign pickup</h2>
    <mat-dialog-content>
      <p class="sub">{{ number }} — {{ data.pickup.contactName }}, {{ data.pickup.pincode }}</p>
      <app-select [control]="partner" label="Pickup-Delivery Partner" [options]="data.partners" placeholder="Select a partner" />
      @if (data.suggested && !data.pickup.pdpBranchId) { <p class="hint">Preselected: the partner mapped to pincode {{ data.pickup.pincode }}.</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <app-button variant="stroked" (pressed)="ref.close()">Cancel</app-button>
      <app-button icon="person_add" [disabled]="partner.invalid" (pressed)="ref.close(partner.value)">Assign</app-button>
    </mat-dialog-actions>
  `,
  styles: [`.sub { font:400 16px var(--font-sans); color:var(--content-muted); margin:0 0 12px; } .hint { font:400 15px var(--font-sans); color:var(--content-muted); margin:8px 0 0; } mat-dialog-content { min-width:340px; }`]
})
export class PickupAssignDialog {
  protected readonly data = inject<{ pickup: PickupRequest; partners: SelectOption[]; suggested?: string }>(MAT_DIALOG_DATA);
  protected readonly number = pickupRef(this.data.pickup);
  protected readonly ref = inject(MatDialogRef<PickupAssignDialog>);
  protected readonly partner = new FormControl<string>(this.data.pickup.pdpBranchId ?? this.data.suggested ?? '', { nonNullable: true, validators: [Validators.required] });
}

/** Record what was actually collected. */
@Component({
  selector: 'app-pickup-complete-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, ReactiveFormsModule, UiButton, UiInput, UiSelect],
  template: `
    <h2 mat-dialog-title>{{ data.selfDrop ? 'Self drop: received at the branch' : 'Goods collected' }}</h2>
    <mat-dialog-content>
      @if (data.selfDrop) { <p class="sub">The customer brought the parcel to the branch: no delivery boy is assigned.</p>
        @if (data.branches) { <app-select [control]="branch" label="Received at branch" [options]="data.branches" placeholder="Select the branch" /> }
        @else { <p class="sub">Received at <strong>your branch</strong>@if (data.pickup.shipmentNo) {, shipment {{ data.pickup.shipmentNo }}}</p> }
      }
      <p class="sub">{{ number }} — expected {{ data.pickup.expectedParcels }} parcel(s)@if (data.pickup.expectedWeightKg) { , {{ data.pickup.expectedWeightKg }} kg}</p>
      <div class="g">
        <app-input [control]="parcels" [label]="data.selfDrop ? 'Parcels received' : 'Parcels collected'" type="number" [min]="1" />
        <app-input [control]="weight" label="Total weight (kg)" type="number" [min]="0.001" [step]="0.5" />
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <app-button variant="stroked" (pressed)="ref.close()">Cancel</app-button>
      <app-button icon="inventory_2" [disabled]="parcels.invalid || weight.invalid || branch.invalid"
        (pressed)="ref.close({ parcels: +parcels.value, weight: +weight.value, branchId: branch.value || undefined })">Confirm</app-button>
    </mat-dialog-actions>
  `,
  styles: [`.sub { font:400 16px var(--font-sans); color:var(--content-muted); margin:0 0 12px; } .g { display:grid; grid-template-columns:1fr 1fr; gap:16px; } mat-dialog-content { min-width:360px; }`]
})
export class PickupCompleteDialog {
  /** {@code selfDrop}: the same counts, for a parcel the customer brought to the branch. {@code branches}: ask which branch received it. */
  protected readonly data = inject<{ pickup: PickupRequest; selfDrop?: boolean; branches?: SelectOption[] }>(MAT_DIALOG_DATA);
  protected readonly branch = new FormControl<string>(this.data.branches ? this.data.pickup.bookingBranchId ?? '' : '', { nonNullable: true, validators: this.data.branches ? [Validators.required] : [] });
  protected readonly number = pickupRef(this.data.pickup);
  protected readonly ref = inject(MatDialogRef<PickupCompleteDialog>);
  protected readonly parcels = new FormControl<number>(this.data.pickup.expectedParcels, { nonNullable: true, validators: [Validators.required, Validators.min(1)] });
  protected readonly weight = new FormControl<number>(this.data.pickup.expectedWeightKg ?? 0, { nonNullable: true, validators: [Validators.required, Validators.min(0.001)] });
}
