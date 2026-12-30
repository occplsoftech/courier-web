import {
  BookingChargeCalc, BookingChargeCode, BookingChargeRate, ChargeRateInput, CodSlab, CustomerChargeRow, CustomerChargeRowInput,
  CustomerChargeSettings
} from './booking-charge.service';

export type SettingKey = keyof CustomerChargeSettings;
/** Insurance as a % of the shipment value, one cell each; its flat amount is the INSURANCE cell. */
export type InsuranceKey = 'insurancePercent' | 'insuranceLimit' | 'insurancePercentAbove' | 'insuranceMin';
export type CellKey = SettingKey | BookingChargeCode | InsuranceKey;
export type Cells = Record<CellKey, string>;

/** `was`: the label in Excel sheets downloaded before it changed. */
export interface ChargeColumn { key: CellKey; label: string; was?: string; kind: 'number' | 'fuelOn' | 'slabs' | 'charge'; width: number; }

export const SETTING_COLUMNS: ChargeColumn[] = [
  { key: 'fuelPercent', label: 'Fuel %', kind: 'number', width: 80 },
  { key: 'fuelOn', label: 'Fuel on', kind: 'fuelOn', width: 200 },
  { key: 'fovPercent', label: 'FOV %', kind: 'number', width: 80 },
  { key: 'fovValueLimit', label: 'FOV limit', kind: 'number', width: 100 },
  { key: 'fovPercentAbove', label: 'FOV % above', kind: 'number', width: 80 },
  { key: 'fovMin', label: 'FOV min', kind: 'number', width: 90 },
  { key: 'cftSurface', label: 'CFT surface', kind: 'number', width: 90 },
  { key: 'cftAir', label: 'CFT air', kind: 'number', width: 90 },
  { key: 'minChargeableWeight', label: 'Min weight kg', kind: 'number', width: 110 }
];
export const INSURANCE_COLUMNS: (ChargeColumn & { key: InsuranceKey })[] = [
  { key: 'insurancePercent', label: 'Insurance %', kind: 'number', width: 90 },
  { key: 'insuranceLimit', label: 'Insurance limit', kind: 'number', width: 110 },
  { key: 'insurancePercentAbove', label: 'Insurance % above', kind: 'number', width: 100 },
  { key: 'insuranceMin', label: 'Insurance min', kind: 'number', width: 100 }
];
const INSURANCE_FLAT: ChargeColumn = { key: 'INSURANCE', label: 'Insurance flat', was: 'Insurance', kind: 'charge', width: 110 };
export const CHARGE_COLUMNS: ChargeColumn[] = [
  { key: 'AWB', label: 'AWB', kind: 'charge', width: 110 },
  { key: 'PICKUP', label: 'Pick up', kind: 'charge', width: 110 },
  { key: 'DELIVERY', label: 'Delivery', kind: 'charge', width: 110 },
  { key: 'HANDLING', label: 'Handling', kind: 'charge', width: 110 },
  { key: 'REVERSE_PICKUP', label: 'Reverse pick up', kind: 'charge', width: 110 },
  { key: 'REVERSE_PACKING', label: 'Reverse packing', kind: 'charge', width: 110 },
  { key: 'TO_PAY', label: 'To-Pay', kind: 'charge', width: 110 },
  { key: 'APPOINTMENT', label: 'Appointment', kind: 'charge', width: 150 },
  { key: 'COD', label: 'COD', kind: 'charge', width: 150 },
  { key: 'codSlabs', label: 'COD slabs', kind: 'slabs', width: 260 },
  { key: 'GREEN_TAX', label: 'Green Tax', kind: 'charge', width: 110 },
  { key: 'INSTALLATION', label: 'Installation', kind: 'charge', width: 110 },
  { key: 'OTHER', label: 'Other', kind: 'charge', width: 110 }
];
const afterFov = SETTING_COLUMNS.findIndex((c) => c.key === 'fovMin') + 1;
export const COLUMNS: ChargeColumn[] = [...SETTING_COLUMNS.slice(0, afterFov), ...INSURANCE_COLUMNS, INSURANCE_FLAT,
  ...SETTING_COLUMNS.slice(afterFov), ...CHARGE_COLUMNS];
const INSURANCE_KEYS: CellKey[] = ['INSURANCE', ...INSURANCE_COLUMNS.map((c) => c.key)];
const SETTING_KEYS = new Set<CellKey>([...SETTING_COLUMNS.map((c) => c.key), 'codSlabs']);

