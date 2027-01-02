import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { HttpContext } from '@angular/common/http';
import { ApiService, SILENT_ERRORS } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { PageQuery } from '@core/models/page.model';
import { RowsSoFar, SHIPMENT_PAGE_SIZE, exportAllRows, loadAllRows } from '@shared/utils/all-pages.util';
import { PodFile } from '@core/models/pod.model';
import { CarrierOptions, CarrierQuoteQuery,
  Shipment, ShipmentResponse, ShipmentCharge, ShipmentStatusHistoryEntry, ShipmentDocument,
  ShipmentItem, CreateShipmentRequest, ShipmentEditForm, UpdateShipmentRequest, AddShipmentDocumentRequest,
  PricingRequest, PricingResponse, TimelineStep, ShipmentDrs, ShipmentSearchRequest, ShipmentSummaryStats,
  BranchCommissionSummary, BranchPerformanceSummary, VendorAuditRow, BulkTrackResponse, PaymentModeChange,
  ForwardOptions, ForwardResult, ResolveForwardResult, ServiceabilityCheck, BulkForwardOptionsRow, BulkForwardResultRow,
  ShipmentCheckout, ShipmentPayment, ShipmentActivity
} from '@core/models/shipment.model';

/**
 * Shipment Booking — talks to /api/v1/shipments via ApiService, mirroring
 * ShipmentController one-to-one; no mock data. The optimistic-lock `version` travels in
 * the PUT body. `preview` calls the Pricing Engine directly (`POST /pricing/calculate`)
 * for the wizard's live Step 3 preview — read-only, prices nothing, books nothing; the
 * actual booking re-prices through the same engine inside `POST /shipments`.
 */
/** One changed field of a shipment edit (GET /shipments/{id}/changes). */
export interface ShipmentFieldChange {
  changedAt: string; changedBy: string | null; changedByName: string | null; source: 'EDIT' | 'BULK_DATE' | 'RECALC_CHARGES' | 'INVOICE_EDIT' | string;
  changeSet: string; field: string; oldValue: string | null; newValue: string | null;
}

/** One shipment's outcome of a bulk booking-date change. */
export interface BookingDateChange {
  shipmentId: string; shipmentNumber: string | null; outcome: 'CHANGED' | 'UNCHANGED' | 'REFUSED'; message: string;
}

@Injectable({ providedIn: 'root' })
export class ShipmentService {
  private readonly api = inject(ApiService);

  /** Company admins a QR/UPI cash booking can be paid into (V231). */
  upiReceivers() {
    return this.api.get<{ userId: string; name: string }[]>(`${API.branchWallet}/cash-handovers/upi-receivers`);
  }

