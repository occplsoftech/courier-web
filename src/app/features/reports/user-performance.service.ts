import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';

export type Attribution = 'WORK' | 'ENTERED_BY';
export type PerformanceMetric = 'BOOKINGS' | 'COUNTER' | 'DELIVERIES' | 'WALLET' | 'HANDOVERS';
export type CashHandoverMode = 'CASH' | 'BANK_DEPOSIT' | 'UPI';
export type CashHandoverStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'VOIDED';

export type CashHandoverKind = 'HANDOVER' | 'EXPENSE' | 'UPI_BOOKING' | 'CASH_GIVEN' | 'CASH_TAKEN';
/** The app an admin sent money with (V247). */
export type UpiApp = 'GOOGLE_PAY' | 'PHONEPE' | 'PAYTM' | 'OTHER_UPI';
export type ExpenseCategory = 'PETROL' | 'REFRESHMENTS' | 'STATIONERY' | 'LOCAL_CONVEYANCE' | 'REPAIRS' | 'UTILITIES' | 'OTHER';

/** One user's figures — mirrors backend `UserPerformance.Row`. `userId` null: the branch total, or (system) the work
 *  done without a signed-in user (customer portal / API bookings). */
export interface UserPerformanceRow {
  userId: string | null;
  userName: string;
  system: boolean;
  booked: number; cancelled: number; bookingValue: number; bookedWeight: number;
  paidCount: number; toPayCount: number; codCount: number; creditCount: number;
  counterCash: number; counterOnline: number; counterPending: number;
  delivered: number; deliveryPending: number; failedAttempts: number; deliveryCash: number;
  successRate: number | null;
  walletDebit: number; walletRefund: number; walletNet: number; commission: number;
  cashCollected: number; openingOutstanding: number; handedOver: number; closingOutstanding: number;
  /** Submitted with proof, not yet approved or rejected — still part of the outstanding amount. */
  awaitingApproval: number;
  /** Approved expenses dated in the window: cash spent for the branch (V206). Part of what settles outstanding. */
  expenses?: number;
  /** Money a company admin sent the user by Google Pay / PhonePe / UPI in the window (V247); adds to outstanding. */
  cashGiven?: number;
  /** Debited from the user's petty cash by a company admin in the window (V279); comes off outstanding. */
  cashTaken?: number;
}

export interface UserPerformanceReconciliation {
  walletDebits: number; walletCredits: number; attributedDebits: number; unattributedDebits: number;
}

export interface UserPerformanceResult {
  branchId: string; from: string; to: string; attribution: Attribution;
  /** Outstanding cash counts from this day; null = never set. */
  trackingFrom: string | null;
  /** false: the caller sees only their own row ("My Performance"). */
  teamView: boolean;
  /** Approves / rejects other users' handovers (anyone hands over their own). */
  canApproveHandover: boolean;
  /** Approves / rejects expenses: company admin, finance or accounts (not a branch manager). */
  canApproveExpense?: boolean;
  rows: UserPerformanceRow[];
  total: UserPerformanceRow;
  reconciliation: UserPerformanceReconciliation | null;
}

export interface PerformanceDetailRow {
  day: string; at: string | null; reference: string; type: string; detail: string; status: string; amount: number;
}

export interface CashHandover {
  id: string; branchId: string; userId: string; userName: string | null;
  amount: number; mode: CashHandoverMode; reference: string | null; remarks: string | null; handoverDate: string;
  proofImageUrl: string | null; submittedAt: string; status: CashHandoverStatus;
  /** HANDOVER, or EXPENSE: cash spent for the branch (V206). Older servers omit it: a handover. */
  kind?: CashHandoverKind; category?: ExpenseCategory | null; categoryLabel?: string | null;
  decidedBy: string | null; decidedByName: string | null; decidedAt: string | null; decisionRemarks: string | null;
  voidedBy: string | null; voidedByName: string | null; voidedAt: string | null; voidReason: string | null;
  /** Handed to this colleague of the branch (V230), who approves or rejects it; null = the branch desk. */
  toUserId?: string | null; toUserName?: string | null;
  /** The shipment whose pending payment this cash settles (V232): approving it marks that payment Paid. */
  shipmentNumber?: string | null;
}

/** What is due on a shipment whose payment is pending (V232). */
export interface ShipmentDue { shipmentNumber: string; amount: number; }

/** Someone cash can be handed to. */
export interface HandoverRecipient { userId: string; name: string; }

