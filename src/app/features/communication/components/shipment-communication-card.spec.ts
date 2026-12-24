import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { CommunicationService } from '../communication.service';
import { ShipmentCommunicationCard } from './shipment-communication-card';

function open(role: string) {
  const logsForShipment = vi.fn(() => of([]));
  TestBed.configureTestingModule({ imports: [ShipmentCommunicationCard], providers: [
    { provide: AuthService, useValue: { roles: signal([role]), permissions: signal([]) } },
    { provide: CommunicationService, useValue: { logsForShipment } }] });
  const f = TestBed.createComponent(ShipmentCommunicationCard);
  f.componentRef.setInput('shipmentId', 's1');
  f.detectChanges();
  return { calls: logsForShipment.mock.calls.length, text: (f.nativeElement as HTMLElement).textContent!.trim() };
}

describe('Communication card on a shipment (ISO32, ISO33)', () => {
  it('is not asked for by roles the server refuses it to: no "You do not have permission" on opening a shipment', () => {
    for (const role of ['BOOKING_OPERATOR', 'CUSTOMER_SERVICE', 'CRM']) {
      expect(open(role), role).toEqual({ calls: 0, text: '' });
      TestBed.resetTestingModule();
    }
  });
  it('loads for the company admin and the branch manager', () => {
    for (const role of ['COMPANY_ADMIN', 'BRANCH_MANAGER']) {
      expect(open(role).calls, role).toBe(1);
      TestBed.resetTestingModule();
    }
  });
});
