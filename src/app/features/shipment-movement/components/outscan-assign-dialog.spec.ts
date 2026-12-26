import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { OutscanAssignDialog } from './outscan-assign-dialog';

describe('Assign Outscan Item', () => {
  const ship = (id: string, qty: number, wt: number) =>
    ({ id, shipmentNumber: id.toUpperCase(), trackingNumber: 'T' + id, toCity: 'Pune', numberOfPackages: qty, actualWeight: wt, chargeableWeight: wt + 1 });
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const f = TestBed.createComponent(OutscanAssignDialog);
    f.componentRef.setInput('pending', [ship('a1', 2, 3.5), ship('b2', 1, 1)]);
    f.componentRef.setInput('preselected', ['a1']);
    f.componentRef.setInput('myBranchId', 'me');
    f.componentRef.setInput('branches', [{ value: 'kot', label: 'Kothrud Branch' }]);
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, http: TestBed.inject(HttpTestingController) };
  };

  it('DRS: Delivery Boy (staff), Co-Loader and Vendor are separate fields; co-loader and vendor are optional extras', () => {
    const { f, c, http } = setup();
    f.componentRef.setInput('users', [{ value: 'u1', label: 'Ramesh Patil' }]);
    f.componentRef.setInput('coLoaders', [{ value: 'cl1', label: 'Fast Movers' }]);
    f.componentRef.setInput('vendors', [{ value: 'v1', label: 'Shree Vendor' }]);
    f.detectChanges();
    expect(c['boyOptions']()).toEqual([{ value: 'u:u1', label: 'Ramesh Patil' }]);   // staff only
    c['boyCtl'].setValue('Ram');
    expect(c['drsBoyId']()).toBe('');                                                  // typed, not picked
    c['boyCtl'].setValue('u:u1');
    expect(c['drsBoyId']()).toBe('u1');
    c['drsCoLoaderCtl'].setValue('cl1');
    c['drsVendorCtl'].setValue('v1');
    expect(c['boyCtl'].value).toBe('u:u1');                                            // nothing clears: like a manifest
    expect(c['drsCoLoaderId']()).toBe('cl1');
    c['setCreate']('drs');
    c['assign']();
    const ofd = http.expectOne((r) => r.url.endsWith('/out-for-delivery'));
    expect(ofd.request.body).toMatchObject({ deliveryUserId: 'u1', coLoaderId: 'cl1', vendorBranchId: 'v1' });
  });

  it('opens on Create = Manifest, Without Forwarder No.; AWBs are checked against Pending Outscan and totalled', () => {
    const { c, http } = setup();
    expect(c['create']()).toBe('manifest');
    expect(c['withFwd']()).toBe(false);
    expect(c['addAwb']('tb2')).toBe(true);
    expect(c['addAwb']('A1')).toBe(false);
    expect(c['awbError']()).toContain('already added');
    expect(c['addAwb']('ZZZ')).toBe(false);
    expect(c['awbError']()).toContain('Checking ZZZ');
    http.expectOne((r) => r.url.endsWith('/shipments') && r.params.get('search') === 'ZZZ').flush({ success: true, data: {
      content: [], page: 0, size: 5, totalElements: 0, totalPages: 0 } });
    expect(c['awbError']()).toContain('No shipment with this number');
    expect(c['totalQty']()).toBe(3);
    expect(c['totalWt']()).toBe(4.5);
  });

  it('the scan box is empty after every scan, so two quick scans are two shipments', () => {
    const { f, c } = setup();
    f.componentRef.setInput('preselected', []);
    c['pickedIds'].set([]);
    f.detectChanges();
    const box = f.nativeElement.querySelector('#as-awb') as HTMLInputElement;
    // A barcode gun types and presses Enter before the page redraws.
    const gun = (v: string) => { box.value += v; box.dispatchEvent(new Event('input')); box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); };
    gun('A1');
    expect(box.value).toBe('');
    gun('B2');
    expect(box.value).toBe('');
    expect(c['pickedIds']()).toEqual(['a1', 'b2']);
    f.detectChanges();
    expect(box.value).toBe('');
  });

  it('Manifest without forwarder no.: saves a draft (Created) with co-loader and bags; nothing is dispatched', () => {
    const { c, http } = setup();
    c['assign']();
    expect(c['error']()).toContain('branch');
    c['branchId'].set('kot'); c['coLoaderId'].set('cl1'); c['bags'].set('3'); c['cdNo'].set(' CD-5512 ');
    c['assign']();
    const create = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/manifests'));
    expect(create.request.body).toMatchObject({ bookingBranchId: 'me', deliveryBranchId: 'kot', shipmentIds: ['a1'] });
    create.flush({ data: { id: 'm1', manifestNumber: 'LS-1' } });
    const draft = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/manifests/m1'));
    expect(draft.request.body).toEqual({ coLoaderId: 'cl1', vendorBranchId: null, vehicleId: null, driverUserId: null, bagsCount: 3, forwardingNumber: 'CD-5512' });
    draft.flush({ data: { id: 'm1', manifestNumber: 'LS-1' } });
    http.expectNone((r) => r.url.endsWith('/dispatch'));
    http.expectNone((r) => r.url.endsWith('/forwarder-numbers'));
  });

  it('With Forwarder No.: ASSIGN waits until every AWB has its number, which goes per shipment', () => {
    const { c, http } = setup();
    c['addAwb']('B2');
    c['branchId'].set('kot');
    c['withFwd'].set(true);
    expect(c['canAssign']()).toBe(false);
    c['setFwd']('a1', ' DT-1 ');
    expect(c['canAssign']()).toBe(false);
    c['setFwd']('b2', 'DT-2');
    expect(c['canAssign']()).toBe(true);
    c['assign']();
    http.expectOne((r) => r.url.endsWith('/manifests')).flush({ data: { id: 'm1', manifestNumber: 'LS-1' } });
    http.expectOne((r) => r.method === 'PATCH').flush({ data: { id: 'm1', manifestNumber: 'LS-1' } });
    const fwd = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/manifests/m1/forwarder-numbers'));
    expect(fwd.request.body).toEqual({ forwarderNumbers: { a1: 'DT-1', b2: 'DT-2' } });
  });

  it('DRS by a co-loader with a vehicle creates the delivery run', () => {
    const { c, http } = setup();
    c['setCreate']('drs');
    expect(c['showFwd']()).toBe(false);   // Without Forwarder No. is the default
    c['assign']();
    expect(c['error']()).toContain('delivery boy');
    c['drsCoLoaderId'].set('cl1'); c['vehicleId'].set('v1');
    c['assign']();
    const ofd = http.expectOne((r) => r.url.endsWith('/out-for-delivery'));
    expect(ofd.request.body).toMatchObject({ shipmentIds: ['a1'], deliveryUserId: null, coLoaderId: 'cl1', vehicleId: 'v1', forwarderNumbers: null });
  });

  it('DRS by a vendor sends the vendor only', () => {
    const { f, c, http } = setup();
    f.componentRef.setInput('vendors', [{ value: 'v1', label: 'Shree Vendor' }]);
    f.detectChanges();
    c['setCreate']('drs');
    c['drsVendorCtl'].setValue('v1');
    c['assign']();
    const ofd = http.expectOne((r) => r.url.endsWith('/out-for-delivery'));
    expect(ofd.request.body).toMatchObject({ deliveryUserId: null, coLoaderId: null, vendorBranchId: 'v1' });
  });

  it('DRS With Forwarder No.: same choice as a manifest; every AWB needs its number, sent with the DRS', () => {
    const { f, c, http } = setup();
    c['setCreate']('drs');
    c['withFwd'].set(true);
    f.detectChanges();
    expect(c['showFwd']()).toBe(true);
    expect((f.nativeElement as HTMLElement).querySelector('#as-fwd-yes')).not.toBeNull();   // the choice shows for DRS too
    c['drsCoLoaderId'].set('cl1');
    c['assign']();
    expect(c['error']()).toContain('forwarder number');
    c['setFwd']('a1', 'CL-55');
    c['assign']();
    const ofd = http.expectOne((r) => r.url.endsWith('/out-for-delivery'));
    expect(ofd.request.body).toMatchObject({ coLoaderId: 'cl1', forwarderNumbers: { a1: 'CL-55' } });
  });

  it('keeps a Not added list: each rejected scan with the reason looked up (not in-scanned yet, already added…)', () => {
    const { f, c, http } = setup();
    expect(c['addAwb']('P900')).toBe(false);
    expect(c['notAdded']()[0]).toMatchObject({ awb: 'P900', reason: 'Checking…' });
    http.expectOne((r) => r.url.endsWith('/shipments') && r.params.get('search') === 'P900').flush({ success: true, data: {
      content: [{ id: 'p', shipmentNumber: 'P900', trackingNumber: 'P900', bookingBranchId: 'kot', status: 'DISPATCHED', nextLocationId: 'me' }],
      page: 0, size: 5, totalElements: 1, totalPages: 1 } });
    expect(c['notAdded']()[0].reason).toContain('Not in-scanned yet');
    expect(c['addAwb']('A1')).toBe(false);                       // preselected: scanned twice
    expect(c['notAdded']().map((n: { awb: string }) => n.awb)).toEqual(['A1', 'P900']);
    f.detectChanges();
    const box = (f.nativeElement as HTMLElement).querySelector('.na')!;
    expect(box.textContent).toContain('Scanned but issue (2)');
    expect(box.textContent).toContain('In-scan it first');
    expect(c['addAwb']('tb2')).toBe(true);                       // a good scan is not listed
    expect(c['notAdded']()).toHaveLength(2);
  });

  it('opening it after ASSIGN shows the AWBs already refused in the Scan box, with their reasons', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const f = TestBed.createComponent(OutscanAssignDialog);
    f.componentRef.setInput('pending', [ship('a1', 1, 1)]);
    f.componentRef.setInput('myBranchId', 'me');
    f.componentRef.setInput('notAddedBefore', [{ awb: 'P900', reason: 'Not in-scanned yet: it is on its way to this branch.', at: 1 }]);
    f.detectChanges();
    const box = (f.nativeElement as HTMLElement).querySelector('.na')!;
    expect(box.textContent).toContain('Scanned but issue (1)');
    expect(box.textContent).toContain('P900');
    expect(box.textContent).toContain('Not in-scanned yet');
  });

  it('wrong and correct numbers mixed: every correct one is added and stays in the list; the wrong ones are listed with why', () => {
    const { f, c, http } = setup();
    // A correct one the loaded list missed (a branch with more pending than one page), then a wrong one, then a listed one.
    expect(c['addAwb']('C3')).toBe(false);
    expect(c['addAwb']('WRONG1')).toBe(false);
    expect(c['addAwb']('B2')).toBe(true);
    http.expectOne((r) => r.params.get('search') === 'C3').flush({ success: true, data: {
      content: [{ id: 'c3', shipmentNumber: 'C3', trackingNumber: 'TC3', status: 'BOOKED', currentLocationId: 'me', numberOfPackages: 1, actualWeight: 2 }],
      page: 0, size: 5, totalElements: 1, totalPages: 1 } });
    http.expectOne((r) => r.params.get('search') === 'WRONG1').flush({ success: true, data: {
      content: [], page: 0, size: 5, totalElements: 0, totalPages: 0 } });
    f.detectChanges();

    const rows = Array.from((f.nativeElement as HTMLElement).querySelectorAll('tr[data-row] td.mono')).map((td) => td.textContent?.trim());
    expect(rows).toEqual(['C3', 'B2', 'A1']);                    // newest on top: found by lookup, scanned, preselected
    expect(c['notAdded']().map((n: { awb: string }) => n.awb)).toEqual(['WRONG1']);
    expect(c['notAdded']()[0].reason).toContain('No shipment with this number');
    expect(c['canAssign']()).toBe(true);
  });

  it('a looked-up shipment at another branch is not added, and says where it is', () => {
    const { c, http } = setup();
    c['addAwb']('D4');
    http.expectOne((r) => r.params.get('search') === 'D4').flush({ success: true, data: {
      content: [{ id: 'd4', shipmentNumber: 'D4', status: 'BOOKED', currentLocationId: 'kot', bookingBranchId: 'kot' }],
      page: 0, size: 5, totalElements: 1, totalPages: 1 } });
    expect(c['picked']().map((s: { id: string }) => s.id)).toEqual(['a1']);
    expect(c['notAdded']()[0].reason).toContain('At Kothrud Branch');
  });

  it('layout: details on the left; on the right, Scanned but issue above and Scanned below, each with its own count', () => {
    const { f, c, http } = setup();
    c['addAwb']('WRONG1');
    http.expectOne((r) => r.params.get('search') === 'WRONG1').flush({ success: true, data: {
      content: [], page: 0, size: 5, totalElements: 0, totalPages: 0 } });
    c['addAwb']('B2');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.side #as-branch')).not.toBeNull();                 // details on the left
    expect(el.querySelector('.side #as-fwd-yes')).not.toBeNull();
    const panes = Array.from(el.querySelectorAll('.main .pane'));
    expect(panes[0].textContent).toContain('Scanned but issue (1)');           // above
    expect(panes[0].textContent).toContain('WRONG1');
    expect(panes[1].textContent).toContain('Scanned (2)');                     // below: A1 (preselected) and B2
    expect(panes[1].textContent).toContain('2 shipment(s) · 3 pcs · 4.5 kg');
    expect(panes[1].textContent).not.toContain('WRONG1');
    expect(el.textContent).toContain('SAVE MANIFEST (2)');
    c['dropIssue']('WRONG1');
    f.detectChanges();
    expect(panes[0].textContent).toContain('No issues');
  });

  it('co-loader and delivery boy: type-to-search once there are more than 25; a short list stays a dropdown', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const f = TestBed.createComponent(OutscanAssignDialog);
    const many = Array.from({ length: 30 }, (_, i) => ({ value: 'cl' + i, label: 'Co-loader ' + i }));
    f.componentRef.setInput('pending', [ship('a1', 1, 1)]);
    f.componentRef.setInput('myBranchId', 'me');
    f.componentRef.setInput('coLoaders', many);
    f.componentRef.setInput('vehicles', [{ value: 'v1', label: 'MH12AB1234' }]);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('#as-coloader input.sel__search')).not.toBeNull();   // 30 co-loaders: search
    expect(el.querySelector('#as-coloader mat-select')).toBeNull();
    const c = f.componentInstance as unknown as Record<string, any>;
    c['coLoaderCtl'].setValue('cl12');
    expect(c['coLoaderId']()).toBe('cl12');                                  // the pick is what saving reads
    c['setCreate']('drs');
    f.detectChanges();
    expect(el.querySelector('#as-boy input')).not.toBeNull();                 // delivery boy: always type-to-search
    expect(el.querySelector('#as-drs-veh mat-select')).not.toBeNull();        // one vehicle: a plain dropdown
  });

  it('Save only: no print window, emits print=false; Save & Print opens the print window at the click', () => {
    const { c, http } = setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const done: any[] = []; c['done'].subscribe((e: any) => done.push(e));
    c['branchId'].set('kot');
    c['assign'](false);
    expect(open).not.toHaveBeenCalled();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/manifests')).flush({ data: { id: 'm1', manifestNumber: 'LS-1' } });
    http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/manifests/m1')).flush({ data: { id: 'm1', manifestNumber: 'LS-1' } });
    expect(done.at(-1)).toMatchObject({ print: false, printWindow: null });

    c['assign'](true);
    expect(open).toHaveBeenCalledTimes(1);
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/manifests')).flush({ data: { id: 'm2', manifestNumber: 'LS-2' } });
    http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/manifests/m2')).flush({ data: { id: 'm2', manifestNumber: 'LS-2' } });
    expect(done.at(-1)).toMatchObject({ print: true });
    open.mockRestore();
  });

  it('shows both Save and Save & Print buttons', () => {
    const { f } = setup();
    const text = (f.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('SAVE MANIFEST (1)');
    expect(text).toContain('SAVE & PRINT (1)');
  });

  it('Manifest names a vendor separately from the co-loader', () => {
    const { f, c, http } = setup();
    f.componentRef.setInput('vendors', [{ value: 'v1', label: 'Shree Vendor' }]);
    f.detectChanges();
    c['branchId'].set('kot'); c['coLoaderId'].set('cl1'); c['vendorId'].set('v1');
    c['assign']();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/manifests')).flush({ success: true, data: { id: 'm1', manifestNumber: 'MFT-1' } });
    const draft = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/manifests/m1'));
    expect(draft.request.body).toMatchObject({ coLoaderId: 'cl1', vendorBranchId: 'v1' });
  });
});
