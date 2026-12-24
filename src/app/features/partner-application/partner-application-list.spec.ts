import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { NotificationService } from '@core/services/notification.service';
import { PartnerApplicationList } from './partner-application-list';

const base = `${environment.apiBaseUrl}/partner-applications`;
const page = { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0, first: true, last: true, hasNext: false };

function create() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  const f = TestBed.createComponent(PartnerApplicationList);
  f.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne(`${base}/summary/new`).flush({ success: true, data: { FRANCHISE: 1, RIDER: 2, BUSINESS_CLIENT: 0 } });
  http.expectOne((r) => r.url === `${base}/summary`).flush({ success: true, data: { NEW: 1 } });
  http.expectOne((r) => r.url === base).flush({ success: true, data: page });
  f.detectChanges();
  return { f, http, cmp: f.componentInstance };
}
const button = (f: { nativeElement: HTMLElement }) =>
  Array.from(f.nativeElement.querySelectorAll('app-button')).find((b: Element) => /Download Excel|Preparing/.test(b.textContent ?? '')) as HTMLElement;

describe('PartnerApplicationList tabs', () => {
  it('shows new counts, and a tab reads only its own kind, its counts and its Excel file', () => {
    const { f, http, cmp } = create();
    const tab = (k: string) => f.nativeElement.querySelector(`[data-kind=${k}]`) as HTMLElement;
    expect(tab('RIDER').textContent).toContain('2 new');
    expect(tab('BUSINESS_CLIENT').textContent).not.toContain('new');
    cmp.status.set('ON_HOLD');
    cmp.type = 'SUPER';
    tab('RIDER').click();
    f.detectChanges();
    expect(http.expectOne((r) => r.url === `${base}/summary`).request.params.get('kind')).toBe('RIDER');
    const list = http.expectOne((r) => r.url === base);
    expect(list.request.params.get('kind')).toBe('RIDER');
    expect(list.request.params.has('status')).toBe(false);
    expect(list.request.params.has('franchiseType')).toBe(false);
    list.flush({ success: true, data: { ...page, totalElements: 1, content: [{ id: 'r1', kind: 'RIDER', referenceNo: 'RD-000009', ownerName: 'Sunil More',
      mobile: '9876543210', status: 'NEW', vehicleType: 'ELECTRIC', workType: 'PART_TIME', ownership: 'OTHER', createdAt: '2026-12-24T10:00:00Z' }] } });
    f.detectChanges();
    const text = f.nativeElement.textContent;
    expect(text).toContain('Electric two-wheeler');
    expect(text).toContain('Part time');
    expect(text).not.toContain('Owned by');
    cmp.download();
    expect(http.expectOne((x) => x.url === `${base}/export`).request.params.get('kind')).toBe('RIDER');
  });
});

describe('PartnerApplicationList Download Excel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('exports with the active filters, saves xlsx, and is disabled while in flight', () => {
    const { f, http, cmp } = create();
    const create_ = vi.fn(() => 'blob:x');
    URL.createObjectURL = create_;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    cmp.status.set('NEW');
    cmp.type = 'FRANCHISE' as never;
    cmp.q = ' 4110 ';
    cmp.download();
    f.detectChanges();
    expect(cmp.exporting()).toBe(true);
    expect(button(f).textContent).toContain('Preparing');
    expect(button(f).querySelector('button')?.disabled).toBe(true);

    cmp.download(); // second click while in flight sends nothing
    const r = http.expectOne((x) => x.url === `${base}/export`);
    expect(r.request.params.get('status')).toBe('NEW');
    expect(r.request.params.get('franchiseType')).toBe('FRANCHISE');
    expect(r.request.params.get('q')).toBe('4110');
    r.flush(new Blob(['x']));
    f.detectChanges();

    expect(create_).toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
    expect(cmp.exporting()).toBe(false);
    expect(button(f).textContent).toContain('Download Excel');
    http.verify();
  });

  it('shows an error toast and re-enables the button when the export fails', () => {
    const { http, cmp } = create();
    const err = vi.spyOn(TestBed.inject(NotificationService), 'error').mockImplementation(() => undefined);
    cmp.download();
    http.expectOne((x) => x.url === `${base}/export`).flush(new Blob(['x']), { status: 500, statusText: 'x' });
    expect(err).toHaveBeenCalledWith('Could not prepare the Excel file.');
    expect(cmp.exporting()).toBe(false);
  });
});
