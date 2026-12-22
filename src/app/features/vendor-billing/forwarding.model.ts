/** The forwarding manifest (vendor billing phase 8): cost estimate, vendor pickup OTP, box weighing and the hub check-in. */

export type Leg = 'FIRST_MILE' | 'LINEHAUL' | 'LAST_MILE' | 'RTO' | 'REVERSE_PICKUP';

export interface EstimateLine { ref: string; taxable: number | null; gst: number | null; problem: string | null; fixed: boolean; }
export interface LegEstimate {
  leg: Leg; role: 'VENDOR' | 'CO_LOADER'; partnerName: string | null; billingPartner: boolean;
  taxable: number; gst: number; problems: number; lines: EstimateLine[];
}
export interface CostEstimate { pricedOn: string; legs: LegEstimate[]; blocked: boolean; }

export interface VendorPickupOtp { vendorUserId: string; vendorName: string; maskedMobile: string; expiresInMinutes: number; }

export interface HubManifest {
  id: string; manifestNumber: string; stage: string; fromBranch: string | null; coLoader: string | null;
  forwardingNumber: string | null; sealNumber: string | null; transportMode: string | null; dispatchedAt: string | null;
  shipments: number; boxes: number; hubReceivedAt: string | null; shortBoxes: number; excessBoxes: number;
}
export interface ExpectedBox { label: string; shipmentNumber: string; boxNo: number; exception: 'SHORT' | null; }
export interface BoxException {
  id: string; manifestId: string; manifestNumber: string; kind: 'SHORT' | 'EXCESS'; label: string;
  foundAt: string; resolvedAt: string | null; resolution: string | null;
}
export interface HubDetail { manifest: HubManifest; boxes: ExpectedBox[]; exceptions: BoxException[]; }
export interface HubReceipt { expected: number; received: number; shortLabels: string[]; excessLabels: string[]; }

export type WeighSource = 'SCALE' | 'MANUAL';
export interface BoxView {
  id: string; shipmentId: string; boxNo: number; label: string; actualKg: number | null; lengthCm: number | null;
  widthCm: number | null; heightCm: number | null; weighedAt: string | null; weighSource: WeighSource | null; hasPhoto: boolean;
}

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const LEG_NAMES: Record<Leg, string> = {
  FIRST_MILE: 'First mile', LINEHAUL: 'Linehaul', LAST_MILE: 'Last mile', RTO: 'Return to sender', REVERSE_PICKUP: 'Reverse pickup'
};

/** "Linehaul · Co-loader Pune Express", "Last mile · Vendor (not set up for billing)". */
export function legTitle(l: LegEstimate): string {
  const who = l.role === 'CO_LOADER' ? 'Co-loader' : 'Vendor';
  return `${LEG_NAMES[l.leg] ?? l.leg} · ${who} ${l.partnerName ?? '(not set up for billing)'}`;
}

/** The estimate in one line: what it would cost, or why it cannot leave yet. */
export function estimateSummary(e: CostEstimate | null): string {
  if (!e) return '';
  if (!e.legs.length) return 'No partner is paid for this manifest (no co-loader or vendor on it).';
  if (e.blocked) {
    const n = e.legs.filter((l) => l.billingPartner).reduce((a, l) => a + l.problems, 0);
    return `${n} ${n === 1 ? 'parcel has' : 'parcels have'} no rate: this manifest cannot leave until ${n === 1 ? 'it is' : 'they are'} priced.`;
  }
  const billed = e.legs.filter((l) => l.billingPartner);
  if (!billed.length) return 'The co-loader and vendor are not set up for billing: nothing is priced here.';
  // The server no longer stops a manifest for this (owner, 2026-12-19): say so, and let it go.
  // Name what has no rate: a co-loader's linehaul is priced once for the whole manifest, not per parcel (owner, 2026-12-19).
  const missing = billed.flatMap((l) => l.lines.filter((x) => x.problem).map((x) => `${x.ref} (${(LEG_NAMES[l.leg] ?? l.leg).toLowerCase()})`));
  if (missing.length) {
    const named = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ` and ${missing.length - 3} more` : '');
    return `No rate yet for ${named}: it can still be dispatched, and is priced later on DRS / Manifest Activities.`;
  }
  const total = billed.reduce((a, l) => a + l.taxable, 0);
  return `Partner cost about ₹${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} before GST (rates of ${e.pricedOn}).`;
}

/** Scanned or pasted box labels: split on new lines, commas, semicolons and spaces; upper-cased; each once, in order. */
export function parseLabels(text: string): string[] {
  const out: string[] = [];
  for (const raw of (text ?? '').split(/[\s,;]+/)) {
    const l = raw.trim().toUpperCase();
    if (l && !out.includes(l)) out.push(l);
  }
  return out;
}

/** What the check-in found, for the person who scanned. */
export function receiptMessage(r: HubReceipt): string {
  const base = `${r.received} of ${r.expected} boxes checked in.`;
  const parts: string[] = [];
  if (r.shortLabels.length) parts.push(`${r.shortLabels.length} short`);
  if (r.excessLabels.length) parts.push(`${r.excessLabels.length} not on the manifest`);
  return parts.length ? `${base} ${parts.join(', ')}: recorded for the office to resolve.` : `${base} Nothing missing.`;
}

export interface WeighInput {
  kg: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null;
  source: WeighSource; photo: File | null;
}

/** Why the weight cannot be saved yet; null when it can. Mirrors the server's rules. */
export function weighProblem(w: WeighInput): string | null {
  if (w.kg == null || !(w.kg > 0) || w.kg > 9999) return 'Enter a weight above 0 and up to 9,999 kg.';
  const sizes = [w.lengthCm, w.widthCm, w.heightCm];
  const given = sizes.filter((x) => x != null).length;
  if (given !== 0 && given !== 3) return 'Enter all three sizes, or none.';
  if (sizes.some((x) => x != null && (x < 0 || x > 999))) return 'Sizes are 0 to 999 cm.';
  if (w.source === 'MANUAL' && !w.photo) return 'A weight typed in by hand needs a photo of the scale reading.';
  if (w.photo) {
    if (w.photo.size > MAX_PHOTO_BYTES) return 'The photo is larger than 5 MB.';
    if (w.photo.type && !['image/jpeg', 'image/png'].includes(w.photo.type)) return 'The photo must be a JPEG or PNG.';
  }
  return null;
}

export function weighBody(w: WeighInput): FormData {
  const f = new FormData();
  f.append('kg', String(w.kg));
  if (w.lengthCm != null) f.append('lengthCm', String(w.lengthCm));
  if (w.widthCm != null) f.append('widthCm', String(w.widthCm));
  if (w.heightCm != null) f.append('heightCm', String(w.heightCm));
  f.append('source', w.source);
  if (w.photo) f.append('photo', w.photo);
  return f;
}

/** The stage as people say it. */
export function stageLabel(stage: string | null | undefined): string {
  switch (stage) {
    case 'DRAFT': return 'Not left yet';
    case 'IN_TRANSIT': return 'On its way';
    case 'RECEIVED_AT_HUB': return 'Checked in at hub';
    case 'COMPLETED': return 'Completed';
    default: return stage ?? '—';
  }
}
