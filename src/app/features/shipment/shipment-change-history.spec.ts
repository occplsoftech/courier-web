import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { ShipmentChangeHistory } from './shipment-change-history';

describe('ShipmentChangeHistory', () => {
  it('shows each changed field as a row: when and who once per save, old and new value', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(ShipmentChangeHistory);
    fixture.componentRef.setInput('shipmentId', 's1');
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/shipments/s1/changes')).flush({ success: true, data: [
      { changedAt: '2026-12-04T09:00:00Z', changedBy: 'u1', changedByName: 'Meera', source: 'EDIT', changeSet: 'a', field: 'Receiver', oldValue: 'Ravi', newValue: 'Ravi Kumar' },
      { changedAt: '2026-12-04T09:00:00Z', changedBy: 'u1', changedByName: 'Meera', source: 'EDIT', changeSet: 'a', field: 'Total amount', oldValue: '355', newValue: '400' },
      { changedAt: '2026-12-03T09:00:00Z', changedBy: 'u2', changedByName: 'Sunil', source: 'BULK_DATE', changeSet: 'b', field: 'Booking date', oldValue: '2026-12-03', newValue: '2026-12-01' }] });
    fixture.detectChanges();
    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')).map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => td.textContent!.trim()).join(' ').replace(/\s+/g, ' '));
    expect(rows.length).toBe(3);
    expect(rows[0]).toContain('Meera');
    expect(rows[0]).toContain('Receiver Ravi Ravi Kumar');
    expect(rows[1]).not.toContain('Meera');
    expect(rows[2]).toContain('Sunil');
    expect(rows[2]).toContain('Bulk booking date');
  });
});
