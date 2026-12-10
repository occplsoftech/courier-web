import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { ShipmentStatus } from '@core/models/shipment.model';

export type StatusOutcome = 'CHANGED' | 'SAME' | 'REVIEW' | 'NOT_FOUND' | 'ERROR';

export interface CheckedRow {
  row: number;
  orderId: string | null;
  shipmentId: string | null;
  shipmentNumber: string | null;
  customer: string | null;
  consignee: string | null;
  /** The sheet's own word, and the same in our words (null when unknown). */
  oldStatus: string | null;
  sheetStatus: ShipmentStatus | null;
  /** Our status before any change. */
  ourStatus: ShipmentStatus | null;
  outcome: StatusOutcome;
  message: string | null;
}

export interface StatusReport {
  applied: boolean;
  rows: number;
  found: number;
  changed: number;
  same: number;
  review: number;
  notFound: number;
  errors: number;
  lines: CheckedRow[];
}

const BASE = '/legacy-shipments/status-check';

function form(file: File): FormData {
  const f = new FormData();
  f.append('file', file);
  return f;
}

/** Old Software Status Check: the old software's export compared with our shipments (company admins). */
@Injectable({ providedIn: 'root' })
export class OldStatusCheckService {
  private readonly api = inject(ApiService);

  preview(file: File) { return this.api.post<StatusReport>(`${BASE}/preview`, form(file)); }
  apply(file: File) { return this.api.post<StatusReport>(BASE, form(file)); }
  template() { return this.api.getBlob(`${BASE}/template`); }
}