  // ---- reads ------------------------------------------------------------------
  list(query: PageQuery) { return this.api.page<Shipment>(API.shipments, query); }
  /** As `list`, with no error toast: for a lookup by someone who may not read the list. */
  listQuiet(query: PageQuery) { return this.api.page<Shipment>(API.shipments, query, new HttpContext().set(SILENT_ERRORS, true)); }
  /**
   * Every match, page by page: the server sends at most 100 shipments a page, so a screen that needs the whole list
   * (Scan's pending lists) must not ask for one big page. At most `maxPages` pages (100 each).
   */
  listAll(query: PageQuery, maxPages = 50): Observable<Shipment[]> {
    const pageOf = (page: number) => this.list({ ...query, page, size: 100 });
    return pageOf(0).pipe(switchMap((first) => {
      const pages = Math.min(first.totalPages ?? 1, maxPages);
      if (!(pages > 1)) return of(first.content);
      return forkJoin(Array.from({ length: pages - 1 }, (_, i) => pageOf(i + 1)))
        .pipe(map((rest) => [first, ...rest].flatMap((p) => p.content)));
    }));
  }
  /**
   * Every match with no upper limit, for an export: 500 a page, four pages at a time. Ties on the sort are settled by
   * shipment number, or rows sharing a booking date could be repeated on one page and missing from another.
   */
  exportAll(query: PageQuery): Observable<Shipment[]> {
    return exportAllRows((q) => this.list(q), query, 'shipmentNumber', 'bookingDate,desc', SHIPMENT_PAGE_SIZE);
  }
  /** {@link exportAll} for a report that shows its first page while the rest is read. */
  loadAll(query: PageQuery): Observable<RowsSoFar<Shipment>> {
    return loadAllRows((q) => this.list(q), query, 'shipmentNumber', 'bookingDate,desc', SHIPMENT_PAGE_SIZE);
  }
  /** Unpaged aggregates for the Booking/Delivery Report summary row — same filters as
   *  `list`, minus paging. */
  summary(filters: ShipmentSearchRequest) {
    return this.api.get<ShipmentSummaryStats>(`${API.shipments}/summary`, filters as Record<string, unknown>);
  }
  /** Branch-wise commission totals for the Commission Report's summary table — same filters as `list`. */
  commissionSummary(filters: ShipmentSearchRequest) {
    return this.api.get<BranchCommissionSummary[]>(
      `${API.shipments}/commission-summary`, filters as Record<string, unknown>);
  }
  /** Shipment volume/outcome totals grouped by booking branch — the Branch Performance
   *  Report's summary table. Same filters as `list`. */
  branchPerformance(filters: ShipmentSearchRequest) {
    return this.api.get<BranchPerformanceSummary[]>(
      `${API.shipments}/branch-performance`, filters as Record<string, unknown>);
  }
  /** Per-branch vendor-audit reconciliation totals for the Vendor Audit Report — same
   *  filters as `list`. */
  vendorAudit(filters: ShipmentSearchRequest) {
    return this.api.get<VendorAuditRow[]>(`${API.shipments}/vendor-audit`, filters as Record<string, unknown>);
  }
  /** Moves the booking date of selected shipments; charges stay as booked. One outcome per shipment. */
  changeBookingDate(shipmentIds: string[], bookingDate: string) {
    return this.api.post<BookingDateChange[]>(`${API.shipments}/booking-date`, { shipmentIds, bookingDate });
  }

  get(id: string) { return this.api.get<ShipmentResponse>(`${API.shipments}/${id}`); }
  getByTrackingNumber(trackingNumber: string) {
    return this.api.get<ShipmentResponse>(`${API.shipments}/track/${trackingNumber}`);
  }
  /** Bulk Shipment Tracking report — one row per number pasted in, matched or not. */
  bulkTrack(numbers: string[]) {
    return this.api.post<BulkTrackResponse>(`${API.shipments}/track/bulk`, { numbers });
  }
  items(id: string) { return this.api.get<ShipmentItem[]>(`${API.shipments}/${id}/items`); }
  charges(id: string) { return this.api.get<ShipmentCharge>(`${API.shipments}/${id}/charges`); }
  /** The DRS row for this shipment — null until it is Out For Delivery. */
  deliveryRun(id: string) { return this.api.get<ShipmentDrs | null>(`${API.shipments}/${id}/delivery-run`); }
  history(id: string) { return this.api.get<ShipmentStatusHistoryEntry[]>(`${API.shipments}/${id}/history`); }
  /** Every step of the shipment, oldest first (staff only): movement, edits, payments, wallet, e-way bill, POD, messages… */
  /** Every field an edit changed, newest first: old → new, who and when. Staff only. */
  changes(id: string) { return this.api.get<ShipmentFieldChange[]>(`${API.shipments}/${id}/changes`); }
  activity(id: string) { return this.api.get<ShipmentActivity[]>(`${API.shipments}/${id}/activity`); }
  documents(id: string) { return this.api.get<ShipmentDocument[]>(`${API.shipments}/${id}/documents`); }
  timeline(id: string) { return this.api.get<TimelineStep[]>(`${API.shipments}/${id}/timeline`); }

