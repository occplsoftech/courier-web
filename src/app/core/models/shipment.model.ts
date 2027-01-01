/**
 * Shipment Booking models — mirror the backend `com.courier.modules.shipment` module
 * one-to-one (see MEMORY/modules/shipment-booking.md). A shipment is booked only after
 * Customer, Serviceability + Route + Pricing (all inside one Pricing Engine call) and,
 * for a PAID booking, the Branch Wallet have all agreed. No mock shapes: every field is
 * returned by, or accepted by, an endpoint.
 */

export type ShipmentType = 'DOCUMENT' | 'NON_DOCUMENT' | 'CARGO';
export const SHIPMENT_TYPES: ShipmentType[] = ['DOCUMENT', 'NON_DOCUMENT', 'CARGO'];

/** DOOR (default) may carry a manual, GST-taxed doorDeliveryCharge; OFFICE never charges
 *  extra, enforced server-side regardless of what was typed. */
export type DeliveryType = 'DOOR' | 'OFFICE';
export const DELIVERY_TYPES: DeliveryType[] = ['DOOR', 'OFFICE'];

/**
 * Renamed in V19 (Shipment Movement) to match that module's own vocabulary exactly:
 * `MANIFESTED` -> `MANIFEST_CREATED`, `RECEIVED` -> `IN_SCAN`, `RETURN_INITIATED` folded
 * into a direct edge to `RETURNED`. V20, on direct request, folded the separate
 * `OUT_SCAN` state back into `MANIFEST_CREATED` — one milestone ("loading sheet created"),
 * not two; adding a shipment to a manifest already is the loading sheet action. See backend
 * `ShipmentStatus.java`.
 */
export type ShipmentStatus =
  | 'BOOKED' | 'READY_FOR_MANIFEST' | 'MANIFEST_CREATED' | 'DISPATCHED' | 'IN_SCAN'
  | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'RETURNED' | 'CANCELLED' | 'FORWARDED';

/** The states a booking may still be cancelled from — mirrors `ShipmentStatus.isCancellable()`. */
export const CANCELLABLE_STATUSES: ShipmentStatus[] =
  ['BOOKED', 'READY_FOR_MANIFEST', 'MANIFEST_CREATED'];

export type ShipmentDocumentType = 'INVOICE' | 'EWAY_BILL' | 'PACKING_LIST' | 'LR_COPY' | 'POD';
export const SHIPMENT_DOCUMENT_TYPES: ShipmentDocumentType[] =
  ['INVOICE', 'EWAY_BILL', 'PACKING_LIST', 'LR_COPY', 'POD'];

/** One packed item — mirrors backend `ShipmentItemResponse`/`ShipmentItemRequest`. */
export interface ShipmentItem {
  id?: string;
  itemName: string;
  quantity: number;
  weight: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  declaredValue?: number | null;
  fragile: boolean;
  dangerousGoods: boolean;
}

/** List-row projection — mirrors backend `ShipmentSummaryResponse` (GET /shipments). */
/** The co-loader's courier's latest status from Shipway (null when not tracked). outcome: FLAGGED = Cancelled / Lost at the courier. */
export interface PartnerStatus {
  courier?: string | null;
  code?: string | null;
  text?: string | null;
  at?: string | null;
  checkedAt?: string | null;
  outcome?: 'NONE' | 'DELIVERED' | 'RTO' | 'FLAGGED' | null;
  error?: string | null;
}

export interface Shipment {
  id: string;
  shipmentNumber: string;
  trackingNumber: string;
  bookingDate: string;
  bookingBranchId: string;
  /** No longer picked at booking — resolved server-side off the destination pincode's own
   *  branch mapping (null when that pincode isn't mapped yet). See `fromCity`/`toCity`. */
  deliveryBranchId?: string | null;
  /** The booking branch's own city. */
  fromCity?: string | null;
  /** The destination pincode/area's resolved city. */
  toCity?: string | null;
  /** Where the shipment physically is right now — same as `bookingBranchId` unless it has
   *  moved past a crossing hop. */
  currentLocationId?: string | null;
  /** The shipment's next stop — a crossing hub, or `deliveryBranchId` once every hop is
   *  done. */
  nextLocationId?: string | null;
  manifestId?: string | null;
  paymentModeId: string;
  deliveryType: DeliveryType;
  senderName: string;
  senderContact: string;
  receiverName: string;
  receiverContact: string;
  chargeableWeight: number;
  /** Null only for a row with no charge record — see backend `ShipmentSummaryResponse`. */
  netAmount: number | null;
  /** Commission breakdown (V28), null only for a row with no charge record. */
  totalCommission: number | null;
  commissionOnBasicFreight: number | null;
  branchCommissionOnOtherAmount: number | null;
  companyCommissionOnBasicFreight: number | null;
  status: ShipmentStatus;
  /** Null until `DeliveryAssignment.markDelivered` has run — the Delivery Report's own column. */
  deliveredAt?: string | null;
  createdDate?: string | null;
  version: number;
  /** Current E-Way Bill's invoice number, null where the shipment has none — the THC's
   *  own INVOICE NO column. */
  invoiceNumber?: string | null;
  /** Last IN_SCAN ("received") timestamp — populated on the Bulk Shipment Tracking report
   *  only; null elsewhere (other list screens don't ask for it). */
  receivedAt?: string | null;
  /** The government-issued E-Way Bill number itself (distinct from `invoiceNumber`) —
   *  null until Part-A has actually succeeded. The THC's own E-WAY BILL NO column. */
  ewayBillNumber?: string | null;
  /** Package count — the THC's own QTY column. */
  numberOfPackages?: number | null;
  /** Set once a delivery attempt failed (list rows carry it too). */
  undelivered?: ShipmentUndeliveredInfo | null;
  /** Portal COD: the amount to collect from the receiver for the customer (goes into their wallet). */
  codAmount?: number | null;
  codCollectedAt?: string | null;
  /** Being (or was) returned to the sender. On a list row a boolean; on the full shipment the return's details. */
  rto?: boolean | ShipmentRtoInfo | null;
  /** A return pickup booked by a portal customer: collected from their buyer, delivered to them. */
  returnPickup?: boolean;
  /** Actual weight (kg) and receiver address: the outscan table and DRS. */
  actualWeight?: number | null;
  receiverAddress?: string | null;
  /** Delivery district and state: only on the shipment list (Shipment Booking report's Full Address / District). */
  deliveryDistrict?: string | null;
  deliveryState?: string | null;
  /** The co-loader's own number for this AWB, given at outscan. */
  forwarderNumber?: string | null;
  /** Origin pincode (Shipment Booking report). */
  pickupPincode?: string | null;
  /** Courier partner the hub forwarded it to, and that partner's AWB; null when not forwarded. */
  forwardProvider?: string | null;
  forwardAwb?: string | null;
  /** The partner carrier's service it was booked for (we do not serve its PIN code); null for our own network. */
  partnerCarrier?: string | null;
  /** Who delivered it: delivery boy, co-loader, vendor or courier partner (GET /shipments only); null until delivered. */
  deliveredBy?: string | null;
  /** Box sizes (GET /shipments only); absent when no size was entered. */
  boxes?: { quantity: number; lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null }[] | null;
  /** Service (Surface, Premium…): the manifest print's Mode column. */
  serviceTypeId?: string | null;
  deliveryPincode?: string | null;
  /** The Area picked at booking. */
  destinationAreaId?: string | null;
}

/** One row of a bulk-track result — mirrors backend `BulkTrackRowResponse`. `shipment` is
 *  null when `found` is false. */
export interface BulkTrackRow {
  number: string;
  found: boolean;
  shipment: Shipment | null;
  /** Name of the user who booked it. */
  bookedBy?: string | null;
  /** Delivery boy, co-loader, vendor or courier partner; null until delivered. */
  deliveredBy?: string | null;
}

/** Bulk Shipment Tracking report result — mirrors backend `BulkTrackResponse`. */
export interface BulkTrackResponse {
  results: BulkTrackRow[];
  foundCount: number;
  notFoundCount: number;
}

