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

describe('CashBillDialog', () => {
  const base = { bill: null, notAllowed: null, customerName: 'PRIYANKA', customerAddress: 'PUNE', customerMobile: null,
    taxableAmount: 100, gstAmount: 18, totalAmount: 118, gstCharged: true, gstType: 'CGST_SGST', gstPercent: 18,
    destinationState: 'MAHARASHTRA', nonTaxableAmount: 0, cgstAmount: 9, sgstAmount: 9, igstAmount: 0, roundOff: 0, bookedTotal: 118 };
  const bill = { billNumber: 'CB/2026-27/0007', billDate: '2026-12-22', customerName: 'PRIYANKA', taxableAmount: 100, cgstAmount: 9,
    sgstAmount: 9, igstAmount: 0, totalAmount: 118, changed: null, shipmentNumber: '708540', shipments: [{ shipmentId: 's1', shipmentNumber: '708540' }] };
  const make = (state: object, admin = true, data: object = {}) => {
    const api = { get: vi.fn(() => of(state)), post: vi.fn((url: string, _body?: unknown) => of((url.endsWith('/preview') ? state : bill) as object)) };
    TestBed.configureTestingModule({ providers: [
      { provide: MAT_DIALOG_DATA, useValue: { shipmentId: 's1', shipmentNumber: '708540', ...data } },
      { provide: ApiService, useValue: api },
      { provide: AuthService, useValue: { hasAnyRole: () => admin, companyLogo: () => null } },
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
      { customerName: 'PRIYANKA', customerAddress: 'PUNE', customerGstin: '27ABCDE1234F1Z5', gst: true, gstPercent: null });
    expect(c['print']).toHaveBeenCalledOnce();
    expect(text()).toContain('CB/2026-27/0007');
  });

  it('GST charged at booking stays on; charged none, it can be added, with the type by the destination and the rate editable', () => {
    const box = (f: { nativeElement: HTMLElement }) => f.nativeElement.querySelector<HTMLInputElement>('[data-gst]')!;
    const charged = make(base);
    expect(box(charged.f).checked).toBe(true);
    expect(box(charged.f).disabled).toBe(true);
    TestBed.resetTestingModule();

    const none = { ...base, taxableAmount: 84, gstAmount: 0, totalAmount: 84, gstCharged: false, gstType: 'IGST', destinationState: 'GUJARAT',
      cgstAmount: 0, sgstAmount: 0, bookedTotal: 84 };
    const { f, c, api, text } = make(none);
    expect(box(f).checked).toBe(false);
    expect(text()).not.toContain('IGST');
    api.get.mockReturnValueOnce(of({ ...none, igstAmount: 15.12, roundOff: -0.12, totalAmount: 99 }));
    box(f).click();
    f.detectChanges();
    expect(api.get).toHaveBeenLastCalledWith('/shipments/s1/cash-bill', { gst: true });
    expect(text()).toContain('IGST 18%');
    expect(text()).toContain('Destination GUJARAT: another state, so IGST');
    expect(text()).toContain('15.00 more than the');

    // The rate can be typed, and goes to the bill.
    const rate = () => (f.nativeElement as HTMLElement).querySelector<HTMLInputElement>('[data-gst-percent]')!;
    const type = (v: string) => { rate().value = v; rate().dispatchEvent(new Event('change')); f.detectChanges(); };
    api.get.mockReturnValueOnce(of({ ...none, gstType: 'CGST_SGST', gstPercent: 5, cgstAmount: 2.1, sgstAmount: 2.1, totalAmount: 88 }));
    type('5');
    expect(api.get).toHaveBeenLastCalledWith('/shipments/s1/cash-bill', { gst: true, gstPercent: 5 });
    expect(text()).toContain('CGST 2.5%');
    expect(text().indexOf('CGST 2.5%')).toBeLessThan(text().indexOf('SGST 2.5%'));
    const calls = api.get.mock.calls.length;
    type('0');
    type('41');
    expect(api.get.mock.calls.length).toBe(calls);
    expect(rate().value).toBe('5');
    c['issue']();
    expect(api.post).toHaveBeenLastCalledWith('/shipments/s1/cash-bill', expect.objectContaining({ gst: true, gstPercent: 5 }));
  });

  it('takes the choice back and says why when GST cannot be added', () => {
    const none = { ...base, gstCharged: false };
    const { f, c, api, text } = make(none);
    api.get.mockReturnValueOnce(of({ ...none, notAllowed: 'The company has no GST rate.' }));
    c['setGst'](true);
    f.detectChanges();
    expect(c['gst']()).toBe(false);
    expect(text()).toContain('Create & Print');
    expect(TestBed.inject(NotificationService).error).toHaveBeenCalledWith('The company has no GST rate.');
  });

  describe('several shipments', () => {
    const row = (id: string, problem: string | null = null) => ({ shipmentId: id, shipmentNumber: id.toUpperCase(), customerName: 'ASHA', destinationState: 'GUJARAT', amount: 84, problem });
    const none = { ...base, gstCharged: false, gstType: 'IGST', cgstAmount: 0, sgstAmount: 0, totalAmount: 168, bookedTotal: 168 };

    it('previews them together, adds GST, and creates one bill', () => {
      const created = vi.fn();
      const { f, c, api, text } = make({ shipments: [row('s1'), row('s2')], differentCustomers: true, state: none }, true, { shipmentIds: ['s1', 's2'], created });
      expect(api.post).toHaveBeenCalledWith('/cash-bills/preview', { shipmentIds: ['s1', 's2'] });
      expect(text()).toContain('Cash Bill — 2 shipments');
      expect(text()).toContain('different senders');
      c['setGst'](true);
      expect(api.post).toHaveBeenLastCalledWith('/cash-bills/preview', { shipmentIds: ['s1', 's2'], gst: true });
      c['issue']();
      f.detectChanges();
      expect(api.post).toHaveBeenLastCalledWith('/cash-bills', expect.objectContaining({ shipmentIds: ['s1', 's2'], customerName: 'PRIYANKA', gst: true }));
      expect(created).toHaveBeenCalledOnce();
      expect(c['print']).toHaveBeenCalledOnce();
    });

    it('a shipment that cannot be billed is named and can be taken off', () => {
      const { f, api, text } = make({ shipments: [row('s1'), row('s2', 'Already on bill CB/2026-27/0001.')], differentCustomers: false,
        state: { ...none, notAllowed: 'S2: Already on bill CB/2026-27/0001.' } }, true, { shipmentIds: ['s1', 's2'] });
      expect(text()).not.toContain('Create & Print');
      api.post.mockReturnValueOnce(of({ shipments: [row('s1')], differentCustomers: false, state: none }));
      (f.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.cb__x')[1].click();
      f.detectChanges();
      expect(api.post).toHaveBeenLastCalledWith('/cash-bills/preview', { shipmentIds: ['s1'] });
      expect(text()).toContain('Create & Print');
      expect(text()).not.toContain('Already on bill');
    });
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
