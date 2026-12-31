import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { NotificationService } from '@core/services/notification.service';
import { BusinessCustomerService } from '@features/business-customer/business-customer.service';
import { DialogService } from '@shared/components/ui-dialog/dialog.service';
import { AssignCustomers } from './assign-customers';
import { AssignCustomersService, suggestCustomer } from './assign-customers.service';

const named = (...names: string[]) => names.map((name) => ({ name }));

describe('suggestCustomer', () => {
  const all = named('CITY EXPRESS SERVICES', 'Hdfc Bank Limited KARAD', 'Hdfc Bank Limited PUNE HO', 'Schindler India Pvt. Ltd. NASHIK',
    'Schindler India Pvt. Ltd. - BANER', 'K J PACK -ANJALI ANIL JOSHI', 'Shandong Heavy Industry India Private Limited',
    'Shandong Heavy Industry India Private Limited - REVERSE PICKUP', 'Falcon Couriers', 'Falcon Couriers Mumbai');

  it.each([
    ['CITY EXPRESS', 'CITY EXPRESS SERVICES'],
    ['HDFC KARAD', 'Hdfc Bank Limited KARAD'],
    ['HDFC BANK LTD - HO', 'Hdfc Bank Limited PUNE HO'],
    ['SHANDONG  Heavy - Reverse Pickup', 'Shandong Heavy Industry India Private Limited - REVERSE PICKUP'],
    ['FALCON COURIERS PVT LTD', 'Falcon Couriers']
  ])('%s → %s', (consigner, name) => expect(suggestCustomer(consigner, all)?.name).toBe(name));

  it.each(['SCHINDLER PVT LTD', 'SCHINDLER INDIA PVT LTD - PANIPAT', 'TOPAY BOOKING - SHANIWARPETH', 'ANIL', 'PVT LTD', ''])(
    'proposes nothing for "%s": none or several fit', (consigner) => expect(suggestCustomer(consigner, all)).toBeNull());
});

describe('AssignCustomers', () => {
  const ROWS = [
    { consigner: 'CITY EXPRESS', shipments: 11, firstBooked: '2026-12-01', lastBooked: '2026-12-20' },
    { consigner: 'SCHINDLER PVT LTD', shipments: 65, firstBooked: '2026-12-01', lastBooked: '2026-12-01' }
  ];
  const setup = (confirmed = true) => {
    const api = { unassigned: vi.fn(() => of(ROWS)), assign: vi.fn(() => of([{ consigner: 'CITY EXPRESS', customerId: 'c1', shipments: 11 }])) };
    const notify = { success: vi.fn(), error: vi.fn() };
    const confirm = vi.fn(() => of(confirmed));
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideNoopAnimations(),
      { provide: AssignCustomersService, useValue: api }, { provide: NotificationService, useValue: notify },
      { provide: DialogService, useValue: { confirm } },
      { provide: BusinessCustomerService, useValue: { businessCustomers: () => of({ content: [{ id: 'c1', displayName: 'CITY EXPRESS SERVICES', customerCode: 'OCCPL0079' }] }) } }] });
    const f = TestBed.createComponent(AssignCustomers);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const button = (text: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes(text))!;
    const click = (text: string) => { button(text).click(); f.detectChanges(); };
    return { f, el, api, notify, confirm, button, click };
  };

  it('lists the names, To Be Billed first, and proposes without choosing', () => {
    const { el, api, button } = setup();
    expect(api.unassigned).toHaveBeenCalledWith({ from: '', to: '', creditOnly: true });
    expect(el.textContent).toContain('2 name(s) · 76 shipment(s) without a customer');
    expect(el.textContent).toContain('Use CITY EXPRESS SERVICES (OCCPL0079)');
    expect(button('Assign ').disabled).toBe(true);
  });

  it('assigns only the names given a customer, after a confirm, and loads the list again', () => {
    const { api, notify, click, confirm } = setup();
    click('Fill in 1 suggestion(s)');
    click('Assign 11 shipment(s)');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(api.assign).toHaveBeenCalledWith({ from: '', to: '', creditOnly: true }, [{ consigner: 'CITY EXPRESS', customerId: 'c1' }]);
    expect(notify.success).toHaveBeenCalledWith('11 shipment(s) assigned.');
    expect(api.unassigned).toHaveBeenCalledTimes(2);
  });

  it('saves nothing when the confirm is cancelled', () => {
    const { api, click } = setup(false);
    click('Use CITY EXPRESS');
    click('Assign 11 shipment(s)');
    expect(api.assign).not.toHaveBeenCalled();
  });

  it('a changed filter loads that list and drops what was chosen', () => {
    const { f, el, api, click, button } = setup();
    click('Use CITY EXPRESS');
    const from = el.querySelector<HTMLInputElement>('input[type=date]')!;
    from.value = '2026-12-01';
    from.dispatchEvent(new Event('change'));
    f.detectChanges();
    expect(api.unassigned).toHaveBeenLastCalledWith({ from: '2026-12-01', to: '', creditOnly: true });
    expect(button('Assign ').disabled).toBe(true);
  });
});
