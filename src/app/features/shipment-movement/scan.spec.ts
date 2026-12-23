import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { Scan, awbOf, destinationOf } from './scan';

describe('Scan', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));
  const make = () => TestBed.createComponent(Scan).componentInstance as unknown as Record<string, any>;
  const s = (id: string, o: Record<string, unknown> = {}) => ({ id, shipmentNumber: id.toUpperCase(), trackingNumber: 'T' + id, nextLocationId: 'br2',
    deliveryBranchId: 'br2', status: 'BOOKED', receiverName: 'R ' + id, createdDate: '2026-11-24T10:00:00Z', ...o });

  it('leaves for the next stop, else the delivery branch', () => {
    expect(destinationOf({ nextLocationId: 'hub', deliveryBranchId: 'br2' })).toBe('hub');
    expect(destinationOf({ nextLocationId: null, deliveryBranchId: 'br2' })).toBe('br2');
    expect(destinationOf({ nextLocationId: null, deliveryBranchId: null })).toBeNull();
  });

  it('the scan box is empty after every scan, so two quick scans are two shipments', () => {
    const f = TestBed.createComponent(Scan);
    const c = f.componentInstance as unknown as Record<string, any>;
    f.detectChanges();
    c['loading'].set(false);
    c['lists'].set({ out: [s('a'), s('b')], in: [], del: [], drs: [], man: [] });
    c['tab'].set('out');
    f.detectChanges();
    const box = f.nativeElement.querySelector('#sc-scan') as HTMLInputElement;
    // A barcode gun types and presses Enter before the page redraws.
    const gun = (v: string) => { box.value += v; box.dispatchEvent(new Event('input')); box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); };
    gun('A');
    expect(box.value).toBe('');
    gun('B');
    expect(box.value).toBe('');
    expect([...c['selected']()]).toEqual(['a', 'b']);
  });

  it('DRS Delivery Boy is a search box: only a name picked from the list sets the delivery boy', () => {
    const f = TestBed.createComponent(Scan);
    const c = f.componentInstance as unknown as Record<string, any>;
    c['users'].set([{ value: 'u1', label: 'Ramesh Patil' }, { value: 'u2', label: 'Suresh More' }]);
    c['drsCoLoaderId'].set('cl1');
    c['boyCtl'].setValue('Sur');            // typed, not picked
    expect(c['deliveryUserId']()).toBe('');
    c['boyCtl'].setValue('u2');             // picked from the list
    expect(c['deliveryUserId']()).toBe('u2');
    expect(c['drsCoLoaderId']()).toBe('cl1');  // like a manifest: the co-loader is an optional extra
    c['pickCoLoader']('cl2');
    f.detectChanges();
    expect(c['deliveryUserId']()).toBe('u2');
    expect(c['boyCtl'].value).toBe('u2');   // the delivery boy stays
  });

  it('Generate DRS lists the vendors; a vendor may take the run alone or with a delivery boy and co-loader', () => {
    const f = TestBed.createComponent(Scan);
    const c = f.componentInstance as unknown as Record<string, any>;
    const http = TestBed.inject(HttpTestingController);
    const printDrs = vi.spyOn(c as any, 'printDrs').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    c['branchId'] = 'br1';
    c['branchNames'].set(new Map([['v1', 'Shree Vendor (SHV)']]));
    c['vendorOpts'].set([{ value: 'v1', label: 'Shree Vendor (SHV)' }]);
    c['lists'].set({ out: [], in: [], del: [s('a', { status: 'IN_SCAN' })], drs: [], man: [] });
    c['tab'].set('del');
    c['selected'].set(new Set(['a']));
    c['generateDrs'](true);
    expect(c['actionError']()).toContain('vendor');          // nobody chosen yet
    c['drsVendorCtl'].setValue('v1');
    c['generateDrs'](true);
    const req = http.match((r) => r.url.includes('out-for-delivery'));
    expect(req.length).toBe(1);
    expect(req[0].request.body).toMatchObject({ deliveryUserId: null, coLoaderId: null, vendorBranchId: 'v1' });
    req[0].flush({ data: { drsNumber: 'D7', successCount: 1, failureCount: 0, results: [{ reference: 'A', success: true }] } });
    const run = printDrs.mock.calls[0][0] as any;
    expect(run.vendorBranchId).toBe('v1');
    expect(c['deliveryByLabel'](run)).toBe('Shree Vendor (SHV) (vendor)');   // as printed on the DRS
    c['drsRuns'].set([run, { ...run, drsNumber: 'D8', vendorBranchId: null, deliveryUserId: 'u1' }]);
    c['drsWho'].set('v:v1');
    expect(c['drsRows']().map((d: any) => d.drsNumber)).toEqual(['D7']);
    c['pickBoy']('u1');
    expect(c['drsVendorId']()).toBe('v1');                    // optional extras: picking a boy keeps the vendor
    c['users'].set([{ value: 'u1', label: 'Ramesh Patil' }]);
    c['coLoaderOpts'].set([{ value: 'cl1', label: 'Atul Travels' }]);
    expect(c['deliveryByLabel']({ ...run, deliveryUserId: 'u1', coLoaderId: 'cl1' }))
      .toBe('Ramesh Patil / Atul Travels (co-loader) / Shree Vendor (SHV) (vendor)');
    open.mockRestore();
  });

  it('Scan → DRS With Forwarder No.: every AWB needs its number, sent with the DRS', () => {
    const c = make();
    const http = TestBed.inject(HttpTestingController);
    c['lists'].set({ out: [], in: [], del: [s('a', { status: 'IN_SCAN' }), s('b', { status: 'IN_SCAN' })], drs: [], man: [] });
    c['tab'].set('del');
    c['selected'].set(new Set(['a', 'b']));
    c['drsCoLoaderId'].set('cl1');
    c['drsWithFwd'].set(true);
    c['setDrsFwd']('a', ' FW-1 ');
    c['generateDrs']();
    expect(c['actionError']()).toContain('for B.');         // b (Shipment No. B) has no number yet: nothing is sent
    http.match(() => true).forEach((r) => expect(r.request.url).not.toContain('out-for-delivery'));
    c['setDrsFwd']('b', 'FW-2');
    c['generateDrs']();
    const req = http.match((r) => r.url.includes('out-for-delivery'));
    expect(req.length).toBe(1);
    expect(req[0].request.body.forwarderNumbers).toEqual({ a: 'FW-1', b: 'FW-2' });
    expect(req[0].request.body.coLoaderId).toBe('cl1');
  });

  it('Save DRS only saves: no print window and nothing printed; Save & Print DRS prints the new DRS', () => {
    const c = make();
    const http = TestBed.inject(HttpTestingController);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const printDrs = vi.spyOn(c as any, 'printDrs').mockImplementation(() => {});
    c['lists'].set({ out: [], in: [], del: [s('a', { status: 'IN_SCAN' })], drs: [], man: [] });
    c['tab'].set('del');
    c['selected'].set(new Set(['a']));
    c['drsCoLoaderId'].set('cl1');
    c['branchId'] = 'br1';
    c['generateDrs'](false);
    expect(open).not.toHaveBeenCalled();
    http.match((r) => r.url.includes('out-for-delivery'))[0].flush({ data: { drsNumber: 'D1', successCount: 1, failureCount: 0, results: [{ reference: 'A', success: true }] } });
    expect(printDrs).not.toHaveBeenCalled();

    c['selected'].set(new Set(['a']));
    c['generateDrs'](true);
    expect(open).toHaveBeenCalledTimes(1);
    http.match((r) => r.url.includes('out-for-delivery'))[0].flush({ data: { drsNumber: 'D2', successCount: 1, failureCount: 0, results: [{ reference: 'A', success: true }] } });
    expect(printDrs).toHaveBeenCalledTimes(1);
    open.mockRestore();
  });

  it('a manifest saved without printing is not printed', () => {
    const c = make();
    const printManifest = vi.spyOn(c as any, 'printManifest').mockImplementation(() => {});
    c['onAssigned']({ text: 'saved', manifest: { id: 'm1' }, print: false, printWindow: null });
    expect(printManifest).not.toHaveBeenCalled();
    c['onAssigned']({ text: 'saved', manifest: { id: 'm1' }, print: true, printWindow: null });
    expect(printManifest).toHaveBeenCalledTimes(1);
  });

  it('Pending Inscan shows the branch that out-scanned the parcel', () => {
    const c = make();
    c['branchNames'].set(new Map([['br-pune', 'PUNE (PUN)']]));
    c['thcFrom'].set(new Map([['m1', 'br-pune']]));
    expect(c['outscanFrom']({ manifestId: 'm1' })).toBe('PUNE (PUN)');
    expect(c['outscanFrom']({ manifestId: null })).toBe('—');
    expect(c['outscanFrom']({ manifestId: 'unknown' })).toBe('—');
  });

  it('DRS and Manifest lists show FWD No only when a forwarder number was added', () => {
    const f = TestBed.createComponent(Scan);
    const c = f.componentInstance as unknown as Record<string, any>;
    const run = { deliveryUserId: null, coLoaderId: 'c1', deliveryBranchId: 'b', runDate: '2026-12-01', drsNumber: 'D9', shipmentCount: 2, deliveredCount: 0, pendingCount: 2 };
    const row = (n: string, fwd: string | null) => ({ shipmentId: n, shipmentNumber: n.toUpperCase(), trackingNumber: n, receiverName: 'R', receiverAddress: 'A',
      receiverContact: '9', paymentModeId: 'p', netAmount: 0, status: 'OUT_FOR_DELIVERY', forwarderNumber: fwd });
    c['drsRuns'].set([run]);
    c['tab'].set('drs');
    c['drsOpen'].set({ [c['drsKey'](run)]: { shipments: [row('a', null), row('b', null)] } });
    f.detectChanges();
    let el = f.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('FWD No');                     // none added: no column
    c['drsOpen'].set({ [c['drsKey'](run)]: { shipments: [row('a', 'DTDC-1'), row('b', null)] } });
    f.detectChanges();
    el = f.nativeElement as HTMLElement;
    expect(Array.from(el.querySelectorAll('th')).some((th) => th.textContent?.trim() === 'FWD No')).toBe(true);
    expect(Array.from(el.querySelectorAll('[data-fwd]')).map((td) => td.textContent?.trim())).toEqual(['DTDC-1', '—']);
    expect(el.querySelector('[data-drs-fwd-count]')?.textContent).toContain('1/2');
  });

  it('Pending Outscan opens the Assign dialog; DRS and Manifest tabs count their runs and sheets', () => {
    const c = make();
    c['openAssign']();
    expect(c['actionError']()).toContain('No parcels');
    c['lists'].set({ out: [s('a')], in: [], del: [], drs: [], man: [] });
    c['openAssign']();
    expect(c['assignOpen']()).toBe(true);
    c['drsRuns'].set([{ deliveryUserId: 'u1', coLoaderId: null, deliveryBranchId: 'b', runDate: '2026-11-26', drsNumber: 'D1', shipmentCount: 2, deliveredCount: 1, pendingCount: 1 },
      { deliveryUserId: null, coLoaderId: 'c1', deliveryBranchId: 'b', runDate: '2026-11-26', drsNumber: 'D2', shipmentCount: 1, deliveredCount: 0, pendingCount: 1 }]);
    expect(c['countOf']('drs')).toBe(2);
    c['drsWho'].set('c:c1');
    expect(c['drsRows']().map((d: any) => d.drsNumber)).toEqual(['D2']);
    c['sheets'].set([{ id: 'm1', coLoaderId: 'c1' }, { id: 'm2', coLoaderId: null }]);
    c['manCoLoader'].set('c1');
    expect(c['manRows']().map((m: any) => m.id)).toEqual(['m1']);
  });

  it('Pending Outscan also lists what was in-scanned here (DRS or manifest on), not a return to sender', () => {
    const c = make();
    c['branchId'] = 'me';
    c['reload']();
    const http = TestBed.inject(HttpTestingController);
    const page = (content: unknown[]) => ({ success: true, data: { content, page: 0, size: 200, totalElements: content.length, totalPages: 1 } });
    for (const r of http.match(() => true)) {
      const p = r.request.params;
      if (r.request.url.endsWith('/shipments') && p.get('status') === 'IN_SCAN' && p.get('currentLocationId') === 'me') {
        r.flush(page([s('i1', { status: 'IN_SCAN', createdDate: '2026-11-25T10:00:00Z' }), s('r1', { status: 'IN_SCAN', rto: true })]));
      } else if (r.request.url.endsWith('/shipments') && p.getAll('status')?.includes('BOOKED')) {
        r.flush(page([s('b1')]));
      } else if (r.request.url.endsWith('/shipments') || r.request.url.endsWith('/manifests')) {
        r.flush(page([]));
      } else if (r.request.url.endsWith('/drs')) {
        r.flush({ success: true, data: [] });
      } // other lookups (branches, vehicles, users) are not this test's business: left unanswered
    }
    expect(c['lists']().out.map((x: { id: string }) => x.id)).toEqual(['i1', 'b1']); // newest booking first; r1 (return) left out
  });

  it('Pending Outscan: a scanned AWB that is not pending stays in a Not added list with why (e.g. not in-scanned yet)', () => {
    const c = make();
    c['branchId'] = 'me';
    c['lists'].set({ out: [s('a')], in: [], del: [], drs: [], man: [] });
    c['setTab']('out');
    const http = TestBed.inject(HttpTestingController);
    c['scanText'].set('P900'); c['scanOne']();
    for (const r of http.match((r) => r.url.endsWith('/shipments') && r.params.get('search') === 'P900')) {
      r.flush({ success: true, data: { content: [{ id: 'p', shipmentNumber: 'P900', trackingNumber: 'P900', bookingBranchId: 'kot',
        status: 'DISPATCHED', nextLocationId: 'me' }], page: 0, size: 5, totalElements: 1, totalPages: 1 } });
    }
    expect(c['notAdded']()).toHaveLength(1);
    expect(c['notAdded']()[0].reason).toContain('Not in-scanned yet');
    c['scanText'].set('ta'); c['scanOne']();                 // a pending one is selected, not listed
    expect(c['notAdded']()).toHaveLength(1);
  });

  it('a scanned AWB or tracking number selects that row; others are explained', () => {
    const c = make();
    c['lists'].set({ out: [s('a')], in: [], del: [], drs: [], man: [] });
    c['scanText'].set('ta'); c['scanOne']();
    expect(c['selected']().has('a')).toBe(true);
    c['scanText'].set('A'); c['scanOne']();
    expect(c['scanError']()).toContain('already selected');
    c['scanText'].set('ZZZ'); c['scanOne']();
    expect(c['scanError']()).toContain('not in Pending Outscan');
  });

  it('Pending Delivery splits the selection into DRS (inscanned) and Update Delivery (out for delivery)', () => {
    const c = make();
    c['lists'].set({ out: [], in: [], del: [s('i', { status: 'IN_SCAN' }), s('o', { status: 'OUT_FOR_DELIVERY' })], drs: [], man: [] });
    c['tab'].set('del');
    c['selected'].set(new Set(['i', 'o']));
    expect(c['selectedInscanned']().map((x: any) => x.id)).toEqual(['i']);
    expect(c['selectedOut']().map((x: any) => x.id)).toEqual(['o']);
  });
});

