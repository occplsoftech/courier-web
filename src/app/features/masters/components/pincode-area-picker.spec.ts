import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { NotificationService } from '@core/services/notification.service';
import { PincodeAreaPicker, areaCode } from './pincode-area-picker';

const page = (rows: { id: string; name: string; code: string }[]) =>
  ({ success: true, data: { content: rows, totalElements: rows.length, page: 0, size: 200, totalPages: 1 } });

describe('areaCode', () => {
  it('is the name in capitals with the pincode after it', () => {
    expect(areaCode('Kothrud Gaon', '411038')).toBe('KOTHRUD_GAON_411038');
    expect(areaCode("St. Mary's Road", null)).toBe('ST_MARY_S_ROAD');
  });

  it('never passes 50 characters and never ends in an underscore', () => {
    const c = areaCode('a'.repeat(60), '411038');
    expect(c.length).toBeLessThanOrEqual(50);
    expect(c.endsWith('_411038')).toBe(true);
    expect(areaCode('---', '411038')).toBe('AREA_411038');
  });
});

describe('PincodeAreaPicker', () => {
  const notify = { success: vi.fn(), error: vi.fn() };

  const setup = () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(), { provide: NotificationService, useValue: notify }]
    });
    const f = TestBed.createComponent(PincodeAreaPicker);
    const areaId = new FormControl<string | null>('area-matched');
    f.componentRef.setInput('control', areaId);
    f.componentRef.setInput('pincode', '411038');
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const c = f.componentInstance as unknown as Record<string, any>;
    return { f, c, http, areaId };
  };
  const list = (http: HttpTestingController, path: string) => http.expectOne((r) => r.url.endsWith(path) && r.method === 'GET');

  it('narrows State, District, City and Area, defaulting to Maharashtra without dropping an area already chosen', () => {
    const { c, http, areaId } = setup();
    list(http, '/global-masters/states').flush(page([{ id: 'st-mh', name: 'Maharashtra', code: 'MH' }]));
    expect(c['state'].value).toBe('st-mh');
    expect(areaId.value).toBe('area-matched');
    const d = list(http, '/global-masters/districts');
    expect(d.request.params.get('stateId')).toBe('st-mh');
    d.flush(page([{ id: 'd-pune', name: 'Pune', code: 'PUNE' }]));
    c['district'].setValue('d-pune');
    list(http, '/global-masters/cities').flush(page([{ id: 'c-pune', name: 'Pune', code: 'PUNE' }]));
    c['city'].setValue('c-pune');
    expect(areaId.value).toBeNull();
    const a = list(http, '/global-masters/areas');
    expect(a.request.params.get('cityId')).toBe('c-pune');
    a.flush(page([{ id: 'area-1', name: 'Kothrud', code: 'KOTHRUD' }]));
    expect(c['areas']()).toEqual([{ value: 'area-1', label: 'Kothrud (KOTHRUD)' }]);
  });

  it('editing: starts at the pincode\'s own state and district and keeps its area until a city is picked', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations(), { provide: NotificationService, useValue: notify }]
    });
    const f = TestBed.createComponent(PincodeAreaPicker);
    const areaId = new FormControl<string | null>('area-old');
    f.componentRef.setInput('control', areaId);
    f.componentRef.setInput('startStateId', 'st-tn');
    f.componentRef.setInput('startDistrictId', 'd-tvl');
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const c = f.componentInstance as unknown as Record<string, any>;
    list(http, '/global-masters/states').flush(page([{ id: 'st-mh', name: 'Maharashtra', code: 'MH' }, { id: 'st-tn', name: 'Tamil Nadu', code: 'TN' }]));
    expect(c['state'].value).toBe('st-tn');
    list(http, '/global-masters/districts').flush(page([{ id: 'd-tvl', name: 'Tiruvallur', code: 'TVL' }]));
    expect(c['district'].value).toBe('d-tvl');
    list(http, '/global-masters/cities').flush(page([{ id: 'c-1', name: 'Poonamallee', code: 'POO' }]));
    expect(areaId.value).toBe('area-old');
    c['state'].setValue('st-mh');
    list(http, '/global-masters/districts').flush(page([{ id: 'd-pune', name: 'Pune', code: 'PUNE' }]));
    expect(c['district'].value).toBeNull();
  });

  it('adds a new area in the chosen city and selects it', () => {
    const { c, http, areaId } = setup();
    list(http, '/global-masters/states').flush(page([]));
    c['state'].setValue('st-mh');
    list(http, '/global-masters/districts').flush(page([]));
    c['district'].setValue('d-pune');
    list(http, '/global-masters/cities').flush(page([]));
    c['city'].setValue('c-pune');
    list(http, '/global-masters/areas').flush(page([]));

    c['startAdding']();
    c['name'].setValue('  Bavdhan Khurd ');
    c['create']();
    const post = http.expectOne((r) => r.url.endsWith('/global-masters/areas') && r.method === 'POST');
    expect(post.request.body).toEqual({ code: 'BAVDHAN_KHURD_411038', name: 'Bavdhan Khurd', description: null, displayOrder: null, cityId: 'c-pune' });
    post.flush({ success: true, data: { id: 'area-new', name: 'Bavdhan Khurd', code: 'BAVDHAN_KHURD_411038' } });
    expect(areaId.value).toBe('area-new');
    expect(c['areas']()).toContainEqual({ value: 'area-new', label: 'Bavdhan Khurd (BAVDHAN_KHURD_411038)' });
    expect(c['adding']()).toBe(false);
    expect(notify.success).toHaveBeenCalled();
  });
});
