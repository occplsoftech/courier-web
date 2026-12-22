/** Vendor billing phase 2: partner rate cards. Mirrors RateCardController / RateCardService. */
import { GstType, PartnerRole } from './vendor-billing.model';

export type Leg = 'FIRST_MILE' | 'LINEHAUL' | 'LAST_MILE' | 'RTO' | 'REVERSE_PICKUP';
export type RateBasis = 'PER_KG' | 'SLAB_KG' | 'BASE_PLUS_KG' | 'PER_BOX' | 'BOX_MIN_PLUS_KG' | 'PER_LR' | 'PER_TRIP'
  | 'PCT_OF_VALUE' | 'PCT_OF_FORWARD' | 'FREE' | 'MONTHLY_FIXED';
/** A monthly fixed line charges each ticked customer its own amount, or the ticked customers together one amount. */
export type FixedMode = 'PER_CUSTOMER' | 'GROUP';
export type WeightType = 'CHARGEABLE' | 'ACTUAL';
export type CompareLevel = 'PIECE' | 'LR';
export type BillingUnit = 'SHIPMENT_LR' | 'MANIFEST_LR';
export type RateCardStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'RETIRED';
export type AddonCode = 'DOCKET' | 'FUEL' | 'ODA' | 'HANDLING' | 'OFFICE_PICKUP' | 'FOV' | 'REATTEMPT' | 'DEMURRAGE' | 'APPOINTMENT' | 'OTHER';
export type AddonCalc = 'PER_LR' | 'PER_BOX' | 'PER_KG' | 'PCT_OF_FREIGHT' | 'PCT_OF_VALUE' | 'PER_ATTEMPT' | 'PER_DAY' | 'PER_PICKUP';
export type CollectionComponent = 'TOPAY_FREIGHT' | 'TOPAY_CHARGE' | 'DOCKET' | 'COD' | 'COD_FEE';
export type LaneKind = 'DEFAULT' | 'PINCODES' | 'CITY' | 'DISTRICT' | 'ZONE';

export interface CardSummary {
  id: string; partnerId: string; partnerName: string | null; partnerRole: PartnerRole; cardVersion: number;
  validFrom: string; validTo: string | null; status: RateCardStatus; source: string; billingUnit: BillingUnit;
  gstType: GstType; gstRate: number; approvalId: string | null; updatedAt: string | null;
  /** The legs the card prices (the list endpoint fills it; older servers leave it out). */
  legs?: Leg[];
}

/** A business customer ticked on a monthly fixed line. */
export interface FixedCustomer {
  customerId: string | null; customerName: string | null; monthlyAmount: number | null; coveredFrom: string | null;
  coveredTo: string | null; prorate: boolean; lrCap: number | null; overCapRate: number | null;
}

export interface Slab { fromKg: number | null; toKg: number | null; rate: number | null; }

export interface LineView {
  id: string; leg: Leg; destPincodes: string | null; originCityId: string | null; originCityName: string | null;
  destCityId: string | null; destCityName: string | null; destDistrictId: string | null; destDistrictName: string | null;
  destZone: string | null; laneLabel: string | null; basis: RateBasis; rate: number | null; boxRate: number | null;
  minKg: number | null; minCharge: number | null; excessRate: number | null; baseAmount: number | null; baseKg: number | null;
  extraKgStep: number | null; pct: number | null; fallbackBasis: RateBasis | null; fallbackRate: number | null; slabs: Slab[];
  fixedMode?: FixedMode | null; groupAmount?: number | null; groupProrate?: boolean | null; groupLrCap?: number | null;
  groupOverCapRate?: number | null; customers?: FixedCustomer[];
}

export interface Addon { leg: Leg | null; code: AddonCode | null; calc: AddonCalc | null; value: number | null; minValue: number | null; }
export interface Share { component: CollectionComponent | null; vendorSharePct: number | null; }

export interface CardView {
  card: CardSummary; weightType: WeightType; volumetricDivisor: number | null; cftFactor: number | null;
  compareLevel: CompareLevel; roundingStep: number; notes: string | null; previousCardId: string | null;
  submittedAt: string | null; approvedAt: string | null; canEdit: boolean; lines: LineView[]; addons: Addon[]; shares: Share[];
}