describe('awbOf (DRS / manifest print AWB column)', () => {
  it('prints the shipment number, not the tracking number', () => {
    expect(awbOf({ trackingNumber: '26110000029', shipmentNumber: 'TEST_BR-000014' })).toBe('TEST_BR-000014');
  });
  it('falls back to the tracking number when a row has no shipment number', () => {
    expect(awbOf({ trackingNumber: '26110000029', shipmentNumber: null })).toBe('26110000029');
  });


});

describe('Scan: DRS and Manifest tabs', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  it('DRS tab: a Self DRS shows "Verify & Print", which records who verified it, then prints; others show "Print"', () => {
    const f = TestBed.createComponent(Scan);
    const c = f.componentInstance as unknown as Record<string, any>;
    const run = (n: string, selfMade: boolean) => ({ deliveryUserId: 'u1', coLoaderId: null, deliveryBranchId: 'b', runDate: '2026-12-01',
      drsNumber: n, shipmentCount: 1, deliveredCount: 0, pendingCount: 1, selfMade });
    c['drsRuns'].set([run('SELF1', true), run('DESK1', false)]);
    c['tab'].set('drs');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const card = (n: string) => el.querySelector(`[aria-label="DRS ${n}"]`)!;
    expect(card('SELF1').querySelector('[data-verify-print]')?.textContent).toContain('Verify & Print');
    expect(card('DESK1').querySelector('[data-verify-print]')).toBeNull();
    expect(card('DESK1').querySelector('[aria-label="Print DESK1"]')?.textContent).toContain('Print');
    const print = vi.spyOn(c as any, 'printDrs').mockImplementation(() => undefined);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    (card('SELF1').querySelector('[data-verify-print]') as HTMLButtonElement).click();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne((r) => r.url.endsWith('/drs/SELF1/verify'));
    expect(req.request.method).toBe('POST');
    req.flush({ success: true, data: { verifiedBy: 'me', verifiedByName: 'Priya Desk', verifiedAt: '2026-12-12T06:30:00Z' } });
    expect(print).toHaveBeenCalledWith(expect.objectContaining({ drsNumber: 'SELF1', verifiedByName: 'Priya Desk' }), null);
    f.detectChanges();
    // Verified: the card says who, and the button is a plain Print again.
    expect(card('SELF1').querySelector('[data-verified-by]')?.textContent).toContain('Priya Desk');
    expect(card('SELF1').querySelector('[data-verify-print]')).toBeNull();
    expect(card('SELF1').querySelector('[aria-label="Print SELF1"]')).not.toBeNull();
    open.mockRestore();
  });

  it('DRS tab: a run with every shipment delivered is not listed; 20 cards a page, the next 20 on scrolling to the bottom', () => {
    const f = TestBed.createComponent(Scan);
    const c = f.componentInstance as unknown as Record<string, any>;
    const run = (n: number, pending: number) => ({ deliveryUserId: 'u1', coLoaderId: null, deliveryBranchId: 'b', runDate: '2026-12-01',
      drsNumber: 'DRS' + n, shipmentCount: 3, deliveredCount: 3 - pending, pendingCount: pending });
    c['drsRuns'].set([run(1, 0), run(2, 2), ...Array.from({ length: 30 }, (_, i) => run(100 + i, 1))]);
    expect(c['drsRows']().some((d: any) => d.drsNumber === 'DRS1')).toBe(false);   // all delivered: gone
    expect(c['countOf']('drs')).toBe(31);
    expect(c['drsPage']()).toHaveLength(20);
    const el = { scrollTop: 0, clientHeight: 500, scrollHeight: 1000 };
    c['onCardsScroll']({ target: el }, c['drsRows']().length);
    expect(c['drsPage']()).toHaveLength(20);                                       // not at the bottom
    el.scrollTop = 480;
    c['onCardsScroll']({ target: el }, c['drsRows']().length);
    expect(c['drsPage']()).toHaveLength(31);
  });

  it('Manifest tab: asks only for open manifests (created or dispatched), never the received ones; 20 a page', () => {
    const c = TestBed.createComponent(Scan).componentInstance as unknown as Record<string, any>;
    c['branchId'] = 'me';
    c['reload']();
    const http = TestBed.inject(HttpTestingController);
    const reqs = http.match((r) => r.url.endsWith('/manifests'));
    const asked = reqs.map((r) => `${r.request.params.get('bookingBranchId') ? 'sent' : 'in'}:${r.request.params.get('status')}`);
    expect(asked).toEqual(expect.arrayContaining(['sent:CREATED', 'sent:DISPATCHED', 'in:DISPATCHED']));
    expect(asked.some((a) => a.endsWith('COMPLETED') || a.endsWith('null'))).toBe(false);
    c['sheets'].set(Array.from({ length: 25 }, (_, i) => ({ id: 'm' + i, coLoaderId: null })));
    expect(c['manPage']()).toHaveLength(20);
    c['moreCards'](25);
    expect(c['manPage']()).toHaveLength(25);
  });

  it('Manifest tab: filters by branch or vendor, and by vehicle number however it is typed', () => {
    const f = TestBed.createComponent(Scan);
    const c = f.componentInstance as unknown as Record<string, any>;
    f.detectChanges();
    c['branchNames'].set(new Map([['me', 'Pune (PN)'], ['b1', 'Mumbai (MB)'], ['b2', 'Nashik (NK)'], ['v1', 'Shree (SH)']]));
    c['vendorOpts'].set([{ value: 'v1', label: 'Shree (SH)' }]);
    c['vehicles'].set([{ value: 'x1', label: 'MH12AB1234' }, { value: 'x2', label: 'MH 14 CD 9' }]);
    const m = (id: string, o: Record<string, unknown>) => ({ id, manifestNumber: id, status: 'CREATED', bookingBranchId: 'me', deliveryBranchId: null,
      shipmentCount: 1, totalPackages: 1, totalWeight: 1, ...o });
    c['sheets'].set([m('m1', { deliveryBranchId: 'b1', vehicleId: 'x1' }), m('m2', { deliveryBranchId: 'b2', vendorBranchId: 'v1', vehicleId: 'x2' }), m('m3', { vendorBranchId: 'v1' })]);
    c['incoming'].set([m('i1', { bookingBranchId: 'b2', deliveryBranchId: 'me', status: 'DISPATCHED', vehicleId: 'x1' })]);
    c['tab'].set('man');
    c['loading'].set(false);
    f.detectChanges();
    const ids = () => c['manRows']().map((x: any) => x.id);
    expect(ids()).toEqual(['m1', 'm2', 'm3']);
    expect(c['manBranchOpts']().map((o: any) => o.label)).toEqual(['Mumbai (MB)', 'Nashik (NK)', 'Shree (SH) (vendor)']);
    c['manBranchCtl'].setValue('v1');
    expect(ids()).toEqual(['m2', 'm3']);
    c['manBranchCtl'].setValue('b1');
    expect(ids()).toEqual(['m1']);
    c['manView'].set('in');                      // nothing from Mumbai: the pick still shows, with Clear
    expect(ids()).toEqual([]);
    expect(c['manBranchOpts']().map((o: any) => o.value)).toEqual(['b1', 'b2']);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('No manifest here matches these filters.');
    (f.nativeElement.querySelector('#sc-man-clear') as HTMLButtonElement).click();
    expect(ids()).toEqual(['i1']);
    c['manBranchCtl'].setValue('b2');            // Incoming goes by the branch it came from
    expect(ids()).toEqual(['i1']);
    c['clearManFilters']();
    c['manView'].set('sent');
    f.detectChanges();
    const box = f.nativeElement.querySelector('#sc-man-vehicle') as HTMLInputElement;
    box.value = 'mh14-cd'; box.dispatchEvent(new Event('input'));
    expect(ids()).toEqual(['m2']);
    box.value = '1234'; box.dispatchEvent(new Event('input'));
    expect(ids()).toEqual(['m1']);
    box.value = ' - '; box.dispatchEvent(new Event('input'));
    expect(ids()).toEqual(['m1', 'm2', 'm3']);
  });

});
