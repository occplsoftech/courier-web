import { OdaTable } from './oda-charge.service';

/** The table while it is edited: slab ends as typed, without the last "above" one, so there is one more row and column of cells. */
export interface OdaGrid { distances: string[]; weights: string[]; cells: string[][]; }

export const emptyGrid = (): OdaGrid => blank(['50', '100', '150', '200', '300'], ['20', '50', '100', '250']);
const blank = (distances: string[], weights: string[]): OdaGrid =>
  ({ distances, weights, cells: Array.from({ length: distances.length + 1 }, () => Array(weights.length + 1).fill('')) });

export const gridOf = (t: OdaTable): OdaGrid => ({
  distances: t.distances.filter((x) => x != null).map(String), weights: t.weights.filter((x) => x != null).map(String), cells: t.rates.map((r) => [...r])
});

const FORM = /^\d{1,6}(\.\d{1,2})?(\s*\/\s*kg(\s*min\s*\d{1,6}(\.\d{1,2})?)?)?$/i;
/** 300, 7/kg or 7/kg min 500. The server checks again. */
export const validRate = (text: string): boolean => FORM.test(text.replace(/[₹,]/g, '').trim());

const rising = (ends: string[]): boolean => ends.every((e, i) => /^\d{1,6}$/.test(e.trim()) && Number(e) > (i ? Number(ends[i - 1]) : 0));

/** The table to send, or what is wrong with it. */
export function tableOf(g: OdaGrid): OdaTable | string {
  if (!rising(g.distances)) return 'Distance slabs must be full km, each more than the one before.';
  if (!rising(g.weights)) return 'Weight slabs must be full kg, each more than the one before.';
  for (let d = 0; d < g.cells.length; d++) {
    for (let w = 0; w < g.cells[d].length; w++) {
      if (!validRate(g.cells[d][w])) {
        return `${slabLabel(g.distances, d, 'km')}, ${slabLabel(g.weights, w, 'kg')}: ${g.cells[d][w].trim() ? 'type 300, 7/kg or 7/kg min 500' : 'fill the amount (0 for no charge)'}.`;
      }
    }
  }
  return { distances: [...g.distances.map(Number), null], weights: [...g.weights.map(Number), null], rates: g.cells.map((r) => r.map((c) => c.trim())) };
}

/** "Up to 50 km", "51 to 100 km", "Above 300 km". */
export function slabLabel(ends: string[], i: number, unit: string): string {
  if (i === 0) return ends.length ? `Up to ${ends[0]} ${unit}` : `Any ${unit}`;
  if (!ends[i - 1].trim()) return i < ends.length ? `Up to ${ends[i]} ${unit}` : 'Above';
  return i < ends.length ? `${Number(ends[i - 1]) + 1} to ${ends[i]} ${unit}` : `Above ${ends[i - 1]} ${unit}`;
}

/** A new slab just before the "above" one, its amounts empty. */
export const addDistance = (g: OdaGrid): OdaGrid => {
  const at = g.distances.length;
  const cells = [...g.cells];
  cells.splice(at, 0, Array(g.weights.length + 1).fill(''));
  return { ...g, distances: [...g.distances, ''], cells };
};
export const addWeight = (g: OdaGrid): OdaGrid => {
  const at = g.weights.length;
  return { ...g, weights: [...g.weights, ''], cells: g.cells.map((r) => [...r.slice(0, at), '', ...r.slice(at)]) };
};
export const removeDistance = (g: OdaGrid, i: number): OdaGrid =>
  ({ ...g, distances: g.distances.filter((_, k) => k !== i), cells: g.cells.filter((_, k) => k !== i) });
export const removeWeight = (g: OdaGrid, i: number): OdaGrid =>
  ({ ...g, weights: g.weights.filter((_, k) => k !== i), cells: g.cells.map((r) => r.filter((_, k) => k !== i)) });