/** A line as the editor holds it: the lane names are kept for display only. */
export interface LineForm {
  key: number; leg: Leg; lane: LaneKind; destPincodes: string; destCityId: string | null; destCityName: string | null;
  destDistrictId: string | null; destDistrictName: string | null; destZone: string;
  originCityId: string | null; originCityName: string | null; basis: RateBasis;
  rate: number | null; boxRate: number | null; minKg: number | null; minCharge: number | null; excessRate: number | null;
  baseAmount: number | null; baseKg: number | null; extraKgStep: number | null; pct: number | null;
  fallbackBasis: RateBasis | null; fallbackRate: number | null; slabs: Slab[];
  fixedMode: FixedMode; groupAmount: number | null; groupProrate: boolean; groupLrCap: number | null;
  groupOverCapRate: number | null; customers: FixedCustomer[];
}

export interface CardForm {
  partnerId: string | null; partnerRole: PartnerRole; validFrom: string; validTo: string | null; billingUnit: BillingUnit;
  weightType: WeightType; volumetricDivisor: number | null; cftFactor: number | null; compareLevel: CompareLevel;
  roundingStep: number | null; gstType: GstType | null; gstRate: number | null; notes: string | null;
  lines: LineForm[]; addons: Addon[]; shares: Share[];
}

/** RateCardCommand as the API takes it. */
export interface RateCardRequest {
  partnerId: string | null; partnerRole: PartnerRole; validFrom: string; validTo: string | null; billingUnit: BillingUnit;
  weightType: WeightType; volumetricDivisor: number | null; cftFactor: number | null; compareLevel: CompareLevel;
  roundingStep: number | null; gstType: GstType | null; gstRate: number | null; notes: string | null;
  lines: (Omit<LineView, 'id' | 'originCityName' | 'destCityName' | 'destDistrictName' | 'laneLabel' | 'customers'>
    & { customers: Omit<FixedCustomer, 'customerName'>[] })[];
  addons: Addon[]; shares: Share[];
}

export interface PlaceRef {
  pincode: string; placeName: string | null; cityId: string | null; cityName: string | null; districtId: string | null;
  districtName: string | null; zone: string | null; oda: boolean;
}

export interface SimPiece { actualKg: number | null; l: number | null; w: number | null; h: number | null; }
export interface SimParcel {
  ref: string | null; pieces: SimPiece[]; declaredValue: number | null; oda: boolean | null; attempts: number;
  demurrageDays: number; appointment: boolean; officePickup: boolean; forwardFreight: number | null;
}
export interface SimRequest { leg: Leg; destPincode: string | null; originPincode: string | null; parcels: SimParcel[]; trips: number | null; }
export interface AddonAmount { code: AddonCode; amount: number; working: string; }
export interface RatingResult {
  leg: Leg; lineId: string; laneLevel: string; laneLabel: string; basis: RateBasis; billedKg: number; boxes: number;
  freight: number; addons: AddonAmount[]; total: number; billedKgByParcel: Record<string, number>; steps: string[];
}
export interface SimResult { destination: PlaceRef | null; origin: PlaceRef | null; result: RatingResult; }

export interface CopyLine { partner: string; result: 'CREATED' | 'SKIPPED'; cardId: string | null; lines: number; notes: string[]; }
export interface CopyReport { created: number; skipped: number; partners: CopyLine[]; }

// ---------------------------------------------------------------- labels

export const LEGS: { value: Leg; label: string }[] = [
  { value: 'FIRST_MILE', label: 'First mile (pickup)' }, { value: 'LINEHAUL', label: 'Linehaul' },
  { value: 'LAST_MILE', label: 'Last mile (delivery)' }, { value: 'RTO', label: 'RTO (return)' },
  { value: 'REVERSE_PICKUP', label: 'Reverse pickup' }
];
/** Short leg names for list columns and chips. */
export const LEG_SHORT: Record<Leg, string> = {
  FIRST_MILE: 'First mile', LINEHAUL: 'Linehaul', LAST_MILE: 'Last mile', RTO: 'RTO', REVERSE_PICKUP: 'Reverse'
};

