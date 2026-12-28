/**
 * The destination's city alone, as every report shows it: a booking saves "area, city" ("Bibvewadi, Pune City"), a report shows
 * "Pune City". An international booking saves "city, country" and is shown whole.
 */
export function reportCity(s: { toCity?: string | null; international?: unknown } | null | undefined): string {
  const saved = (s?.toCity ?? '').trim();
  return s?.international ? saved : saved.slice(saved.lastIndexOf(',') + 1).trim();
}
