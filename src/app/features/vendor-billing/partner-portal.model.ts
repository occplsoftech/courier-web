import { PartnerRole } from './vendor-billing.model';
import { CostLineView, StatusTotal } from './cost-line.model';
import { InvoiceCmd, StatementRow } from './statement.model';

/** The partner the signed-in partner branch manager bills as, and what waits for them (backend PartnerPortalService.Me). */
export interface PortalMe { partnerId: string; name: string; roles: PartnerRole[]; toReview: number; toInvoice: number; }

export interface PortalLinePage {
  page: { content: CostLineView[]; page: number; size: number; totalElements: number; totalPages: number; first: boolean; last: boolean; hasNext: boolean };
  totals: StatusTotal[];
}

/** Largest file the portal takes (the backend refuses anything bigger). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

/** Why a picked file cannot be sent, or null. The backend checks the bytes too; this saves a slow upload. */
export function fileProblem(f: File | null, required = false): string | null {
  if (!f) return required ? 'Attach the invoice (PDF or photo).' : null;
  if (f.size === 0) return 'The file is empty.';
  if (f.size > MAX_FILE_BYTES) return 'The file is larger than 5 MB.';
  const byName = /\.(pdf|jpe?g|png)$/i.test(f.name);
  if (!FILE_TYPES.includes(f.type) && !byName) return 'Only a PDF, JPEG or PNG file can be attached.';
  return null;
}

/** A dispute raised by the partner: the multipart body the portal API reads. */
export function disputeBody(reason: string, partnerAmount: number | null, file: File | null): FormData {
  const b = new FormData();
  b.append('reason', reason.trim());
  if (partnerAmount != null) b.append('partnerAmount', String(partnerAmount));
  if (file) b.append('file', file, file.name);
  return b;
}

/** The partner's GST invoice with its copy. */
export function invoiceBody(cmd: InvoiceCmd, file: File): FormData {
  const b = new FormData();
  b.append('invoiceNo', cmd.invoiceNo.trim());
  b.append('invoiceDate', cmd.invoiceDate);
  if (cmd.gstin?.trim()) b.append('gstin', cmd.gstin.trim());
  b.append('taxable', String(cmd.taxable ?? ''));
  if (cmd.gst != null) b.append('gst', String(cmd.gst));
  b.append('file', file, file.name);
  return b;
}

/** What the partner can do with a statement now (the backend enforces the same rules). */
export interface PortalActions { review: boolean; invoice: boolean; noInvoiceNeeded: boolean; }
export function portalActions(s: StatementRow): PortalActions {
  const afterAccept = s.status === 'ACCEPTED' || s.status === 'INVOICE_RECEIVED';
  return {
    review: s.status === 'SENT',
    invoice: afterAccept && s.forwardGst > 0,
    noInvoiceNeeded: afterAccept && !(s.forwardGst > 0)
  };
}

/** The partner's next step on a statement, in words. */
export function portalNextStep(s: StatementRow): string {
  switch (s.status) {
    case 'SENT': return 'Check the lines. Accept the statement, or dispute any line that is wrong first.';
    case 'ACCEPTED': return s.forwardGst > 0 ? 'Send your GST invoice for this statement.' : 'Accepted. No GST invoice is needed; it goes for approval next.';
    case 'INVOICE_RECEIVED': return 'Your invoice does not match the statement. Send a corrected invoice.';
    case 'MATCHED': return 'Your invoice matches. The statement goes for approval next.';
    case 'PENDING_APPROVAL': return 'Waiting for approval.';
    case 'APPROVED': return 'Approved; payment follows by the due date.';
    case 'PAID': return 'Paid.';
    case 'SETTLED': return 'Settled.';
    case 'CARRIED': return 'The balance was carried into a later statement.';
    default: return '';
  }
}

/**
 * Opens a stored file (a short-lived link from the API) in a new tab. The tab is opened at the click, before the link
 * arrives, so a popup blocker lets it through; it is closed again if the link cannot be had.
 */
export function openFile(link: import('rxjs').Observable<{ url: string }>, failed: (msg: string) => void): void {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  link.subscribe({
    next: ({ url }) => { if (tab) tab.location.href = url; else window.location.assign(url); },
    error: (e: { error?: { message?: string } }) => { tab?.close(); failed(e.error?.message ?? 'Could not open the file.'); }
  });
}
