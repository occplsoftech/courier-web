import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { PermissionService } from '@core/auth/permission.service';
import { MasterDataService } from '@features/masters/master-data.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { BusinessBillingService } from '@features/business-billing/business-billing.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { MisReport } from './mis-report';
import { Billable } from './mis-report.service';
import { billGroups } from './unbilled-bill-bar';

const bill = (id: string, customerId: string, bookedOn: string): Billable => ({ shipmentId: id, customerId, customer: `Customer ${customerId}`, bookedOn, amount: 118 });
// s4 is on another page; s9 waits for a rate, so it is not billable.
const BILLABLE = [bill('s1', 'a', '2026-12-05'), bill('s2', 'b', '2026-12-06'), bill('s4', 'a', '2026-12-02')];
const TABLE = {
  report: 'UNBILLED', page: 0, size: 50, totalElements: 4, totalPages: 1,
  columns: [{ key: 'srNo', header: 'SrNo', type: 'int' }, { key: 'awb', header: 'Shipment No', type: 'text' }],
  rows: [{ srNo: 1, awb: '1', shipmentId: 's1', ratePending: false }, { srNo: 2, awb: '2', shipmentId: 's2', ratePending: false },
    { srNo: 3, awb: '9', shipmentId: 's9', ratePending: true }],
  summary: { shipments: 4, weight: 4, amount: 354, gst: 54 }
};

describe('Unbilled Shipments (the Account MIS of unbilled shipments)', () => {
  const generateFor = vi.fn();
  beforeEach(() => generateFor.mockReset());

  function open(canBill = true) {
    TestBed.configureTestingModule({
      imports: [MisReport],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { misReport: 'UNBILLED' } } } },
        { provide: AuthService, useValue: { hasAnyRole: () => true, hasRole: () => true } },
        { provide: PermissionService, useValue: { canAccess: () => canBill } },
        { provide: DialogService, useValue: { confirm: () => of(true) } },
        { provide: BusinessBillingService, useValue: { generateFor } },
        { provide: MasterDataService, useValue: { options: () => of([]) } },
        { provide: BusinessCustomerService, useValue: { businessCustomers: () => of({ content: [] }) } }
      ]
    });
    const f = TestBed.createComponent(MisReport);
    const http = TestBed.inject(HttpTestingController);
    const answer = () => {
      http.match((r) => r.url.endsWith('/unbilled/billable')).forEach((r) => r.flush({ success: true, data: BILLABLE }));
      http.match((r) => /\/mis-reports\/unbilled(\/search)?$/.test(r.url)).forEach((r) => r.flush({ success: true, data: TABLE }));
      f.detectChanges();
    };
    f.detectChanges();
    return { f, http, answer, c: f.componentInstance, el: f.nativeElement as HTMLElement };
  }
  const button = (el: HTMLElement, text: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes(text))!;

  it('opens on the last 12 months with the account sheet and a tick per billable row', () => {
    const { http, answer, el } = open();
    const req = http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/mis-reports/unbilled'));
    const days = (Date.parse(req.request.params.get('to')!) - Date.parse(req.request.params.get('from')!)) / 86400000;
    expect(days).toBe(364);
    req.flush({ success: true, data: TABLE });
    answer();
    expect(el.querySelector('h1')!.textContent).toContain('Unbilled Shipments');
    expect(el.querySelectorAll('tbody input[type=checkbox]').length).toBe(2);
    expect(el.querySelector('tbody')!.textContent).toContain('Rate pending');
    expect(el.querySelector('[aria-label="Include cancelled"]')).toBeNull();
  });

  it('selects every page, bills each customer once and lists what failed', () => {
    const { f, http, answer, el } = open();
    answer();
    generateFor.mockImplementation((id: string) => id === 'a' ? of({ id: 'i-a', invoiceNumber: 'PF-a' }) : throwError(() => ({ error: { message: 'Already billed' } })));
    button(el, 'Select all 3').click();
    f.detectChanges();
    expect(el.querySelector('[data-chosen]')!.textContent).toContain('3 selected');
    button(el, 'Generate proforma').click();
    expect(generateFor.mock.calls).toEqual([['a', '2026-12-02', '2026-12-05', ['s1', 's4']], ['b', '2026-12-06', '2026-12-06', ['s2']]]);
    expect(http.match((r) => r.url.includes('/mis-reports/unbilled')).length).toBe(2); // the list and what can be billed, read again
    f.detectChanges();
    expect(el.querySelector('[data-results]')!.textContent).toContain('PF-a');
    expect(el.querySelector('[data-results]')!.textContent).toContain('Already billed');
  });

  it('opens the proforma when one customer is billed', () => {
    const { f, answer, el } = open();
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    generateFor.mockReturnValue(of({ id: 'i-b', invoiceNumber: 'PF-b' }));
    answer();
    (el.querySelector('[aria-label="Select 2"]') as HTMLInputElement).click();
    f.detectChanges();
    button(el, 'Generate proforma').click();
    expect(generateFor).toHaveBeenCalledWith('b', '2026-12-06', '2026-12-06', ['s2']);
    expect(nav).toHaveBeenCalledWith(['/business-customer/billing', 'i-b']);
  });

  it('keeps the ticks on another page, drops them when a filter changes', () => {
    const { c, answer } = open();
    answer();
    c.ticked.set(new Set(['s1']));
    c.go(1);
    answer();
    expect(c.ticked().size).toBe(1);
    c.applyPreset('today');
    expect(c.ticked().size).toBe(0);
  });

  it('has no ticks for someone who may not bill', () => {
    const { answer, el, http } = open(false);
    http.expectNone((r) => r.url.endsWith('/unbilled/billable'));
    answer();
    expect(el.querySelector('.tick')).toBeNull();
    expect(el.querySelector('app-unbilled-bill-bar')).toBeNull();
  });

  it('groups by customer with the first and last day', () => {
    expect(billGroups(BILLABLE).map((g) => [g.customerId, g.from, g.to])).toEqual([['a', '2026-12-02', '2026-12-05'], ['b', '2026-12-06', '2026-12-06']]);
  });
});
