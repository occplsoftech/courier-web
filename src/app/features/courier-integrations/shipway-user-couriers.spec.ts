import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { AuthService } from '@core/auth/auth.service';
import { ShipwayUserCouriers } from './shipway-user-couriers';

describe('Shipway: delivery users that stand for a courier', () => {
  let http: HttpTestingController;
  const DNS = 'u-dns';

  function render(mappings: unknown[] = [], admin = true) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: AuthService, useValue: { hasAnyRole: (r: string[]) => admin && r.includes('COMPANY_ADMIN') } }] });
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ShipwayUserCouriers);
    f.detectChanges();
    http.expectOne((r) => r.url.includes('/users')).flush({ data: { content: [
      { id: DNS, displayName: 'Dns Bluedart', designation: null, email: 'dns@occpl.test' },
      { id: 'u-ravi', displayName: 'Ravi Patil', designation: 'Delivery', email: 'ravi@occpl.test' }], totalElements: 2 } });
    http.expectOne((r) => r.url.endsWith('/shipway/carriers')).flush({ data: [{ id: 3, name: 'Bluedart' }, { id: 7, name: 'Delhivery' }] });
    http.expectOne((r) => r.url.endsWith('/shipway/user-couriers')).flush({ data: mappings });
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement, c: f.componentInstance as unknown as Record<string, any> };
  }

  afterEach(() => http.verify());

  it('lists each mapped user with its courier', () => {
    const { el } = render([{ userId: DNS, carrierId: 3, carrierName: 'Bluedart' }]);
    const row = el.querySelector('[data-user-courier]') as HTMLElement;
    expect(row.textContent).toContain('Dns Bluedart');
    expect(row.textContent).toContain('Bluedart');
  });

  it('saves a user and a Shipway courier', () => {
    const { c } = render();
    c['userId'].set(DNS);
    c['carrierId'].set('3');
    c['add']();

    const req = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith(`/shipway/user-couriers/${DNS}`));
    expect(req.request.body).toEqual({ carrierId: 3, carrierName: 'Bluedart' });
    req.flush({ data: { userId: DNS, carrierId: 3, carrierName: 'Bluedart' } });
    expect(c['rows']().length).toBe(1);
  });

  it('shows the list but no add or remove to a branch manager', () => {
    const { el } = render([{ userId: DNS, carrierId: 3, carrierName: 'Bluedart' }], false);
    expect(el.querySelector('[data-user-courier]')).not.toBeNull();
    expect(el.querySelector('.suc__add')).toBeNull();
    expect(el.querySelector('.suc__rm')).toBeNull();
  });

  it('removes a mapping', () => {
    const { c } = render([{ userId: DNS, carrierId: 3, carrierName: 'Bluedart' }]);
    c['remove']({ userId: DNS, carrierId: 3, carrierName: 'Bluedart' });

    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith(`/shipway/user-couriers/${DNS}`)).flush({ data: null });
    expect(c['rows']().length).toBe(0);
  });

  it('asks to connect Shipway first when the courier list is refused', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(),
      { provide: AuthService, useValue: { hasAnyRole: () => true } }] });
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ShipwayUserCouriers);
    f.detectChanges();
    http.expectOne((r) => r.url.includes('/users')).flush({ data: { content: [], totalElements: 0 } });
    http.expectOne((r) => r.url.endsWith('/shipway/carriers'))
      .flush({ message: 'Connect Shipway in Courier Integrations first.' }, { status: 422, statusText: 'Unprocessable Entity' });
    http.expectOne((r) => r.url.endsWith('/shipway/user-couriers')).flush({ data: [] });
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('[data-connect-first]')).not.toBeNull();
  });
});