/** Full representation, with its item grid — mirrors backend `ShipmentResponse`. */
export interface ShipmentResponse {
  /** Priced at the company's default rates at booking (the credit customer had no rate of their own for the service). Optional: older servers omit it. */
  defaultRate?: boolean;
  /** Booked for this partner carrier because we do not serve its PIN code; it is with them once `forward` says so. */
  partnerCarrier?: { provider: string; service: string } | null;
  /** A credit booking saved without a rate: no freight yet, and not invoiced until it is priced. Optional: older servers omit it. */
  ratePending?: boolean;
  flowType?: FlowType;
  id: string;
  companyId: string;
  shipmentNumber: string;
  trackingNumber: string;
  bookingDate: string;
  bookingBranchId: string;
  /** No longer picked at booking — resolved server-side off the destination pincode's own
   *  branch mapping (null when that pincode isn't mapped yet). See `fromCity`/`toCity`. */
  deliveryBranchId?: string | null;
  /** The booking branch's own city, shown at booking instead of a branch picker. */
  fromCity?: string | null;
  /** The destination pincode/area's resolved city, shown at booking instead of a Delivery
   *  Branch picker. */
  toCity?: string | null;
  manifestId?: string | null;
  currentLocationId?: string | null;
  nextLocationId?: string | null;
  pickupPincode: string;
  deliveryPincode: string;
  /** The specific Area of deliveryPincode the operator picked at booking, when that
   *  pincode has more than one; null for shipments booked before this field existed. */
  destinationAreaId?: string | null;
  senderName: string;
  senderAddress: string;
  senderContact: string;
  receiverName: string;
  receiverAddress: string;
  receiverContact: string;
  serviceTypeId: string;
  /** No longer picked at booking — null on any shipment booked after that change. Still
   *  populated on older bookings. */
  packageTypeId?: string | null;
  paymentModeId: string;
  shipmentType: ShipmentType;
  expectedDeliveryDate?: string | null;
  actualWeight: number;
  volumetricWeight: number;
  chargeableWeight: number;
  /** The customer's minimum weight that raised `chargeableWeight`; missing or null when none did. */
  minWeightApplied?: number | null;
  declaredValue?: number | null;
  numberOfPackages: number;
  status: ShipmentStatus;
  remarks?: string | null;
  appointmentDelivery: boolean;
  appointmentDate?: string | null;
  appointmentTimeSlot?: string | null;
  insuranceApplicable: boolean;
  deliveryType: DeliveryType;
  deliveredAt?: string | null;
  podPhotoUrl?: string | null;
  podOverride?: PodOverride | null;
  /** The customer asked for installation at delivery (portal booking); null when not. */
  installation?: ShipmentInstallation | null;
  /** Set only on an international booking (International Booking screen); it cannot be edited on a domestic booking screen. */
  international?: ShipmentInternational | null;
  /** Shipway partner status, only on a shipment handed to a co-loader that is tracked. */
  partnerStatus?: PartnerStatus | null;
  podSignatureUrl?: string | null;
  shipmentImageUrl?: string | null;
  /** Drives whether an E-Way Bill is mandatory — see `ShipmentEwayBillInfo`/`ewayBillRequired`. */
  invoiceValue?: number | null;
  /** Frozen at booking time from `invoiceValue` vs. the threshold in effect then — never
   *  recomputed against a later threshold change. */
  ewayBillRequired: boolean;
  /** The shipment's current E-Way Bill, if it has ever had one. */
  ewayBill?: ShipmentEwayBillInfo | null;
  createdBy?: string | null;
  createdByName?: string | null;
  createdDate?: string | null;
  updatedBy?: string | null;
  updatedDate?: string | null;
  version: number;
  items: ShipmentItem[];
  /** Set when a hub handed the shipment to a courier partner. */
  /** The co-loader's own number for this AWB (Forwarding No.), given at outscan; null when none. */
  forwarderNumber?: string | null;
  forward?: ShipmentForwardInfo | null;
  /** Set once a delivery attempt failed. */
  undelivered?: ShipmentUndeliveredInfo | null;
  /** Portal COD: the amount to collect from the receiver for the customer (goes into their wallet). */
  codAmount?: number | null;
  codCollectedAt?: string | null;
  /** Set once a return to the sender started. */
  rto?: ShipmentRtoInfo | null;
  /** A return pickup booked by a portal customer: collected from their buyer, delivered to them. */
  returnPickup?: boolean;
  /** U Code typed at booking (Delivery Challan DLC 2). */
  ucode?: string | null;
}

/**
 * E-Way Bill Management (`com.courier.modules.ewaybill`) — integrated into Shipment
 * Booking: an invoice value over the company's own configurable threshold
 * (`CompanySettings.ewayBillMandatoryValue`, default 50000.00, see
 * `GET /company-settings`'s `ewayBill` section) makes an E-Way Bill mandatory. Once
 * mandatory, Part-A (invoice/consignor/consignee) is generated automatically through
 * `EwayBillProvider` right after booking, and Part-B (vehicle/transport) automatically
 * once the shipment is dispatched on a Manifest — nothing here is manually typed except
 * the invoice details. The backend enforces all of this inside `POST`/`PUT /shipments`
 * and `ManifestServiceImpl.dispatch` — the frontend's own checks below are UX only,
 * never the real gate. See MEMORY/modules/eway-bill.md.
 */
export type EwayBillStatus =
  | 'NOT_REQUIRED' | 'REQUIRED' | 'PART_A_PENDING' | 'PART_A_GENERATED' | 'PART_B_PENDING'
  | 'GENERATED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';

/** The E-Way Bill data a booking screen supplies inline, in the same call that books or
 *  edits a shipment — mirrors backend `EwayBillBookingRequest`. Its own `invoiceValue`
 *  is not repeated here; the shipment's own `invoiceValue` carries it.
 *
 *  `ewayBillNumber`/`transporterId`/`vehicleNumber`/`distance`/`validFrom`/`validUntil`
 *  are ignored on the mandatory auto-generation path — the number is provider-issued,
 *  and transport details are filled in at Manifest dispatch. They stay on the wire only
 *  for a non-mandatory manual attach (an operator already holding a number obtained
 *  outside this application). */
export interface EwayBillBookingRequest {
  ewayBillNumber?: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  documentType?: string | null;
  documentNumber?: string | null;
  documentDate?: string | null;
  transporterId?: string | null;
  vehicleNumber?: string | null;
  distance?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
  documentUrl?: string | null;
  remarks?: string | null;
  /** Sender's GSTIN, optional — Shipment itself carries no GST fields. */
  consignorGstin?: string | null;
  /** Receiver's GSTIN, optional. */
  consigneeGstin?: string | null;
}

/** The shipment's current E-Way Bill, read-only — mirrors backend
 *  `ShipmentResponse.EwayBillInfo`, nested on `ShipmentResponse.ewayBill`. */
export interface ShipmentEwayBillInfo {
  id: string;
  ewayBillNumber?: string | null;
  status: EwayBillStatus;
  invoiceValue: number;
  validFrom?: string | null;
  validUntil?: string | null;
  documentUrl?: string | null;
  /** The provider's own sanitized failure reason — set only when `status` is `FAILED`. */
  lastError?: string | null;
}

/** Full standalone E-Way Bill record — mirrors backend `EwayBillResponse`, the
 *  `/eway-bills` CRUD/lifecycle endpoints used from Shipment Details post-booking. */
export interface EwayBill {
  id: string;
  shipmentId: string;
  ewayBillNumber?: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  documentType: string;
  documentNumber?: string | null;
  documentDate?: string | null;
  consignorGstin?: string | null;
  consigneeGstin?: string | null;
  transporterId?: string | null;
  vehicleNumber?: string | null;
  transportMode?: string | null;
  distance?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
  status: EwayBillStatus;
  providerName?: string | null;
  providerReference?: string | null;
  partAGeneratedAt?: string | null;
  partBGeneratedAt?: string | null;
  lastError?: string | null;
  retryCount: number;
  documentUrl?: string | null;
  remarks?: string | null;
  createdBy?: string | null;
  createdDate?: string | null;
  updatedBy?: string | null;
  updatedDate?: string | null;
  version: number;
}

/** Body of POST /eway-bills — attaches an E-Way Bill to an already-booked shipment. */
export interface CreateEwayBillRequest extends EwayBillBookingRequest {
  shipmentId: string;
  invoiceValue: number;
}

/** Body of PUT /eway-bills/{id}. */
export interface UpdateEwayBillRequest extends EwayBillBookingRequest {
  invoiceValue: number;
  version: number;
}

/** One named applicable-charge line — e.g. `{ chargeName: "Hamali", amount: 10.00 }`. */
export interface ApplicableChargeLine {
  chargeName: string;
  amount: number;
}