  // ---- writes -----------------------------------------------------------------
  create(body: CreateShipmentRequest) { return this.api.post<ShipmentResponse>(API.shipments, body); }
  /** How the customer paid a Paid booking; a pending Razorpay payment is checked with Razorpay first. Null when none. */
  payment(id: string) { return this.api.get<ShipmentPayment | null>(`${API.shipments}/${id}/payment`); }
  /** The Razorpay QR for the shipment's final amount (the open one, or a new one once it expired). */
  openPaymentQr(id: string) { return this.api.post<ShipmentPayment>(`${API.shipments}/${id}/payment/qr`, {}); }
  /** The Razorpay order for Razorpay Checkout (the wallet recharge popup) for the shipment's final amount. */
  openPaymentCheckout(id: string) { return this.api.post<ShipmentCheckout>(`${API.shipments}/${id}/payment/order`, {}); }
  /** What Razorpay Checkout handed back; PAID once Razorpay reports the payment captured. */
  confirmPaymentCheckout(id: string, body: { gatewayOrderId: string; paymentReference: string; signature: string }) {
    return this.api.post<ShipmentPayment>(`${API.shipments}/${id}/payment/confirm`, body);
  }
  /** A pending Razorpay payment the customer made into the company's own QR: paid by UPI QR, wallet untouched (company admin). */
  receivedOnCompanyQr(id: string, body: { reference: string; paidOn: string }) {
    return this.api.post<ShipmentPayment>(`${API.shipments}/${id}/payment/company-qr`, body);
  }
  /** Which booking screen edits this shipment, and what it needs beyond the shipment itself. */
  editForm(id: string) { return this.api.get<ShipmentEditForm>(`${API.shipments}/${id}/edit-form`); }
  update(id: string, body: UpdateShipmentRequest) {
    return this.api.put<ShipmentResponse>(`${API.shipments}/${id}`, body);
  }
  /** COMPANY_ADMIN only — recalculated charges at `ratePerKg`, nothing saved. */
  previewRatePerKg(id: string, ratePerKg: number) {
    return this.api.get<ShipmentCharge>(`${API.shipments}/${id}/rate-per-kg/preview`, { ratePerKg });
  }
  /** COMPANY_ADMIN only — see ShipmentController.updateRatePerKg. */
  updateRatePerKg(id: string, version: number, ratePerKg: number) {
    return this.api.put<ShipmentCharge>(`${API.shipments}/${id}/rate-per-kg`, { version, ratePerKg });
  }
  /** Add, change or clear (blank) the co-loader's Forwarding No.; needs SHIPMENT_UPDATE. */
  /** Company admin: hides the POD photo and signature (kept for the audit trail); the shipment stays delivered. */
  removePod(id: string, reason?: string | null) {
    const q = reason ? `?reason=${encodeURIComponent(reason)}` : '';
    return this.api.delete<void>(`${API.shipmentMovement}/${id}/pod${q}`);
  }

  /**
   * Takes back a delivery recorded by mistake (Company Admin, or the manager of its branch): back at the delivery branch
   * (In-scan) for a new DRS; POD removed; cash due again; what the delivery paid is reversed. Needs a reason.
   */
  undoDelivery(id: string, reason: string) {
    return this.api.post<unknown>(`${API.shipmentMovement}/${id}/undo-delivery`, { reason });
  }

  /** POD and proof files attached by office staff, newest first. */
  podFiles(id: string) {
    return this.api.get<PodFile[]>(`${API.shipmentMovement}/${id}/pod-files`);
  }

  /** Attaches one POD or proof file (image or PDF) at any status; returns every attached file. */
  addPodFile(id: string, type: 'POD' | 'PROOF', file: File) {
    const body = new FormData();
    body.append('files', file);
    body.append('type', type);
    return this.api.post<PodFile[]>(`${API.shipmentMovement}/${id}/pod-files`, body);
  }

  /** Company admin: hides one attached file (kept for the audit trail). */
  removePodFile(id: string, fileId: string, reason?: string | null) {
    const q = reason ? `?reason=${encodeURIComponent(reason)}` : '';
    return this.api.delete<void>(`${API.shipmentMovement}/${id}/pod-files/${fileId}${q}`);
  }

