import { Observable, catchError, map, of } from 'rxjs';
import { Shipment } from '@core/models/shipment.model';
import { ShipmentService } from '@features/shipment/shipment.service';

/** A scanned AWB that could not go on the manifest, with why. Newest first. */
export interface NotAdded { awb: string; reason: string; at: number; }

interface BranchOpt { value: string; label: string; }

/** "OUT_FOR_DELIVERY" → "out for delivery". */
function words(code: string): string { return code.replace(/_/g, ' ').toLowerCase(); }

/**
 * Why a scanned AWB is not pending outscan at this branch, in the words a clerk acts on. `s` is the shipment the AWB
 * belongs to (null when there is none). The most common case first: a parcel sent to this branch that has not been
 * in-scanned here yet.
 */
export function whyNotPendingOutscan(s: Shipment | null, myBranchId: string | null, branches: BranchOpt[]): string {
  // Branch users only see shipments booked at, bound for, or at their branch: say so rather than "does not exist".
  if (!s) return 'No shipment with this number for this branch: check the number (it may belong to another branch).';
  const name = (id: string | null | undefined) => (id && branches.find((b) => b.value === id)?.label) || 'another branch';
  const here = (id: string | null | undefined) => !!id && !!myBranchId && id === myBranchId;
  const status = String(s.status);
  if (status === 'CANCELLED') return 'Cancelled: it cannot be sent.';
  if (status === 'DELIVERED') return 'Already delivered.';
  if (s.rto) return 'Being returned to the sender (RTO).';
  if (status === 'OUT_FOR_DELIVERY') return 'Out for delivery (on a DRS).';
  if (status === 'FORWARDED') return 'Handed to a partner courier.';
  if (status === 'DISPATCHED') {
    const to = s.nextLocationId ?? s.deliveryBranchId;
    return here(to) ? 'Not in-scanned yet: it is on its way to this branch. In-scan it first (Scan → Pending Inscan).'
      : `On the way to ${name(to)}: not at this branch.`;
  }
  if (status === 'MANIFEST_CREATED') {
    return here(s.currentLocationId ?? s.bookingBranchId) ? 'Already on another manifest from this branch.'
      : `On a manifest at ${name(s.currentLocationId ?? s.bookingBranchId)}.`;
  }
  const at = s.currentLocationId ?? s.bookingBranchId;
  if (!here(at)) return `At ${name(at)}, not at this branch.`;
  return `Not pending outscan here (it is ${words(status)}).`;
}

/** Looks the AWB up (shipment or tracking number) and says why it is not pending outscan. */
export function explainNotPending(shipments: ShipmentService, awb: string, myBranchId: string | null,
                                  branches: BranchOpt[]): Observable<string> {
  const v = awb.trim().toUpperCase();
  return shipments.list({ page: 0, size: 5, search: v }).pipe(
    map((p) => p.content.find((s) => s.shipmentNumber?.toUpperCase() === v || s.trackingNumber?.toUpperCase() === v) ?? null),
    map((s) => whyNotPendingOutscan(s, myBranchId, branches)),
    catchError(() => of('Not pending outscan at this branch (it could not be looked up).'))
  );
}

/** Adds (or moves to the top, with the new reason) one AWB in the not-added list. */
export function noteNotAdded(list: NotAdded[], awb: string, reason: string): NotAdded[] {
  return [{ awb, reason, at: Date.now() }, ...list.filter((n) => n.awb !== awb)];
}
