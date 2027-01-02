import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { PermissionService } from '@core/auth/permission.service';
import { NotificationService } from '@core/services/notification.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { BusinessBillingService } from './business-billing.service';
import { BillingList, cancelMessage, nextDay } from './billing-list';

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

describe('BillingList: select and cancel', () => {
  const inv = (id: string, over: object = {}) => ({ id, invoiceNumber: id.toUpperCase(), status: 'UNPAID', approvalStatus: 'PENDING', proforma: true,
    customerName: 'Aexonic', invoiceDate: '2026-12-01', periodFrom: '2026-11-01', periodTo: '2026-11-30', shipmentsCount: 1,
    totalAmount: 100, prepaidAmount: 0, amountPaid: 0, balance: 100, ...over });
  function open(list: any[], { allowed = true, yes = true, refuse = [] as string[] } = {}) {
    let rows = list;
    const cancel = vi.fn((id: string) => {
      if (refuse.includes(id)) return throwError(() => ({ error: { message: 'Refused.' } }));
      rows = rows.map((r) => (r.id === id ? { ...r, status: 'CANCELLED' } : r));
      return of({});
    });
    const confirm = vi.fn((_: { title: string; message: string }) => of(yes));
    const notify = { success: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: BusinessBillingService, useValue: { invoices: () => of(rows), cancel } },
      { provide: PermissionService, useValue: { canAccess: () => allowed } },
      { provide: DialogService, useValue: { confirm } }, { provide: NotificationService, useValue: notify },
      { provide: BusinessCustomerService, useValue: { businessCustomers: () => of({ content: [] }) } }] });
    const f = TestBed.createComponent(BillingList);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const c = f.componentInstance as unknown as Record<string, any>;
    const box = (label: string) => el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    const click = (label: string) => { box(label).click(); f.detectChanges(); };
    const run = () => { c['cancelSelected'](); f.detectChanges(); };
    return { f, c, el, box, click, run, cancel, confirm, notify, picked: () => c['selected']().map((r: { id: string }) => r.id) };
  }

  it('ticks rows without opening them, and shows how many and how much', () => {
    const p = open([inv('a1'), inv('b2', { totalAmount: 50 })]);
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    expect(p.el.querySelector('[data-selection-bar]')).toBeNull();
    p.click('Select A1'); p.click('Select B2');
    expect(p.el.querySelector('[data-selection-bar]')!.textContent).toContain('2 selected');
    expect(p.el.querySelector('[data-selection-bar]')!.textContent).toContain('150.00');
    expect(opened).not.toHaveBeenCalled();
    opened.mockRestore();
  });

  it('select all takes this page only; one with a payment can be mailed but stops cancelling', () => {
    const p = open([inv('paid', { amountPaid: 10 }), ...Array.from({ length: 24 }, (_, i) => inv('n' + i))]);
    p.click('Select all on this page');
    expect(p.picked()).toHaveLength(20);
    expect(p.el.querySelector('[data-selection-bar]')!.textContent).toContain('1 of them has a payment');
    p.run();
    expect(p.confirm).not.toHaveBeenCalled();
    p.click('Select PAID');
    p.run();
    expect(p.confirm).toHaveBeenCalled();
  });

  it('Send mail opens the box for the ticked ones, then clears the selection and loads the list again', () => {
    const p = open([inv('a1', { emailStatus: 'FAILED' }), inv('b2', { amountPaid: 100 }), inv('c3')]);
    expect(p.el.textContent).toContain('E-mail failed');
    const dialog = vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({ afterClosed: () => of(true) } as never);
    p.click('Select A1'); p.click('Select B2');
    p.c['mailSelected']();
    expect(dialog.mock.calls[0][1]?.data).toEqual({ ids: ['a1', 'b2'] });
    expect(p.picked()).toEqual([]);
  });

  it('cancels the ticked ones after the confirmation, and clears the selection', () => {
    const p = open([inv('a1'), inv('b2', { proforma: false }), inv('c3')]);
    p.click('Select A1'); p.click('Select B2'); p.run();
    expect(p.confirm.mock.calls[0][0].message).toContain('1 proforma(s) and 1 final invoice(s): A1, B2.');
    expect(p.cancel.mock.calls.map((x) => x[0])).toEqual(['a1', 'b2']);
    expect(p.c['rows']().map((r: { id: string }) => r.id)).toEqual(['c3']);
    expect(p.picked()).toEqual([]);
    expect(p.notify.success).toHaveBeenCalledWith('2 cancelled. Their bookings can be billed again.');
    expect(p.notify.error).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is refused', () => {
    const p = open([inv('a1')], { yes: false });
    p.click('Select A1'); p.run();
    expect(p.cancel).not.toHaveBeenCalled();
    expect(p.picked()).toEqual(['a1']);
  });

  it('carries on after one the server refuses, names it and keeps it ticked', () => {
    const p = open([inv('a1'), inv('b2'), inv('c3')], { refuse: ['b2'] });
    p.click('Select all on this page'); p.run();
    expect(p.cancel).toHaveBeenCalledTimes(3);
    expect(p.notify.success).not.toHaveBeenCalled();
    expect(p.notify.error).toHaveBeenCalledWith('2 cancelled, 1 not cancelled. B2: Refused.');
    expect(p.picked()).toEqual(['b2']);
    expect(p.c['cancelling']()).toBe(false);
  });

  it('has no tick boxes for someone who may not cancel', () => {
    expect(open([inv('a1')], { allowed: false }).el.querySelector('input[type=checkbox]')).toBeNull();
  });

  it('the confirmation lists the first 10, and speaks of the number only for final invoices', () => {
    const m = cancelMessage(Array.from({ length: 12 }, (_, i) => ({ invoiceNumber: 'PF' + i, proforma: true })));
    expect(m).toContain('PF9 and 2 more');
    expect(m).not.toContain('next invoice');
    expect(cancelMessage([{ invoiceNumber: 'X', proforma: false }])).toContain('given to the next invoice');
  });
});
