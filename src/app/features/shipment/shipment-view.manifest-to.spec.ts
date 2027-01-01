import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentView } from './shipment-view';

/** Where the manifest goes, on the tracked shipment's timeline and its loading sheet table. */
describe('ShipmentView — manifest To location', () => {
  const page = (history: object[]) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(ShipmentView);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    for (const k of ['loading', 'loadingDetails', 'loadingMovement']) c[k].set(false);
    c['statusHistory'].set(history);
    c['steps'].set([
      { status: 'BOOKED', label: 'Booked', completed: true, changedAt: '2026-12-22T05:00:00Z' },
      { status: 'MANIFEST_CREATED', label: 'Manifest Created', completed: true, changedAt: '2026-12-22T06:00:00Z' },
      { status: 'DISPATCHED', label: 'Dispatched', completed: false, changedAt: null }]);
    c['movementDocs'].set([{ manifest: { id: 'm1', manifestNumber: 'LS-1', status: 'CREATED', deliveryBranchId: null, destinationCity: 'Latur' } }]);
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'MANIFEST_CREATED', items: [] } as unknown as ShipmentResponse);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    return {
      steps: Array.from(el.querySelectorAll('.tl__body')).map((e) => `${e.querySelector('strong')!.textContent} | ${e.querySelector('[data-manifest-to]')?.textContent ?? ''}`),
      sheet: Array.from(el.querySelectorAll('.mt tbody tr')[0].querySelectorAll('td')).slice(0, 2).map((e) => e.textContent!.trim())
    };
  };

  it('shows it on the manifest step only, from the entry that step shows', () => {
    const p = page([{ id: '1', status: 'BOOKED', changedAt: '2026-12-22T05:00:00Z' },
      { id: '2', status: 'MANIFEST_CREATED', manifestId: 'm1', manifestTo: 'NASHIK HUB', changedAt: '2026-12-22T06:00:00Z' },
      { id: '3', status: 'MANIFEST_CREATED', manifestId: 'm2', manifestTo: 'SURAT', changedAt: '2026-12-23T06:00:00Z' }]);
    expect(p.steps).toEqual(['Booked | ', 'Manifest Created | To: NASHIK HUB', 'Dispatched | ']);
    expect(p.sheet).toEqual(['LS-1', 'NASHIK HUB']);
  });

  it('an older server sends no place: the step stays as it was and the table uses the manifest', () => {
    const p = page([{ id: '2', status: 'MANIFEST_CREATED', manifestId: 'm1', changedAt: '2026-12-22T06:00:00Z' }]);
    expect(p.steps[1]).toBe('Manifest Created | ');
    expect(p.sheet).toEqual(['LS-1', 'Latur']);
  });
});