/** The Pricing Engine's own charge breakup, persisted at booking time — GET /shipments/{id}/charges. */
export interface ShipmentCharge {
  shipmentId: string;
  freight: number;
  fuelCharge: number;
  handlingCharge: number;
  odaCharge: number;
  insuranceCharge: number;
  /** Sum of ACTIVE charge-module rows (e.g. "Hamali") matched to this shipment's service
   *  type and weight/distance — GST-inclusive, unlike `appointmentDeliveryCharge`. */
  applicableCharges: number;
  /** `applicableCharges` broken out by the charge module's own name (e.g. "Hamali",
   *  "Fuel Surcharge") — resolved live off this shipment's own booking/delivery branch,
   *  chargeable weight and freight, not persisted. Empty when no charge is configured for
   *  this shipment's service type. */
  applicableChargeLines: ApplicableChargeLine[];
  gstAmount: number;
  discountAmount: number;
  roundOff: number;
  otherCharges: number;
  /** Manual, typed at booking time when `appointmentDelivery` is checked — deliberately
   *  GST-free, unlike `otherCharges`. */
  appointmentDeliveryCharge: number;
  /** Manual, typed at booking time when `deliveryType` is DOOR — taxed with GST (folded
   *  into `gstAmount`), unlike `appointmentDeliveryCharge`. Zero when `deliveryType` is
   *  OFFICE. */
  doorDeliveryCharge: number;
  /** Company-configured flat To-Pay charge, added by the backend on To-Pay bookings — taxed
   *  with GST (folded into `gstAmount`). Zero on any other payment mode. */
  toPayCharge: number;
  /** Cash on Delivery: 2% of the COD collection amount, at least ₹100 — taxed with GST. Zero otherwise. */
  codCharge?: number;
  /** Commission breakdown (V28), computed from the booking branch's own charge percentages. */
  commissionOnBasicFreight: number;
  branchCommissionOnOtherAmount: number;
  companyCommissionOnBasicFreight: number;
  /** {@code commissionOnBasicFreight + branchCommissionOnOtherAmount} — the branch's total earning. */
  totalCommission: number;
  netAmount: number;
  matchedRouteId?: string | null;
  matchedRouteCode?: string | null;
  matchedRateId?: string | null;
  matchedRateCode?: string | null;
  /** The Freight Factor grid cell's own factor, or an accepted override of it — null unless
   *  this shipment priced through the Freight Factor fallback. */
  appliedFreightFactor?: number | null;
  /** A credit (To Be Billed) shipment seen below company admin: its amounts are withheld (null) and not shown. */
  amountsHidden?: boolean;
}

/** One entry of a shipment's status timeline — GET /shipments/{id}/history. */
export interface ShipmentStatusHistoryEntry {
  id: string;
  status: ShipmentStatus;
  previousStatus?: ShipmentStatus | null;
  remarks?: string | null;
  branchId?: string | null;
  manifestId?: string | null;
  vehicleId?: string | null;
  changedBy?: string | null;
  changedAt: string;
  /** A failed attempt, a new try or part of a return; null for an ordinary step (or an older server). */
  step?: JourneyStep | null;
  /** The step in words, e.g. "Undelivered (attempt 1)". */
  title?: string | null;
  /** Where the step's manifest goes (branch, vendor or city); null without a manifest (or an older server). */
  manifestTo?: string | null;
}

export type JourneyStep = 'UNDELIVERED' | 'REATTEMPT' | 'RTO_STARTED' | 'RTO_MOVING' | 'RTO_RECEIVED' | 'RETURNED';

/** GET /shipments/{id}/delivery-run — mirrors `ShipmentDrsResponse`. */
export interface ShipmentDrs {
  drsNumber?: string | null;
  deliveryBranchId?: string | null;
  deliveryUserId: string;
  vehicleId?: string | null;
  fuelCost?: number | null;
  deliveryCharge?: number | null;
  status: string;
  assignedAt: string;
  deliveredAt?: string | null;
  receiverName?: string | null;
  deliveryRemarks?: string | null;
  /** Name of the delivery user, co-loader or vendor on the run; missing on an older server. */
  deliveryPerson?: string | null;
  /** The same names apart, each only when the run has one. */
  deliveryUserName?: string | null;
  coLoaderName?: string | null;
  vendorName?: string | null;
  /** The outside courier's journey from Shipway; null when it is not tracked there. */
  courierTracking?: CourierTracking | null;
}

/** Mirrors `PartnerTracking`: times are ISO, or as the courier wrote them when they could not be read. Scans newest first. */
export interface CourierTracking {
  status?: string | null;
  statusAt?: string | null;
  location?: string | null;
  expectedOn?: string | null;
  /** The courier still has the parcel, so `location` is where it is now. */
  withCourier: boolean;
  scans: { at?: string | null; location?: string | null; status?: string | null }[];
}

/** One uploaded document reference — GET/POST /shipments/{id}/documents. */
export interface ShipmentDocument {
  id: string;
  documentType: ShipmentDocumentType;
  documentName: string;
  documentUrl: string;
  remarks?: string | null;
  createdBy?: string | null;
  createdDate?: string | null;
}

/** One packed item on a booking/update request — mirrors backend `ShipmentItemRequest`. */
export interface ShipmentItemRequest {
  itemName: string;
  quantity?: number | null;
  weight: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  declaredValue?: number | null;
  fragile?: boolean;
  dangerousGoods?: boolean;
}

/** Fields shared by create and update — mirrors the overlap of Create/UpdateShipmentRequest. */
export interface ShipmentFields {
  pickupPincode: string;
  deliveryPincode: string;
  senderName: string;
  senderAddress: string;
  senderContact: string;
  receiverName: string;
  receiverAddress: string;
  receiverContact: string;
  serviceTypeId: string;
  /** Optional at Shipment Booking (required on Update — see `shipment-edit.ts`). The zone
   *  tariff prices by it, so booking offers it again. */
  packageTypeId?: string | null;
  paymentModeId: string;
  shipmentType?: ShipmentType | null;
  bookingDate?: string | null;
  declaredValue?: number | null;
  numberOfPackages?: number | null;
  remarks?: string | null;
  /** Manual, typed at booking time — not computed by the Pricing Engine — added on top of
   *  its net amount server-side. See `ShipmentCharge.otherCharges`. */
  otherCharges?: number | null;
  /** Optional override of the Pricing Engine's own `ShipmentCharge.odaCharge` — typed at
   *  booking time when the operator needs to adjust it. Null uses the engine's own computed
   *  value unchanged; GST is recomputed server-side on the difference. */
  odaCharge?: number | null;
  /** The FOV amount typed in place of the system's (Cash / Credit Booking); above zero turns FOV on. Null: the system's. */
  fovCharge?: number | null;
  /** The fuel surcharge typed in place of the client's fuel %. Null: the system's. */
  fuelCharge?: number | null;
  /** Books for a partner carrier to a PIN code we do not serve: a `CarrierOption.quoteId`, for the same parcels. */
  carrierQuoteId?: string | null;
  /** Only meaningful when this lane falls back to the Freight Factor grid (no route/rate
   *  available) — raises the matched cell's own factor. Must be >= the matched factor;
   *  the server refuses a smaller value. See `PricingResponse.appliedFreightFactor`. */
  freightFactorOverride?: number | null;
  items?: ShipmentItemRequest[];
  actualWeight?: number | null;
  length?: number | null;
  width?: number | null;
  height?: number | null;
  /** Drives whether an E-Way Bill is mandatory — see `EwayBillBookingRequest`. Null is
   *  never mandatory. */
  invoiceValue?: number | null;
  /** Required when `invoiceValue` exceeds the company's own mandatory threshold — booking
   *  is refused with a 422 otherwise (backend-enforced; the frontend's own checks in
   *  shipment-create.ts are UX only). Optional and simply attached when supplied below it. */
  ewayBill?: EwayBillBookingRequest | null;
  /** The specific Area of `deliveryPincode` picked from its Area dropdown, if any —
   *  resolves District Level Freight's District/ODA off that exact pincode-area link. */
  destinationAreaId?: string | null;
  /** Optional override of District Level Freight's own matched-slab rate/KG. Must not be
   *  lower than that rate — the server refuses a smaller value with a 422. A higher figure
   *  raises freight (and its GST, on the difference only) above the system-calculated
   *  figure. */
  ratePerKgOverride?: number | null;
  /** When true, `appointmentDate`/`appointmentTimeSlot` are required — the server refuses
   *  otherwise. */
  appointmentDelivery?: boolean | null;
  /** Required only when `appointmentDelivery` is true. */
  appointmentDate?: string | null;
  /** Free text, e.g. "1:00-2:00" — required only when `appointmentDelivery` is true. */
  appointmentTimeSlot?: string | null;
  /** Optional, defaults to zero. Deliberately never taxed with GST, unlike `otherCharges`. */
  appointmentDeliveryCharge?: number | null;
  /** When true, insurance is charged at 2% of freight instead of the Pricing Engine's own
   *  rate-driven insurance figure. GST is recomputed server-side on the difference, same as
   *  `odaCharge`. */
  insuranceApplicable?: boolean | null;
  /** Defaults to DOOR server-side when omitted. OFFICE never charges extra —
   *  `doorDeliveryCharge` is ignored server-side when this is OFFICE. */
  deliveryType?: DeliveryType | null;
  /** Optional, defaults to zero, meaningful only when `deliveryType` is DOOR. Deliberately
   *  never taxed with GST, unlike `otherCharges`. */
  doorDeliveryCharge?: number | null;
  /** Cash on Delivery: the amount the rider collects from the consignee for the shipper. Required on COD. */
  codAmount?: number | null;
}

