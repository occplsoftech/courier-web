import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MasterDataService } from '@features/masters/master-data.service';
import { NotificationService } from '@core/services/notification.service';
import { BusinessCustomerService } from './business-customer.service';
import { BranchCustomers } from './branch-customers';

const BRANCHES = [
  { id: 'b1', branchName: 'PUNE', branchCode: 'PUN', branchType: 'BRANCH' },
  { id: 'b2', branchName: 'MUMBAI', branchCode: 'MUM', branchType: 'BRANCH' }
];
const cust = (id: string, name: string) => ({ id, customerCode: id.toUpperCase(), customerType: 'BUSINESS', displayName: name, mobile: '98' + id, status: 'ACTIVE', version: 0 });
const CUSTOMERS = [cust('c1', 'PRIYA ENTERPRISES'), cust('c2', 'VIWA ENTERPRISES'), cust('c3', 'ACME')];

describe('BranchCustomers', () => {
  let svc: { allBusinessCustomers: any; branchAssignments: any; saveBranchCustomers: any };

  beforeEach(() => {
    svc = {
      allBusinessCustomers: vi.fn(() => of(CUSTOMERS)),
      branchAssignments: vi.fn(() => of([{ branchId: 'b1', customerId: 'c1' }, { branchId: 'b2', customerId: 'c2' }])),
      saveBranchCustomers: vi.fn((branchId: string, ids: string[]) => of({ branchId, added: 1, removed: 0, customerIds: ids }))
    };
    TestBed.configureTestingModule({
      imports: [BranchCustomers],
      providers: [provideRouter([]),
        { provide: BusinessCustomerService, useValue: svc },
        { provide: MasterDataService, useValue: { branchDirectory: () => of(BRANCHES) } },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } }]
    });
  });

  function render() {
    const f = TestBed.createComponent(BranchCustomers);
    f.detectChanges();
    return { f, c: f.componentInstance as unknown as Record<string, any>, el: f.nativeElement as HTMLElement };
  }

  it('asks for a branch first and counts customers in no branch', () => {
    const { el } = render();
    expect(el.querySelector('[data-bc-pick]')?.textContent).toContain('1 business customer is in no branch');
    expect(el.querySelector('[data-bc-row]')).toBeNull();
  });

  it('choosing a branch ticks its saved customers and shows other branches', () => {
    const { f, c, el } = render();
    c['choose']('b1');
    f.detectChanges();
    const rows = Array.from(el.querySelectorAll('[data-bc-row]'));
    expect(rows.length).toBe(3);
    const checked = rows.map((r) => (r.querySelector('input') as HTMLInputElement).checked);
    expect(checked).toEqual([true, false, false]);
    expect(rows[1].textContent).toContain('MUMBAI (MUM)');
    expect((el.querySelector('[data-bc-save]') as HTMLElement).querySelector('button')?.disabled).toBe(true);
  });

  it('ticking and saving sends exactly the ticked customers for the branch', () => {
    const { f, c } = render();
    c['choose']('b1');
    c['toggle']('c3');
    f.detectChanges();
    expect(c['dirty']()).toBe(true);
    c['save']();
    expect(svc.saveBranchCustomers).toHaveBeenCalledWith('b1', expect.arrayContaining(['c1', 'c3']));
    expect(svc.saveBranchCustomers.mock.calls[0][1].length).toBe(2);
    expect(c['dirty']()).toBe(false);
    expect(c['countFor']('b1')).toBe(2);
  });

  it('search and the "Not in any branch" filter narrow the rows; Tick shown ticks only those', () => {
    const { c } = render();
    c['choose']('b2');
    c['show'].set('unassigned');
    expect(c['rows']().map((r: any) => r.id)).toEqual(['c3']);
    c['setShown'](true);
    expect([...c['picked']()].sort()).toEqual(['c2', 'c3']);
    c['show'].set('all');
    c['search'].set('priya');
    expect(c['rows']().map((r: any) => r.id)).toEqual(['c1']);
  });
});
