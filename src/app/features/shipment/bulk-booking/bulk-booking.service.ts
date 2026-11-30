import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '@core/services/api.service';

/** One checked sheet row: ok with its price, or the reason it cannot be booked. `fields`: the row as on the sheet. */
export interface BulkRow {
  row: number;
  ok: boolean;
  error: string | null;
  customerName: string | null;
  credit: boolean;
  awb: string | null;
  receiverName: string | null;
  deliveryPincode: string | null;
  weightKg: number | null;
  serviceType: string | null;
  paymentMode: string | null;
  total: number | null;
  fields: Record<string, string | null>;
}

export interface BulkPreview { rows: BulkRow[]; okCount: number; errorCount: number; okTotal: number; headings: string[]; }

export interface BulkBooked {
  row: number;
  booked: boolean;
  message: string;
  shipmentId: string | null;
  shipmentNumber: string | null;
  trackingNumber: string | null;
  total: number | null;
}

const BASE = '/shipments/bulk-booking';

/** OCCPL bulk booking: many counter bookings (credit or cash) from one Excel sheet. */
@Injectable({ providedIn: 'root' })
export class BulkBookingService {
  private readonly api = inject(ApiService);

  template(): Observable<Blob> { return this.api.getBlob(`${BASE}/template`); }

  /** `customerId`: the business customer every row is billed to; null = cash, or each row's Customer Code. */
  preview(file: File, branchId: string, customerId: string | null): Observable<BulkPreview> {
    const f = new FormData();
    f.append('file', file);
    f.append('branchId', branchId);
    if (customerId) f.append('customerId', customerId);
    return this.api.post<BulkPreview>(`${BASE}/preview`, f);
  }

  /** Checks and prices one row edited on screen again. */
  checkRow(branchId: string, customerId: string | null, row: number, fields: Record<string, string | null>): Observable<BulkRow> {
    return this.api.post<BulkRow>(`${BASE}/row`, { branchId, customerId, row, fields });
  }

  book(branchId: string, customerId: string | null, rows: { row: number; fields: Record<string, string | null> }[]): Observable<BulkBooked[]> {
    return this.api.post<BulkBooked[]>(`${BASE}/book`, { branchId, customerId, rows });
  }
}
