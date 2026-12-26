import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LoadingSheet } from './loading-sheet';

describe('Loading Sheet: CD number', () => {
  it('goes with the new manifest, and the box is empty for the next one', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(LoadingSheet);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match(() => true); // page lookups are not under test
    const c = f.componentInstance as unknown as Record<string, any>;
    c['myBranchId'] = 'me';
    c['createForm'].get('deliveryBranchId').setValue('kot', { emitEvent: false });
    c['createForm'].get('shipmentIds').setValue(['s1']);
    const box = (f.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#ls-cd')!;
    box.value = ' CD-5512 ';
    box.dispatchEvent(new Event('input'));
    c['createManifest']();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/manifests'));
    expect(req.request.body).toMatchObject({ deliveryBranchId: 'kot', shipmentIds: ['s1'], forwardingNumber: 'CD-5512' });
    req.flush({ data: { id: 'm1', manifestNumber: 'LS-1' } });
    expect(c['createForm'].get('forwardingNumber').value).toBeFalsy();
  });
});
