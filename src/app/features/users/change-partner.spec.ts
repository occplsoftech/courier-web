import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { NotificationService } from '@core/services/notification.service';
import { ChangePartnerDialog, NEW_CO_LOADER, firmOf, resultText } from './components/change-partner-dialog';
import { PartnerLink, partnerText } from './partner-user.service';

const API = environment.apiBaseUrl;
const held: PartnerLink = { userId: 'u1', role: 'CO_LOADER', coLoaderId: 'c1', vendorBranchId: null, partnerName: 'On Time Express', from: '2026-01-01' };

function open(current: PartnerLink | null = null, vendorBranches: unknown[] = []) {
  const close = vi.fn();
  const notify = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
    { provide: MatDialogRef, useValue: { close } }, { provide: NotificationService, useValue: notify },
    { provide: MAT_DIALOG_DATA, useValue: { userId: 'u1', displayName: 'Mohan - On Time Express', current } }] });
  const f = TestBed.createComponent(ChangePartnerDialog);
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(`${API}/billing-partners/link-options`).flush({ success: true, data: { vendorBranches, coLoaders: [
    { id: 'c1', name: 'On Time Express', active: false }, { id: 'c2', name: 'POBC', active: true }, { id: 'c3', name: 'Old', active: false }] } });
  f.detectChanges();
  return { f, c: f.componentInstance, http, close, notify, text: () => f.nativeElement.textContent as string };
}

describe('Users → Change to vendor / co-loader', () => {
  it('suggests the firm from the user name and adds it as a new co-loader', () => {
    const { c, http, close, notify } = open();
    c.kind.set('CO_LOADER');
    c.coLoader.setValue(NEW_CO_LOADER);
    c.save();
    const r = http.expectOne(`${API}/partner-users/u1`);
    expect(r.request.method).toBe('PUT');
    expect(r.request.body).toEqual({ role: 'CO_LOADER', coLoaderId: null, newCoLoaderName: 'On Time Express', vendorBranchId: null, from: c.from.value });
    r.flush({ success: true, data: { link: held, priced: 0, unpriced: 36 } });
    expect(notify.success).toHaveBeenCalledWith('Changed to co-loader On Time Express. 36 past shipment(s) added to DRS / Manifest Activities, 36 without a rate. See the user under Vendor > Partner Master.');
    expect(close).toHaveBeenCalledWith(true);
  });

  it('sends only the vendor when changing a co-loader user to a vendor', () => {
    const { c, http } = open(held, [{ id: 'v1', name: 'Nagpur Partner', active: true }]);
    c.kind.set('VENDOR');
    c.vendor.setValue('v1');
    c.save();
    expect(http.expectOne(`${API}/partner-users/u1`).request.body).toMatchObject({ role: 'VENDOR', coLoaderId: null, vendorBranchId: 'v1' });
  });

  it('asks for the choice, says when there is no vendor, and shows the server refusal', () => {
    const { f, c, http, notify, close, text } = open();
    c.kind.set('VENDOR');
    f.detectChanges();
    expect(text()).toContain('There is no vendor yet');
    c.save();
    expect(notify.error).toHaveBeenCalledWith('Choose the vendor.');
    c.kind.set('CO_LOADER');
    c.save();
    expect(notify.error).toHaveBeenCalledWith('Choose the co-loader.');
    c.coLoader.setValue('c2');
    c.save();
    http.expectOne(`${API}/partner-users/u1`).flush({ message: 'Co-loader POBC is switched off.' }, { status: 422, statusText: 'x' });
    expect(notify.error).toHaveBeenCalledWith('Co-loader POBC is switched off.');
    expect(close).not.toHaveBeenCalled();
  });

  it('changes a partner user back to staff; for staff nothing is sent', () => {
    const a = open(held);
    expect(a.c.kind()).toBe('CO_LOADER');
    expect(a.c.from.value > held.from).toBe(true);
    a.c.kind.set('STAFF');
    a.c.save();
    const r = a.http.expectOne(`${API}/partner-users/u1`);
    expect(r.request.method).toBe('DELETE');
    r.flush({ success: true, data: null });
    expect(a.close).toHaveBeenCalledWith(true);
    TestBed.resetTestingModule();
    const b = open();
    b.c.save();
    b.http.expectNone(`${API}/partner-users/u1`);
    expect(b.close).toHaveBeenCalledWith(null);
  });

  it('names', () => {
    expect(firmOf('Mohan - On Time Express')).toBe('On Time Express');
    expect(firmOf('Mohan')).toBe('Mohan');
    expect(partnerText(held)).toBe('Co-loader: On Time Express');
    expect(resultText({ link: held, priced: 0, unpriced: 0 })).toContain('New deliveries will show');
  });
});