export const BASES: { value: RateBasis; label: string }[] = [
  { value: 'PER_KG', label: 'Per kg' }, { value: 'SLAB_KG', label: 'Per kg by weight slab' },
  { value: 'BASE_PLUS_KG', label: 'Base + per extra kg' }, { value: 'PER_BOX', label: 'Per box' },
  { value: 'BOX_MIN_PLUS_KG', label: 'Per box, + per kg above a weight' }, { value: 'PER_LR', label: 'Per LR (flat)' },
  { value: 'PER_TRIP', label: 'Per trip' }, { value: 'PCT_OF_VALUE', label: '% of declared value' },
  { value: 'PCT_OF_FORWARD', label: '% of forward freight' }, { value: 'FREE', label: 'Free' },
  { value: 'MONTHLY_FIXED', label: 'Monthly fixed (ticked customers)' }
];
export const FIXED_MODES: { value: FixedMode; label: string }[] = [
  { value: 'PER_CUSTOMER', label: 'An amount for each customer' }, { value: 'GROUP', label: 'One amount for the group' }
];
export const ADDON_CODES: { value: AddonCode; label: string }[] = [
  { value: 'DOCKET', label: 'Docket' }, { value: 'FUEL', label: 'Fuel surcharge' }, { value: 'ODA', label: 'ODA' },
  { value: 'HANDLING', label: 'Handling / mathadi' }, { value: 'OFFICE_PICKUP', label: 'Pickup from office' },
  { value: 'FOV', label: 'FOV (risk)' }, { value: 'REATTEMPT', label: 'Re-attempt' }, { value: 'DEMURRAGE', label: 'Demurrage' },
  { value: 'APPOINTMENT', label: 'Appointment delivery' }, { value: 'OTHER', label: 'Other' }
];
export const ADDON_CALCS: { value: AddonCalc; label: string }[] = [
  { value: 'PER_LR', label: '₹ per LR' }, { value: 'PER_BOX', label: '₹ per box' }, { value: 'PER_KG', label: '₹ per kg' },
  { value: 'PCT_OF_FREIGHT', label: '% of freight' }, { value: 'PCT_OF_VALUE', label: '% of value' },
  { value: 'PER_ATTEMPT', label: '₹ per attempt' }, { value: 'PER_DAY', label: '₹ per day' }, { value: 'PER_PICKUP', label: '₹ per pickup' }
];
export const COMPONENTS: { value: CollectionComponent; label: string }[] = [
  { value: 'TOPAY_FREIGHT', label: 'To-pay freight' }, { value: 'TOPAY_CHARGE', label: 'To-pay charge' },
  { value: 'DOCKET', label: 'Docket' }, { value: 'COD', label: 'COD amount' }, { value: 'COD_FEE', label: 'COD fee' }
];
export const LANES: { value: LaneKind; label: string }[] = [
  { value: 'DEFAULT', label: 'Everywhere else (default)' }, { value: 'PINCODES', label: 'Pincodes' },
  { value: 'CITY', label: 'City' }, { value: 'DISTRICT', label: 'District' }, { value: 'ZONE', label: 'Zone' }
];
export const STATUS_LABEL: Record<RateCardStatus, string> = {
  DRAFT: 'Draft', PENDING_APPROVAL: 'Waiting for approval', APPROVED: 'Approved', RETIRED: 'Retired'
};

export const labelOf = <T extends string>(list: { value: T; label: string }[], v: T | null | undefined): string =>
  list.find((x) => x.value === v)?.label ?? (v ?? '—');

/** Which inputs a basis needs (others are cleared on save). */
export type RateField = 'rate' | 'boxRate' | 'minKg' | 'minCharge' | 'excessRate' | 'baseAmount' | 'baseKg' | 'extraKgStep' | 'pct' | 'fallback' | 'slabs';
export function fieldsFor(b: RateBasis): RateField[] {
  switch (b) {
    case 'PER_KG': return ['rate', 'minKg', 'minCharge'];
    case 'SLAB_KG': return ['slabs', 'minKg', 'minCharge'];
    case 'BASE_PLUS_KG': return ['baseAmount', 'baseKg', 'rate', 'extraKgStep', 'minCharge'];
    case 'PER_BOX': return ['rate', 'minCharge'];
    case 'BOX_MIN_PLUS_KG': return ['boxRate', 'minKg', 'excessRate', 'minCharge'];
    case 'PER_LR': case 'PER_TRIP': return ['rate', 'minCharge'];
    case 'PCT_OF_VALUE': return ['pct', 'minCharge'];
    case 'PCT_OF_FORWARD': return ['pct', 'minCharge', 'fallback'];
    case 'FREE': case 'MONTHLY_FIXED': return [];
  }
}

/** Status of a card as people read it: an approved card that has ended reads "Ended". */
export function statusLabel(c: CardSummary, today: string): string {
  if (c.status === 'APPROVED' && c.validTo && c.validTo < today) return 'Ended';
  if (c.status === 'APPROVED' && c.validFrom > today) return 'Approved · starts later';
  if (c.status === 'APPROVED') return 'In use';
  return STATUS_LABEL[c.status];
}

