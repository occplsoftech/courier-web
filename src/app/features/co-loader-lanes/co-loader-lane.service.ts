import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '@core/services/api.service';

export type LaneType = 'AIRPORT' | 'METRO' | 'INDUSTRIAL';
export type LaneStatus = 'TRIAL' | 'LIVE' | 'PAUSED';
export type RateBasis = 'PER_KG' | 'PER_TRIP';
export const WEEK = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const;
export type Weekday = (typeof WEEK)[number];

/** `due`: trips that came in or should have by now. Claims are null unless admin. */
export interface LaneScore {
  trips: number; leftOnTime: number; due: number; arrivedOnTime: number; parcels: number; shortParcels: number; damaged: number;
  claims?: number | null; claimAmount?: number | null;
}
/** Rate, liability and rateCard are null unless admin. */
export interface LaneOption {
  coLoaderId: string; coLoaderName: string; active: boolean; rateBasis: RateBasis; rate?: number | null; minKg?: number | null;
  transitDays: number; departsAt: string; departureDays: Weekday[]; liability?: string | null; rateCard?: boolean | null; score: LaneScore;
}
export interface Lane {
  id: string; from: { id: string; name: string }; to: { id: string; name: string }; laneType: LaneType; status: LaneStatus;
  trialFrom: string; liveSince?: string | null; trialTrips: number; trialTripsNeeded: number; missing: string[];
  primary?: LaneOption | null; backup?: LaneOption | null; notes?: string | null;
}
export interface LaneTrip {
  manifestId: string; manifestNumber: string; coLoaderName: string; departedAt: string; arrivedAt?: string | null;
  leftOnTime: boolean; arrivedOnTime?: boolean | null; parcels: number; shortParcels: number; damaged: number;
  claims?: number | null; claimAmount?: number | null;
}
export interface LaneTerms {
  coLoaderId: string; rateBasis: RateBasis; rate: number; minKg: number | null; transitDays: number; departsAt: string;
  departureDays: Weekday[]; liability: string | null;
}
export interface SaveLane {
  fromHubId?: string; toHubId?: string; laneType: LaneType; trialFrom: string | null; notes: string | null;
  primary: LaneTerms | null; backup: LaneTerms | null;
}
export interface LaneRoute {
  hub?: string | null; ready: boolean;
  lanes: { fromHub: string; status: LaneStatus; coLoader?: string | null; transitDays?: number | null; departsAt?: string | null; trialTrips: number; trialTripsNeeded: number }[];
}

@Injectable({ providedIn: 'root' })
export class CoLoaderLaneService {
  private readonly api = inject(ApiService);

  list(days: number): Observable<Lane[]> { return this.api.get<Lane[]>('/co-loader-lanes', { days }); }
  trips(id: string, days: number): Observable<LaneTrip[]> { return this.api.get<LaneTrip[]>(`/co-loader-lanes/${id}/trips`, { days }); }
  /** The lanes into the hub that serves a branch. */
  route(branchId: string): Observable<LaneRoute> { return this.api.get<LaneRoute>('/co-loader-lanes/route', { branchId }); }
  create(body: SaveLane): Observable<Lane> { return this.api.post<Lane>('/co-loader-lanes', body); }
  update(id: string, body: SaveLane): Observable<Lane> { return this.api.put<Lane>(`/co-loader-lanes/${id}`, body); }
  goLive(id: string): Observable<Lane> { return this.api.put<Lane>(`/co-loader-lanes/${id}/live`, {}); }
  pause(id: string): Observable<Lane> { return this.api.put<Lane>(`/co-loader-lanes/${id}/pause`, {}); }
  remove(id: string): Observable<unknown> { return this.api.delete(`/co-loader-lanes/${id}`); }
}