const UNIT: Record<BookingChargeCalc, string> = { FIXED: '', PER_KG: '/kg', PER_PIECE: '/pc', PERCENT_OF_FREIGHT: '%', PERCENT_OF_COD: '%', PERCENT_OF_VALUE: '%' };

/** A charge as typed in its cell: "1500", "30/kg min 300", "2% min 100"; "off" at the end = not offered. */
export function chargeText(r: BookingChargeRate): string {
  return `${Number(r.value) || 0}${UNIT[r.calc]}${r.minAmount ? ` min ${r.minAmount}` : ''}${r.active ? '' : ' off'}`;
}

/** The cell as a charge; null = empty (no charge of their own); an Error says what to type. */
export function parseCharge(code: BookingChargeCode, text: string): ChargeRateInput | null | Error {
  const t = text.trim().toLowerCase().replace(/₹|,/g, '');
  if (!t) return null;
  const m = /^(?:(\d+(?:\.\d+)?)\s*(\/\s*kg|\/\s*pc|%)?)?\s*(?:min\s*(\d+(?:\.\d+)?))?\s*(off)?$/.exec(t);
  const cod = code === 'COD';
  if (!m || (m[1] == null && !(cod && m[3] != null)) || (cod && m[2] && m[2] !== '%')) {
    return new Error(cod ? 'type it as 2% or 2% min 100' : 'type it as 150, 30/kg, 10/pc or 5%, with "min 100" after it if needed');
  }
  const unit = (m[2] ?? '').replace(/\s/g, '');
  const calc: BookingChargeCalc = cod ? 'PERCENT_OF_COD' : unit === '/kg' ? 'PER_KG' : unit === '/pc' ? 'PER_PIECE'
    : unit === '%' ? 'PERCENT_OF_FREIGHT' : 'FIXED';
  return { calc, value: Number(m[1] ?? 0), minAmount: m[3] == null ? null : Number(m[3]), active: !m[4] };
}

/** "1-10000 2%; 10000-50000 1.5%". */
export function slabsText(slabs: CodSlab[] | null): string {
  return (slabs ?? []).map((s) => `${s.from}-${s.to} ${s.percent}%`).join('; ');
}

export function parseSlabs(text: string): CodSlab[] | null | Error {
  const parts = text.replace(/₹|,/g, '').split(';').map((p) => p.trim()).filter(Boolean);
  const out: CodSlab[] = [];
  for (const p of parts) {
    const m = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*%?$/.exec(p);
    if (!m) return new Error('type them as 1-10000 2%; 10000-50000 1.5%');
    out.push({ from: Number(m[1]), to: Number(m[2]), percent: Number(m[3]) });
  }
  return out.length ? out : null;
}

export function cellsOf(row: Pick<CustomerChargeRow, 'settings' | 'charges'>): Cells {
  const out = Object.fromEntries(COLUMNS.map((c) => [c.key, ''])) as Cells;
  for (const c of SETTING_COLUMNS) out[c.key] = row.settings[c.key as SettingKey] == null ? '' : String(row.settings[c.key as SettingKey]);
  out.codSlabs = slabsText(row.settings.codSlabs);
  putCharges(out, row.charges);
  return out;
}

const text = (n: number | null | undefined) => n == null ? '' : String(Number(n));

/** Writes charges in their cells: Insurance as a % of the value in its own four, any other charge in one. */
export function putCharges(out: Cells, charges: BookingChargeRate[]): void {
  for (const r of charges) {
    if (r.calc !== 'PERCENT_OF_VALUE') out[r.code] = chargeText(r);
    else if (!r.active) out[r.code] = '0 off';
    else {
      out.insurancePercent = text(r.value);
      out.insuranceLimit = text(r.valueLimit);
      out.insurancePercentAbove = text(r.percentAbove);
      out.insuranceMin = text(r.minAmount);
    }
  }
}