/** Body of POST /shipments — mirrors backend `CreateShipmentRequest`. */
/** STANDARD is the original booking / Load Sheet / THC flow; MSRTC books straight to a
 *  delivery branch and moves branch to branch only. */
export type FlowType = 'STANDARD' | 'MSRTC';

/** How the customer pays a Paid booking at the counter. RAZORPAY books with the payment pending
 *  (a Razorpay QR is shown next) and does not debit the branch wallet. */
export type CounterPaymentMethod = 'RAZORPAY' | 'CASH' | 'UPI_QR';

/** GET /shipments/{id}/payment — mirrors backend `ShipmentPaymentResponse`. */
export interface ShipmentPayment {
  id: string;
  shipmentId: string;
  shipmentNumber: string;
  bookingBranchId: string;
  method: CounterPaymentMethod;
  status: 'PENDING' | 'PAID';
  amount: number;
  reference?: string | null;
  /** Razorpay's QR image while it can still be paid. */
  qrImageUrl?: string | null;
  qrCloseBy?: string | null;
  qrOpen: boolean;
  paidAmount?: number | null;
  paidAt?: string | null;
  createdAt?: string | null;
}

/** A Razorpay order to pay a Paid booking through Razorpay Checkout. Null orderId: already paid. */
export interface ShipmentCheckout {
  orderId: string | null;
  amountMinor: number;
  currency: string;
  publicKey: string | null;
  shipmentNumber: string;
  payment: ShipmentPayment;
}

/** An international export / import booking's own details. */
export interface ShipmentInternational {
  direction: 'EXPORT' | 'IMPORT';
  courierName: string | null;
  forwarder: string | null;
  countryCode: string | null;
  countryName: string | null;
  consigneeCompany: string | null;
  consigneeEmail: string | null;
  consigneeZipcode: string | null;
  billType: 'CASH' | 'CREDIT' | null;
  payBy: string | null;
}

/** How a shipment was booked: one of the booking screens, or something the system booked itself. */
export type BookingScreen = 'SHIPMENT_BOOKING' | 'BUSINESS_BOOKING' | 'MSRTC' | 'QUICK' | 'CASH' | 'CREDIT';
export type BookedVia = BookingScreen | 'BULK' | 'PORTAL' | 'PARTNER_API' | 'OLD_SOFTWARE' | 'INTERNATIONAL';

export interface CreateShipmentRequest extends ShipmentFields {
  bookingBranchId: string;
  /** The booking screen it is booked on, so Edit opens the same one. */
  bookedVia?: BookingScreen | null;
  /** Reverse shipment (return pickup): the business customer is the receiver and is billed. */
  returnPickup?: boolean | null;
  /** Paid bookings only: how the customer pays (default CASH). */
  paymentMethod?: CounterPaymentMethod | null;
  /** UPI_QR: the UPI reference (UTR) from the customer's app, optional. */
  paymentReference?: string | null;
  /** UPI_QR on a cash booking (V231): the company admin whose QR/UPI the customer paid into. The wallet is then not
   *  debited; the booking user owes it until that admin approves. */
  paymentReceivedBy?: string | null;
  /** Domestic (CASH): the final amount (GST included) typed instead of the system's, and why (V192). */
  finalAmount?: number | null;
  finalAmountReason?: string | null;
  /** An edit only: the freight typed instead of the calculated one (then no `finalAmount`); GST and the total follow it. */
  freightAmount?: number | null;
  /** Omit for the normal flow. MSRTC requires `deliveryBranchId`. */
  flowType?: FlowType;
  deliveryBranchId?: string | null;
  /** The Business Customer this booking is for — prices freight from their zone rate card
   *  when one covers the destination. Omit for an ordinary booking. */
  businessCustomerId?: string | null;
  /** Optional — enter a specific shipment number instead of the auto-generated
   *  "<BRANCH_CODE>-<serial>" one. Must be unique within the company; booking is
   *  refused with a 422 if it's already in use. */
  manualShipmentNumber?: string | null;
  /** Route this shipment through one or more intermediate branches/hubs, in order,
   *  instead of straight to the delivery branch. When true, crossingBranchIds must carry
   *  at least one branch. */
  crossing?: boolean | null;
  /** The intermediate branches/hubs, in the order the shipment passes through them. */
  crossingBranchIds?: string[] | null;
  /** The whole route's crossing charge — not per hop. */
  crossingCharge?: number | null;
  /** Charges Master charges the clerk ticked (COD amount calculated by the server). Omit on screens without them. */
  additionalCharges?: { code: string; amount: number | null }[];
  /** U Code: optional, printed on the Delivery Challan DLC 2. */
  ucode?: string | null;
}

/** Body of PUT /shipments/{id} — mirrors backend `UpdateShipmentRequest`. Carries `version`. */
export interface UpdateShipmentRequest extends ShipmentFields {
  version: number;
  /** Sent by a booking screen opened for editing; `otherCharges` is then the typed amount only. */
  form?: ShipmentEditFormRequest | null;
}

/** The fields only a booking screen edits — mirrors backend `UpdateShipmentRequest.Form`. */
export interface ShipmentEditFormRequest {
  /** Blank keeps the number; null keeps the branch. */
  shipmentNumber?: string | null;
  bookingBranchId?: string | null;
  /** null: no credit client. */
  businessCustomerId: string | null;
  codAmount: number | null;
  ucode: string | null;
  returnPickup: boolean;
  /** null keeps the Charges Master lines already on the shipment. */
  additionalCharges: { code: string; amount: number | null }[] | null;
  /** null charges the calculated amount. */
  finalAmount: number | null;
  /** The typed freight: GST and the total follow it, and `finalAmount` is not read. Left out: the calculated freight. */
  freightAmount?: number | null;
  finalAmountReason: string | null;
  paymentMethod: CounterPaymentMethod | null;
  paymentReference: string | null;
  /** null keeps the crossing route, false removes it, true sets it. */
  crossing: boolean | null;
  crossingBranchIds: string[] | null;
  crossingCharge: number | null;
  /** MSRTC only; null keeps it. */
  deliveryBranchId: string | null;
  /** Old-software imports only: the charged weight (kg). Left out, the saved one is kept while the parcels are unchanged. */
  chargeableWeight?: number;
}

/** Fields of a booking that an edit may have to leave alone. */
export type EditLock = 'shipmentNumber' | 'bookingBranchId' | 'businessCustomerId' | 'paymentModeId' | 'paymentMethod' | 'codAmount'
  | 'charges' | 'finalAmount' | 'amount' | 'crossing' | 'deliveryBranchId' | 'ewayBill';

/** GET /shipments/{id}/edit-form — what a booking screen needs, beyond the shipment, to show it for editing. */
export interface ShipmentEditForm {
  screen: BookingScreen;
  bookedVia?: BookedVia | null;
  /** Its price was agreed outside the rate card (portal, old software), so an edit does not re-price it. */
  priceKept: boolean;
  /** Field -> why it cannot be changed. */
  locks: Partial<Record<EditLock, string>>;
  warnings: string[];
  businessCustomerId?: string | null;
  businessCustomerName?: string | null;
  chargeLines: { code: string; amount: number }[];
  typedOtherCharges: number;
  netAmount?: number | null;
  /** The calculated amount, when the final amount was typed. */
  systemNetAmount?: number | null;
  finalAmountReason?: string | null;
  odaCharge?: number | null;
  doorDeliveryCharge?: number | null;
  appointmentDeliveryCharge?: number | null;
  ratePerKgOverride?: number | null;
  appliedFreightFactor?: number | null;
  paymentMethod?: CounterPaymentMethod | null;
  paymentStatus?: 'PENDING' | 'PAID' | null;
  paymentReference?: string | null;
  crossingBranchIds: string[];
  crossingCharge?: number | null;
  ewayBillStatus?: EwayBillStatus | null;
  ewayBill?: EwayBillBookingRequest | null;
}

/** Advanced-filter criteria for GET /shipments. All optional; merged into the page query. */
export interface ShipmentSearchRequest {
  status?: ShipmentStatus[];
  bookingBranchId?: string;
  deliveryBranchId?: string;
  manifestId?: string;
  bookingDateFrom?: string;
  bookingDateTo?: string;
  /** Delivery Report's own range — matched against when the shipment was actually
   *  delivered, not when it was booked. */
  deliveredDateFrom?: string;
  deliveredDateTo?: string;
  paymentModeId?: string;
  search?: string;
  /** Load Sheet's destination-city match, for a shipment with no delivery branch
   *  resolved yet. */
  toCity?: string;
  /** Load Sheet's own eligibility filter — true for only shipments with no delivery
   *  branch resolved yet. */
  unassignedDeliveryBranch?: boolean;
  /** true: only reverse shipments (return pickups); false: only forward ones. */
  returnPickup?: boolean;
  /** Only shipments booked for this business customer. */
  businessCustomerId?: string;
}

