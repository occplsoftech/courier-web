import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { NotificationService } from '@core/services/notification.service';
import { ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentPrintService } from './shipment-print.service';
import { ShipmentView } from './shipment-view';

/** Track Shipment opens this page: both delivery challans are printed from here. */
describe('ShipmentView: Delivery Challan and DLC 2', () => {
  const setup = (print: ReturnType<typeof vi.fn>, method: 'printDlc2' | 'printChallan' = 'printDlc2', button = '[data-dlc2]') => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    TestBed.inject(ShipmentPrintService)[method] = print as never;
    const f = TestBed.createComponent(ShipmentView);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    c['loading'].set(false);
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'DELIVERED', items: [] } as unknown as ShipmentResponse);
    f.detectChanges();
    const host = (f.nativeElement as HTMLElement).querySelector(button)!;
    (host.querySelector('button') as HTMLButtonElement).click();
    return { c, host };
  };

  it('prints the challan of the shipment on the page', () => {
    const print = vi.fn(() => of(undefined));
    const { c, host } = setup(print);
    expect(host.textContent).toContain('Delivery Challan (DLC 2)');
    expect(print).toHaveBeenCalledWith('s1');
    expect(c['dlc2Busy']()).toBe(false);
  });

  it('says so when it could not be printed, and can be tried again', () => {
    const error = vi.spyOn(NotificationService.prototype, 'error').mockReturnValue(undefined as never);
    const { c } = setup(vi.fn(() => throwError(() => new Error('x'))));
    expect(error).toHaveBeenCalledWith('Could not print DLC 2 of OC1.');
    expect(c['dlc2Busy']()).toBe(false);
  });

  it('prints the Delivery Challan with the goods value too', () => {
    const print = vi.fn(() => of(undefined));
    const { c, host } = setup(print, 'printChallan', '[data-delivery-challan]');
    expect(host.textContent?.trim()).toContain('Delivery Challan');
    expect(print).toHaveBeenCalledWith('s1');
    expect(c['challanBusy']()).toBe(false);
  });

  it('says so when the Delivery Challan could not be printed', () => {
    const error = vi.spyOn(NotificationService.prototype, 'error').mockReturnValue(undefined as never);
    const { c } = setup(vi.fn(() => throwError(() => new Error('x'))), 'printChallan', '[data-delivery-challan]');
    expect(error).toHaveBeenCalledWith('Could not print the delivery challan of OC1.');
    expect(c['challanBusy']()).toBe(false);
  });
});