/** The five insurance cells as one charge; null = none of their own; a string says what is wrong. */
function insuranceInput(value: Cells): ChargeRateInput | null | string {
  const n = {} as Record<InsuranceKey, number | null>;
  for (const c of INSURANCE_COLUMNS) {
    const t = value[c.key].trim().replace(/,/g, '');
    if (t && !/^\d+(\.\d+)?$/.test(t)) return `${c.label}: enter a number.`;
    n[c.key] = t ? Number(t) : null;
  }
  const any = INSURANCE_COLUMNS.some((c) => n[c.key] != null);
  if (value.INSURANCE.trim()) {
    if (any) return 'Insurance: fill in either the flat amount or the %, not both.';
    const flat = parseCharge('INSURANCE', value.INSURANCE);
    return flat instanceof Error ? `Insurance flat: ${flat.message}.` : flat;
  }
  if (!any) return null;
  if (n.insurancePercent == null) return 'Insurance %: enter it first (0 to charge only the minimum).';
  if (n.insurancePercentAbove != null && !n.insuranceLimit) return 'Insurance limit: enter the value the % above starts from.';
  return { calc: 'PERCENT_OF_VALUE', value: n.insurancePercent, minAmount: n.insuranceMin, valueLimit: n.insuranceLimit,
    percentAbove: n.insurancePercentAbove, active: true };
}

/** What to send for the changed cells; a string says which cell is wrong and how to type it. */
export function rowInput(original: Cells, value: Cells): CustomerChargeRowInput | string {
  const changed = COLUMNS.filter((c) => original[c.key].trim() !== value[c.key].trim());
  const body: CustomerChargeRowInput = {};
  if (changed.some((c) => SETTING_KEYS.has(c.key))) {
    const nums: Partial<Record<CellKey, number | null>> = {};
    for (const c of SETTING_COLUMNS.filter((x) => x.kind === 'number')) {
      const t = value[c.key].trim().replace(/,/g, '');
      if (t && !/^\d+(\.\d+)?$/.test(t)) return `${c.label}: enter a number.`;
      if (t.includes('.') && (c.key === 'cftSurface' || c.key === 'cftAir')) return `${c.label}: enter a whole number.`;
      nums[c.key] = t ? Number(t) : null;
    }
    const slabs = parseSlabs(value.codSlabs);
    if (slabs instanceof Error) return `COD slabs: ${slabs.message}.`;
    body.settings = {
      ...(nums as unknown as CustomerChargeSettings), codSlabs: slabs,
      fuelOn: nums.fuelPercent == null ? null : value.fuelOn === 'FREIGHT' ? 'FREIGHT' : 'TOTAL'
    };
  }
  if (changed.some((c) => INSURANCE_KEYS.includes(c.key))) {
    const insurance = insuranceInput(value);
    if (typeof insurance === 'string') return insurance;
    body.charges = { INSURANCE: insurance };
  }
  for (const c of changed.filter((x) => x.kind === 'charge' && x.key !== 'INSURANCE')) {
    const code = c.key as BookingChargeCode;
    const charge = parseCharge(code, value[code]);
    if (charge instanceof Error) return `${c.label}: ${charge.message}.`;
    body.charges = { ...body.charges, [code]: charge };
  }
  return body;
}

/** What applies to an All Modes row's empty cell, where it is one fixed rule. */
const SYSTEM: Partial<Cells> = { fovPercent: '0.2', fovMin: '100' };
const FOV_KEYS: CellKey[] = ['fovPercent', 'fovValueLimit', 'fovPercentAbove', 'fovMin'];

/** What applies while a cell is empty. `wider`: the customer's less exact rows, in the order a booking looks at them. The four FOV
 *  cells are one rule: none is taken over once this row has its own FOV %. So are the insurance cells. */
export function inheritedCell(value: Cells, wider: Cells[], key: CellKey): string {
  if (FOV_KEYS.includes(key)) {
    if (value.fovPercent.trim()) return '';
    const rule = wider.find((v) => v.fovPercent.trim());
    return (rule ? rule[key] : SYSTEM[key]) ?? '';
  }
  if (INSURANCE_KEYS.includes(key)) {
    const own = (v: Cells) => INSURANCE_KEYS.some((k) => v[k].trim());
    return own(value) ? '' : wider.find(own)?.[key] ?? '';
  }
  return wider.find((v) => v[key].trim())?.[key] ?? '';
}

/** One cell typed over. "Fuel on" means nothing without a fuel %, so it follows it. */
export function withCell(value: Cells, original: Cells, key: CellKey, text: string): Cells {
  const next = { ...value, [key]: text };
  if (key === 'fuelPercent' || key === 'fuelOn') next.fuelOn = next.fuelPercent.trim() ? next.fuelOn || original.fuelOn || 'TOTAL' : '';
  return next;
}

export const fuelOnText = (v: string) => v === 'FREIGHT' ? 'Freight only' : v ? 'Freight + all charges' : '';
