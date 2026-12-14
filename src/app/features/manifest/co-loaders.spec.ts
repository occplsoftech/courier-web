import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { CoLoaders } from './co-loaders';

describe('Co-Loaders: Shipway courier', () => {
  let http: HttpTestingController;

  function render(carriers: 'list' | 'not-connected', rows: unknown[] = []) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(CoLoaders);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/co-loaders')).flush({ data: rows });
    const c = http.expectOne((r) => r.url.endsWith('/shipway/carriers'));
    if (carriers === 'list') {
      c.flush({ data: [{ id: 3, name: 'Bluedart' }, { id: 7, name: 'Delhivery' }] });
    } else {
      c.flush({ message: 'Connect Shipway in Courier Integrations first.' }, { status: 422, statusText: 'Unprocessable Entity' });
    }
    // The branch ticks (several branches per co-loader) load the assignments and the branch directory.
    http.match((r) => r.url.endsWith('/branch-assignments')).forEach((r) => r.flush({ data: [] }));
    http.match((r) => r.url.includes('/branches/directory')).forEach((r) => r.flush({ data: { content: [] } }));
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement, c: f.componentInstance as unknown as Record<string, any> };
  }

  afterEach(() => http.verify());

  it('sends the chosen Shipway courier when adding a co-loader', () => {
    const { f, el, c } = render('list');
    const select = el.querySelector('[data-shipway-courier]') as HTMLSelectElement;
    expect(select).not.toBeNull();
    c['name'].set('BLUEDART');
    select.value = '3';
    select.dispatchEvent(new Event('change'));
    f.detectChanges();
    c['save']();

    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/co-loaders'));
    expect(req.request.body.shipwayCarrierId).toBe(3);
    expect(req.request.body.shipwayCarrierName).toBe('Bluedart');
    req.flush({ data: { id: 'c9', name: 'BLUEDART', active: true } });
    http.expectOne((r) => r.url.endsWith('/co-loaders')).flush({ data: [] });
  });

  it('sends 0 to clear the Shipway courier of a co-loader that had one', () => {
    const row = { id: 'c1', name: 'BLUEDART', active: true, shipwayCarrierId: 3, shipwayCarrierName: 'Bluedart' };
    const { f, el, c } = render('list', [row]);
    c['edit'](row);
    f.detectChanges();
    const select = el.querySelector('[data-shipway-courier]') as HTMLSelectElement;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    c['save']();

    const req = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/co-loaders/c1'));
    expect(req.request.body.shipwayCarrierId).toBe(0);
    req.flush({ data: {} });
    http.expectOne((r) => r.url.endsWith('/co-loaders')).flush({ data: [] });
  });

  it('shows a hint instead of the picker when Shipway is not connected', () => {
    const { el } = render('not-connected');
    expect(el.querySelector('[data-shipway-courier]')).toBeNull();
    expect(el.querySelector('[data-shipway-hint]')?.textContent).toContain('Connect Shipway in Courier Integrations');
  });

  it('lists the Shipway courier of each co-loader', () => {
    const { el } = render('list', [{ id: 'c1', name: 'BLUEDART', active: true, shipwayCarrierId: 3, shipwayCarrierName: 'Bluedart' }]);
    expect(el.querySelector('[data-shipway-cell]')?.textContent?.trim()).toBe('Bluedart');
  });
});
