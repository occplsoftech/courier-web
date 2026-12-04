import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MasterDataService } from '@features/masters/master-data.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { ShipmentSearchRequest } from '@core/models/shipment.model';
import { ShipmentFilter } from './shipment-filter';

describe('ShipmentFilter', () => {
  function create() {
    TestBed.configureTestingModule({
      providers: [
        provideNoopAnimations(),
        { provide: MasterDataService, useValue: { options: () => of([]) } },
        { provide: BusinessCustomerService, useValue: { businessCustomers: () => of({ content: [
          { id: 'bc-1', displayName: 'Priya Enterprises', customerCode: 'OCCPL0201' },
          { id: 'bc-2', displayName: 'Viwa Enterprises', customerCode: 'OCCPL0202' }] }) } }
      ]
    });
    const f = TestBed.createComponent(ShipmentFilter);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    const emitted: ShipmentSearchRequest[] = [];
    f.componentInstance.changed.subscribe((v) => emitted.push(v));
    return { f, c, emitted };
  }

  it('offers the business customers as "Name (CODE)" and filters by the one picked', () => {
    const { f, c, emitted } = create();
    expect(c['customerOptions']().map((o: any) => o.label)).toEqual(['Priya Enterprises (OCCPL0201)', 'Viwa Enterprises (OCCPL0202)']);
    expect((f.nativeElement as HTMLElement).textContent).toContain('Business Customer');
    c['c']('businessCustomerId').setValue('bc-2');
    c['apply']();
    expect(emitted.at(-1)).toMatchObject({ businessCustomerId: 'bc-2' });
  });

  it('ignores typed text that is not a customer, and Clear all drops the customer', () => {
    const { c, emitted } = create();
    c['c']('businessCustomerId').setValue('priya');
    c['apply']();
    expect(emitted.at(-1)?.businessCustomerId).toBeUndefined();
    c['c']('businessCustomerId').setValue('bc-1');
    c['clear']();
    expect(c['c']('businessCustomerId').value).toBeNull();
    expect(emitted.at(-1)).toEqual({});
  });
});
