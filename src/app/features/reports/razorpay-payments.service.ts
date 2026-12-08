import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { MisColumnFilter, MisColumnValues } from './mis-report.service';

export type RazorpayGatewayStatus = 'PAID' | 'QR_OPEN' | 'QR_EXPIRED' | 'CHECKOUT_OPENED' | 'NOT_STARTED';

/** One booking paid or pending on Razorpay — mirrors backend `RazorpayBookingPayments.Row`. */
export interface RazorpayPaymentRow {
  paymentId: string;
  shipmentId: string;
  shipmentNumber: string;
  bookingDate: string | null;
  bookedAt: string | null;
  shipmentStatus: string | null;
  branchName: string | null;
  bookedBy: string | null;
  senderName: string | null;
  senderContact: string | null;
  receiverName: string | null;
  toCity: string | null;
  amount: number;
  status: 'PENDING' | 'PAID';
  gatewayStatus: RazorpayGatewayStatus;
  gatewayOrderId: string | null;
  gatewayQrId: string | null;
  gatewayPaymentId: string | null;
  paidAmount: number | null;
  paidAt: string | null;
}

export interface RazorpayPaymentTotals { pendingCount: number; pendingAmount: number; paidCount: number; paidAmount: number; }

export interface RazorpayPaymentResult {
  content: RazorpayPaymentRow[]; totalElements: number; page: number; size: number; totals: RazorpayPaymentTotals;
}

export interface RazorpayPaymentQuery {
  status?: 'PENDING' | 'PAID' | null; from?: string | null; to?: string | null; branchId?: string | null; q?: string | null;
  /** Filters set on the headings, by column key; left out when there are none. */
  columns?: Partial<Record<string, MisColumnFilter>>;
  page?: number; size?: number;
}

export const GATEWAY_STATUS_LABELS: Record<RazorpayGatewayStatus, string> = {
  PAID: 'Paid', QR_OPEN: 'QR open', QR_EXPIRED: 'QR expired', CHECKOUT_OPENED: 'Checkout opened', NOT_STARTED: 'Not started'
};

/** `GET /api/v1/shipment-payments/razorpay` — the backend scopes a branch user to their own branch. */
@Injectable({ providedIn: 'root' })
export class RazorpayPaymentsService {
  private readonly api = inject(ApiService);

  /** POST: the heading filters do not fit a query string. */
  search(q: RazorpayPaymentQuery) {
    return this.api.post<RazorpayPaymentResult>('/shipment-payments/razorpay/search', clean(q));
  }

  /** A column's values with counts for its heading filter, over the rows the other filters leave. */
  values(q: RazorpayPaymentQuery, column: string, contains: string) {
    const path = `/shipment-payments/razorpay/values/${encodeURIComponent(column)}` + (contains ? `?contains=${encodeURIComponent(contains)}` : '');
    const { columns, ...rest } = q;
    return this.api.post<MisColumnValues>(path, clean({ ...rest, columns }));
  }
}

function clean(q: RazorpayPaymentQuery): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(q)) {
    if (v === null || v === undefined || v === '') continue;
    if (k === 'columns' && !Object.keys(v as object).length) continue;
    out[k] = v;
  }
  return out;
}
