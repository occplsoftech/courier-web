/**
 * A state, city or mode saved all in capitals (or all in small letters) as a printed document writes it: "MAHARASHTRA" →
 * "Maharashtra", "JAMMU AND KASHMIR" → "Jammu and Kashmir". Mixed case is kept as typed, and so is a word with no vowel (a
 * short code such as "PTP"), USA and UAE. Not for people's or companies' names, whose capitals can be right ("ABC LLP").
 */
export function properCase(text: string | null | undefined): string {
  const t = (text ?? '').trim();
  if (t !== t.toUpperCase() && t !== t.toLowerCase()) return t;
  return t.replace(/[a-z]+/gi, (w, at: number) => {
    if (!/[aeiouy]/i.test(w) || /^(USA|UAE)$/.test(w)) return w;
    const low = w.toLowerCase();
    return at > 0 && (low === 'and' || low === 'of') ? low : low[0].toUpperCase() + low.slice(1);
  });
}