// ---------------------------------------------------------------- form <-> API

let seq = 0;
export function blankLine(leg: Leg = 'LAST_MILE'): LineForm {
  return {
    key: ++seq, leg, lane: 'DEFAULT', destPincodes: '', destCityId: null, destCityName: null, destDistrictId: null,
    destDistrictName: null, destZone: '', originCityId: null, originCityName: null, basis: 'PER_KG', rate: null, boxRate: null,
    minKg: null, minCharge: null, excessRate: null, baseAmount: null, baseKg: null, extraKgStep: null, pct: null,
    fallbackBasis: null, fallbackRate: null, slabs: [], fixedMode: 'PER_CUSTOMER', groupAmount: null, groupProrate: true,
    groupLrCap: null, groupOverCapRate: null, customers: []
  };
}

export function blankFixedCustomer(from: string | null): FixedCustomer {
  return { customerId: null, customerName: null, monthlyAmount: null, coveredFrom: from, coveredTo: null, prorate: true, lrCap: null, overCapRate: null };
}

export function laneOf(l: LineView): LaneKind {
  if (l.destPincodes) return 'PINCODES';
  if (l.destCityId) return 'CITY';
  if (l.destDistrictId) return 'DISTRICT';
  if (l.destZone) return 'ZONE';
  return 'DEFAULT';
}

export function toLineForm(l: LineView): LineForm {
  return {
    ...blankLine(l.leg), lane: laneOf(l), destPincodes: (l.destPincodes ?? '').split(',').join(', '),
    destCityId: l.destCityId, destCityName: l.destCityName, destDistrictId: l.destDistrictId, destDistrictName: l.destDistrictName,
    destZone: l.destZone ?? '', originCityId: l.originCityId, originCityName: l.originCityName, basis: l.basis, rate: l.rate,
    boxRate: l.boxRate, minKg: l.minKg, minCharge: l.minCharge, excessRate: l.excessRate, baseAmount: l.baseAmount,
    baseKg: l.baseKg, extraKgStep: l.extraKgStep, pct: l.pct, fallbackBasis: l.fallbackBasis, fallbackRate: l.fallbackRate,
    slabs: l.slabs.map((s) => ({ ...s })), fixedMode: l.fixedMode ?? 'PER_CUSTOMER', groupAmount: l.groupAmount ?? null,
    groupProrate: l.groupProrate ?? true, groupLrCap: l.groupLrCap ?? null, groupOverCapRate: l.groupOverCapRate ?? null,
    customers: (l.customers ?? []).map((c) => ({ ...c }))
  };
}

export function toCardForm(v: CardView): CardForm {
  return {
    partnerId: v.card.partnerId, partnerRole: v.card.partnerRole, validFrom: v.card.validFrom, validTo: v.card.validTo,
    billingUnit: v.card.billingUnit, weightType: v.weightType, volumetricDivisor: v.volumetricDivisor, cftFactor: v.cftFactor,
    compareLevel: v.compareLevel, roundingStep: v.roundingStep, gstType: v.card.gstType, gstRate: v.card.gstRate, notes: v.notes,
    lines: v.lines.map(toLineForm), addons: v.addons.map((a) => ({ ...a })), shares: v.shares.map((s) => ({ ...s }))
  };
}

export function blankCard(partnerId: string | null, role: PartnerRole, today: string): CardForm {
  return {
    partnerId, partnerRole: role, validFrom: today, validTo: null, billingUnit: role === 'CO_LOADER' ? 'MANIFEST_LR' : 'SHIPMENT_LR',
    weightType: 'CHARGEABLE', volumetricDivisor: 4500, cftFactor: null, compareLevel: 'PIECE', roundingStep: 1, gstType: null,
    gstRate: null, notes: null, lines: [blankLine(role === 'CO_LOADER' ? 'LINEHAUL' : 'LAST_MILE')], addons: [], shares: []
  };
}

/**
 * A new card with another card's rates: starts today with no end date and no partner yet. Ticked customers are covered from
 * the new card's first day, since the old card's dates mean nothing on it.
 */
export function copyOf(v: CardView, today: string): CardForm {
  const f = toCardForm(v);
  return {
    ...f, partnerId: null, validFrom: today, validTo: null,
    lines: f.lines.map((l) => ({ ...l, customers: l.customers.map((c) => ({ ...c, coveredFrom: today, coveredTo: null })) }))
  };
}

