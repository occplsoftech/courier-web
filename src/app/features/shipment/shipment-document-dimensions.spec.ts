import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { ShipmentEditForm, ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentCreate } from './shipment-create';
import { SHIPMENT_EDIT, ShipmentEditContext } from './shipment-edit-context';

/** Shipment Booking asks no L×W×H for a Document, and never clears what a shipment already has (ISO48). */
const providers = [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations()];
const packageTypes = [{ id: 'doc', code: 'DOCUMENT', name: 'Document', status: 'ACTIVE' }, { id: 'nd', code: 'NON-DOC', name: 'Non Document', status: 'ACTIVE' }];

function open() {
  const fx = TestBed.createComponent(ShipmentCreate);
  const c = fx.componentInstance as unknown as Record<string, any>;
  fx.detectChanges();
  TestBed.inject(HttpTestingController).match((r) => r.url.includes('package-types')).forEach((r) => r.flush({ data: { content: packageTypes,
    page: 0, size: 100, totalElements: 2, totalPages: 1, first: true, last: true, hasNext: false } }));
  fx.detectChanges();
  return { fx, c };
}

const choose = (fx: ComponentFixture<ShipmentCreate>, c: Record<string, any>, id: string | null) => { c['c']('packageTypeId').setValue(id); fx.detectChanges(); };
const fields = (fx: ComponentFixture<ShipmentCreate>) => Array.from((fx.nativeElement as HTMLElement)
  .querySelectorAll<HTMLInputElement>('app-item-entry-grid input[aria-label$="(cm)"]'));
const type = (fx: ComponentFixture<ShipmentCreate>, input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  fx.detectChanges();
};

describe('Shipment Booking dimensions by package type', () => {
  it('shows L×W×H for Non Document, hides them for Document, and keeps what was typed', () => {
    TestBed.configureTestingModule({ providers });
    const { fx, c } = open();
    expect(c['c']('packageTypeId').value).toBe('nd');
    expect(fields(fx).length).toBe(3);
    const weight = (fx.nativeElement as HTMLElement).querySelector<HTMLInputElement>('app-item-entry-grid .ieg__row input[step="0.001"]')!;
    type(fx, weight, '2');
    fields(fx).forEach((input, i) => type(fx, input, ['40', '30', '20'][i]));
    expect(c['weight']()).toMatchObject({ volumetric: 4.8, chargeable: 5 });

    choose(fx, c, 'doc');
    expect(fields(fx).length).toBe(0);
    expect((fx.nativeElement as HTMLElement).querySelector('app-item-entry-grid')!.textContent).not.toMatch(/\(cm\)|Volumetric/);
    expect(c['weight']()).toMatchObject({ volumetric: 0, chargeable: 2 });
    expect(c['items']()[0]).toMatchObject({ weight: 2, lengthCm: null, widthCm: null, heightCm: null });

    choose(fx, c, 'nd');
    expect(fields(fx).map((input) => input.value)).toEqual(['40', '30', '20']);
    expect(c['weight']()).toMatchObject({ volumetric: 4.8, chargeable: 5 });
    expect(c['items']()[0]).toMatchObject({ lengthCm: 40, widthCm: 30, heightCm: 20 });
  });

  it('editing a saved Document shipment hides its dimensions and sends them back unchanged', () => {
    const shipment = { id: 's1', shipmentNumber: 'PUN-1', bookingBranchId: 'b9', bookingDate: '2026-12-01', pickupPincode: '411001', deliveryPincode: '400001',
      senderName: 'Ravi', senderAddress: 'FC Road', senderContact: '9822012345', receiverName: 'Anita', receiverAddress: 'Marine Drive', receiverContact: '9819098765',
      serviceTypeId: 'svc', packageTypeId: 'doc', paymentModeId: 'paid', shipmentType: 'DOCUMENT', declaredValue: 500, numberOfPackages: 1, actualWeight: 0.5,
      items: [{ itemName: 'Papers', quantity: 1, weight: 0.5, lengthCm: 40, widthCm: 30, heightCm: 20, declaredValue: 500, fragile: false, dangerousGoods: false }],
      deliveryType: 'DOOR', status: 'BOOKED', version: 1 } as unknown as ShipmentResponse;
    const form = { screen: 'SHIPMENT_BOOKING', priceKept: false, locks: {}, warnings: [], chargeLines: [], typedOtherCharges: 0, netAmount: 100,
      crossingBranchIds: [] } as unknown as ShipmentEditForm;
    const ctx: ShipmentEditContext = { shipment, form, charge: null, document: true, branchId: signal('b9'), bookingDate: signal('2026-12-01'),
      remarks: signal(''), saving: signal(false), saveLabel: signal('Save Changes'), save: () => undefined };
    TestBed.configureTestingModule({ providers: [...providers, { provide: SHIPMENT_EDIT, useValue: ctx }] });
    const { fx, c } = open();
    const stored = { lengthCm: 40, widthCm: 30, heightCm: 20 };

    expect(fields(fx).length).toBe(0);
    expect(c['weight']()).toMatchObject({ volumetric: 0, chargeable: 0.5 });
    expect(c['items']()[0]).toMatchObject(stored);

    choose(fx, c, 'nd');
    expect(fields(fx).map((input) => input.value)).toEqual(['40', '30', '20']);
    expect(c['weight']()).toMatchObject({ volumetric: 4.8, chargeable: 5 });

    choose(fx, c, 'doc');
    expect(c['items']()[0]).toMatchObject(stored);
  });
});
