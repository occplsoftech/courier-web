import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { NO_SETTINGS } from '@features/charges-master/booking-charge.service';
import { ShipmentCreate } from './shipment-create';

describe('ShipmentCreate: a document has no FOV and no ODA charge', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  it('drops a ticked FOV, the client\'s own FOV and a typed ODA; a parcel keeps them', () => {
    const c = TestBed.createComponent(ShipmentCreate).componentInstance as unknown as Record<string, any>;
    TestBed.tick();
    c['packageTypeOptions'].set([{ value: 'doc', label: 'Document' }, { value: 'box', label: 'Non-Document' }]);
    c['c']('insuranceApplicable').setValue(true);
    c['c']('declaredValue').setValue(100000);
    c['odaChargeOverride'].set(250);

    c['chosenPackageTypeId'].set('box');
    expect(c['finalInsuranceCharge']()).toBe(200);
    expect(c['odaChargeDelta']()).toBe(250);
    expect(c['bookedOda']()).toBe(250);

    c['chosenPackageTypeId'].set('doc');
    expect(c['documentPackage']()).toBe(true);
    expect(c['finalInsuranceCharge']()).toBe(0);
    expect(c['odaChargeDelta']()).toBe(0);
    expect(c['bookedOda']()).toBeNull();

    c['selectedBusinessCustomer'].set('cust-1');
    c['clientSettings'].set({ ...NO_SETTINGS, fovPercent: 0.5 });
    expect(c['clientFov']()).toBeNull();
    c['chosenPackageTypeId'].set('box');
    expect(c['clientFov']()).toBe(500);
  });
});