/** Unpaged aggregates for GET /shipments/summary — the Booking/Delivery Report summary row.
 *  Mirrors backend `ShipmentSummaryStatsResponse`. */
export interface ShipmentSummaryStats {
  totalCount: number;
  totalChargeableWeight: number;
  totalNetAmount: number;
  statusCounts: Partial<Record<ShipmentStatus, number>>;
}

/** One row of GET /shipments/commission-summary — the Commission Report's branch-wise
 *  summary table. Mirrors backend `BranchCommissionSummaryResponse`. */
export interface BranchCommissionSummary {
  bookingBranchId: string;
  shipmentCount: number;
  totalNetAmount: number;
  commissionOnBasicFreight: number;
  branchCommissionOnOtherAmount: number;
  companyCommissionOnBasicFreight: number;
  totalCommission: number;
}

/** One row of GET /shipments/vendor-audit — the Vendor Audit Report's per-branch
 *  reconciliation table. Mirrors backend `VendorAuditRowResponse`.
 *  `deliveryCommission`/`deliveryTotalCommission` are recomputed from the branch's
 *  *current* DRS rate — see the backend `VendorAuditRow` javadoc for why an older
 *  delivery's figure here can differ from what was actually credited. */
export interface VendorAuditRow {
  branchId: string;
  paidOrderCount: number;
  paidOrderQuantity: number;
  paidOrderAmount: number;
  topayOrderCount: number;
  topayOrderQuantity: number;
  topayOrderAmount: number;
  paidCommission: number;
  deliveryCommission: number;
  totalBookedOrderCount: number;
  totalDeliveredOrderCount: number;
  bookingTotalCommission: number;
  deliveryTotalCommission: number;
  odaCharges: number;
  otherCharges: number;
  cancelledOrderCount: number;
}

/** One row of GET /shipments/branch-performance — the Branch Performance Report's
 *  per-branch summary table. Mirrors backend `BranchPerformanceSummaryResponse`. */
export interface BranchPerformanceSummary {
  bookingBranchId: string;
  shipmentCount: number;
  deliveredCount: number;
  inTransitCount: number;
  returnedCount: number;
  cancelledCount: number;
  totalChargeableWeight: number;
  totalNetAmount: number;
}

/** Body of POST /shipments/{id}/documents — mirrors backend `AddShipmentDocumentRequest`. */
export interface AddShipmentDocumentRequest {
  documentType: ShipmentDocumentType;
  documentName: string;
  documentUrl: string;
  remarks?: string | null;
}

/**
 * The Pricing Engine (`com.courier.modules.pricing`) has no frontend of its own — see
 * MEMORY/modules/pricing-engine.md's own Definition of Done — so its request/response
 * shapes live here, next to the one caller that needs a live preview before booking: the
 * wizard's Step 3. Mirrors backend `PricingRequest`/`PricingResponse` one-to-one.
 */
export interface PricingRequest {
  /** The business customer the booking is for: priced at their GST %. */
  businessCustomerId?: string | null;
  bookingBranchId: string;
  /** No longer resolved or sent by Shipment Booking — a destination pincode has no
   *  delivery branch at booking any more (Load Sheet is where one gets assigned).
   *  Optional purely because the backend DTO still accepts one from other callers. */
  deliveryBranchId?: string | null;
  pickupPincode: string;
  deliveryPincode: string;
  serviceTypeId: string;
  /** No longer picked at Shipment Booking — see `CreateShipmentRequest`'s own doc.
   *  Optional purely because the backend DTO still accepts one from other callers. */
  packageTypeId?: string | null;
  paymentModeId: string;
  actualWeight: number;
  /** The shipment's real total actual weight, only when it differs from actualWeight
   *  above (this screen feeds actualWeight its already-computed chargeable weight, to
   *  skip the engine re-deriving it — see priceIt$()). Optional; falls back to
   *  actualWeight when omitted. Only a qty-level Applicable Charge (e.g. "Hamali") reads
   *  this, alongside numberOfPackages. */
  totalActualWeight?: number | null;
  /** Piece count. Optional, defaults to 1 — only matters for a qty-level Applicable
   *  Charge (e.g. "Hamali"), which slab-matches on totalActualWeight / this instead of
   *  chargeable weight, then multiplies the matched slab's value by this. */
  numberOfPackages?: number | null;
  length?: number | null;
  width?: number | null;
  height?: number | null;
  declaredValue?: number | null;
  bookingDate?: string | null;
  discountPercentage?: number | null;
  discountAmount?: number | null;
  /** Only meaningful when this lane falls back to the Freight Factor grid — raises the
   *  matched cell's own factor. Must be >= the matched factor; a smaller value is refused. */
  freightFactorOverride?: number | null;
}

export interface ChargeBreakup {
  freight: number;
  fuelCharge: number;
  handlingCharge: number;
  odaCharge: number;
  insuranceCharge: number;
  /** Sum of ACTIVE charge-module rows (e.g. "Hamali") matched to this booking's service
   *  type and weight/distance — GST-inclusive, unlike appointmentDeliveryCharge. */
  applicableCharges: number;
  /** `applicableCharges` broken out by charge name. Empty when none is configured for
   *  this lane's service type. */
  applicableChargeLines: ApplicableChargeLine[];
  gstAmount: number;
  discount: number;
  roundOff: number;
  netAmount: number;
}

export interface PricingResponse {
  bookingBranchId: string;
  deliveryBranchId: string;
  matchedRouteId?: string | null;
  matchedRouteCode?: string | null;
  matchedRateId?: string | null;
  matchedRateCode?: string | null;
  matchedRateName?: string | null;
  actualWeight: number;
  volumetricWeight: number;
  chargeableWeight: number;
  weightUnit: string;
  /** The Freight Factor grid cell's own factor, or an accepted override of it — set only
   *  on the Freight Factor fallback (matchedRouteCode/matchedRateCode both null/absent). */
  appliedFreightFactor?: number | null;
  chargeBreakup: ChargeBreakup;
}

/**
 * Shipment Movement (V19) — Booking Branch -> Create Manifest (Loading Sheet Created) ->
 * Trip Hire Challan (THC) -> Delivery Branch -> In Scan -> Out For Delivery -> Delivered. Mirrors
 * `com.courier.modules.manifest`/`com.courier.modules.shipment`'s movement additions
 * one-to-one. See MEMORY/modules/shipment-movement.md.
 */

export type ManifestStatus = 'CREATED' | 'DISPATCHED' | 'COMPLETED';

/** Who is responsible for delivery — decided at Load Sheet creation, never at booking.
 *  `BRANCH_DELIVERY` (the original, only-ever-existing shape) has a real
 *  `deliveryBranchId`; `DIRECT_COMPANY_DELIVERY` has none — the company's own
 *  vehicle/driver, assigned at the same dispatch step, carries the shipment the rest of
 *  the way itself. */
export type DeliveryMode = 'BRANCH_DELIVERY' | 'DIRECT_COMPANY_DELIVERY';

/** Mirrors backend `ManifestResponse` — GET/POST /manifests. */
export interface Manifest {
  id: string;
  manifestNumber: string;
  bookingBranchId: string;
  /** Null only for `DIRECT_COMPANY_DELIVERY` — see `deliveryMode`. */
  deliveryBranchId: string | null;
  deliveryMode: DeliveryMode;
  /** The destination city this Load Sheet was created for — set only when it grouped
   *  shipments with no delivery branch resolved yet, matched by their own `toCity`. Null
   *  for a manifest created the old way (every shipment on it already had a real next-stop
   *  branch — a crossing hop, or a legacy row). */
  destinationCity?: string | null;
  vehicleId?: string | null;
  driverUserId?: string | null;
  status: ManifestStatus;
  dispatchedAt?: string | null;
  departureTime?: string | null;
  completedAt?: string | null;
  remarks?: string | null;
  fuelCost?: number | null;
  driverAdvance?: number | null;
  tollAmount?: number | null;
  otherAmount?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  version: number;
  /** Outscan details (Scan → Assign): co-loader, vendor (Pickup-Delivery Partner branch), forwarding number, bags. */
  coLoaderId?: string | null;
  vendorBranchId?: string | null;
  forwardingNumber?: string | null;
  bagsCount?: number | null;
  shipmentCount: number;
  totalWeight: number;
  totalPackages: number;
  /** Forwarding (vendor billing phase 8): seal, transport mode, vendor pickup from our office, vendor hub check-in. */
  sealNumber?: string | null;
  transportMode?: TransportMode | null;
  vendorPickupAt?: string | null;
  hubReceivedAt?: string | null;
  /** DRAFT, IN_TRANSIT, RECEIVED_AT_HUB or COMPLETED. */
  stage?: string | null;
}

