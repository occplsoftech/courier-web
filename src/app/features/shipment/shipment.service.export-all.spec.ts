import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Shipment } from '@core/models/shipment.model';
import { ShipmentService } from './shipment.service';

describe('ShipmentService.exportAll', () => {
  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    let got: Shipment[] | undefined;
    TestBed.inject(ShipmentService).exportAll({ sort: 'bookingDate,desc', page: 3, size: 20, bookingDateFrom: '2026-12-01' })
      .subscribe((l) => (got = l));
    const flush = (page: number, totalPages: number, ids: string[]) => {
      const req = http.expectOne((r) => r.params.get('page') === String(page));
      expect(req.request.params.get('size')).toBe('100');
      expect(req.request.params.get('sort')).toBe('bookingDate,shipmentNumber,desc');
      expect(req.request.params.get('bookingDateFrom')).toBe('2026-12-01');
      req.flush({ data: { content: ids.map((id) => ({ id })), page, size: 100, totalElements: 0, totalPages } });
    };
    return { http, flush, ids: () => got?.map((s) => s.id) };
  };

  it('reads past 50 pages, in page order, each shipment once', () => {
    const t = setup();
    t.flush(0, 60, ['p0']);
    // Four at a time; the second page comes back last of its group and repeats the row of the first.
    for (let p = 1; p < 60; p += 4) {
      const group = [p, p + 1, p + 2, p + 3].filter((n) => n < 60).reverse();
      expect(t.ids()).toBeUndefined();
      for (const n of group) {
        t.flush(n, 60, n === 1 ? ['p0', 'p1'] : [`p${n}`]);
      }
    }
    expect(t.ids()).toEqual(Array.from({ length: 60 }, (_, i) => `p${i}`));
    t.http.verify();
  });

  it('gives one page, or nothing, without asking for more', () => {
    const one = setup();
    one.flush(0, 1, ['a']);
    expect(one.ids()).toEqual(['a']);
    one.http.verify();
    TestBed.resetTestingModule();
    const none = setup();
    none.flush(0, 0, []);
    expect(none.ids()).toEqual([]);
    none.http.verify();
  });
});
