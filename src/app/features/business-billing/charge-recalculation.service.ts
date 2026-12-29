import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';

/** CHANGES = would change (preview); CHANGED = changed (a run); UNCHANGED; SKIPPED (see message). */
export type RecalcOutcome = 'CHANGES' | 'CHANGED' | 'UNCHANGED' | 'SKIPPED';

/** What a run may change: the weight round-off alone, the ODA charge alone, or everything on file today. */
export type RecalcScope = 'ROUND_OFF' | 'ODA' | 'ALL';

/** One charge as booked (before) and as priced again (after; null when the booking is not priced again). */
export interface ChargePart { code: string; label: string; before: number; after: number | null; }

export interface RecalcRow {
  shipmentId: string; shipmentNumber: string; bookingDate: string | null; status: string | null;
  previousAmount: number | null; newAmount: number | null; difference: number | null; outcome: RecalcOutcome;
  /** Fields without a value are left out of the JSON. */
  message?: string | null; notes?: string[] | null; invoiceNumber?: string | null; invoiceApproved?: boolean | null;
  /** Each charge before and after: freight, ODA, FOV, fuel, the Charges Master lines, other, COD, GST, net. */
  charges?: ChargePart[] | null;
}

export interface RecalcPreview {
  customerId: string; from: string; to: string; shipments: number; changes: number; skipped: number;
  previousTotal: number; newTotal: number; difference: number; pendingInvoices: string[]; rows: RecalcRow[];
  /** What the server priced for; missing from a server that only knows "everything". */
  roundOffOnly?: boolean; odaOnly?: boolean;
}

export interface RecalcRunLine {
  shipmentId: string; shipmentNumber: string; bookingDate: string | null; previousAmount: number | null; newAmount: number | null;
  difference: number | null; outcome: RecalcOutcome; message: string | null; invoiceNumber: string | null; newInvoiceNumber: string | null;
  /** Empty for runs made before the breakdown was kept. */
  charges?: ChargePart[] | null;
}

export interface RecalcRun {
  id: string; customerId: string; from: string; to: string; reason: string; shipmentsChanged: number; shipmentsSkipped: number;
  previousTotal: number; newTotal: number; difference: number; cancelledInvoices: string | null; newInvoices: string | null;
  runAt: string; runBy: string | null; lines: RecalcRunLine[] | null;
}

const flags = (scope: RecalcScope) => ({ roundOffOnly: scope === 'ROUND_OFF', odaOnly: scope === 'ODA' });

/** Business Customer → Recalculate charges — mirrors the backend endpoints one-to-one. */
@Injectable({ providedIn: 'root' })
export class ChargeRecalculationService {
  private readonly api = inject(ApiService);

  preview(customerId: string, from: string, to: string, scope: RecalcScope) {
    return this.api.get<RecalcPreview>(`${API.chargeRecalculations}/preview`, { customerId, from, to, ...flags(scope) });
  }
  apply(body: { customerId: string; from: string; to: string; shipmentIds: string[]; reason: string; scope: RecalcScope }) {
    const { scope, ...rest } = body;
    return this.api.post<RecalcRun>(API.chargeRecalculations, { ...rest, ...flags(scope) });
  }
  runs(customerId: string) { return this.api.get<RecalcRun[]>(API.chargeRecalculations, { customerId }); }
  run(id: string) { return this.api.get<RecalcRun>(`${API.chargeRecalculations}/${id}`); }
}
