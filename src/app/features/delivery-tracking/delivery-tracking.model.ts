/** Mirrors courier-service tracking DTOs (LiveStaffResponse / RouteResponse). */
export interface LivePoint { at: string; latitude: number; longitude: number; accuracyM: number | null; }

export interface LiveStaff {
  userId: string;
  name: string;
  mobile: string | null;
  branchId: string | null;
  onDuty: boolean;
  dutyStartedAt: string | null;
  lastPoint: LivePoint | null;
  lastSeenAt: string | null;
  currentDrsNumber: string | null;
  deliveredToday: number;
  pendingToday: number;
  /** Missing from an older server: a delivery person. */
  kind?: StaffKind;
  /** Office staff only. */
  designation?: string | null;
  placeName?: string | null;
  /** How the open session was started; WEB means no live position. */
  inSource?: 'APP' | 'WEB' | null;
  inLatitude?: number | null;
  inLongitude?: number | null;
}

export type StaffKind = 'DELIVERY' | 'STAFF';
export type KindFilter = 'ALL' | StaffKind;

export const DELIVERY_COLOR = '#1a9d5a';
export const STAFF_COLOR = '#7c3aed';
export const STALE_COLOR = '#8a8f98';
export const WEB_IN_LABEL = 'In on website — no live location';

export function kindOf(s: LiveStaff): StaffKind { return s.kind ?? 'DELIVERY'; }

export interface RoutePoint { at: string; latitude: number; longitude: number; }
export interface DutySession { startedAt: string; endedAt: string | null; endReason: 'USER' | 'AUTO' | null; }
export interface PodPoint { trackingNumber: string; capturedAt: string; latitude: number; longitude: number; }
export interface DayRoute { points: RoutePoint[]; dutySessions: DutySession[]; podPoints: PodPoint[]; }

/** A point older than this is shown grey with "last seen hh:mm". */
export const STALE_AFTER_MS = 5 * 60 * 1000;
export const REFRESH_MS = 30_000;
export const HISTORY_DAYS = 30;

export function isStale(lastSeenAt: string | null, now: number): boolean {
  if (!lastSeenAt) return true;
  return now - new Date(lastSeenAt).getTime() > STALE_AFTER_MS;
}

/** On duty first, then by name. */
export function sortStaff(list: LiveStaff[]): LiveStaff[] {
  return [...list].sort((a, b) =>
    Number(b.onDuty) - Number(a.onDuty) || a.name.localeCompare(b.name));
}

/** yyyy-mm-dd of the IST calendar day containing `now` (the server's day boundary). */
export function istDay(now: number): string {
  return new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
