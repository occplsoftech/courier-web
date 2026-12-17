import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { CompanyAddressCard, pinOk } from './company-address-card';

describe('CompanyAddressCard', () => {
  const notify = { success: vi.fn(), error: vi.fn() };

  const setup = (admin: boolean) => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(),
        { provide: NotificationService, useValue: notify },
        { provide: AuthService, useValue: { hasAnyRole: () => admin } }]
    });
    const f = TestBed.createComponent(CompanyAddressCard);
    f.detectChanges();
    return { f, http: TestBed.inject(HttpTestingController), el: f.nativeElement as HTMLElement };
  };

  it('accepts a blank or 6-digit PIN code only', () => {
    expect(pinOk(null)).toBe(true);
    expect(pinOk(' 411004 ')).toBe(true);
    expect(pinOk('41100')).toBe(false);
    expect(pinOk('4110AB')).toBe(false);
  });

  it('a company admin sees the current address and saves it trimmed, blanks as null', () => {
    const { f, http, el } = setup(true);
    http.expectOne((r) => r.url.endsWith('/company-profile')).flush({ success: true, data: {
      companyName: 'OCCPL', addressLine1: 'Old line', addressLine2: null, city: 'Pune', state: 'Maharashtra', postalCode: '411001' } });
    f.detectChanges();
    const inputs = el.querySelectorAll('input');
    expect(inputs.length).toBe(5);
    expect(inputs[0].value).toBe('Old line');
    inputs[0].value = '  Office 5, FC Road ';
    inputs[0].dispatchEvent(new Event('input'));
    inputs[4].value = '411004';
    inputs[4].dispatchEvent(new Event('input'));
    (f.componentInstance as unknown as { save: () => void }).save();
    const req = http.expectOne((r) => r.url.endsWith('/company-profile/address'));
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ addressLine1: 'Office 5, FC Road', addressLine2: null, city: 'Pune', state: 'Maharashtra', postalCode: '411004' });
    req.flush({ success: true });
    expect(notify.success).toHaveBeenCalled();
  });

  it('does not save a bad PIN code', () => {
    const { f, http, el } = setup(true);
    http.expectOne((r) => r.url.endsWith('/company-profile')).flush({ success: true, data: { companyName: 'OCCPL' } });
    f.detectChanges();
    const pin = el.querySelectorAll('input')[4];
    pin.value = '41100';
    pin.dispatchEvent(new Event('input'));
    f.detectChanges();
    expect(el.textContent).toContain('PIN code must be 6 digits.');
    (f.componentInstance as unknown as { save: () => void }).save();
    http.expectNone((r) => r.url.endsWith('/company-profile/address'));
  });

  it('is not shown to anyone but a company admin', () => {
    const { http, el } = setup(false);
    http.expectNone((r) => r.url.endsWith('/company-profile'));
    expect(el.querySelector('input')).toBeNull();
  });
});