export type TransportMode = 'ROAD' | 'RAIL' | 'AIR';

/** Body of POST /manifests — mirrors backend `CreateManifestRequest`. */
export interface CreateManifestRequest {
  bookingBranchId: string;
  /** Required for BRANCH_DELIVERY, must be omitted/null for DIRECT_COMPANY_DELIVERY. */
  deliveryBranchId?: string | null;
  /** Null defaults to BRANCH_DELIVERY, the only mode that existed before this field. */
  deliveryMode?: DeliveryMode | null;
  /** The destination city this Load Sheet is being created for — required to attach a
   *  freshly BOOKED shipment with no delivery branch resolved yet; not needed when every
   *  shipment being attached already carries a real next-stop branch. */
  destinationCity?: string | null;
  shipmentIds: string[];
  remarks?: string | null;
  /** true when `deliveryBranchId` is a HUB this Load Sheet goes to first; the hub assigns
   *  the shipments' real delivery branch from its own Load Sheet. */
  hubTransfer?: boolean;
  /** Omit for a Load Sheet. MSRTC makes a branch-to-branch MSRTC manifest. */
  flowType?: FlowType;
  /** CD number: the co-loader's docket for the whole manifest. */
  forwardingNumber?: string | null;
}

/** GET /manifests/summary — the THC Report summary row. Mirrors backend
 *  `ManifestSummaryStatsResponse`. */
export interface ManifestSummaryStats {
  totalManifests: number;
  totalShipments: number;
  totalWeight: number;
  totalPackages: number;
  totalTripExpenses: number;
}

export interface ManifestSearchRequest {
  status?: ManifestStatus;
  bookingBranchId?: string;
  deliveryBranchId?: string;
  search?: string;
  /** Only manifests of this flow; omit for both. */
  flowType?: FlowType;
  /** true: dispatched or received (not CREATED) — the THC report keeps received trips. */
  sent?: boolean;
}

export type VehicleType = 'BIKE' | 'SCOOTER' | 'AUTO' | 'VAN' | 'PICKUP' | 'TRUCK' | 'TEMPO' | 'OTHER';
export type FuelType = 'PETROL' | 'DIESEL' | 'CNG' | 'EV' | 'OTHER';
export type VehicleStatus = 'AVAILABLE' | 'IN_USE' | 'MAINTENANCE' | 'INACTIVE';

/** Mirrors backend `VehicleResponse` — the fleet Trip Hire Challan (THC)'s "Assign Vehicle" picker reads. */
export interface Vehicle {
  id: string;
  companyId: string;
  vehicleNumber: string;
  ownerName?: string | null;
  vehicleType: VehicleType;
  make?: string | null;
  model?: string | null;
  modelVariant?: string | null;
  series?: string | null;
  chassisNumber?: string | null;
  engineNumber?: string | null;
  dealerName?: string | null;
  fuelType?: FuelType | null;
  capacityKg?: number | null;
  currentOdometer?: number | null;
  purchaseDate?: string | null;
  registrationDate?: string | null;
  insuranceExpiry?: string | null;
  pucExpiry?: string | null;
  fitnessExpiry?: string | null;
  permitExpiry?: string | null;
  status: VehicleStatus;
  branchId?: string | null;
  remarks?: string | null;
  active: boolean;
  /** False for a number typed at dispatch that no manager has checked yet. */
  verified: boolean;
  createdBy?: string | null;
  createdAt?: string | null;
  updatedBy?: string | null;
  updatedAt?: string | null;
  version: number;
}

export interface CreateVehicleRequest {
  vehicleNumber: string;
  ownerName?: string | null;
  vehicleType: VehicleType;
  make?: string | null;
  model?: string | null;
  modelVariant?: string | null;
  series?: string | null;
  chassisNumber?: string | null;
  engineNumber?: string | null;
  dealerName?: string | null;
  fuelType?: FuelType | null;
  capacityKg?: number | null;
  currentOdometer?: number | null;
  purchaseDate?: string | null;
  registrationDate?: string | null;
  insuranceExpiry?: string | null;
  pucExpiry?: string | null;
  fitnessExpiry?: string | null;
  permitExpiry?: string | null;
  branchId?: string | null;
  remarks?: string | null;
}

export interface UpdateVehicleRequest {
  vehicleNumber: string;
  ownerName?: string | null;
  vehicleType: VehicleType;
  make?: string | null;
  model?: string | null;
  modelVariant?: string | null;
  series?: string | null;
  chassisNumber?: string | null;
  engineNumber?: string | null;
  dealerName?: string | null;
  fuelType?: FuelType | null;
  capacityKg?: number | null;
  currentOdometer?: number | null;
  purchaseDate?: string | null;
  registrationDate?: string | null;
  insuranceExpiry?: string | null;
  pucExpiry?: string | null;
  fitnessExpiry?: string | null;
  permitExpiry?: string | null;
  status: VehicleStatus;
  branchId?: string | null;
  remarks?: string | null;
  version: number;
}

/** Bulk-operation per-item result — mirrors backend `MovementOutcomeResponse`. */
export interface MovementOutcome {
  reference: string;
  success: boolean;
  message?: string | null;
}

/** Mirrors backend `BulkMovementResponse` — In Scan/Out For Delivery both return this.
 *  `drsNumber` is only ever set on Out For Delivery's response — null for In Scan.
 *  `shortageTicketNumber` is only ever set on In Scan's response, and only when it was
 *  called with a non-empty `missingTrackingNumbers` — null otherwise. */
export interface BulkMovementResult {
  results: MovementOutcome[];
  successCount: number;
  failureCount: number;
  drsNumber: string | null;
  shortageTicketNumber: string | null;
}

/** Body of POST /shipment-movement/dispatch. */
export interface DispatchManifestRequest {
  manifestId: string;
  /** Optional when the trip goes with a co-loader. */
  vehicleId?: string | null;
  driverUserId?: string | null;
  /** Outscan: the co-loader the parcels are handed to, its forwarding number, and bags. */
  coLoaderId?: string | null;
  forwardingNumber?: string | null;
  bagsCount?: number | null;
  /** "With Forwarder No.": shipment id → the co-loader's own number for that AWB. */
  forwarderNumbers?: Record<string, string> | null;
  /** Vendor billing phase 8: seal and transport mode; the manifest's vendor collects it from our office (OTP verified). */
  sealNumber?: string | null;
  transportMode?: TransportMode | null;
  vendorPickup?: boolean | null;
  departureTime?: string | null;
  fuelCost?: number | null;
  driverAdvance?: number | null;
  tollAmount?: number | null;
  otherAmount?: number | null;
}

export interface DispatchManifestResponse {
  manifestId: string;
  manifestNumber: string;
  status: ManifestStatus;
  vehicleId: string;
  driverUserId: string;
  dispatchedAt?: string | null;
  departureTime?: string | null;
  shipmentCount: number;
  fuelCost?: number | null;
  driverAdvance?: number | null;
  tollAmount?: number | null;
  otherAmount?: number | null;
}

/** Body of POST /shipment-movement/in-scan. `manifestNumber` is descriptive only (a
 *  shortage ticket's subject/description); a non-empty `missingTrackingNumbers`
 *  auto-raises that ticket. */
export interface InScanRequest {
  receivingBranchId: string;
  trackingNumbers: string[];
  manifestNumber?: string | null;
  missingTrackingNumbers?: string[];
  /** Recorded on every received shipment's status-history row in place of the default
   *  "In scan" text. */
  remarks?: string | null;
  /** URL from ShipmentMovementService.uploadInScanPhoto(), attached as a shared photo
   *  asset to every shipment this call actually receives. */
  photoUrl?: string | null;
}

/** Body of POST /shipment-movement/out-for-delivery. vehicleId/fuelCost/deliveryCharge
 *  are all optional trip fields, same shape DispatchManifestRequest's own trip expenses
 *  use — stamped on every DeliveryAssignment row the call touches. */
export interface OutForDeliveryRequest {
  shipmentIds: string[];
  /** The staff delivery boy, or leave it out and give coLoaderId or vendorBranchId (exactly one of the three). */
  deliveryUserId?: string | null;
  coLoaderId?: string | null;
  /** A vendor (Pickup-Delivery Partner branch): named on the DRS only, the parcel stays with its delivery branch. */
  vendorBranchId?: string | null;
  vehicleId?: string | null;
  fuelCost?: number | null;
  deliveryCharge?: number | null;
  /** "With Forwarder No.": shipment id → the co-loader's own number, saved on the shipment and printed. */
  forwarderNumbers?: Record<string, string> | null;
}

