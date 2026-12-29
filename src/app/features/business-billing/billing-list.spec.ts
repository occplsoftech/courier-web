import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { BusinessBillingService } from './business-billing.service';
import { BillingList, nextDay } from './billing-list';

describe('nextDay', () => {
  it('moves to the next day across month and year ends', () => {
    expect(nextDay('2026-11-30')).toBe('2026-12-01');
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });
});

describe('BillingList: cancelled invoices', () => {
  const inv = (id: string, status: string) => ({ id, invoiceNumber: id.toUpperCase(), status, approvalStatus: 'APPROVED', customerName: 'Aexonic',
    invoiceDate: '2026-12-01', periodFrom: '2026-11-01', periodTo: '2026-11-30', shipmentsCount: 1, totalAmount: 100, prepaidAmount: 0, amountPaid: 0, balance: 100 });
  function open(list: unknown[]) {
    const invoices = vi.fn((f: { status?: string }) => of(list.filter((i) => !f.status || (i as { status: string }).status === f.status)));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: BusinessBillingService, useValue: { invoices } },
      { provide: BusinessCustomerService, useValue: { businessCustomers: () => of({ content: [] }) } }] });
    const f = TestBed.createComponent(BillingList);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    return { f, c, el: f.nativeElement as HTMLElement, ids: () => c['rows']().map((r: { id: string }) => r.id) };
  }

  it('are left out of the list, and shown when Payment status is Cancelled', () => {
    const { f, c, el, ids } = open([inv('a1', 'UNPAID'), inv('b2', 'CANCELLED')]);
    expect(ids()).toEqual(['a1']);
    expect(el.textContent).not.toContain('B2');
    c['statusFilter'].setValue('CANCELLED');
    f.detectChanges();
    expect(ids()).toEqual(['b2']);
    expect(el.textContent).toContain('B2');
  });

  it('when only cancelled ones match, says where to find them', () => {
    const { el } = open([inv('b2', 'CANCELLED')]);
    expect(el.querySelector('[data-cancelled-hidden]')!.textContent).toContain('1 cancelled invoice(s) match');
  });
});
