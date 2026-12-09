/** Attendance days and times are Indian, wherever the browser is. */
const IST = 'Asia/Kolkata';
const DATE = new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' });
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: IST, hour: 'numeric', minute: '2-digit' });

/** yyyy-MM-dd in India. */
export function istDate(at: string | number | Date): string { return DATE.format(new Date(at)); }

/** 9:05 AM in India. */
export function istTime(at: string | number | Date): string { return TIME.format(new Date(at)).replace(/\s/g, ' '); }

/** 09:00 → 9:00 AM. */
export function clock(hhmm: string): string {
  const [h, m] = hhmm.split(':');
  return `${+h % 12 || 12}:${m} ${+h < 12 ? 'AM' : 'PM'}`;
}

/** Never negative, for a computer whose clock is behind. */
export function minutesSince(at: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(at).getTime()) / 60_000));
}

/** 265 → 4 h 25 m. */
export function hours(minutes: number): string {
  return minutes < 60 ? `${minutes} m` : `${Math.floor(minutes / 60)} h ${minutes % 60} m`;
}

/** A calendar day (yyyy-MM-dd) or month (yyyy-MM) written out, without moving it between time zones. */
export function dayText(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date.length === 7 ? date + '-01' : date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(month: string, months: number): string {
  const d = new Date(month + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 7);
}