/** Body of POST /shipment-movement/deliver. */
export interface DeliverRequest {
  shipmentId: string;
  receiverName: string;
  remarks?: string | null;
  otp?: string | null;
  signatureUrl?: string | null;
  photoUrl?: string | null;
  /** Delivery Updation: the receiver's relation, the proof, and a past delivered date (yyyy-MM-dd; empty = now). */
  receiverRelation?: string | null;
  proofType?: DeliveryProof | null;
  deliveredOn?: string | null;
  /** Office "Deliver without POD": only sent when no photo/usable verification exists. OTHER needs a note (max 255). */
  overrideReason?: PodOverrideReason | null;
  overrideNote?: string | null;
  /** For a shipment booked with installation: true = installed (the Installation Charges are added), false = not. */
  installed?: boolean | null;
  /** More POD photos besides photoUrl (each from pod-upload), at most 9. */
  morePhotoUrls?: string[] | null;
  /** To-Pay / COD only: how the amount due was collected. ONLINE is refused until Razorpay confirms. */
  collectionMode?: 'CASH' | 'ONLINE' | null;
}

export type PodOverrideReason = 'PHONE_BROKEN' | 'UPLOAD_FAILED' | 'COURIER_PARTNER' | 'OTHER';

/** Installation at delivery: status null until recorded; charge (before GST) when installed. */
export interface ShipmentInstallation {
  status: 'INSTALLED' | 'NOT_INSTALLED' | null;
  charge?: number | null;
  recordedAt?: string | null;
}
export const POD_OVERRIDE_REASONS: { value: PodOverrideReason; label: string }[] = [
  { value: 'PHONE_BROKEN', label: 'Phone broken' },
  { value: 'UPLOAD_FAILED', label: 'Upload failed' },
  { value: 'COURIER_PARTNER', label: 'Courier partner' },
  { value: 'OTHER', label: 'Other' }
];
/** Recorded when office staff delivered a shipment without an app POD. */
export interface PodOverride {
  reason: PodOverrideReason;
  note: string | null;
  byUserId: string;
  byName: string;
  at: string;
}

/** Body of POST /shipment-movement/{shipmentId}/override-status. Only the fields the
 *  chosen targetStatus actually needs matter — deliveryUserId for OUT_FOR_DELIVERY,
 *  receiverName for DELIVERED; everything else is ignored server-side for other targets.
 *  See `ShipmentService.overrideStatus`'s own doc for when a real side-effecting method
 *  runs vs. a raw no-side-effect status write. */
export interface OverrideStatusRequest {
  targetStatus: ShipmentStatus;
  reason: string;
  deliveryUserId?: string | null;
  vehicleId?: string | null;
  fuelCost?: number | null;
  deliveryCharge?: number | null;
  receiverName?: string | null;
  otp?: string | null;
  signatureUrl?: string | null;
  photoUrl?: string | null;
}

/** Mirrors backend `OverrideStatusResponse` — `warning` is non-null only when no real
 *  service method covered the jump, so no money/wallet/POD side effect ran for it. */
export interface OverrideStatusResponse {
  shipment: ShipmentResponse;
  viaRealMethod: boolean;
  warning: string | null;
}

/** One step of GET /shipments/{id}/timeline — mirrors backend `TimelineStepResponse`. */
export interface TimelineStep {
  status: ShipmentStatus;
  label: string;
  changedAt?: string | null;
  changedBy?: string | null;
  completed: boolean;
}

/** One row of GET /shipment-movement/drs — a DRS "run" (delivery user + delivery branch +
 *  calendar day), grouped server-side from `DeliveryAssignment` rows. There is no separate
 *  DRS/batch table — see `MEMORY/modules/shipment-movement.md`. Mirrors `DrsSummaryResponse`. */
/** Self DRS "Verify & Print" (V259): who checked and printed it, and when. */
export interface DrsVerification { verifiedBy: string; verifiedByName: string | null; verifiedAt: string; }

export interface DrsSummary {
  /** Null when a co-loader (coLoaderId) or a vendor (vendorBranchId) delivers the run. */
  deliveryUserId: string | null;
  coLoaderId?: string | null;
  vendorBranchId?: string | null;
  deliveryBranchId: string;
  runDate: string;
  drsNumber: string | null;
  shipmentCount: number;
  deliveredCount: number;
  pendingCount: number;
  /** The delivery boy made this DRS himself in the app (Make my DRS). */
  selfMade?: boolean;
  /** Self DRS "Verify & Print" (V259): the staff user who checked and printed it, and when; null until then. */
  verifiedBy?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
}

/** One shipment row of GET /shipment-movement/drs/detail — mirrors `DrsShipmentRowResponse`. */
export interface DrsShipmentRow {
  bookingDate?: string | null;
  numberOfPackages?: number | null;
  actualWeight?: number | null;
  /** COD to collect from the receiver; null when none. */
  codAmount?: number | null;
  deliveryPincode?: string | null;
  shipmentId: string;
  shipmentNumber: string;
  trackingNumber: string;
  receiverName: string;
  receiverAddress: string;
  receiverContact: string;
  paymentModeId: string;
  netAmount: number | null;
  status: ShipmentStatus;
  deliveredAt?: string | null;
  /** The shipment's E-Way Bill number, null where none exists or Part-A hasn't
   *  succeeded yet. */
  ewayBillNumber?: string | null;
  /** The booking branch's own city. */
  fromCity?: string | null;
  /** The destination pincode/area's resolved city. */
  toCity?: string | null;
  /** The co-loader's own number ("With Forwarder No."), null when none. */
  forwarderNumber?: string | null;
  /** Shipway partner status, null when not tracked. */
  partnerStatus?: PartnerStatus | null;
}

/** Body of GET /shipment-movement/drs/detail — mirrors `DrsDetailResponse`. */
export interface DrsDetail {
  deliveryUserId: string;
  deliveryBranchId: string;
  runDate: string;
  drsNumber: string | null;
  shipments: DrsShipmentRow[];
  /** The run's vehicle, when one was given. */
  vehicleId?: string | null;
  /** The delivery boy made this DRS himself in the app (Make my DRS). */
  selfMade?: boolean;
  /** Self DRS "Verify & Print" (V259): the staff user who checked and printed it, and when; null until then. */
  verifiedBy?: string | null;
  verifiedByName?: string | null;
  verifiedAt?: string | null;
}

/** Admin-side PAID / TO_PAY switch state for one shipment, at any status but cancelled or returning — see
 *  `GET /shipments/{id}/payment-mode`. */
export interface PaymentModeTarget {
  id: string;
  name: string;
  /** DEBIT = switching to a collect-at-booking mode (wallet debited); CREDIT = back to To-Pay. */
  direction: 'DEBIT' | 'CREDIT';
  netAmount: number;
  walletAmount: number;
  /** Covers whichever wallet the switch debits (booking branch for DEBIT, delivery branch for CREDIT after arrival). */
  sufficientBalance: boolean;
  /** Set once the shipment reached its delivery branch: that branch's wallet moves the other way by
   *  `deliveryWalletAmount` (its TO_PAY debit credited back, or the TO_PAY freight debited). */
  deliveryBranchId?: string | null;
  deliveryWalletAmount?: number | null;
}

export interface PaymentModeChange {
  currentModeId: string;
  currentModeName: string;
  changeable: boolean;
  currentNetAmount: number | null;
  walletBalance: number;
  changed: boolean;
  changedFromModeName: string | null;
  changedAt: string | null;
  targets: PaymentModeTarget[];
}


// ---- forwarding a shipment to a courier partner from the hub -------------------------------------------------------

/** Where a forward stands: SUBMITTING, UNKNOWN (needs checking with the courier) or BOOKED. */
export interface ShipmentForwardInfo {
  provider: string | null;
  service: string | null;
  state: 'SUBMITTING' | 'UNKNOWN' | 'BOOKED';
  awb: string | null;
  labelUrl: string | null;
  cost: number | null;
  forwardedAt: string | null;
  note: string | null;
}

export interface ForwardOption {
  providerCode: string; providerName: string; serviceCode: string; serviceName: string; transportMode: string | null;
  etaMinDays: number | null; etaMaxDays: number | null; chargeableWeightKg: number | null; cost: number;
  breakdown: Array<{ label: string; amount: number }>;
}

