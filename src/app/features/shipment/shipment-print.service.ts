import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { environment } from '@env/environment';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { ShipmentCharge, ShipmentResponse } from '@core/models/shipment.model';
import { MasterDataService } from '@features/masters/master-data.service';
import { CompanyProfileService } from '@features/company/company-profile.service';
import { companyAddressLine, ConsignmentPrintData } from './consignment-print.util';
import { itemsText, printConsignmentNote, renderConsignmentNoteHtml } from './consignment-note-print.util';
import { ShipmentLabelData } from './shipment-label-print.util';
import { DeliveryChallanData, printDeliveryChallan, printDlc2, printHtml, renderDlc2Html } from './delivery-challan-print.util';
import { joinPrintPages } from './print-together.util';
import { ShipmentLabelsDialog } from './shipment-labels-dialog';
import { CashBillDialog, CashBillDialogData } from './cash-bill-dialog';
import { ShipmentService } from './shipment.service';

/** Master names the prints show in place of ids. */
export interface PrintLabels {
  branch(id: string | null | undefined): string;
  serviceType(id: string): string;
  packageType(id: string | null | undefined): string;
  paymentMode(id: string): string;
}

/**
 * The shipment prints — Shipment Copy (the 3-copy consignment note) and package labels — shared by the shipment page
 * and the reports, so every screen prints the same thing. {@link printCopy} / {@link printLabels} need only the id.
 */
@Injectable({ providedIn: 'root' })
export class ShipmentPrintService {
  private readonly shipments = inject(ShipmentService);
  private readonly masters = inject(MasterDataService);
  private readonly companyProfile = inject(CompanyProfileService);
  private readonly auth = inject(AuthService);
  private readonly matDialog = inject(MatDialog);
  private readonly notify = inject(NotificationService);

  /** Shipment Copy of a shipment, by id. */
  printCopy(id: string): Observable<void> {
    return forkJoin({ s: this.shipments.get(id), c: this.shipments.charges(id), l: this.labels() }).pipe(
      switchMap(({ s, c, l }) => this.copyData(s, c, l)), map((data) => printConsignmentNote(data)));
  }

  /** The GST bill of a cash booking: create it, or print the one it has. */
  openCashBill(data: CashBillDialogData): void {
    this.matDialog.open(CashBillDialog, { data, width: '520px', maxWidth: '95vw', autoFocus: false, panelClass: 'app-dialog' });
  }

  /** Delivery Challan of a shipment, by id. */
  printChallan(id: string): Observable<void> {
    return this.shipments.get(id).pipe(switchMap((s) => this.challanData(s)), map((data) => printDeliveryChallan(data)));
  }

  /** DLC 2 (the delivery person's challan with the U Code) of a shipment, by id. */
  printDlc2(id: string): Observable<void> {
    return this.shipments.get(id).pipe(switchMap((s) => this.challanData(s)), map((data) => printDlc2(data)));
  }

  /**
   * Book & Print: the Shipment Copy and DLC 2 of the shipment just booked, as one print job. The booking is already saved,
   * so a print that fails only says so.
   */
  printBooked(booked: { id: string; shipmentNumber: string }): void {
    forkJoin({ s: this.shipments.get(booked.id), c: this.shipments.charges(booked.id), l: this.labels() }).pipe(
      switchMap(({ s, c, l }) => forkJoin({ copy: this.copyData(s, c, l), challan: this.challanData(s) })),
      map(({ copy, challan }) => printHtml(joinPrintPages(`Shipment ${booked.shipmentNumber}`,
        [renderConsignmentNoteHtml(copy, false), renderDlc2Html(challan, false)])))
    ).subscribe({
      error: () => this.notify.error(`Shipment ${booked.shipmentNumber} is booked, but it could not be printed. Print it from the shipment.`)
    });
  }

