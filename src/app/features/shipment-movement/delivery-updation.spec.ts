import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { DeliveryUpdation } from './delivery-updation';
import { ShipmentMovementService } from './shipment-movement.service';

const EMPTY_PAGE = { content: [], totalElements: 0, totalPages: 0, number: 0, size: 20 };
const DRS = { drsNumber: 'DRS-0042', runDate: '2026-11-28', deliveryUserId: 'u-1', deliveryBranchId: 'b-1', coLoaderId: null,
  shipmentCount: 3, deliveredCount: 0, pendingCount: 3 };
const row = (id: string, awb: string, status = 'OUT_FOR_DELIVERY') =>
  ({ shipmentId: id, trackingNumber: awb, receiverName: 'HDFC BANK LTD', status });

function create() {
  const movement = {
    userOptions: vi.fn(() => of([{ id: 'u-1', label: 'Manas Bhalerao' }])),
    deliveryUpdation: vi.fn(() => of(EMPTY_PAGE)),
    listDrs: vi.fn(() => of([DRS])),
    drsDetail: vi.fn(() => of({ ...DRS, shipments: [row('s-1', '708001'), row('s-2', '708002'), row('s-3', '708003'), row('s-4', '708004', 'DELIVERED')] })),
    deliver: vi.fn(() => of({})),
    markUndelivered: vi.fn(() => of({})),
    returnToSender: vi.fn(() => of({})),
    uploadPodFile: vi.fn(() => of({ url: 'https://pod/photo.jpg' }))
  };
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: ShipmentMovementService, useValue: movement }] });
  const fixture = TestBed.createComponent(DeliveryUpdation);
  fixture.detectChanges();
  const c = fixture.componentInstance as any;
  c.setTab('drs');
  fixture.detectChanges();
  return { fixture, c, movement, el: fixture.nativeElement as HTMLElement };
}