export interface ForwardOptions {
  shipmentId: string; shipmentNumber: string;
  /** Why this shipment cannot be forwarded (already forwarded, not at the hub, To Pay...); then there are no options. */
  blocker: string | null;
  collectFrom: string | null;
  options: ForwardOption[];
  unavailable: Array<{ providerCode: string; providerName: string; reason: string | null }>;
  /** The partner carrier it was booked for: first in the options when it can take it. */
  bookedFor?: { providerCode: string; serviceCode: string; serviceName: string } | null;
}

/** What is being booked, for `POST /carrier-quotes`. A parcel's weight is of all its pieces, its size of one. */
export interface CarrierQuoteQuery {
  bookingBranchId: string; deliveryPincode: string; destinationAreaId: string | null; packageTypeId: string | null;
  paymentModeId: string | null; codAmount: number | null; businessCustomerId: string | null; declaredValue: number | null;
  numberOfPackages: number;
  parcels: Array<{ weightKg: number; lengthCm: number | null; widthCm: number | null; heightCm: number | null; pieces: number }>;
}

/** A partner carrier's service for a PIN code we do not serve; `freight` is what the customer pays before GST. */
export interface CarrierOption {
  quoteId: string; providerCode: string; providerName: string; serviceName: string; transportMode: string | null;
  etaMinDays: number | null; etaMaxDays: number | null; chargeableWeightKg: number | null; freight: number; note: string | null;
}

export interface CarrierOptions {
  /** Why no carrier is offered (our own network delivers there, To Pay...); then there are no options. */
  blocker: string | null;
  expiresAt: string | null;
  options: CarrierOption[];
  unavailable: Array<{ providerName: string; reason: string | null }>;
}

export interface ForwardResult {
  shipmentId: string; outcome: 'FORWARDED' | 'UNCONFIRMED'; message: string; provider: string; serviceName: string;
  awb: string | null; labelUrl: string | null; cost: number;
}

/** Bulk forwarding (14.1): one shipment's prices, or why it could not be priced. */
export interface BulkForwardOptionsRow { shipmentId: string; options: ForwardOptions | null; error: string | null; }
/** Bulk forwarding (14.1): what happened to one shipment. */
export interface BulkForwardResultRow {
  shipmentId: string; outcome: 'FORWARDED' | 'UNCONFIRMED' | 'REFUSED' | 'ERROR'; message: string; provider: string | null;
  serviceName: string | null; awb: string | null; labelUrl: string | null; cost: number | null;
}

/** Whether a destination pincode and area can be booked; `message` says why not. */
export interface ServiceabilityCheck {
  pincode: string; areaId: string | null; areaName: string | null; cityName: string | null; serviceable: boolean;
  reason: 'PINCODE_OFF' | 'AREA_OFF' | 'NOT_ON_FILE' | null; message: string | null;
}

export interface ResolveForwardResult { shipmentId: string; outcome: 'CLEARED' | 'FORWARDED'; message: string; }

// ---- failed delivery attempts (Phase 10.2) -------------------------------------------------------------------------------

export type UndeliveredReason = 'RECEIVER_NOT_AVAILABLE' | 'ADDRESS_INCORRECT' | 'REFUSED' | 'PREMISES_CLOSED'
  | 'RESCHEDULE_REQUESTED' | 'COD_NOT_READY' | 'CUSTOMER_INSTRUCTION' | 'HOLD' | 'MISROUTE' | 'NO_SERVICE' | 'SHIFTED'
  | 'OTHER';

export const UNDELIVERED_REASONS: { value: UndeliveredReason; label: string }[] = [
  { value: 'RECEIVER_NOT_AVAILABLE', label: 'Receiver not available' },
  { value: 'ADDRESS_INCORRECT', label: 'Address wrong or incomplete' },
  { value: 'REFUSED', label: 'Receiver refused' },
  { value: 'PREMISES_CLOSED', label: 'Premises closed' },
  { value: 'RESCHEDULE_REQUESTED', label: 'Receiver asked to deliver later' },
  { value: 'COD_NOT_READY', label: 'COD amount not ready' },
  { value: 'CUSTOMER_INSTRUCTION', label: "As per the customer's instruction" },
  { value: 'HOLD', label: 'On hold' },
  { value: 'MISROUTE', label: 'Misrouted' },
  { value: 'NO_SERVICE', label: 'No service' },
  { value: 'SHIFTED', label: 'Receiver shifted' },
  { value: 'OTHER', label: 'Other' }
];

/** How a delivery was proved (Delivery Updation). */
export type DeliveryProof = 'DROP' | 'SIGNATURE' | 'STAMP_AND_SIGN';

/** One row of GET /shipment-movement/delivery-updation. */
export interface DeliveryUpdationRow {
  shipmentId: string; trackingNumber: string | null; shipmentNumber: string | null; bookingDate: string | null;
  packageType: string | null; bookingBranch: string | null; destination: string | null; consignee: string | null;
  status: ShipmentStatus | null; deliveryUserId: string | null; deliveryPerson: string | null; drsNumber: string | null;
  forwardingNumber: string | null; outForDeliveryAt: string | null; assignedBy: string | null;
  deliveredAt: string | null; proofType: DeliveryProof | null; proofLabel: string | null; receivedBy: string | null;
  relation: string | null; remarks: string | null; updatedBy: string | null; photoUrl: string | null;
  /** Every POD photo of the delivery, first added first (photoUrl is the first). */
  photoUrls?: string[];
}

/** The last failed delivery attempt; `open` until it is sent out again, delivered or returned. */
export interface ShipmentUndeliveredInfo {
  attempts: number; reason: UndeliveredReason | null; reasonLabel: string | null; note: string | null; at: string | null;
  open: boolean; returnDue: boolean;
}

/** A return to the sender: when it started, whether it is back at the booking branch, and to whom / when it was handed back. */
export interface ShipmentRtoInfo { startedAt: string | null; backAtOrigin: boolean; deliveredAt: string | null; handedTo: string | null; }

/** One open return in the staff queue (GET /shipment-movement/returns). */
export interface ReturnCase {
  id: string; shipmentNumber: string; trackingNumber: string | null; senderName: string; senderContact: string;
  receiverName: string; toCity: string | null; status: string; currentLocationId: string | null; bookingBranchId: string;
  backAtOrigin: boolean; rtoStartedAt: string | null; daysOnTheWay: number;
}

/** One open failed-delivery case in the staff queue (GET /shipment-movement/undelivered). */
export interface UndeliveredCase {
  shipmentId: string; shipmentNumber: string; trackingNumber: string | null; receiverName: string; receiverContact: string;
  receiverAddress: string; toCity: string | null; currentLocationId: string | null; deliveryBranchId: string | null;
  attempts: number; reason: string | null; reasonLabel: string | null; note: string | null; failedAt: string | null; daysWaiting: number;
  choice: 'REATTEMPT' | 'CHANGE_ADDRESS' | 'RETURN' | null; choiceLabel: string | null; choiceDate: string | null; choiceAt: string | null;
  returnFlagged: boolean;
}

/** Masters → Co-Loaders: an outside transporter / agent used at outscan and local delivery. */
export interface CoLoader {
  id: string;
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  notes?: string | null;
  active: boolean;
  /** Shipway's Carrier Id: this co-loader's forwarded shipments are tracked through Shipway; null = not tracked. */
  shipwayCarrierId?: number | null;
  shipwayCarrierName?: string | null;
}

/** A delivery user that stands for a courier ("Dns Bluedart") and its Shipway courier (GET /shipway/user-couriers). */
export interface ShipwayUserCourier {
  userId: string;
  carrierId: number;
  carrierName?: string | null;
}

/** One courier in Shipway's list (GET /shipway/carriers). */
export interface ShipwayCarrier {
  id: number;
  name: string;
}

/** One step on a shipment's Activity list (GET /shipments/{id}/activity). {@code reference}: manifest, DRS, invoice, ticket… no. */
export type ShipmentActivityKind = 'BOOKING' | 'MOVEMENT' | 'DELIVERY' | 'EDIT' | 'PAYMENT' | 'WALLET' | 'DOCUMENT' | 'EWAY_BILL'
  | 'POD' | 'MESSAGE' | 'EXCEPTION' | 'TICKET' | 'FOLLOW_UP' | 'BILLING' | 'PICKUP' | 'FORWARDING';
export interface ShipmentActivity {
  at: string; kind: ShipmentActivityKind; title: string; details?: string | null; user?: string | null; branch?: string | null;
  reference?: string | null; vehicle?: string | null;
  /** Who did it, from their user record. */
  userDetails?: ShipmentActivityUser | null;
  /** Where it was done from, when recorded: "Chrome on Windows · IP 49.36.10.2", "Android app". */
  device?: string | null;
}
export interface ShipmentActivityUser {
  name?: string | null; employeeCode?: string | null; roles?: string | null; designation?: string | null;
  branch?: string | null; mobile?: string | null; email?: string | null;
}
