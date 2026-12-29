import { Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpContext } from '@angular/common/http';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';

/** `GET /api/v1/customer-gst/{customerId}`: what the server books and bills this customer with. */
export interface CustomerGst { gstPercent: number; intraState: boolean; supplyState?: string | null; }

export interface GstLine { label: string; amount: number; }

/** The GST rows of a price: CGST + SGST in one state, IGST otherwise; plain GST when the state is not known (walk-in). */
export function gstLines(amount: number, percent: number, intraState: boolean | null): GstLine[] {
  if (intraState === null) return [{ label: `GST ${percent}%`, amount }];
  if (!intraState) return [{ label: `IGST ${percent}%`, amount }];
  const half = Math.round(amount * 50) / 100;
  return [{ label: `CGST ${percent / 2}%`, amount: half }, { label: `SGST ${percent / 2}%`, amount: Math.round((amount - half) * 100) / 100 }];
}

/**
 * The GST a booking carries: the chosen business customer's (their own GST %, else the company's Credit customer GST %),
 * else the company's booking GST %. Call in an injection context. `ready` is false while the customer's rate loads.
 */
export function bookingGst(customerId: () => string | null | undefined, company: () => number) {
  const api = inject(ApiService);
  const own = signal<{ id: string; gst: CustomerGst | null } | null>(null);
  effect((onCleanup) => {
    const id = customerId() || null;
    untracked(() => {
      if (!id || own()?.id === id) return;
      // Not loaded (no connection): the company's rate shows; the server's figure is what books.
      const sub = api.get<CustomerGst>(`/customer-gst/${id}`, undefined, new HttpContext().set(SILENT_ERRORS, true))
        .subscribe({ next: (gst) => own.set({ id, gst: gst ?? null }), error: () => own.set({ id, gst: null }) });
      onCleanup(() => sub.unsubscribe());
    });
  });
  const current = computed(() => { const o = own(); return o && o.id === customerId() ? o.gst : null; });
  const percent: Signal<number> = computed(() => { const g = current(); return g ? Number(g.gstPercent) : company(); });
  return {
    percent,
    ready: computed(() => !customerId() || own()?.id === customerId()),
    lines: (amount: number) => gstLines(amount, percent(), current()?.intraState ?? null)
  };
}
