import { describe, expect, it } from 'vitest';
import { ConsignmentPrintData } from './consignment-print.util';
import {
  COPY_LABELS, bookingDateShort, itemsText, paymentLabel, printedAmount, renderConsignmentNoteHtml, weightText
} from './consignment-note-print.util';

function data(over: Partial<ConsignmentPrintData> = {}): ConsignmentPrintData {
  return {
    companyName: 'OCCPL COURIER', companyLogo: null, companyAddress: '264/4 Shaniwarpeth, Pune 411030', companyGst: '27AABCO9027D1ZK',
    companyContact: '9370321219', companyWebsite: null, companyEmail: 'info@occpllogistics.com',
    shipmentNumber: 'PUN-000123', trackingNumber: 'P78849209', bookingDate: '2026-02-02', expectedDeliveryDate: null,
    bookingBranchLabel: 'Kudal Branch', deliveryBranchLabel: 'Shaniwar Peth', originLabel: 'Kudal', destinationLabel: 'PUNE',
    bookingPincode: null, bookingDistrict: null, bookingArea: null, deliveryPincode: null, deliveryDistrict: null, deliveryArea: null,
    senderName: 'HDFC BANK LTD kudal', senderAddress: 'Main Road, Kudal', senderContact: '9000000001',
    receiverName: 'HDFC BANK LTD', receiverAddress: 'FC Road, PUNE', receiverContact: '9000000099',
    serviceTypeLabel: 'SURFACE', packageTypeLabel: 'Non Document', paymentModeLabel: 'To Be Billed (TBB)', deliveryType: 'DOOR',
    numberOfPackages: 1, chargeableWeight: 5, declaredValue: null,
    charges: { netAmount: 250, gstAmount: 0 } as ConsignmentPrintData['charges'],
    otherCharges: 0, remarks: null, createdByName: null, invoiceValue: null, items: [{ weight: 5 }],
    ...over
  };
}

describe('Consignment note print (owner MASTER_COPY layout)', () => {
  it('three labelled copies on one page, each with the shipment number, its QR code, origin, destination and both parties', () => {
    const html = renderConsignmentNoteHtml(data(), false);
    for (const label of COPY_LABELS) expect(html).toContain(label);
    expect(html.match(/OCCPL CONSIGNMENT NOTE/g)).toHaveLength(3);
    expect(html.match(/PUN-000123/g)!.length).toBeGreaterThanOrEqual(3);
    expect(html).not.toContain('P78849209');          // the tracking number is not shown
    expect(html.match(/<svg/g)!.length).toBe(3);      // one QR per copy
    expect(html.match(/class="qr"/g)).toHaveLength(3);
    expect(html).not.toContain('class="bc"');          // no barcode any more
    expect(html).toContain('Kudal');
    expect(html).toContain('PUNE');
    expect(html).toContain('HDFC BANK LTD kudal');
    expect(html).toContain('Door Delivery');
    expect(html).toContain('BK DATE</b> - 02/02/26');
  });

  it('company address, e-mail and GSTIN only on the first copy; customer care on every copy', () => {
    const html = renderConsignmentNoteHtml(data(), false);
    expect(html.match(/GSTN-27AABCO9027D1ZK/g)).toHaveLength(1);
    expect(html.match(/Customer Care- 9370321219 Email- info@occpllogistics.com/g)).toHaveLength(3);
  });

  it('weight is always the chargeable weight', () => {
    expect(renderConsignmentNoteHtml(data({ chargeableWeight: 2.5, items: [{ weight: 1 }] }), false)).toContain('2.5 Kg');
    expect(weightText(5)).toBe('5 Kg');
  });

  it('paid prints as Cash; amount only for Cash and To Pay', () => {
    expect(paymentLabel('Paid (PAID)')).toBe('Cash');
    expect(paymentLabel('To Pay (TO_PAY)')).toBe('To Pay');
    expect(paymentLabel('To Be Billed (TBB)')).toBe('Credit');
    expect(printedAmount(data({ paymentModeLabel: 'Paid (PAID)' }))).toBe(250);
    expect(printedAmount(data({ paymentModeLabel: 'To Pay (TO_PAY)', toPayCharge: 20 }))).toBe(270);
    expect(printedAmount(data())).toBeNull();
    expect(renderConsignmentNoteHtml(data(), false)).not.toContain('Amount &#8377;');
    expect(renderConsignmentNoteHtml(data(), false)).not.toContain('Collect &#8377;');
    expect(renderConsignmentNoteHtml(data({ collectAmount: 3500 }), false)).toContain('Collect &#8377; 3500.00');
    expect(renderConsignmentNoteHtml(data({ paymentModeLabel: 'Paid (PAID)' }), false)).toContain('Amount &#8377; 250.00');
  });

  it('contents: item descriptions, not the "Package" placeholder', () => {
    expect(itemsText(['Package', 'Cheque books', 'Cheque books'])).toBe('Cheque books');
    expect(itemsText(['Package'])).toBeNull();
    expect(bookingDateShort('2026-11-28T09:22:52Z')).toBe('28/11/26');
  });

  it('prints the website and the email on the letterhead and the customer care line', () => {
    const html = renderConsignmentNoteHtml(data({ companyWebsite: 'www.occpllogistics.com' }), false);
    expect(html).toContain('<u>info@occpllogistics.com</u>');
    expect(html).toContain('<div>www.occpllogistics.com</div>');
    expect(html).toContain('Email- info@occpllogistics.com');
    expect(html).toContain('Web- www.occpllogistics.com');
    expect(renderConsignmentNoteHtml(data(), false)).not.toContain('Web-');
  });
});
