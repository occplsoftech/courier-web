import { Injectable } from '@angular/core';

export interface QueuedShipment { id: string; number: string; }
export interface QueuePosition { index: number; total: number; current: QueuedShipment; next: QueuedShipment | null; }

const KEY = 'cs.shipmentEditQueue';

/**
 * The shipments picked on the list for "Edit one by one": the edit page shows "2 of 5", and after Save or Skip opens
 * the next one. Kept in session storage so a reload mid-way keeps the place.
 */
@Injectable({ providedIn: 'root' })
export class ShipmentEditQueue {
  private items: QueuedShipment[] = this.read();

  start(items: QueuedShipment[]): void { this.items = [...items]; this.write(); }

  clear(): void { this.items = []; this.write(); }

  /** Where this shipment sits in the queue, or null when it is not being edited as part of one. */
  position(id: string): QueuePosition | null {
    const index = this.items.findIndex((i) => i.id === id);
    if (index < 0) return null;
    return { index: index + 1, total: this.items.length, current: this.items[index], next: this.items[index + 1] ?? null };
  }

  private read(): QueuedShipment[] {
    try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as QueuedShipment[]; } catch { return []; }
  }

  private write(): void {
    try {
      if (this.items.length) sessionStorage.setItem(KEY, JSON.stringify(this.items)); else sessionStorage.removeItem(KEY);
    } catch { /* private mode: the queue still works until a reload */ }
  }
}
