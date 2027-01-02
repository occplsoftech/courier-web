import { Injectable, inject } from '@angular/core';
import { switchMap, takeWhile, timer } from 'rxjs';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import {
  ApprovalStatus, Invoice, InvoiceLineBookingEdit, InvoiceMailDraft, InvoiceMailDrafts, InvoiceMailRequest, InvoiceMailState, InvoiceMailsRequest, InvoiceSettings, InvoiceStatus, ProformaEdit, InvoiceSummary, MarkPaidRequest, RecordPaymentRequest, UnbilledSummary, UploadedProof
} from '@core/models/customer-invoice.model';

/** Business customer invoices and receipts — mirrors the backend endpoints one-to-one. */
@Injectable({ providedIn: 'root' })
export class BusinessBillingService {
  private readonly api = inject(ApiService);

  invoices(filter: { customerId?: string; status?: InvoiceStatus; approval?: ApprovalStatus; from?: string; to?: string; search?: string } = {}) {
    return this.api.get<InvoiceSummary[]>(API.customerInvoices, filter);
  }
  invoice(id: string) { return this.api.get<Invoice>(`${API.customerInvoices}/${id}`); }
  /** The whole invoice as .xlsx: details and GST, a row per shipment with every charge, payments. */
  excel(id: string) { return this.api.getBlob(`${API.customerInvoices}/${id}/excel`); }
  /** `from` (optional) = first booking day; `asOf` = last booking day (default today). */
  unbilled(customerId: string, asOf?: string, from?: string) {
    return this.api.get<UnbilledSummary>(`${API.customerInvoices}/unbilled`, { customerId, asOf, from });
  }
  generate(customerId: string, asOf?: string | null, from?: string | null) {
    return this.api.post<Invoice>(`${API.customerInvoices}/generate`, { customerId, asOf: asOf || null, from: from || null });
  }
  /** One proforma for exactly these shipments of the customer. */
  generateFor(customerId: string, from: string, asOf: string, shipmentIds: string[]) {
    return this.api.post<Invoice>(`${API.customerInvoices}/generate`, { customerId, asOf, from, shipmentIds });
  }
  runCycle() { return this.api.post<{ invoicesIssued: number }>(`${API.customerInvoices}/run-cycle`, {}); }
  pay(id: string, body: RecordPaymentRequest) { return this.api.post<Invoice>(`${API.customerInvoices}/${id}/payments`, body); }
  markPaid(id: string, body: MarkPaidRequest) { return this.api.post<Invoice>(`${API.customerInvoices}/${id}/mark-paid`, body); }
  reversePayment(id: string, paymentId: string) { return this.api.delete<Invoice>(`${API.customerInvoices}/${id}/payments/${paymentId}`); }
  attachProof(id: string, paymentId: string, proofUrl: string, proofName: string) {
    return this.api.post<Invoice>(`${API.customerInvoices}/${id}/payments/${paymentId}/proof`, { proofUrl, proofName });
  }
  uploadProof(id: string, file: File) {
    const form = new FormData();
    form.append('file', file);
    return this.api.post<UploadedProof>(`${API.customerInvoices}/${id}/upload-proof`, form);
  }
  approve(id: string) { return this.api.post<Invoice>(`${API.customerInvoices}/${id}/approve`, {}); }
  /** The printed bill as a PDF, as attached to its e-mail. */
  pdf(id: string) { return this.api.getBlob(`${API.customerInvoices}/${id}/pdf`); }
  mailDraft(id: string) { return this.api.get<InvoiceMailDraft>(`${API.customerInvoices}/${id}/mail`); }
  sendMail(id: string, body: InvoiceMailRequest) { return this.api.post<Invoice>(`${API.customerInvoices}/${id}/mail`, body); }
  mailDrafts(ids: string[]) { return this.api.post<InvoiceMailDrafts>(`${API.customerInvoices}/mail-drafts`, { ids }); }
  sendMails(body: InvoiceMailsRequest) { return this.api.post<void>(`${API.customerInvoices}/mail`, body); }
  /** How these invoices' mails are doing, every 2 seconds until none is being sent any more. */
  watchMails(ids: string[]) {
    return timer(1500, 2000).pipe(
      switchMap(() => this.api.post<InvoiceMailState[]>(`${API.customerInvoices}/mail-status`, { ids })),
      takeWhile((list) => list.some((s) => s.emailStatus === 'SENDING'), true));
  }
  cancel(id: string) { return this.api.post<Invoice>(`${API.customerInvoices}/${id}/cancel`, {}); }
  /** Edit a proforma: final number and date it will take, PO details, credit period, remarks. */
  updateProforma(id: string, body: ProformaEdit) { return this.api.put<Invoice>(`${API.customerInvoices}/${id}`, body); }
  /** Re-reads a proforma's bookings (after one was edited) and works the totals out again. */
  refresh(id: string) { return this.api.post<Invoice>(`${API.customerInvoices}/${id}/refresh`, {}); }
  nextNumber(date?: string | null) {
    return this.api.get<{ invoiceNumber: string }>(`${API.customerInvoices}/next-number`, { date: date || undefined });
  }
  settings() { return this.api.get<InvoiceSettings>(`${API.customerInvoices}/settings`); }
  saveSettings(body: InvoiceSettings) { return this.api.put<InvoiceSettings>(`${API.customerInvoices}/settings`, body); }
  /** The company stamp printed above "Authorised Signature": PNG, JPEG or WebP, at most 150 KB. */
  uploadStamp(file: File) {
    const form = new FormData();
    form.append('file', file);
    return this.api.put<InvoiceSettings>(`${API.customerInvoices}/settings/stamp`, form);
  }
  removeStamp() { return this.api.delete<InvoiceSettings>(`${API.customerInvoices}/settings/stamp`); }
  /** Takes one shipment off a proforma; it becomes unbilled again for a later invoice. */
  removeLine(id: string, lineId: string) { return this.api.delete<Invoice>(`${API.customerInvoices}/${id}/lines/${lineId}`); }
  /** IS015: changes the line's booking itself; the proforma comes back brought up to date with it. */
  editLineBooking(id: string, lineId: string, body: InvoiceLineBookingEdit) {
    return this.api.patch<Invoice>(`${API.customerInvoices}/${id}/lines/${lineId}/booking`, body);
  }
}