  /**
   * The Delivery Challan: DC ID is the AWB; the amount is the goods' declared value (else the invoice value, else the
   * items' declared values); quantity is the items' quantities (else the number of packages). Destination is the
   * delivery area picked at booking, else the destination city.
   */
  challanData(s: ShipmentResponse): Observable<DeliveryChallanData> {
    const geo = s.deliveryPincode
      ? this.masters.pincodeGeo(s.deliveryPincode, s.destinationAreaId).pipe(catchError(() => of(null)))
      : of(null);
    return geo.pipe(map((g) => {
      const itemsValue = s.items.reduce((t, i) => t + (i.declaredValue ?? 0), 0);
      const itemsQty = s.items.reduce((t, i) => t + (i.quantity ?? 0), 0);
      const destination = g?.areaName || s.toCity || null;
      return {
        dcId: s.shipmentNumber || s.trackingNumber,
        date: s.bookingDate,
        fromCity: s.fromCity || null,
        destination,
        consignorName: s.senderName, consignorAddress: s.senderAddress || null,
        consignorCity: s.fromCity || null, consignorPincode: s.pickupPincode || null, consignorPhone: s.senderContact || null,
        consigneeName: s.receiverName, consigneeAddress: s.receiverAddress || null,
        consigneeCity: destination, consigneePincode: s.deliveryPincode || null, consigneePhone: s.receiverContact || null,
        description: itemsText(s.items.map((i) => i.itemName)),
        quantity: itemsQty > 0 ? itemsQty : Math.max(1, s.numberOfPackages || 1),
        amount: s.declaredValue ?? s.invoiceValue ?? itemsValue,
        ucode: s.ucode ?? null
      };
    }));
  }

  /** The package labels dialog of a shipment, by id. */
  printLabels(id: string): Observable<void> {
    return forkJoin({ s: this.shipments.get(id), l: this.labels() }).pipe(
      switchMap(({ s, l }) => this.labelData(s, l)), map((data) => this.openLabels(data)));
  }

  openLabels(data: ShipmentLabelData): void {
    this.matDialog.open(ShipmentLabelsDialog, { data, width: '560px', maxWidth: '95vw', autoFocus: false, panelClass: 'app-dialog' });
  }

  /** Branch / service / package / payment-mode names from the masters (cached by MasterDataService). */
  labels(): Observable<PrintLabels> {
    const opts = (src: 'branches' | 'service-types' | 'package-types' | 'payment-modes') =>
      this.masters.options(src).pipe(catchError(() => of([])));
    return forkJoin({ b: opts('branches'), st: opts('service-types'), pt: opts('package-types'), pm: opts('payment-modes') })
      .pipe(map(({ b, st, pt, pm }) => {
        const find = (list: { value: string; label: string }[], id: string | null | undefined) => list.find((o) => o.value === id)?.label;
        return {
          branch: (id) => find(b, id) ?? id ?? '—',
          serviceType: (id) => find(st, id) ?? id,
          packageType: (id) => find(pt, id) ?? id ?? '—',
          paymentMode: (id) => find(pm, id) ?? id
        };
      }));
  }

