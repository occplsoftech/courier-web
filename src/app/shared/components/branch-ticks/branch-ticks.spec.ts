import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it } from 'vitest';
import { firstValueFrom } from 'rxjs';
import { BranchTicks } from './branch-ticks';

const ok = (data: unknown) => ({ success: true, data });
const page = (content: unknown[]) => ({ content, page: 0, size: content.length, totalElements: content.length, totalPages: 1, first: true, last: true, hasNext: false });

function create(memberId: string | null, memberType = 'CO_LOADER') {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(BranchTicks);
  fixture.componentRef.setInput('memberType', memberType);
  fixture.componentRef.setInput('memberId', memberId);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne((r) => r.url.includes('/branches/directory')).flush(ok(page([
    { id: 'pune', branchCode: 'PUN', branchName: 'Pune', branchType: 'BRANCH', status: 'ACTIVE', postalCode: '', gstPercentage: 0 },
    { id: 'mumbai', branchCode: 'MUM', branchName: 'Mumbai', branchType: 'BRANCH', status: 'ACTIVE', postalCode: '', gstPercentage: 0 },
    { id: 'pdp', branchCode: 'PDP', branchName: 'Vendor X', branchType: 'PICKUP_DELIVERY_PARTNER', status: 'ACTIVE', postalCode: '', gstPercentage: 0 }
  ])));
  return { fixture, c: fixture.componentInstance, http };
}

describe('BranchTicks', () => {
  it('shows a tick box per branch (not vendors), with the member\'s current branches ticked', () => {
    const { fixture, c, http } = create('cl-1');
    http.expectOne((r) => r.url.endsWith('/branch-assignments')).flush(ok([
      { memberType: 'CO_LOADER', memberId: 'cl-1', branchId: 'mumbai' },
      { memberType: 'VENDOR', memberId: 'cl-1', branchId: 'pune' }
    ]));
    fixture.detectChanges();
    const boxes = [...fixture.nativeElement.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    expect(boxes.length).toBe(2);
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    expect(c.changed()).toBe(false);
  });

  it('lets several branches be ticked and saves exactly those', async () => {
    const { fixture, c, http } = create('boy-1', 'DELIVERY_BOY');
    http.expectOne((r) => r.url.endsWith('/branch-assignments')).flush(ok([]));
    fixture.detectChanges();
    const boxes = [...fixture.nativeElement.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    boxes.forEach((b) => { b.checked = true; b.dispatchEvent(new Event('change')); });
    expect(c.changed()).toBe(true);

    const done = firstValueFrom(c.saveFor('boy-1'));
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/branch-assignments/DELIVERY_BOY/boy-1'));
    expect([...(put.request.body.branchIds as string[])].sort()).toEqual(['mumbai', 'pune']);
    put.flush(ok({}));
    await done;
  });

  it('sends nothing when the ticks did not change', async () => {
    const { c, http } = create(null);
    expect(await firstValueFrom(c.saveFor('new-id'))).toBeNull();
    http.verify();
  });

  it('a vendor or co-loader with no branches starts with every branch ticked, and saves nothing for that', async () => {
    const { fixture, c, http } = create('cl-1');
    http.expectOne((r) => r.url.endsWith('/branch-assignments')).flush(ok([]));
    fixture.detectChanges();
    const boxes = [...fixture.nativeElement.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, true]);
    expect(c.changed()).toBe(false);
    expect(await firstValueFrom(c.saveFor('cl-1'))).toBeNull();
    http.verify();
  });

  it('a new co-loader starts with every branch ticked; unticking one saves the rest', async () => {
    const { fixture, c, http } = create(null);
    fixture.detectChanges();
    const boxes = [...fixture.nativeElement.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, true]);
    expect(await firstValueFrom(c.saveFor('new-id'))).toBeNull();

    boxes[1].checked = false; boxes[1].dispatchEvent(new Event('change'));   // untick Pune (sorted: Mumbai, Pune)
    const done = firstValueFrom(c.saveFor('new-id'));
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/branch-assignments/CO_LOADER/new-id'));
    expect(put.request.body.branchIds).toEqual(['mumbai']);
    put.flush(ok({}));
    await done;
  });

  it('ticking every branch again on a vendor clears its rows (every branch, new ones too)', async () => {
    const { fixture, c, http } = create('v-1', 'VENDOR');
    http.expectOne((r) => r.url.endsWith('/branch-assignments')).flush(ok([{ memberType: 'VENDOR', memberId: 'v-1', branchId: 'pune' }]));
    fixture.detectChanges();
    const boxes = [...fixture.nativeElement.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([false, true]);
    boxes[0].checked = true; boxes[0].dispatchEvent(new Event('change'));
    expect(c.changed()).toBe(true);
    const done = firstValueFrom(c.saveFor('v-1'));
    const put = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/branch-assignments/VENDOR/v-1'));
    expect(put.request.body.branchIds).toEqual([]);
    put.flush(ok({}));
    await done;
  });
});
