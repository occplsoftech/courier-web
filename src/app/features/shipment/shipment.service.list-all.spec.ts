import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { ShipmentService } from './shipment.service';

describe('ShipmentService.listAll', () => {
  it('reads every page of 100 (the server sends at most 100 a page), not just the first', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    let got: { id: string }[] = [];
    TestBed.inject(ShipmentService).listAll({ currentLocationId: 'me', status: 'BOOKED' }).subscribe((l) => (got = l));
    const page = (n: number, ids: string[]) => ({ success: true, data: { content: ids.map((id) => ({ id })), page: n, size: 100, totalElements: 230, totalPages: 3 } });
    const first = http.expectOne((r) => r.url.endsWith('/shipments') && r.params.get('page') === '0');
    expect(first.request.params.get('size')).toBe('100');
    expect(first.request.params.get('currentLocationId')).toBe('me');
    first.flush(page(0, ['a', 'b']));
    http.expectOne((r) => r.params.get('page') === '1').flush(page(1, ['c']));
    http.expectOne((r) => r.params.get('page') === '2').flush(page(2, ['d']));
    expect(got.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
    http.verify();
  });
});