  /** The Shipment Copy (consignment note) data for a booked shipment and its saved charges. */
  copyData(s: ShipmentResponse, c: ShipmentCharge, l: PrintLabels): Observable<ConsignmentPrintData> {
    return forkJoin({
      company: this.companyProfile.get().pipe(catchError(() => of(null))),
      bookingGeo: s.pickupPincode
        ? this.masters.pincodeGeo(s.pickupPincode).pipe(catchError(() => of(null)))
        : of(null),
      deliveryGeo: s.deliveryPincode
        ? this.masters.pincodeGeo(s.deliveryPincode, s.destinationAreaId).pipe(catchError(() => of(null)))
        : of(null)
    }).pipe(map(({ company, bookingGeo, deliveryGeo }): ConsignmentPrintData => ({
      companyName: company?.companyName ?? this.auth.companyName() ?? environment.appName,
      companyLogo: company?.logo ?? this.auth.companyLogo(),
      companyAddress: companyAddressLine(company),
      companyGst: company?.gstNumber ?? null,
      companyContact: company?.mobile ?? null,
      companyWebsite: company?.website ?? null,
      companyEmail: company?.email ?? null,
      originLabel: s.fromCity || null,
      destinationLabel: s.toCity || null,
      contents: itemsText(s.items.map((i) => i.itemName)),
      shipmentNumber: s.shipmentNumber, trackingNumber: s.trackingNumber, bookingDate: s.bookingDate,
      expectedDeliveryDate: s.expectedDeliveryDate ?? null,
      bookingBranchLabel: l.branch(s.bookingBranchId),
      deliveryBranchLabel: s.deliveryBranchId
        ? l.branch(s.deliveryBranchId)
        : s.toCity || '—',
      bookingPincode: s.pickupPincode || null,
      bookingDistrict: bookingGeo?.districtName ?? null,
      bookingArea: bookingGeo?.areaName ?? null,
      deliveryPincode: s.deliveryPincode || null,
      deliveryDistrict: deliveryGeo?.districtName ?? null,
      deliveryArea: deliveryGeo?.areaName ?? null,
      senderName: s.senderName, senderAddress: s.senderAddress, senderContact: s.senderContact,
      receiverName: s.receiverName, receiverAddress: s.receiverAddress, receiverContact: s.receiverContact,
      serviceTypeLabel: l.serviceType(s.serviceTypeId), packageTypeLabel: l.packageType(s.packageTypeId),
      paymentModeLabel: l.paymentMode(s.paymentModeId),
      deliveryType: s.deliveryType, returnPickup: !!s.returnPickup,
      numberOfPackages: s.numberOfPackages, chargeableWeight: s.chargeableWeight,
      declaredValue: s.declaredValue ?? null,
      charges: {
        freight: c.freight, fuelCharge: c.fuelCharge, handlingCharge: c.handlingCharge, odaCharge: c.odaCharge,
        insuranceCharge: c.insuranceCharge, applicableCharges: c.applicableCharges,
        applicableChargeLines: c.applicableChargeLines, gstAmount: c.gstAmount,
        discount: c.discountAmount, roundOff: c.roundOff,
        // The saved netAmount already includes Other, Appointment, Door-delivery and To-Pay
        // charges, and the print totals add each back on top (same shape as the booking-time
        // print) — take them out here so they are counted once.
        netAmount: c.netAmount - (c.otherCharges ?? 0) - (c.appointmentDeliveryCharge ?? 0)
          - (c.doorDeliveryCharge ?? 0) - (c.toPayCharge ?? 0) - (c.codCharge ?? 0)
      },
      otherCharges: c.otherCharges,
      appointmentDeliveryCharge: c.appointmentDeliveryCharge,
      doorDeliveryCharge: c.doorDeliveryCharge,
      toPayCharge: c.toPayCharge,
      codCharge: c.codCharge ?? 0,
      collectAmount: s.codAmount ?? null,
      remarks: s.remarks ?? null,
      createdByName: s.createdByName ?? null,
      invoiceValue: s.invoiceValue ?? null,
      items: s.items.map((i) => ({ weight: i.weight, lengthCm: i.lengthCm, widthCm: i.widthCm, heightCm: i.heightCm }))
    })));
  }

  /** One label per package (`numberOfPackages`), all under the shipment's number. */
  labelData(s: ShipmentResponse, l: PrintLabels): Observable<ShipmentLabelData> {
    return this.companyProfile.get().pipe(catchError(() => of(null)), map((company) => {
      const data: ShipmentLabelData = {
        companyName: company?.companyName ?? this.auth.companyName() ?? environment.appName,
        companyLogo: company?.logo ?? this.auth.companyLogo(),
        trackingNumber: s.trackingNumber,
        shipmentNumber: s.shipmentNumber,
        bookingDate: s.bookingDate,
        bookingBranchLabel: l.branch(s.bookingBranchId),
        destinationLabel: s.toCity || (s.deliveryBranchId ? l.branch(s.deliveryBranchId) : '—'),
        destinationPincode: s.deliveryPincode || null,
        senderName: s.senderName,
        receiverName: s.receiverName, receiverContact: s.receiverContact, receiverAddress: s.receiverAddress,
        weight: s.chargeableWeight,
        paymentModeLabel: l.paymentMode(s.paymentModeId),
        collectAmount: s.codAmount ?? null,
        serviceTypeLabel: l.serviceType(s.serviceTypeId),
        routing: s.fromCity && s.toCity ? `${s.fromCity} → ${s.toCity}` : null,
        numberOfPackages: Math.max(1, s.numberOfPackages || 1)
      };
      return data;
    }));
  }
}
