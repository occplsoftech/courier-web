import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { errorInterceptor } from '@core/interceptors/error.interceptor';
import { NotificationService } from '@core/services/notification.service';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { ShipmentMovementService } from './shipment-movement.service';

/** Dispatch -> In Scan -> Out For Delivery -> Deliver — each a POST to its own
 *  /shipment-movement sub-route, mirroring ShipmentMovementController one-to-one. Out
 *  Scan is no longer a separate step (V20) — see ManifestService.create instead. */
describe('ShipmentMovementService', () => {
  const base = environment.apiBaseUrl;
  let service: ShipmentMovementService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ShipmentMovementService, provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(ShipmentMovementService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('dispatches a manifest with the vehicle and driver', () => {
    service.dispatch({ manifestId: 'mft-1', vehicleId: 'veh-1', driverUserId: 'usr-1' }).subscribe();
    const request = http.expectOne(`${base}/shipment-movement/dispatch`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body.vehicleId).toBe('veh-1');
    request.flush({ success: true, data: {} });
  });

  it('in-scans a batch at the receiving branch', () => {
    service.inScan({ receivingBranchId: 'b-2', trackingNumbers: ['AWB1'] }).subscribe();
    const request = http.expectOne(`${base}/shipment-movement/in-scan`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body.receivingBranchId).toBe('b-2');
    request.flush({ success: true, data: { results: [], successCount: 0, failureCount: 0 } });
  });

  it('assigns a delivery user to a batch of shipments', () => {
    service.outForDelivery({ shipmentIds: ['shp-1', 'shp-2'], deliveryUserId: 'usr-1' }).subscribe();
    const request = http.expectOne(`${base}/shipment-movement/out-for-delivery`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body.shipmentIds).toEqual(['shp-1', 'shp-2']);
    request.flush({ success: true, data: { results: [], successCount: 0, failureCount: 0 } });
  });

  it('records a failed delivery attempt with its reason and note', () => {
    service.markUndelivered('shp-9', 'RECEIVER_NOT_AVAILABLE', 'door locked').subscribe();
    const request = http.expectOne(`${base}/shipment-movement/shp-9/undelivered`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ reason: 'RECEIVER_NOT_AVAILABLE', note: 'door locked' });
    request.flush({ success: true, data: {} });
  });

  it('closes a delivery with receiver name required, everything else optional', () => {
    service.deliver({ shipmentId: 'shp-1', receiverName: 'Rahul Verma' }).subscribe();
    const request = http.expectOne(`${base}/shipment-movement/deliver`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body.receiverName).toBe('Rahul Verma');
    request.flush({ success: true, data: {} });
  });
});

/** The shipment page reads the user directory only for a contact column; a role without the staff-picker ticks is
 *  refused GET /users, and that refusal must not toast "You do not have permission". */
describe('ShipmentMovementService.userDirectory: silent refusal', () => {
  const base = environment.apiBaseUrl;
  let service: ShipmentMovementService;
  let http: HttpTestingController;
  let toast: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    TestBed.resetTestingModule();
    toast = vi.fn();
    TestBed.configureTestingModule({
      providers: [ShipmentMovementService, provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(), provideRouter([]),
        { provide: NotificationService, useValue: { error: toast, success: vi.fn(), info: vi.fn(), warn: vi.fn() } }]
    });
    service = TestBed.inject(ShipmentMovementService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const refuse = () => http.expectOne((r) => r.url === `${base}/users`)
    .flush({ success: false, message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });

  it('silent: a 403 shows no toast and reaches the caller', () => {
    let failed = false;
    service.userDirectory({ silent: true }).subscribe({ error: () => (failed = true) });
    refuse();
    expect(failed).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });

  it('default: other pages still toast a 403', () => {
    service.userDirectory().subscribe({ error: () => undefined });
    refuse();
    expect(toast).toHaveBeenCalledWith('You do not have permission to perform this action.');
  });
});
