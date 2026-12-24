import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { BranchCredentialsDialog } from '@features/branch/components/branch-credentials-dialog';
import { FranchiseBranchSetup } from './franchise-branch-setup';

const api = environment.apiBaseUrl;
const base = `${api}/partner-applications/a1`;
const place = (pincode: string, holder: string | null = null) => ({
  pincode, area: 'Camp', taluka: 'Pune', district: 'Pune', state: 'Maharashtra', serviceable: true,
  holderBranchId: holder, holderBranchName: holder ? 'Pune Hub' : null
});

function create() {
  const open = vi.fn(() => ({ afterClosed: () => of(undefined) }));
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: '**', children: [] }]),
      { provide: MatDialog, useValue: { open } }]
  });
  const f = TestBed.createComponent(FranchiseBranchSetup);
  f.componentRef.setInput('id', 'a1');
  f.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(base).flush({ success: true, data: { id: 'a1', referenceNo: 'FR-1', ownerName: 'Asha', franchiseType: 'DELIVERY', ownership: 'OTHER', locationTier: 'TIER_2' } });
  http.expectOne(`${base}/branch-setup`).flush({ success: true, data: {
    branchType: 'PICKUP_DELIVERY_PARTNER', branchName: 'Rao Logistics', loginEmail: 'asha@rao.example', loginEmailTaken: false, gstNumber: null,
    pincodes: [{ pincode: '411001', place: place('411001', 'h1'), services: [{ service: 'DOCUMENT', firstCutoff: '11:00:00', secondCutoff: null }] }]
  } });
  http.expectOne((r) => r.url === `${api}/branches`).flush({ success: true, data: { content: [{ id: 'h1', branchName: 'Pune Hub', branchCode: 'HUB' }] } });
  f.detectChanges();
  return { f, http, cmp: f.componentInstance, open };
}

describe('FranchiseBranchSetup', () => {
  it('starts with what the applicant asked for and says what is missing before sending anything', () => {
    const { http, cmp } = create();
    expect(cmp.branchName).toBe('Rao Logistics');
    expect(cmp.rows()[0].cells.DOCUMENT).toEqual({ on: true, first: '11:00', second: '' });
    cmp.create();
    expect(cmp.stopper()).toBe('Enter a branch code.');
    cmp.branchCode = 'RAO01';
    expect(cmp.stopper()).toContain('Remove 411001');
    cmp.hubId.set('h1');
    expect(cmp.stopper()).toContain('both cut-off times');
    http.verify();
  });

  it('adds a whole area with the ticked services, skipping held PIN codes', () => {
    const { http, cmp } = create();
    cmp.all.PARCEL = { on: true, first: '10:00', second: '16:00' };
    cmp.q = 'Camp';
    cmp.find();
    http.expectOne((r) => r.url === `${base}/branch-setup/places`).flush({ success: true, data: {
      places: [{ ...place('411001', 'h1') }, place('411002'), { ...place('411003', 'b9'), holderBranchName: 'Baner' }], more: false } });
    cmp.addAll();
    expect(cmp.rows().map((r) => r.pincode)).toEqual(['411001', '411002']);
    expect(cmp.rows()[1].cells.PARCEL).toEqual({ on: true, first: '10:00', second: '16:00' });
  });

  it('sets times on all, sends them, and shows the login once', () => {
    const { http, cmp, open } = create();
    cmp.branchCode = ' RAO01 ';
    cmp.hubId.set('h1');
    cmp.all.DOCUMENT = { on: true, first: '11:00', second: '17:00' };
    cmp.applyAll();
    cmp.create();
    const r = http.expectOne(`${base}/branch`);
    expect(r.request.body).toEqual({
      branchCode: 'RAO01', branchName: 'Rao Logistics', loginEmail: 'asha@rao.example', gstNumber: null, hubId: 'h1',
      pincodes: [{ pincode: '411001', services: [{ service: 'DOCUMENT', firstCutoff: '11:00', secondCutoff: '17:00' }] }]
    });
    r.flush({ success: true, data: { branchId: 'b1', branchCode: 'RAO01', branchName: 'Rao Logistics', loginEmail: 'asha@rao.example', temporaryPassword: 'x' } });
    expect(open).toHaveBeenCalledWith(BranchCredentialsDialog, expect.objectContaining({ disableClose: true }));
  });
});
