import { Injectable, inject } from '@angular/core';
import { Observable, map, of, shareReplay } from 'rxjs';
import { ApiService } from './api.service';

export type BranchMemberType = 'CO_LOADER' | 'VENDOR' | 'DELIVERY_BOY';

export interface BranchAssignment { memberType: BranchMemberType; memberId: string; branchId: string; }

/** Member id → the branches it is ticked for. A member missing from the map is listed at every branch. */
export type BranchTicks = Map<string, Set<string>>;

/** An active delivery boy ticked for a branch (he may be placed at another branch). */
export interface TickedDeliveryBoy { id: string; name: string; homeBranchId: string | null; }

const BASE = '/branch-assignments';

/**
 * Which branches a co-loader, vendor or delivery boy is listed at in the outscan / DRS / manifest pickers (V263).
 * Ticked on the co-loader, vendor and user forms; a member ticked for no branch is listed everywhere.
 */
@Injectable({ providedIn: 'root' })
export class BranchAssignmentService {
  private readonly api = inject(ApiService);
  private all$: Observable<BranchAssignment[]> | null = null;

  /** Every assignment of the company. Cached until a save. */
  all(): Observable<BranchAssignment[]> {
    this.all$ ??= this.api.get<BranchAssignment[]>(BASE).pipe(map((r) => r ?? []), shareReplay({ bufferSize: 1, refCount: false }));
    return this.all$;
  }

  /** The assignments of one kind, by member. */
  ticks(type: BranchMemberType): Observable<BranchTicks> {
    return this.all().pipe(map((rows) => ticksOf(rows, type)));
  }

  /** The active delivery boys ticked for `branchId`, added to that branch's Delivery Boy picker. A branch user's own
   *  user list holds only users placed at the branch, so one from another branch would otherwise be missing. */
  deliveryBoysAt(branchId: string | null | undefined): Observable<TickedDeliveryBoy[]> {
    if (!branchId) return of([]);
    return this.api.get<TickedDeliveryBoy[]>(`${BASE}/delivery-boys`, { branchId }).pipe(map((r) => r ?? []));
  }

  /** Makes `branchIds` exactly the member's branches; empty = every branch. */
  save(type: BranchMemberType, memberId: string, branchIds: string[]): Observable<unknown> {
    this.all$ = null;
    return this.api.put(`${BASE}/${type}/${memberId}`, { branchIds });
  }
}

export function ticksOf(rows: BranchAssignment[], type: BranchMemberType): BranchTicks {
  const out: BranchTicks = new Map();
  for (const r of rows) {
    if (r.memberType !== type) continue;
    let set = out.get(r.memberId);
    if (!set) out.set(r.memberId, (set = new Set()));
    set.add(r.branchId);
  }
  return out;
}

/**
 * Whether a member is listed in a picker at `branchId`: always when it is ticked for no branch, or when the picker has
 * no branch; otherwise when ticked for that branch (or, for a delivery boy, when it is his home branch).
 */
export function listedAt(ticks: BranchTicks, memberId: string, branchId: string | null | undefined, homeBranchId?: string | null): boolean {
  const set = ticks.get(memberId);
  if (!set || !set.size || !branchId) return true;
  return set.has(branchId) || (!!homeBranchId && homeBranchId === branchId);
}
