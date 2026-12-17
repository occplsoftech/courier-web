import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs/operators';
import { ApiService } from '@core/services/api.service';
import { API } from '@core/config/api-endpoints';
import { ReturnCase, UndeliveredCase,
  BulkMovementResult, DispatchManifestRequest, DispatchManifestResponse,
  InScanRequest, OutForDeliveryRequest, DeliverRequest, ShipmentResponse,
  DrsSummary, DrsDetail, DrsVerification, OverrideStatusRequest, OverrideStatusResponse, DeliveryUpdationRow
} from '@core/models/shipment.model';
import { UserService, Lookup } from '@features/users/user.service';

/** What the delivery user collects at the door (To-Pay / COD) and how far the Online (Razorpay UPI QR) option is. */
export interface DeliveryCollection {
  amount: number;
  kind: 'TO_PAY' | 'COD' | 'NONE';
  onlineAvailable: boolean;
  method: 'CASH' | 'ONLINE' | null;
  status: 'PENDING' | 'PAID' | null;
  qrImageUrl: string | null;
  qrCloseBy: string | null;
  paidAmount: number | null;
  paidAt: string | null;
  paymentId: string | null;
}

/**
 * Dispatch -> In Scan -> Out For Delivery -> Deliver — talks to
 * /api/v1/shipment-movement, mirroring ShipmentMovementController one-to-one. No mock data.
 * Loading Sheet is no longer a separate step (V20, on direct request) — adding a shipment to
 * a manifest already is "loading sheet created"; see ManifestService.create.
 */
@Injectable({ providedIn: 'root' })
export class ShipmentMovementService {
  private readonly api = inject(ApiService);
  private readonly users = inject(UserService);

  dispatch(body: DispatchManifestRequest) {
    return this.api.post<DispatchManifestResponse>(`${API.shipmentMovement}/dispatch`, body);
  }
  /** Sends a 6-digit OTP to the assigned driver's mobile — must be verified before
   *  `dispatch()` accepts that driver. */
  requestDispatchOtp(manifestId: string, driverUserId: string) {
    return this.api.post<{ maskedMobile: string; expiresInMinutes: number }>(
      `${API.shipmentMovement}/dispatch-otp/request`, { manifestId, driverUserId });
  }
  verifyDispatchOtp(manifestId: string, driverUserId: string, otp: string) {
    return this.api.post<void>(`${API.shipmentMovement}/dispatch-otp/verify`, { manifestId, driverUserId, otp });
  }
  inScan(body: InScanRequest) {
    return this.api.post<BulkMovementResult>(`${API.shipmentMovement}/in-scan`, body);
  }
  /** Uploads a photo taken while receiving shipments (not tied to any one shipment yet) —
   *  pass the returned URL into inScan()'s photoUrl. */
  uploadInScanPhoto(file: File) {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<{ url: string }>(`${API.shipmentMovement}/in-scan-upload`, body);
  }
  outForDelivery(body: OutForDeliveryRequest) {
    return this.api.post<BulkMovementResult>(`${API.shipmentMovement}/out-for-delivery`, body);
  }
  /** Sends a 4-digit OTP to the delivery user's mobile — same optional-verification
   *  pattern as the driver dispatch OTP; does not gate outForDelivery(). */
  requestDeliveryOtp(deliveryUserId: string) {
    return this.api.post<{ maskedMobile: string; expiresInMinutes: number }>(
      `${API.shipmentMovement}/delivery-otp/request`, { deliveryUserId });
  }
  verifyDeliveryOtp(deliveryUserId: string, otp: string) {
    return this.api.post<void>(`${API.shipmentMovement}/delivery-otp/verify`, { deliveryUserId, otp });
  }
  /** Open failed-delivery cases for the staff queue. */
  undelivered() {
    return this.api.get<UndeliveredCase[]>(`${API.shipmentMovement}/undelivered`);
  }

  /** Starts the return to the sender: it goes back to its booking branch on a Load Sheet (or waits there). */
  returnToSender(shipmentId: string, reason: string) {
    return this.api.post<ShipmentResponse>(`${API.shipmentMovement}/${shipmentId}/return`, { reason });
  }

  /** Open returns: on their way back, or back at the booking branch ready to hand back. */
  returns() {
    return this.api.get<ReturnCase[]>(`${API.shipmentMovement}/returns`);
  }

  /** The booking branch hands a returned parcel back to its sender: it ends as Returned. */
  handBack(shipmentId: string, receivedBy: string, remarks: string | null) {
    return this.api.post<ShipmentResponse>(`${API.shipmentMovement}/${shipmentId}/hand-back`, { receivedBy, remarks });
  }

  /** A delivery attempt failed: the shipment goes back to the branch with the reason. */
  markUndelivered(shipmentId: string, reason: string, note: string | null) {
    return this.api.post<ShipmentResponse>(`${API.shipmentMovement}/${shipmentId}/undelivered`, { reason, note });
  }

  deliver(body: DeliverRequest) {
    return this.api.post<ShipmentResponse>(`${API.shipmentMovement}/deliver`, body);
  }

