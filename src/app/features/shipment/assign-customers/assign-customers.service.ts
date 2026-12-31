import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';

/** Which imported shipments: booked from/to (inclusive, '' = no limit), To Be Billed ones only or every pay mode. */
export interface AssignScope { from: string; to: string; creditOnly: boolean; }

/** A consigner name, with how many of its imported shipments have no customer. */
export interface UnassignedName { consigner: string; shipments: number; firstBooked: string | null; lastBooked: string | null; }

export interface CustomerAssignment { consigner: string; customerId: string; }
export interface CustomerAssigned extends CustomerAssignment { shipments: number; }

const BASE = '/shipment-customers';

/** Assign Customers (company admin): GET /shipment-customers/unassigned and POST /shipment-customers/assign. */
@Injectable({ providedIn: 'root' })
export class AssignCustomersService {
  private readonly api = inject(ApiService);

  unassigned(s: AssignScope) {
    return this.api.get<UnassignedName[]>(`${BASE}/unassigned`, { from: s.from || undefined, to: s.to || undefined, creditOnly: s.creditOnly });
  }

  assign(s: AssignScope, assignments: CustomerAssignment[]) {
    return this.api.post<CustomerAssigned[]>(`${BASE}/assign`, { from: s.from || null, to: s.to || null, creditOnly: s.creditOnly, assignments });
  }
}

/** Words that say nothing about which company it is. */
const NOISE = new Set(['ltd', 'limited', 'pvt', 'private', 'p', 'llp', 'and', 'the']);

function words(name: string): string[] {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !NOISE.has(w));
}

/**
 * The one customer a consigner name can mean, or null when none or several fit. A customer fits when its name starts with
 * a word of the consigner's and has all of its words ("HDFC KARAD" → "Hdfc Bank Limited KARAD"). Only a proposal: the
 * person assigning decides.
 */
export function suggestCustomer<T extends { name: string }>(consigner: string, customers: T[]): T | null {
  const want = new Set(words(consigner));
  if (!want.size) return null;
  const fits = customers.map((c) => ({ c, w: words(c.name) }))
    .filter(({ w }) => w.length && want.has(w[0]) && [...want].every((x) => w.includes(x)));
  const same = fits.filter(({ w }) => new Set(w).size === want.size);
  const best = same.length ? same : fits;
  return best.length === 1 ? best[0].c : null;
}
