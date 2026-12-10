import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentView } from './shipment-view';

/** Edit Description on the shipment page: a popup pre-filled with the current description; Save sends it. */
describe('ShipmentView — Edit Description', () => {
  const make = (s: Partial<ShipmentResponse>, typed: string | undefined) => {
    const prompt = vi.fn().mockReturnValue(of(typed));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: DialogService, useValue: { prompt, confirm: vi.fn() } }] });
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'IN_TRANSIT',
      items: [{ itemName: 'Parcel' }, { itemName: 'Box' }, { itemName: 'Parcel' }], ...s } as unknown as ShipmentResponse);
    vi.spyOn(c as any, 'load').mockImplementation(() => {});
    return { c, prompt, http: TestBed.inject(HttpTestingController) };
  };

  it('shows the description from the items and opens the popup with it filled in; Save sends the new one', () => {
    const { c, prompt, http } = make({}, 'Mobile accessories');
    expect(c['description']()).toBe('Parcel, Box');
    c['editDescription']();
    expect(prompt.mock.calls[0][0]).toMatchObject({ title: 'Edit Description', label: 'Description', value: 'Parcel, Box', maxLength: 150 });
    const req = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/shipments/s1/description'));
    expect(req.request.body).toEqual({ description: 'Mobile accessories' });
    req.flush({ data: { shipmentId: 's1', description: 'Mobile accessories' } });
    expect(c['load']).toHaveBeenCalled();
  });

  it('sends nothing when the popup is cancelled or the text is unchanged', () => {
    const { c, http } = make({}, undefined);
    c['editDescription']();
    http.expectNone((r) => r.url.endsWith('/description'));
    TestBed.resetTestingModule();
    const again = make({}, 'Parcel, Box');
    again.c['editDescription']();
    again.http.expectNone((r) => r.url.endsWith('/description'));
  });

  it('is not offered on a cancelled shipment', () => {
    const { c } = make({ status: 'CANCELLED' }, undefined);
    expect(c['canEditDescription']()).toBe(false);
  });
});
