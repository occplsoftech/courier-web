import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { OutForDelivery } from './out-for-delivery';

describe('Generate DRS: Delivery User search', () => {
  it('only a delivery user picked from the list is valid (typed text is not)', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const c = TestBed.createComponent(OutForDelivery).componentInstance as unknown as Record<string, any>;
    c['userOptions'].set([{ value: 'u1', label: 'Ramesh Patil' }]);
    const ctl = c['c']('deliveryUserId');
    ctl.setValue('Ram');
    expect(ctl.valid).toBe(false);
    expect(c['boyPicked']()).toBe(false);
    ctl.setValue('u1');
    expect(ctl.valid).toBe(true);
    expect(c['boyPicked']()).toBe(true);
  });
});