  /** What is due on this shipment at delivery, and the state of any online payment. */
  collection(shipmentId: string) {
    return this.api.get<DeliveryCollection>(`${API.shipmentMovement}/${shipmentId}/collection`);
  }
  /** Opens (or returns the already open) Razorpay UPI QR for the amount due. */
  openQr(shipmentId: string) {
    return this.api.post<DeliveryCollection>(`${API.shipmentMovement}/${shipmentId}/collection/qr`, {});
  }
  /** Poll while the QR is on screen: settles to PAID once Razorpay confirms. */
  collectionStatus(shipmentId: string) {
    return this.api.get<DeliveryCollection>(`${API.shipmentMovement}/${shipmentId}/collection/status`);
  }

  /** Records whether the installation the customer asked for was done; installed adds the Installation Charges. Once only. */
  recordInstallation(shipmentId: string, installed: boolean) {
    return this.api.post<ShipmentResponse>(`${API.shipmentMovement}/${shipmentId}/installation`, { installed });
  }

  /** Opt-in per company (Company Settings > Shipment > Manual Status Override).
   *  COMPANY_ADMIN/BRANCH_MANAGER only — see backend `ShipmentService.overrideStatus`'s
   *  own doc for when a real side-effecting method runs vs. a raw status write. */
  overrideStatus(shipmentId: string, body: OverrideStatusRequest) {
    return this.api.post<OverrideStatusResponse>(
      `${API.shipmentMovement}/${shipmentId}/override-status`, body);
  }

  /** Delivery Updation lists: PENDING (out for delivery) or DELIVERED, paged and searchable. */
  deliveryUpdation(tab: 'PENDING' | 'DELIVERED', search: string, page: number, size = 20) {
    return this.api.page<DeliveryUpdationRow>(`${API.shipmentMovement}/delivery-updation`,
      { tab, search: search || undefined, page, size });
  }

  /** Uploads one POD file (photo or signature capture) to the configured object store and
   *  returns its URL — pass that straight into deliver()'s signatureUrl/photoUrl. */
  uploadPodFile(shipmentId: string, file: File, kind: 'PHOTO' | 'SIGNATURE') {
    const body = new FormData();
    body.append('file', file);
    body.append('kind', kind);
    return this.api.post<{ url: string }>(`${API.shipmentMovement}/${shipmentId}/pod-upload`, body);
  }

  /** DRS Report list — one row per delivery user + delivery branch + calendar day.
   *  from/to default to the trailing 30 days server-side when omitted. deliveryBranchId
   *  restricts server-side — pass the caller's own branch for a BRANCH_MANAGER so other
   *  branches' rows never leave the server. */
  listDrs(from?: string | null, to?: string | null, deliveryBranchId?: string | null) {
    return this.api.get<DrsSummary[]>(`${API.shipmentMovement}/drs`, { from, to, deliveryBranchId });
  }

  /** DRS Report detail — every shipment on one DRS run. */
  /** Edit DRS: Pending Delivery parcels join an existing DRS (same number, delivery boy, vehicle and day). */
  addToDrs(drsNumber: string, shipmentIds: string[]) {
    return this.api.post<BulkMovementResult>(`${API.shipmentMovement}/drs/${encodeURIComponent(drsNumber)}/shipments`, { shipmentIds });
  }
  /** Self DRS: Verify & Print records the caller as the one who checked and printed it (the first one stays). */
  verifyDrs(drsNumber: string) {
    return this.api.post<DrsVerification>(`${API.shipmentMovement}/drs/${encodeURIComponent(drsNumber)}/verify`, {});
  }
  /** Edit DRS: an undelivered parcel comes off the run, back to Pending Delivery. */
  removeFromDrs(drsNumber: string, shipmentId: string) {
    return this.api.delete<void>(`${API.shipmentMovement}/drs/${encodeURIComponent(drsNumber)}/shipments/${shipmentId}`);
  }
  drsDetail(deliveryUserId: string | null, deliveryBranchId: string, runDate: string, coLoaderId: string | null = null,
            drsNumber: string | null = null) {
    // drsNumber: just that DRS (two runs the same day with the same delivery boy stay apart); null = the whole day's run.
    return this.api.get<DrsDetail>(`${API.shipmentMovement}/drs/detail`,
      { deliveryUserId, coLoaderId, deliveryBranchId, runDate, drsNumber });
  }

  /** Active company users, for the driver/delivery-user pickers — same shape
   *  BranchService.managers() already uses for its own manager picker. */
  userOptions() {
    return this.users
      .listAll({ sort: 'firstName,asc', status: 'ACTIVE' })
      .pipe(map((p): Lookup[] => p.content.map((u) => ({
        id: u.id, label: u.displayName, hint: u.designation || u.email, branchId: u.branchId ?? null
      }))));
  }

  /** Delivery-user id -> {name, mobile}, for DRS Report/Detail's employee contact column —
   *  userOptions()'s Lookup has no mobile slot, and reusing `hint` there would break every
   *  other picker that already relies on it showing designation/email.
   *  `silent: true` for a page where the directory is only a nice-to-have and the caller may lack the user read:
   *  no "You do not have permission" toast, the caller's own catchError falls back. */
  userDirectory(opts?: { silent?: boolean }) {
    return this.users
      .listAll({ sort: 'firstName,asc', status: 'ACTIVE' }, opts)
      .pipe(map((p) => new Map(p.content.map((u) => [u.id, { name: u.displayName, mobile: u.mobile || '—' }]))));
  }
}