  /** Change the package description (every item's name) of a shipment. */
  setDescription(id: string, description: string) {
    return this.api.put<{ shipmentId: string; description: string | null }>(`${API.shipments}/${id}/description`, { description });
  }

  setForwarderNumber(id: string, forwarderNumber: string) {
    return this.api.put<{ shipmentId: string; forwarderNumber: string | null }>(`${API.shipments}/${id}/forwarder-number`, { forwarderNumber });
  }
  /** COMPANY_ADMIN only — see ShipmentController.paymentModeOptions. */
  paymentModeChange(id: string) {
    return this.api.get<PaymentModeChange>(`${API.shipments}/${id}/payment-mode`);
  }
  /** COMPANY_ADMIN only, BOOKED only — debits or credits the booking wallet. */
  changePaymentMode(id: string, version: number, paymentModeId: string) {
    return this.api.put<PaymentModeChange>(`${API.shipments}/${id}/payment-mode`, { version, paymentModeId });
  }
  /** The connected couriers' own prices for a shipment a hub holds (the courier collects from the hub). */
  /** Settle a forward the courier never confirmed: cancel it at the courier, or record the AWB the courier gave. */
  resolveForward(id: string, courierTookIt: boolean, awb?: string, cancelledByHand = false) {
    return this.api.post<ResolveForwardResult>(`${API.shipments}/${id}/forwarding/resolve`, { courierTookIt, awb: awb ?? null, cancelledByHand });
  }

  /** Several shipments' courier prices at once (14.1; up to 20 per call). */
  bulkForwardOptions(shipmentIds: string[]) {
    return this.api.post<BulkForwardOptionsRow[]>('/forwarding/bulk/options', { shipmentIds });
  }

  /** Forward several shipments, one after the other (up to 20 per call); one row per shipment. */
  bulkForward(items: Array<{ shipmentId: string; providerCode: string; serviceCode: string }>) {
    return this.api.post<BulkForwardResultRow[]>('/forwarding/bulk', { items });
  }

  /** Is this destination pincode and area serviceable? An unserviceable answer is counted for the report. */
  checkServiceability(pincode: string, areaId: string, branchId?: string | null) {
    return this.api.get<ServiceabilityCheck>('/serviceability/check', { pincode, areaId, ...(branchId ? { branchId } : {}) });
  }

  /** Partner carriers for a PIN code we do not serve; the page shows the failure itself. */
  carrierQuotes(body: CarrierQuoteQuery) {
    return this.api.post<CarrierOptions>('/carrier-quotes', body, new HttpContext().set(SILENT_ERRORS, true));
  }

  forwardOptions(id: string) { return this.api.get<ForwardOptions>(`${API.shipments}/${id}/forwarding/options`); }
  /** Hands the shipment to the chosen courier service (priced afresh on the server). */
  forward(id: string, providerCode: string, serviceCode: string) {
    return this.api.post<ForwardResult>(`${API.shipments}/${id}/forwarding`, { providerCode, serviceCode });
  }
  cancel(id: string, remarks: string) {
    return this.api.post<ShipmentResponse>(
      `${API.shipments}/${id}/cancel?remarks=${encodeURIComponent(remarks)}`, {});
  }
  addDocument(id: string, body: AddShipmentDocumentRequest) {
    return this.api.post<ShipmentDocument>(`${API.shipments}/${id}/documents`, body);
  }

  /** Uploads a shipment photo (JPEG/PNG/WEBP/HEIC) and records it against the shipment
   *  immediately — unlike POD upload there is no separate confirm step, so the returned
   *  URL is only for showing a fresh preview, not for feeding into another call. */
  uploadImage(id: string, file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<{ url: string }>(`${API.shipments}/${id}/image-upload`, body);
  }

  // ---- pricing preview (Pricing Engine, not this module's own) -----------------
  preview(body: PricingRequest) {
    return this.api.post<PricingResponse>(`${API.pricing}/calculate`, body);
  }
}
