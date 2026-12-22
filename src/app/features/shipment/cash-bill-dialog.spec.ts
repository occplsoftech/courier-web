import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from '@core/services/api.service';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { CompanyProfileService } from '@features/company/company-profile.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { CashBillDialog } from './cash-bill-dialog';
import { ShipmentService } from './shipment.service';

describe('CashBillDialog', () => {
  const base = { bill: null, notAllowed: null, customerName: 'PRIYANKA', customerAddress: 'PUNE', customerMobile: null,
    taxableAmount: 100, gstAmount: 18, totalAmount: 118 };
  const bill = { billNumber: 'CB/2026-27/0007', billDate: '2026-12-22', customerName: 'PRIYANKA', taxableAmount: 100, cgstAmount: 9,
    sgstAmount: 9, igstAmount: 0, totalAmount: 118, changed: null };
  const make = (state: object, admin = true) => {
    const api = { get: vi.fn(() => of(state)), post: vi.fn(() => of(bill)) };
    TestBed.configureTestingModule({ providers: [
      { provide: MAT_DIALOG_DATA, useValue: { shipmentId: 's1', shipmentNumber: '708540' } },
      { provide: ApiService, useValue: api },
      { provide: AuthService, useValue: { hasAnyRole: () => admin, companyLogo: () => null } },
      { provide: ShipmentService, useValue: { get: () => of({ id: 's1' }) } },
      { provide: CompanyProfileService, useValue: { get: () => of(null) } },
      { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: DialogService, useValue: { prompt: () => of('wrong GSTIN') } }] });
    const f = TestBed.createComponent(CashBillDialog);
    const c = f.componentInstance as unknown as Record<string, any>;
    c['print'] = vi.fn();
    f.detectChanges();
    return { f, c, api, text: () => (f.nativeElement as HTMLElement).textContent ?? '' };
  };

  it('starts from the sender, checks the GSTIN, then creates and prints', () => {
    const { f, c, api, text } = make(base);
    expect(c['name']()).toBe('PRIYANKA');
    expect(text()).toContain('118.00');
    c['gstin'].set('27ABC');
    expect(c['gstinWrong']()).toBe(true);
    c['gstin'].set('27ABCDE1234F1Z5');
    expect(c['gstinWrong']()).toBe(false);
    c['issue']();
    f.detectChanges();
    expect(api.post).toHaveBeenCalledWith('/shipments/s1/cash-bill',
      { customerName: 'PRIYANKA', customerAddress: 'PUNE', customerGstin: '27ABCDE1234F1Z5' });
    expect(c['print']).toHaveBeenCalledOnce();
    expect(text()).toContain('CB/2026-27/0007');
  });

  it('says why no bill can be made and offers no create button', () => {
    const { text } = make({ ...base, notAllowed: 'Only a cash (Paid) booking gets a cash bill.' });
    expect(text()).toContain('Only a cash (Paid) booking');
    expect(text()).not.toContain('Create & Print');
  });

  it('shows an issued bill; only the company admin can cancel it', () => {
    const a = make({ ...base, bill });
    expect(a.text()).toContain('Print Bill');
    expect(a.text()).toContain('Cancel Bill');
    a.c['cancel']();
    expect(a.api.post).toHaveBeenCalledWith('/shipments/s1/cash-bill/cancel', { reason: 'wrong GSTIN' });
    TestBed.resetTestingModule();
    expect(make({ ...base, bill }, false).text()).not.toContain('Cancel Bill');
  });
});
