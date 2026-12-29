import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { PermissionService } from '@core/auth/permission.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { DemandRow, PincodeDemand, lastMonths } from './pincode-demand';

const row = (over: Partial<DemandRow> = {}): DemandRow => ({ rank: 1, pincode: '411045', area: 'Baner', taluka: 'Haveli', district: 'Pune', state: 'Maharashtra',
  requests: 9, lastMonth: 4, customers: 3, staff: 5, portal: 2, website: 2, api: 0, lastAsked: '2026-12-20', now: 'OFF', missing: [],
  nearby: { branchId: 'b1', branchName: 'Aundh', pincode: '411007', sameTaluka: true, franchise: true, hub: 'Pune Hub', laneLive: false }, plan: null, ...over });

describe('PincodeDemand', () => {
  let admin = true;
  let http: HttpTestingController;
  const confirm = vi.fn(() => of(true));
  const report = (rows: DemandRow[], page = 0) => ({ data: { month: '2026-12', startsOn: '2027-01-01', pincodes: rows.length, requests: 9,
    counts: { OPEN: rows.length }, rows: { content: rows, page, size: 25, totalElements: rows.length, totalPages: 1 } } });

  beforeEach(() => {
    admin = true;
    confirm.mockClear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: DialogService, useValue: { confirm } }, { provide: PermissionService, useValue: { hasRole: () => admin } }] });
    http = TestBed.inject(HttpTestingController);
  });

  function open(rows: DemandRow[]) {
    const f = TestBed.createComponent(PincodeDemand);
    f.detectChanges();
    http.match((r) => r.url.includes('/branches')).forEach((r) => r.flush({ data: { content: [{ id: 'b1', branchName: 'Aundh', branchCode: 'AUN' }] } }));
    http.expectOne((r) => r.url === '/api/v1/pincode-demand' && r.params.get('show') === 'OPEN').flush(report(rows));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const click = (label: string) => {
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim().startsWith(label))!.click();
      f.detectChanges();
    };
    return { f, el, click };
  }

  it('lists the last 12 months by the India date', () => {
    const months = lastMonths(new Date('2026-12-31T20:00:00Z'));
    expect(months[0]).toBe('2027-01');
    expect(months[11]).toBe('2026-02');
  });

  it('shows the ranked demand and plans it with the nearest branch', () => {
    const { el, click } = open([row()]);
    const cells = Array.from(el.querySelectorAll('tbody tr:first-child td')).map((c) => c.textContent!.trim());
    expect(cells.slice(6, 12)).toEqual(['4', '3', '5', '2', '2', '0']);
    expect(el.textContent).toContain('delivers 411007, same taluka');
    click('Switch on');
    click('Plan it');
    http.expectOne((r) => r.method === 'PUT' && r.url === '/api/v1/pincode-demand/411045/switch-on?branchId=b1').flush({ data: {} });
    http.expectOne((r) => r.url === '/api/v1/pincode-demand').flush(report([]));
  });

  it('reads every page, and a PIN code filters by who could deliver', () => {
    const f = TestBed.createComponent(PincodeDemand);
    f.detectChanges();
    const page = (n: number, rows: DemandRow[]) => { const r = report(rows, n); return { data: { ...r.data, rows: { ...r.data.rows, totalElements: 3, totalPages: 2 } } }; };
    http.expectOne((r) => r.url === '/api/v1/pincode-demand' && r.params.get('page') === '0').flush(page(0, [row(), row({ pincode: '411046' })]));
    http.expectOne((r) => r.url === '/api/v1/pincode-demand' && r.params.get('page') === '1').flush(page(1, [row({ pincode: '411047', nearby: null })]));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('tbody tr')).toHaveLength(3);
    (f.componentInstance as unknown as Record<string, any>)['grid'].filter('nearby', { contains: '', values: ['Aundh'], exclude: false });
    f.detectChanges();
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(el.querySelector('app-report-stats')!.textContent).toContain('18');
  });

  it('asks before removing a plan', () => {
    const { click } = open([row({ plan: { status: 'PLANNED', branchId: 'b1', branchName: 'Aundh', startsOn: '2027-01-01' } })]);
    click('Remove plan');
    expect(confirm).toHaveBeenCalled();
    http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/v1/pincode-demand/411045/plan').flush({ data: null });
  });

  it('offers no switch-on for a PIN code that is not in Masters or only partly off', () => {
    const { el } = open([row({ now: 'NOT_ON_FILE', nearby: null }), row({ pincode: '411046', now: 'PART_OFF', missing: ['Air'], nearby: null })]);
    expect(el.textContent).toContain('add it in Masters');
    expect(el.textContent).toContain('Still off: Air');
    expect(Array.from(el.querySelectorAll('tbody button')).some((b) => b.textContent!.includes('Switch on'))).toBe(false);
  });

  it('lets a branch manager read but not decide or see who asked', () => {
    admin = false;
    const { el } = open([row()]);
    expect(el.textContent).toContain('411045');
    expect(el.querySelectorAll('tbody button').length).toBe(0);
  });
});