describe('Delivery Updation → Update DRS (as in the old software)', () => {
  it('lists DRS with DRS ID, DRS Date, Selected Person and View Shipments', () => {
    const { el } = create();
    const heads = Array.from(el.querySelectorAll('thead th')).map((t) => t.textContent!.trim());
    expect(heads).toEqual(['DRS ID', 'DRS Date', 'Selected Person', 'Actions']);
    expect(el.textContent).toContain('DRS-0042');
    expect(el.textContent).toContain('Manas Bhalerao');
    expect(el.textContent).toContain('View Shipments');
  });

  it('Selected Person names the co-loader or vendor when no delivery boy takes the run', () => {
    const { c } = create();
    c.coLoaders.set(new Map([['cl1', 'Fast Movers']]));
    c.vendors.set(new Map([['v1', 'Shree Vendor (SHV)']]));
    expect(c.deliveryBy({ ...DRS, deliveryUserId: null, vendorBranchId: 'v1' })).toBe('Shree Vendor (SHV) (vendor)');
    expect(c.deliveryBy({ ...DRS, deliveryUserId: null, coLoaderId: 'cl1' })).toBe('Fast Movers (co-loader)');
    expect(c.deliveryBy(DRS)).toBe('Manas Bhalerao');
  });

  it('the dialog has only Shipment No, Status and Remarks, with the old status choices', () => {
    const { fixture, c, el } = create();
    c.openDrs(DRS);
    fixture.detectChanges();
    const dlg = el.querySelector('[role="dialog"]')!;
    expect(dlg.textContent).toContain('Update Shipment Statuses for DRS DRS-0042');
    const heads = Array.from(dlg.querySelectorAll('thead th')).map((t) => t.textContent!.trim());
    expect(heads).toEqual(['Shipment No', 'Status', 'Remarks']);
    const options = Array.from(dlg.querySelector('select')!.querySelectorAll('option')).map((o) => o.textContent!.trim());
    expect(options).toEqual(['Select Status', 'Delivered', 'RTO', 'Undelivered']);
    expect(dlg.querySelector('input[placeholder="Enter remarks"]')).toBeTruthy();
    expect(dlg.textContent).toContain('Select Photos');
    expect(dlg.textContent).toContain('Upload Photos');
    expect(dlg.querySelector('input[type=file]')!.hasAttribute('multiple')).toBe(true);
    expect(dlg.textContent).toContain('Cancel');
    expect(dlg.textContent).not.toContain('Received by');
    expect(dlg.textContent).not.toContain('Proof');
  });

  it('Update saves each chosen status: delivered to the consignee, undelivered with the remarks, RTO back to office', () => {
    const { c, movement } = create();
    c.openDrs(DRS);
    const [a, b, d] = c.drsLines();
    a.outcome = 'DELIVERED'; a.remarks = 'Stamp taken';
    b.outcome = 'UNDELIVERED';
    d.outcome = 'RTO'; d.remarks = 'Refused';
    c.saveDrs();
    expect(movement.deliver).toHaveBeenCalledWith(expect.objectContaining({
      shipmentId: 's-1', receiverName: 'HDFC BANK LTD', remarks: 'Stamp taken', proofType: null, deliveredOn: null }));
    expect(movement.markUndelivered).toHaveBeenCalledWith('s-2', 'OTHER', 'Not delivered');
    expect(movement.returnToSender).toHaveBeenCalledWith('s-3', 'Return to office (RTO): Refused');
    expect(c.drsLines().slice(0, 3).every((l: { done: boolean }) => l.done)).toBe(true);
  });

  it('takes several photos at once, uploads each, and sends them all with every delivered shipment', () => {
    const { c, movement } = create();
    let n = 0;
    movement.uploadPodFile.mockImplementation(() => of({ url: `https://pod/${++n}.jpg` }));
    c.openDrs(DRS);
    const img = (name: string) => new File(['x'], name, { type: 'image/jpeg' });
    c.pickDrsPhoto([img('a.jpg'), img('b.jpg'), new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    expect(c.photoFiles().map((f: File) => f.name)).toEqual(['a.jpg', 'b.jpg']);
    expect(c.dialogError()).toContain('notes.txt is not an image');
    c.removePhoto(1);
    c.pickDrsPhoto([img('c.jpg'), img('d.jpg')]);
    c.uploadDrsPhoto();
    expect(movement.uploadPodFile).toHaveBeenCalledTimes(3);
    expect(c.drsPhotoUrls()).toEqual(['https://pod/1.jpg', 'https://pod/2.jpg', 'https://pod/3.jpg']);
    expect(c.photoFiles()).toEqual([]);
    c.drsLines()[0].outcome = 'DELIVERED';
    c.drsLines()[1].outcome = 'DELIVERED';
    c.saveDrs();
    expect(movement.uploadPodFile).toHaveBeenCalledTimes(3);
    for (const id of ['s-1', 's-2']) {
      expect(movement.deliver).toHaveBeenCalledWith(expect.objectContaining({
        shipmentId: id, photoUrl: 'https://pod/1.jpg', morePhotoUrls: ['https://pod/2.jpg', 'https://pod/3.jpg'] }));
    }
  });

  it('keeps to 10 photos for a run', () => {
    const { c } = create();
    c.openDrs(DRS);
    c.pickDrsPhoto(Array.from({ length: 12 }, (_, i) => new File(['x'], `p${i}.jpg`, { type: 'image/jpeg' })));
    expect(c.photoFiles()).toHaveLength(10);
    expect(c.dialogError()).toContain('At most 10 photos: 2 not added');
  });

  it('Upload Photo uploads the DRS photo once; Update attaches it to the delivered shipments', () => {
    const { c, movement } = create();
    c.openDrs(DRS);
    c.pickDrsPhoto([new File(['x'], 'drs.jpg', { type: 'image/jpeg' })] as unknown as FileList);
    c.uploadDrsPhoto();
    expect(movement.uploadPodFile).toHaveBeenCalledTimes(1);
    expect(c.drsPhotoUrls()).toEqual(['https://pod/photo.jpg']);
    c.drsLines()[0].outcome = 'DELIVERED';
    c.drsLines()[1].outcome = 'DELIVERED';
    c.saveDrs();
    expect(movement.uploadPodFile).toHaveBeenCalledTimes(1);
    expect(movement.deliver).toHaveBeenCalledTimes(2);
    expect(movement.deliver).toHaveBeenCalledWith(expect.objectContaining({ shipmentId: 's-2', photoUrl: 'https://pod/photo.jpg' }));
  });

  it('uploads several POD photos and sends all of them with every delivered shipment', () => {
    const { c, movement } = create();
    let n = 0;
    movement.uploadPodFile.mockImplementation(() => of({ url: `https://pod/${++n}.jpg` }));
    c.openDrs(DRS);
    c.pickDrsPhoto(['a', 'b', 'c'].map((x) => new File(['x'], `${x}.jpg`, { type: 'image/jpeg' })) as unknown as FileList);
    c.uploadDrsPhoto();
    expect(movement.uploadPodFile).toHaveBeenCalledTimes(3);
    expect(c.drsPhotoUrls()).toEqual(['https://pod/1.jpg', 'https://pod/2.jpg', 'https://pod/3.jpg']);
    c.drsLines()[0].outcome = 'DELIVERED';
    c.saveDrs();
    expect(movement.deliver).toHaveBeenCalledWith(expect.objectContaining({
      shipmentId: 's-1', photoUrl: 'https://pod/1.jpg', morePhotoUrls: ['https://pod/2.jpg', 'https://pod/3.jpg'] }));
  });

  it('the Delivered tab opens every photo of a delivery', () => {
    const { c } = create();
    const r = { photoUrl: 'https://pod/1.jpg', photoUrls: ['https://pod/1.jpg', 'https://pod/2.jpg'] };
    expect(c.photosOf(r)).toEqual(['https://pod/1.jpg', 'https://pod/2.jpg']);
    expect(c.photosOf({ photoUrl: 'https://pod/1.jpg' })).toEqual(['https://pod/1.jpg']);
    expect(c.photosOf({ photoUrl: null })).toEqual([]);
  });

  it('refuses a photo over 2 MB, as the old software did', () => {
    const { c } = create();
    c.openDrs(DRS);
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' });
    c.pickDrsPhoto([big] as unknown as FileList);
    expect(c.photoFiles()).toEqual([]);
    expect(c.dialogError()).toContain('larger than 2 MB');
  });

  it('Update stays off until a status is chosen; already-delivered rows are not editable', () => {
    const { fixture, c, el } = create();
    c.openDrs(DRS);
    fixture.detectChanges();
    expect(c.drsChosen()).toBe(0);
    expect(el.querySelectorAll('[role="dialog"] select')).toHaveLength(3);
  });
});

describe('Delivery Updation → one shipment delivered without a photo (office override)', () => {
  const ROW = { shipmentId: 's-1', trackingNumber: '708001', shipmentNumber: 'SH-1', receiverName: 'HDFC', status: 'OUT_FOR_DELIVERY' };
  function delivered(extra: Record<string, unknown> = {}) {
    const ctx = create();
    ctx.c.open(ROW);
    Object.assign(ctx.c.form, { outcome: 'DELIVERED', proof: 'DROP', receivedBy: 'Rahul', ...extra });
    ctx.fixture.detectChanges();
    return ctx;
  }

  it('sends the override reason when there is no photo', () => {
    const { c, movement } = delivered({ overrideReason: 'PHONE_BROKEN' });
    c.saveOne();
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect(body.overrideReason).toBe('PHONE_BROKEN');
    expect(body.photoUrl).toBeNull();
  });

  it('Other needs a note', () => {
    const { c, movement } = delivered({ overrideReason: 'OTHER', overrideNote: ' ' });
    c.saveOne();
    expect(movement.deliver).not.toHaveBeenCalled();
    expect(c.dialogError()).toContain('note');
  });

  it('sends no override fields without a reason', () => {
    const { c, movement } = delivered();
    c.saveOne();
    const body = (movement.deliver.mock.calls[0] as any[])[0];
    expect('overrideReason' in body).toBe(false);
  });
});

describe('Delivery Updation → Update DRS: deliver without photo (office override)', () => {
  function twoDelivered() {
    const ctx = create();
    ctx.c.openDrs(DRS);
    ctx.c.drsLines()[0].outcome = 'DELIVERED';
    ctx.c.drsLines()[1].outcome = 'DELIVERED';
    ctx.c.drsLines()[2].outcome = 'RTO';
    return ctx;
  }

  it('bulk deliver without photo sends override', () => {
    const { fixture, c, movement } = twoDelivered();
    c.drsOverrideReason.set('UPLOAD_FAILED');
    c.drsOverrideNote.set(' office scanner down ');
    fixture.detectChanges();
    c.saveDrs();
    expect(movement.deliver).toHaveBeenCalledTimes(2);
    for (const call of movement.deliver.mock.calls as any[][]) {
      expect(call[0]).toEqual(expect.objectContaining({ photoUrl: null, overrideReason: 'UPLOAD_FAILED', overrideNote: 'office scanner down' }));
    }
  });

  it('Other needs note', () => {
    const { c, movement } = twoDelivered();
    c.drsOverrideReason.set('OTHER');
    c.drsOverrideNote.set('  ');
    c.saveDrs();
    expect(movement.deliver).not.toHaveBeenCalled();
    expect(c.dialogError()).toContain('note');
  });

  it('rows with photo send no override', () => {
    const { c, movement } = twoDelivered();
    c.pickDrsPhoto([new File(['x'], 'drs.jpg', { type: 'image/jpeg' })] as unknown as FileList);
    c.uploadDrsPhoto();
    c.drsOverrideReason.set('PHONE_BROKEN');
    c.saveDrs();
    expect(movement.deliver).toHaveBeenCalledTimes(2);
    for (const call of movement.deliver.mock.calls as any[][]) {
      expect(call[0].photoUrl).toBe('https://pod/photo.jpg');
      expect('overrideReason' in call[0]).toBe(false);
    }
  });
});