export interface SubmitCashHandoverRequest {
  branchId?: string | null; amount: number; mode?: CashHandoverMode | null;
  reference?: string | null; remarks?: string | null; handoverDate?: string | null; proofImageUrl?: string | null;
  kind?: CashHandoverKind; category?: ExpenseCategory | null;
  /** Hand it to this user of the branch (they approve it); omit for the branch desk. */
  toUserId?: string | null;
  /** A shipment of the branch whose payment is pending; approving the handover marks it Paid (V232). */
  shipmentNumber?: string | null;
}

/** Money a company admin sent to a user (V247): approved at once, it adds to that user's outstanding cash. */
export interface GiveCashRequest {
  branchId?: string | null; userId: string; amount: number; app: UpiApp;
  reference?: string | null; remarks?: string | null; givenOn?: string | null; proofImageUrl?: string | null;
}

/** A debit from a user's petty cash (V279): approved at once, it comes off that user's outstanding cash. */
export interface TakeCashRequest {
  branchId?: string | null; userId: string; amount: number; reason: string; takenOn?: string | null;
}

export interface PerformanceQuery {
  branchId?: string | null; from?: string | null; to?: string | null; attribution?: Attribution;
}

/**
 * User Performance Report and cash handovers — `/api/v1/branch-wallet/user-performance` and
 * `/api/v1/branch-wallet/cash-handovers`. A user hands over their own cash with a proof image; a branch manager, the
 * accounts desk or a company admin views the proof and approves or rejects it. The backend decides scope: a company admin / finance user picks any branch,
 * a branch manager / accounts / hub manager / viewer sees every user of their own branch, anyone else only themselves.
 */
@Injectable({ providedIn: 'root' })
export class UserPerformanceService {
  private readonly api = inject(ApiService);
  private readonly base = `${API.branchWallet}/user-performance`;
  private readonly handovers = `${API.branchWallet}/cash-handovers`;

  report(q: PerformanceQuery) {
    return this.api.get<UserPerformanceResult>(this.base, clean(q));
  }

  details(q: PerformanceQuery, userId: string | null, metric: PerformanceMetric) {
    return this.api.get<PerformanceDetailRow[]>(`${this.base}/details`, clean({ ...q, userId, metric }));
  }

  listHandovers(q: PerformanceQuery, userId?: string | null) {
    return this.api.get<CashHandover[]>(this.handovers, clean({ branchId: q.branchId, from: q.from, to: q.to, userId }));
  }

  /** Handovers waiting for approval, whatever their date (only your own without team access). */
  pendingHandovers(branchId?: string | null) {
    return this.api.get<CashHandover[]>(`${this.handovers}/pending`, clean({ branchId }));
  }

  uploadHandoverProof(file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<{ url: string }>(`${this.handovers}/upload-proof`, body);
  }

  /** Who the signed-in user can hand cash to: the branch's active users, themselves left out. */
  /** The amount due on a shipment whose payment is pending; an error says why it cannot be named (V232). */
  shipmentDue(branchId: string | null, shipmentNumber: string) {
    return this.api.get<ShipmentDue>(`${this.handovers}/shipment-due`, clean({ branchId, shipmentNumber }));
  }

  handoverRecipients(branchId: string | null) {
    return this.api.get<HandoverRecipient[]>(`${this.handovers}/recipients`, clean({ branchId }));
  }

  /** Company admin: the branch's active users money can be recorded as sent to (V247). */
  giveTargets(branchId: string | null) {
    return this.api.get<HandoverRecipient[]>(`${this.handovers}/give-targets`, clean({ branchId }));
  }

  /** Company admin: records money sent to a user; it adds to their outstanding cash at once (V247). */
  giveCash(body: GiveCashRequest) {
    return this.api.post<CashHandover>(`${this.handovers}/give`, body);
  }

  /** Company admin: take an amount off a user's petty cash, with a reason (V279). */
  takeCash(body: TakeCashRequest) {
    return this.api.post<CashHandover>(`${this.handovers}/take`, body);
  }

  submitHandover(body: SubmitCashHandoverRequest) {
    return this.api.post<CashHandover>(this.handovers, body);
  }

  approveHandover(id: string, note?: string | null) {
    return this.api.post<CashHandover>(`${this.handovers}/${id}/approve`, { reason: note ?? null });
  }

  rejectHandover(id: string, reason: string) {
    return this.api.post<CashHandover>(`${this.handovers}/${id}/reject`, { reason });
  }

  voidHandover(id: string, reason: string) {
    return this.api.post<CashHandover>(`${this.handovers}/${id}/void`, { reason });
  }
}

function clean(q: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== null && v !== undefined && v !== ''));
}
