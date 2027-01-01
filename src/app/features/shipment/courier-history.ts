import { CourierTracking, JourneyStep, ShipmentStatusHistoryEntry } from '@core/models/shipment.model';

/** One line of the combined history. `at` is as sent: a courier's time that could not be read stays plain text. */
export interface HistoryLine { at: string; readable: boolean; title: string; note: string | null; courier: boolean; status: string | null; step: JourneyStep | null; }

const TITLES: Record<string, string> = {
  BOOKED: 'Booked', READY_FOR_MANIFEST: 'Ready for dispatch', MANIFEST_CREATED: 'Manifest created', DISPATCHED: 'Dispatched',
  IN_SCAN: 'Received at branch', OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', RETURNED: 'Returned to sender',
  CANCELLED: 'Cancelled'
};
/** "To: NASHIK HUB" on the steps that send the parcel off (manifest made, dispatched); null on the others. */
export function manifestTo(h: Pick<ShipmentStatusHistoryEntry, 'status' | 'manifestTo'>): string | null {
  return h.manifestTo && (h.status === 'MANIFEST_CREATED' || h.status === 'DISPATCHED') ? `To: ${h.manifestTo}` : null;
}

const DELIVERED = /^(shipment )?delivered\.?$/i;
const readable = (v: string | null | undefined): boolean => /^\d{4}-\d\d-\d\dT/.test(v ?? '') && !isNaN(new Date(v!).getTime());

/**
 * Our own steps and the outside courier's scans as one list, newest first (the website's tracking page does the same).
 * @param history oldest first, as GET /shipments/{id}/history sends it
 * @param holder who the last delivery run was given to, for "Handed to …"
 * @param branch a branch's name, or null when not known
 */
export function courierHistory(history: ShipmentStatusHistoryEntry[], tracking: CourierTracking, holder: string | null,
                               branch: (id: string | null | undefined) => string | null): HistoryLine[] {
  // The courier's own "Delivered" has the real time and place, so ours is not listed a second time.
  const courierDelivered = tracking.scans.some((s) => DELIVERED.test((s.status ?? '').trim()));
  const own = history.filter((h) => !(courierDelivered && h.status === 'DELIVERED'));
  const handed = own.map((h) => h.status).lastIndexOf('OUT_FOR_DELIVERY');
  const ours = own.map((h, i): HistoryLine => ({
    at: h.changedAt, readable: readable(h.changedAt), courier: false, status: h.status, step: h.step ?? null,
    // "Out for delivery again (attempt 2)" keeps its words and names the holder after them.
    title: i === handed && holder ? (h.title ? `${h.title} · ${holder}` : `Handed to ${holder}`) : h.title || (TITLES[h.status] ?? h.status),
    note: [branch(h.branchId), manifestTo(h), h.remarks].filter(Boolean).join(' · ') || null
  }));
  const scans = tracking.scans.map((s): HistoryLine => ({
    at: s.at ?? '', readable: readable(s.at), courier: true, status: null, step: null, title: s.status || 'Scanned', note: s.location ?? null
  })).reverse(); // oldest first, like ours
  const all = [...ours.slice(0, handed + 1), ...scans, ...ours.slice(handed + 1)];
  // A time that cannot be read cannot be placed by time: the scans then stay between the hand-over and what follows it.
  if (all.every((l) => l.readable)) all.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  return all.reverse();
}