const rupees = (n: number | null | undefined): string =>
  '₹' + Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** What a line pays, in a few words for a list. */
export function rateText(l: LineView): string {
  switch (l.basis) {
    case 'PER_KG': return `${rupees(l.rate)} / kg`;
    case 'SLAB_KG': {
      const r = l.slabs.map((s) => s.rate).filter((x): x is number => x != null);
      if (!r.length) return '—';
      const [lo, hi] = [Math.min(...r), Math.max(...r)];
      return `${lo === hi ? rupees(lo) : `${rupees(lo)} – ${rupees(hi)}`} / kg, ${l.slabs.length} slab${l.slabs.length === 1 ? '' : 's'}`;
    }
    case 'BASE_PLUS_KG': return `${rupees(l.baseAmount)} up to ${l.baseKg ?? 0} kg, then ${rupees(l.rate)} / ${l.extraKgStep && l.extraKgStep !== 1 ? `${l.extraKgStep} kg` : 'kg'}`;
    case 'PER_BOX': return `${rupees(l.rate)} / box`;
    case 'BOX_MIN_PLUS_KG': return `${rupees(l.boxRate)} / box + ${rupees(l.excessRate)} / extra kg`;
    case 'PER_LR': return `${rupees(l.rate)} / LR`;
    case 'PER_TRIP': return `${rupees(l.rate)} / trip`;
    case 'PCT_OF_VALUE': return `${l.pct ?? 0}% of value`;
    case 'PCT_OF_FORWARD': return `${l.pct ?? 0}% of forward freight`;
    case 'FREE': return 'Free';
    case 'MONTHLY_FIXED': return `${rupees(monthlyTotal(l))} / month`;
  }
}

/** A monthly fixed line's charge for a full month: every ticked customer's amount, or the group's one amount. */
export function monthlyTotal(l: { fixedMode?: FixedMode | null; groupAmount?: number | null; customers?: { monthlyAmount?: number | null }[] }): number {
  if (l.fixedMode === 'GROUP') return l.groupAmount ?? 0;
  return Math.round((l.customers ?? []).reduce((a, c) => a + (c.monthlyAmount ?? 0), 0) * 100) / 100;
}

