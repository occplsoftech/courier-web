import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ManifestEditDialog } from './manifest-edit-dialog';

describe('Edit Manifest (draft)', () => {
  const ship = (id: string, fwd: string | null = null) =>
    ({ id, shipmentNumber: id.toUpperCase(), trackingNumber: 'T' + id, toCity: 'Pune', numberOfPackages: 1, actualWeight: 2, chargeableWeight: 2, forwarderNumber: fwd });
  const setup = (rows: unknown[], startDispatch = false) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(ManifestEditDialog);
    f.componentRef.setInput('manifest', { id: 'm1', manifestNumber: 'MFT-1', deliveryBranchId: 'pun', coLoaderId: 'cl1', vehicleId: null,
      driverUserId: null, bagsCount: 2, status: 'CREATED' });
    f.componentRef.setInput('pending', [ship('c3')]);
    f.componentRef.setInput('startDispatch', startDispatch);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.url.endsWith('/manifests/m1/shipments')).flush({ data: rows });
    return { f, c: f.componentInstance as unknown as Record<string, any>, http };
  };

  it('opens With Forwarder No. when an AWB already has one; Dispatch waits for every number', () => {
    const { c } = setup([ship('a1', 'DT-1'), ship('b2')]);
    expect(c['withFwd']()).toBe(true);
    expect(c['canDispatch']()).toBe(false);
    c['setFwd']('b2', 'DT-2');
    expect(c['canDispatch']()).toBe(true);
    expect(c['bags']()).toBe('2');
  });

  it('scanning a Pending Outscan AWB adds it to the manifest; Remove sends one back', () => {
    const { c, http } = setup([ship('a1')]);
    c['addAwb']('tc3');
    const add = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/manifests/m1/shipments'));
    expect(add.request.body).toEqual({ shipmentIds: ['c3'] });
    c['addAwb']('A1');
    expect(c['awbError']()).toContain('already on this manifest');
    c['remove']({ id: 'a1' });
    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/manifests/m1/shipments/a1'));
  });

  it('lists the shipments as on create: issues in their own pane, the latest scan on top', () => {
    const { f, c, http } = setup([ship('a1'), ship('b2')]);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const order = () => Array.from(el.querySelectorAll('.pane--ok [data-row]')).map((r) => r.getAttribute('data-row'));
    expect(order()).toEqual(['a1', 'b2']);
    expect(el.querySelector('.pane--issue')!.textContent).toContain('Scanned but issue (0)');
    c['addAwb']('c3');
    http.expectOne((r) => r.method === 'POST').flush({ data: {} });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/manifests/m1/shipments')).flush({ data: [ship('a1'), ship('b2'), ship('c3')] });
    f.detectChanges();
    expect(order()).toEqual(['c3', 'a1', 'b2']);
    expect(el.querySelector('.pane--ok')!.textContent).toContain('3 shipment(s) · 3 pcs · 6 kg');
    c['addAwb']('A1');
    f.detectChanges();
    expect(el.querySelector('.pane--issue')!.textContent).toContain('Already on this manifest');
  });

  it('the scan box is empty after a scan', () => {
    const { f } = setup([ship('a1')]);
    f.detectChanges();
    const box = f.nativeElement.querySelector('#me-awb') as HTMLInputElement;
    // A barcode gun types and presses Enter before the page redraws.
    const gun = (v: string) => { box.value += v; box.dispatchEvent(new Event('input')); box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); };
    gun('C3');
    expect(box.value).toBe('');
  });

  const flushAsk = (http: HttpTestingController, blocked = false) => {
    // Opening the confirm step saves the draft, then prices the manifest.
    http.expectOne((r) => r.method === 'PATCH').flush({ data: {} });
    http.expectOne((r) => r.method === 'PUT').flush({ data: null });
    const est = http.expectOne((r) => r.url.endsWith('/manifests/m1/cost-estimate'));
    expect(est.request.params.get('coLoaderId')).toBe('cl1');
    est.flush({ data: { pricedOn: '2026-12-12', blocked, legs: [{ leg: 'LINEHAUL', role: 'CO_LOADER', partnerName: 'Shree Cargo',
      billingPartner: true, taxable: 900, gst: 0, problems: blocked ? 1 : 0,
      lines: [{ ref: 'MFT-1', taxable: 900, gst: 0, problem: blocked ? 'No co-loader rate for Pune' : null, fixed: false }] }] } });
  };

  it('Dispatch saves the trip details and numbers, then dispatches with them', () => {
    const { f, c, http } = setup([ship('a1', 'DT-1')], true);
    expect(c['confirming']()).toBe(true);
    flushAsk(http);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Partner cost about ₹900.00 before GST');
    c['seal'].set(' S-77 ');
    c['cdNo'].set(' CD-5512 ');
    c['mode'].set('ROAD');
    c['dispatch']();
    const patch = http.expectOne((r) => r.method === 'PATCH');
    expect(patch.request.body).toEqual({ coLoaderId: 'cl1', vendorBranchId: null, vehicleId: null, driverUserId: null, bagsCount: 2, forwardingNumber: 'CD-5512' });
    patch.flush({ data: {} });
    http.expectOne((r) => r.method === 'PUT').flush({ data: null });
    const d = http.expectOne((r) => r.url.endsWith('/dispatch'));
    expect(d.request.body).toMatchObject({ manifestId: 'm1', coLoaderId: 'cl1', forwardingNumber: 'CD-5512', bagsCount: 2, sealNumber: 'S-77', transportMode: 'ROAD', vendorPickup: false });
  });

  it('an unpriced parcel keeps the manifest from leaving', () => {
    const { f, http } = setup([ship('a1', 'DT-1')], true);
    flushAsk(http, true);
    f.detectChanges();
    const text = f.nativeElement.textContent as string;
    expect(text).toContain('1 parcel has no rate');
    expect(text).toContain('No co-loader rate for Pune');
    const buttons = [...f.nativeElement.querySelectorAll('app-button')] as HTMLElement[];
    const go = buttons.filter((b) => b.textContent?.includes('DISPATCH')).pop()!;
    expect(go.querySelector('button')!.disabled).toBe(true);
  });

  it('names a Pickup-Delivery Partner destination instead of calling it Direct delivery', () => {
    const { f, c } = setup([ship('a1')]);
    expect(c['toLabel']()).toBe('the delivery branch');
    f.componentRef.setInput('vendors', [{ value: 'pun', label: 'Nagpur Express (NAG-PDP)' }]);
    expect(c['toLabel']()).toBe('Nagpur Express (NAG-PDP)');
    f.componentRef.setInput('branches', [{ value: 'pun', label: 'Pune Hub (PUN)' }]);
    expect(c['toLabel']()).toBe('Pune Hub (PUN)');
    f.componentRef.setInput('manifest', { id: 'm1', manifestNumber: 'MFT-1', deliveryBranchId: null, status: 'CREATED' });
    expect(c['toLabel']()).toBe('Direct delivery');
  });
});
