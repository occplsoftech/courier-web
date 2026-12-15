import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';

/** CHANGES = would change (preview); CHANGED = changed (a run); UNCHANGED; SKIPPED (see message). */
export type RecalcOutcome = 'CHANGES' | 'CHANGED' | 'UNCHANGED' | 'SKIPPED';

export interface RecalcRow {
  shipmentId: string; shipmentNumber: string; bookingDate: string | null; status: string | null;
  previousAmount: number | null; newAmount: number | null; difference: number | null; outcome: RecalcOutcome;
  /** Fields without a value are left out of the JSON. */
  message?: string | null; notes?: string[] | null; invoiceNumber?: string | null; invoiceApproved?: boolean | null;
}

export interface RecalcPreview {
  customerId: string; from: string; to: string; shipments: number; changes: number; skipped: number;
  previousTotal: number; newTotal: number; difference: number; pendingInvoices: string[]; rows: RecalcRow[];
}

export interface RecalcRunLine {
  shipmentId: string; shipmentNumber: string; bookingDate: string | null; previousAmount: number | null; newAmount: number | null;
  difference: number | null; outcome: RecalcOutcome; message: string | null; invoiceNumber: string | null; newInvoiceNumber: string | null;
}

export interface RecalcRun {
  id: string; customerId: string; from: string; to: string; reason: string; shipmentsChanged: number; shipmentsSkipped: number;
  previousTotal: number; newTotal: number; difference: number; cancelledInvoices: string | null; newInvoices: string | null;
  runAt: string; runBy: string | null; lines: RecalcRunLine[] | null;
}

/** Business Customer → Recalculate charges — mirrors the backend endpoints one-to-one. */
@Injectable({ providedIn: 'root' })
export class ChargeRecalculationService {
  private readonly api = inject(ApiService);

  preview(customerId: string, from: string, to: string) {
    return this.api.get<RecalcPreview>(`${API.chargeRecalculations}/preview`, { customerId, from, to });
  }
  apply(body: { customerId: string; from: string; to: string; shipmentIds: string[]; reason: string }) {
    return this.api.post<RecalcRun>(API.chargeRecalculations, body);
  }
  runs(customerId: string) { return this.api.get<RecalcRun[]>(API.chargeRecalculations, { customerId }); }
  run(id: string) { return this.api.get<RecalcRun>(`${API.chargeRecalculations}/${id}`); }
}