/** Whose or which shipments a line prices: the ticked customers, or the lane. */
export function clientRoute(l: LineView): string {
  if (l.basis !== 'MONTHLY_FIXED') return l.laneLabel || laneText(toLineForm(l));
  const names = (l.customers ?? []).map((c) => c.customerName || 'Customer');
  if (!names.length) return 'No client ticked';
  return names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} + ${names.length - 3} more`;
}

/** A line's minimums and the card's extras that apply to its leg. */
export function minimumsText(l: LineView, addons: Addon[]): string {
  const parts: string[] = [];
  if (l.minKg != null) parts.push(l.basis === 'BOX_MIN_PLUS_KG' ? `${l.minKg} kg included per box` : `min ${l.minKg} kg`);
  if (l.minCharge != null) parts.push(`min ${rupees(l.minCharge)}`);
  if (l.groupLrCap != null) parts.push(`cap ${l.groupLrCap} LRs`);
  // A ticked client's shipments cost nothing on their own, so no per-shipment extra applies to a monthly fixed line.
  (l.basis === 'MONTHLY_FIXED' ? [] : addons).filter((a) => a.code && (!a.leg || a.leg === l.leg)).forEach((a) => {
    const calc = ADDON_CALCS.find((c) => c.value === a.calc)?.label ?? '';
    parts.push(`${labelOf(ADDON_CODES, a.code)} ${calc.startsWith('₹') ? rupees(a.value) + calc.slice(1) : `${a.value ?? 0}${calc}`}`);
  });
  return parts.join(' · ') || '—';
}

/** The request: only the chosen lane and the basis's own fields are sent. */
export function toRequest(f: CardForm): RateCardRequest {
  return {
    partnerId: f.partnerId, partnerRole: f.partnerRole, validFrom: f.validFrom, validTo: f.validTo || null, billingUnit: f.billingUnit,
    weightType: f.weightType, volumetricDivisor: f.weightType === 'CHARGEABLE' ? f.volumetricDivisor : null,
    cftFactor: f.weightType === 'CHARGEABLE' ? f.cftFactor : null, compareLevel: f.compareLevel, roundingStep: f.roundingStep,
    gstType: f.gstType, gstRate: f.gstType && f.gstType !== 'NONE' ? f.gstRate : null, notes: f.notes?.trim() || null,
    lines: f.lines.map((l) => {
      const has = new Set(fieldsFor(l.basis));
      const keep = (k: RateField, v: number | null) => (has.has(k) ? v : null);
      const fixed = l.basis === 'MONTHLY_FIXED';
      const group = fixed && l.fixedMode === 'GROUP';
      if (fixed) {
        return {
          leg: l.leg, destPincodes: null, originCityId: null, destCityId: null, destDistrictId: null, destZone: null,
          basis: l.basis, rate: null, boxRate: null, minKg: null, minCharge: null, excessRate: null, baseAmount: null, baseKg: null,
          extraKgStep: null, pct: null, fallbackBasis: null, fallbackRate: null, slabs: [],
          fixedMode: l.fixedMode, groupAmount: group ? l.groupAmount : null, groupProrate: group ? l.groupProrate : null,
          groupLrCap: group ? l.groupLrCap : null, groupOverCapRate: group ? l.groupOverCapRate : null,
          customers: l.customers.map((c) => ({
            customerId: c.customerId, monthlyAmount: group ? null : c.monthlyAmount, coveredFrom: c.coveredFrom || null,
            coveredTo: c.coveredTo || null, prorate: c.prorate, lrCap: group ? null : c.lrCap, overCapRate: group ? null : c.overCapRate
          }))
        };
      }
      return {
        leg: l.leg,
        destPincodes: l.lane === 'PINCODES' ? l.destPincodes.trim() || null : null,
        originCityId: l.originCityId,
        destCityId: l.lane === 'CITY' ? l.destCityId : null,
        destDistrictId: l.lane === 'DISTRICT' ? l.destDistrictId : null,
        destZone: l.lane === 'ZONE' ? l.destZone.trim().toUpperCase() || null : null,
        basis: l.basis, rate: keep('rate', l.rate), boxRate: keep('boxRate', l.boxRate), minKg: keep('minKg', l.minKg),
        minCharge: keep('minCharge', l.minCharge), excessRate: keep('excessRate', l.excessRate),
        baseAmount: keep('baseAmount', l.baseAmount), baseKg: keep('baseKg', l.baseKg), extraKgStep: keep('extraKgStep', l.extraKgStep),
        pct: keep('pct', l.pct), fallbackBasis: has.has('fallback') ? l.fallbackBasis : null,
        fallbackRate: has.has('fallback') && l.fallbackBasis ? l.fallbackRate : null,
        slabs: has.has('slabs') ? l.slabs.filter((s) => s.fromKg != null || s.toKg != null || s.rate != null) : [],
        fixedMode: null, groupAmount: null, groupProrate: null, groupLrCap: null, groupOverCapRate: null, customers: []
      };
    }),
    addons: f.addons.filter((a) => a.code || a.value != null),
    shares: f.shares.filter((s) => s.component || s.vendorSharePct != null)
  };
}

/** The next slab follows on from the last one. */
export function nextSlab(slabs: Slab[]): Slab {
  const last = slabs[slabs.length - 1];
  return { fromKg: last ? last.toKg ?? null : 0, toKg: null, rate: null };
}

/** A line's lane in words, for the read-only view and the simulator. */
export function laneText(l: LineForm): string {
  if (l.basis === 'MONTHLY_FIXED') {
    const n = l.customers.length;
    return `Monthly fixed · ${n} customer${n === 1 ? '' : 's'}${l.fixedMode === 'GROUP' ? ' as a group' : ''}`;
  }
  const dest = (() => {
    switch (l.lane) {
      case 'PINCODES': return l.destPincodes.trim() ? `Pincodes ${l.destPincodes.trim()}` : 'Pincodes (none yet)';
      case 'CITY': return l.destCityName ? `City ${l.destCityName}` : 'City (pick one)';
      case 'DISTRICT': return l.destDistrictName ? `District ${l.destDistrictName}` : 'District (pick one)';
      case 'ZONE': return l.destZone.trim() ? `Zone ${l.destZone.trim().toUpperCase()}` : 'Zone (enter one)';
      default: return 'Everywhere else';
    }
  })();
  return l.originCityName ? `${dest} · from ${l.originCityName}` : dest;
}

export function blankParcel(): SimParcel {
  return { ref: null, pieces: [{ actualKg: null, l: null, w: null, h: null }], declaredValue: null, oda: null, attempts: 0,
    demurrageDays: 0, appointment: false, officePickup: false, forwardFreight: null };
}
