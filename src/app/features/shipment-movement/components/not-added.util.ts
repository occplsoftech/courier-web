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

/**
 * Why a shipment pending outscan here cannot go on a DRS (null when it can): the same rule the server assigns by. A DRS
 * takes what is in-scanned here, what a hub received for no delivery branch, and what this booking branch delivers
 * itself; a parcel being returned, or one on its way to another branch, goes on a Load Sheet instead (owner, 2026-12-19:
 * 759493, an RTO, was scanned onto a DRS with no issue and refused only on save).
 */
export function whyNotOnDrs(s: Shipment, branches: BranchOpt[]): string | null {
  const name = (id: string | null | undefined) => (id && branches.find((b) => b.value === id)?.label) || 'another branch';
  const same = (a: string | null | undefined, b: string | null | undefined) => !a || a === b;
  if (s.rto) return `Being returned to the sender (RTO): put it on a Load Sheet to ${name(s.bookingBranchId)}, not a DRS.`;
  const status = String(s.status);
  if (status !== 'BOOKED' && status !== 'READY_FOR_MANIFEST') return null;
  const atHubUnassigned = status === 'READY_FOR_MANIFEST' && !s.deliveryBranchId && !!s.currentLocationId
    && s.currentLocationId !== s.bookingBranchId;
  const localHere = !s.manifestId && same(s.currentLocationId, s.bookingBranchId) && same(s.deliveryBranchId, s.bookingBranchId)
    && same(s.nextLocationId, s.bookingBranchId);
  if (atHubUnassigned || localHere) return null;
  return `On its way to ${name(s.nextLocationId ?? s.deliveryBranchId)}: put it on a Load Sheet, not a DRS.`;
}

/**
 * Whether a shipment is pending outscan at this branch — the same rule the Scan page's Pending Outscan list loads by:
 * booked / ready for manifest here (standard flow), or in-scanned here and not being returned.
 */
export function isPendingOutscanHere(s: Shipment | null, myBranchId: string | null): boolean {
  if (!s || !myBranchId || s.currentLocationId !== myBranchId) return false;
  const status = String(s.status);
  if (status === 'BOOKED' || status === 'READY_FOR_MANIFEST') {
    const flow = (s as { flowType?: string }).flowType;   // sent by the server when known; MSRTC parcels have their own screens
    return !flow || flow === 'STANDARD';
  }
  return status === 'IN_SCAN' && !s.rto;
}

/** Looks the AWB up (shipment or tracking number): the shipment, or null when there is none for this branch. */
export function lookupAwb(shipments: ShipmentService, awb: string): Observable<Shipment | null> {
  const v = awb.trim().toUpperCase();
  return shipments.list({ page: 0, size: 5, search: v }).pipe(
    map((p) => p.content.find((s) => s.shipmentNumber?.toUpperCase() === v || s.trackingNumber?.toUpperCase() === v) ?? null),
    catchError(() => of(null))
  );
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
