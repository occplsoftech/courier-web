import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentView } from './shipment-view';

/** Forwarding No. on the shipment page: the co-loader's number given at outscan, and a courier partner's AWB. */
describe('ShipmentView — Forwarding No.', () => {
  const make = (s: Partial<ShipmentResponse>) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', ...s } as ShipmentResponse);
    return c['forwardingNumbers']() as string[];
  };

  it('shows the co-loader number given at outscan', () => {
    expect(make({ forwarderNumber: ' FWD-7781 ' })).toEqual(['FWD-7781']);
  });

  it('adds a courier partner AWB once it is booked, without repeating the same number', () => {
    expect(make({ forwarderNumber: 'FWD-1', forward: { state: 'BOOKED', provider: 'DELHIVERY', awb: 'DL998', service: 'Surface' } as never }))
      .toEqual(['FWD-1', expect.stringContaining('DL998')]);
    TestBed.resetTestingModule();
    expect(make({ forwarderNumber: 'DL998', forward: { state: 'BOOKED', provider: 'DELHIVERY', awb: 'DL998', service: 'Surface' } as never }))
      .toEqual(['DL998']);
  });

  it('is empty when there is none (the page shows a dash)', () => {
    expect(make({ forwarderNumber: null })).toEqual([]);
  });
});
