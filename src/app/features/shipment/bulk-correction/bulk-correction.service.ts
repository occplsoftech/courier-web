import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { ShipmentStatus } from '@core/models/shipment.model';

/** The steps whose date can be corrected: outscan, inscan, out for delivery, delivered. */
export type CorrectionStep = 'DISPATCHED' | 'IN_SCAN' | 'OUT_FOR_DELIVERY' | 'DELIVERED';
export const CORRECTION_STEPS: { key: CorrectionStep; label: string }[] = [
  { key: 'DISPATCHED', label: 'Outscan' },
  { key: 'IN_SCAN', label: 'Inscan' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { key: 'DELIVERED', label: 'Delivered' }
];

/** One shipment as the server has it; a step's date is null when that step never happened. ISO instants. */
export interface CorrectionRow {
  id: string;
  shipmentNumber: string;
  trackingNumber: string | null;
  status: ShipmentStatus;
  bookingDate: string | null;
  dates: Partial<Record<CorrectionStep, string | null>>;
  receiverName: string | null;
  toCity: string | null;
}

export interface CorrectionLookup { rows: CorrectionRow[]; notFound: string[]; }

/** One row to save: only what changed; a missing field is left as it is. */
export interface CorrectionChange {
  shipmentId: string;
  status?: ShipmentStatus | null;
  bookingDate?: string | null;
  dates?: Partial<Record<CorrectionStep, string>>;
}

export interface CorrectionOutcome { shipmentId: string | null; shipmentNumber: string | null; ok: boolean; message: string; row: CorrectionRow | null; }

const BASE = '/shipment-corrections';

/** Bulk Shipment Correction (company admin): POST /shipment-corrections/lookup and POST /shipment-corrections. */
@Injectable({ providedIn: 'root' })
export class BulkCorrectionService {
  private readonly api = inject(ApiService);

  lookup(numbers: string[]) {
    return this.api.post<CorrectionLookup>(`${BASE}/lookup`, { numbers });
  }

  save(reason: string, rows: CorrectionChange[]) {
    return this.api.post<CorrectionOutcome[]>(BASE, { reason, rows });
  }
}

/** Every shipment number in pasted text: split on new lines, commas, semicolons, tabs and spaces; repeats dropped. */
export function parseNumbers(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

/** ISO instant → the value of a datetime-local input, in the browser's time zone ('' for none). */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A datetime-local input's value (browser time zone) → ISO instant; null when empty or invalid. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
