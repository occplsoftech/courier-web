import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ShipmentResponse, ShipmentStatus } from '@core/models/shipment.model';
import { AuthService } from '@core/auth/auth.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { canCancelShipment, cancelShipmentPrompt } from './cancel-shipment';
import { ShipmentTable } from './components/shipment-table';
import { ShipmentView } from './shipment-view';

/** A delivered shipment can be cancelled by the Company Admin or a Branch Manager (owner, 2027-01-01). */
describe('Cancel a delivered shipment', () => {
  const view = (status: string, roles: string[], typed?: string) => {
    const prompt = vi.fn().mockReturnValue(of(typed));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: DialogService, useValue: { prompt, confirm: vi.fn() } }] });
    vi.spyOn(TestBed.inject(AuthService), 'hasAnyRole').mockImplementation((asked: unknown) =>
      (asked as string[]).some((r) => roles.includes(r)));
    const c = TestBed.createComponent(ShipmentView).componentInstance as unknown as Record<string, any>;
    c['id'] = 's1';
    c['shipment'].set({ id: 's1', shipmentNumber: '759493', status, items: [] } as unknown as ShipmentResponse);
    vi.spyOn(c as any, 'load').mockImplementation(() => {});
    return { c, prompt, http: TestBed.inject(HttpTestingController) };
  };

  it('is for managers only; on the way it is for nobody, and before dispatch for everyone as before', () => {
    expect(canCancelShipment('DELIVERED', true)).toBe(true);
    expect(canCancelShipment('DELIVERED', false)).toBe(false);
    for (const s of ['DISPATCHED', 'OUT_FOR_DELIVERY', 'RETURNED', 'CANCELLED', 'FORWARDED'] as ShipmentStatus[]) {
      expect(canCancelShipment(s, true)).toBe(false);
    }
    expect(canCancelShipment('BOOKED', false)).toBe(true);
  });

  it('is offered on the shipment page to the Company Admin and a Branch Manager', () => {
    expect(view('DELIVERED', ['COMPANY_ADMIN']).c['cancellable']()).toBe(true);
    TestBed.resetTestingModule();
    expect(view('DELIVERED', ['BRANCH_MANAGER']).c['cancellable']()).toBe(true);
    TestBed.resetTestingModule();
    expect(view('DELIVERED', ['OPERATOR']).c['cancellable']()).toBe(false);
  });

  it('is offered in scan at a branch to the same people (owner, 2027-01-02), and says to use a DRS if it must still be delivered', () => {
    expect(canCancelShipment('IN_SCAN', true)).toBe(true);
    expect(canCancelShipment('IN_SCAN', false)).toBe(false);
    expect(cancelShipmentPrompt('BC0001-000013', 'IN_SCAN').message).toContain('put it on a DRS');
    expect(view('IN_SCAN', ['COMPANY_ADMIN']).c['cancellable']()).toBe(true);
    TestBed.resetTestingModule();
    expect(view('IN_SCAN', ['OPERATOR']).c['cancellable']()).toBe(false);
  });

  it('is offered in the list only with that permission', () => {
    const fixture = TestBed.createComponent(ShipmentTable);
    fixture.componentRef.setInput('perms', { update: true, cancel: true });
    const row = { status: 'DELIVERED' } as never;
    expect(fixture.componentInstance.isCancellable(row)).toBe(false);
    fixture.componentRef.setInput('perms', { update: true, cancel: true, cancelDelivered: true });
    expect(fixture.componentInstance.isCancellable(row)).toBe(true);
  });

  it('says what is reversed, asks for a reason and sends it; a blank reason sends nothing', () => {
    expect(cancelShipmentPrompt('759493', 'DELIVERED').message).toContain('already delivered');
    const { c, prompt, http } = view('DELIVERED', ['COMPANY_ADMIN'], '  booked twice  ');
    c['cancel']();
    expect(prompt.mock.calls[0][0]).toMatchObject({ title: 'Cancel delivered shipment', label: 'Reason', danger: true });
    const req = http.expectOne((r) => r.method === 'POST' && r.url.includes('/shipments/s1/cancel'));
    expect(req.request.url + '?' + req.request.params.toString()).toContain('booked%20twice');
    req.flush({ data: {} });
    expect(c['load']).toHaveBeenCalled();

    TestBed.resetTestingModule();
    const blank = view('DELIVERED', ['COMPANY_ADMIN'], '   ');
    blank.c['cancel']();
    blank.http.expectNone((r) => r.url.includes('/cancel'));
  });
});
