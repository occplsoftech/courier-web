import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { AuthService } from '@core/auth/auth.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { ShipmentView } from './shipment-view';

/** Mark not delivered (owner, 2026-12-19): a delivery recorded by mistake is taken back from the shipment page, with a reason. */
describe('ShipmentView — Mark not delivered', () => {
  const make = (status: string, roles: string[], typed: string | undefined) => {
    const prompt = vi.fn().mockReturnValue(of(typed));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: DialogService, useValue: { prompt, confirm: vi.fn() } }] });
    vi.spyOn(TestBed.inject(AuthService), 'hasAnyRole').mockImplementation((asked: unknown) =>
      (asked as string[]).some((r) => roles.includes(r)));
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['shipment'].set({ id: 's1', shipmentNumber: '759493', status, items: [] } as unknown as ShipmentResponse);
    vi.spyOn(c as any, 'load').mockImplementation(() => {});
    return { c, prompt, http: TestBed.inject(HttpTestingController) };
  };

  it('is offered on a delivered shipment to the Company Admin and a Branch Manager only', () => {
    expect(make('DELIVERED', ['COMPANY_ADMIN'], undefined).c['canUndoDelivery']()).toBe(true);
    TestBed.resetTestingModule();
    expect(make('DELIVERED', ['BRANCH_MANAGER'], undefined).c['canUndoDelivery']()).toBe(true);
    TestBed.resetTestingModule();
    expect(make('DELIVERED', ['OPERATOR'], undefined).c['canUndoDelivery']()).toBe(false);
    TestBed.resetTestingModule();
    expect(make('OUT_FOR_DELIVERY', ['COMPANY_ADMIN'], undefined).c['canUndoDelivery']()).toBe(false);
  });

  it('asks for a reason and sends it; nothing is sent when cancelled', () => {
    const { c, prompt, http } = make('DELIVERED', ['COMPANY_ADMIN'], '  marked by mistake  ');
    c['undoDelivery']();
    expect(prompt.mock.calls[0][0]).toMatchObject({ title: 'Mark not delivered', label: 'Reason', danger: true, maxLength: 255 });
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/shipment-movement/s1/undo-delivery'));
    expect(req.request.body).toEqual({ reason: 'marked by mistake' });
    req.flush({ data: {} });
    expect(c['load']).toHaveBeenCalled();

    TestBed.resetTestingModule();
    const none = make('DELIVERED', ['COMPANY_ADMIN'], undefined);
    none.c['undoDelivery']();
    none.http.expectNone((r) => r.url.endsWith('/undo-delivery'));
  });
});
