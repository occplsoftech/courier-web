import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { NotificationService } from '@core/services/notification.service';
import { SettingsPage } from './settings-page';

describe('SettingsPage Net Amount edit bounds', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] }));

  const load = () => {
    const f = TestBed.createComponent(SettingsPage);
    f.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.match((r) => r.url.endsWith('/company-settings')).forEach((r) => r.flush({ success: true,
      data: { finance: { netAmountMaxDecreasePercent: 10, netAmountMaxIncreasePercent: 50 } } }));
    f.detectChanges();
    const errors: string[] = [];
    TestBed.inject(NotificationService).error = (m: string) => { errors.push(m); };
    const el = f.nativeElement as HTMLElement;
    const save = (down: string, up: string) => {
      const type = (id: string, v: string) => {
        const i = el.querySelector<HTMLInputElement>(id)!;
        i.value = v;
        i.dispatchEvent(new Event('input'));
      };
      type('#net-down-input', down);
      type('#net-up-input', up);
      el.querySelector('#net-up-input')!.closest('.dcw')!.querySelector<HTMLButtonElement>('.dcw__save')!.click();
    };
    return { http, errors, save };
  };
  const patch = (r: { method: string; url: string }) => r.method === 'PATCH' && r.url.endsWith('/company-settings/finance');

  it('says the limit, and sends nothing, for a value the server would refuse', () => {
    const { http, errors, save } = load();
    save('60', '1000');
    save('101', '50');
    save('', '50');
    save('10', '50.123');
    http.expectNone(patch);
    expect(errors.map((e) => e.slice(0, 12))).toEqual(['Max increase', 'Max decrease', 'Max decrease', 'Max increase']);
    expect(errors[0]).toContain('999.99');
  });

  it('saves values within the limits', () => {
    const { http, errors, save } = load();
    save('60', '999.99');
    expect(http.expectOne(patch).request.body).toEqual({ netAmountMaxDecreasePercent: 60, netAmountMaxIncreasePercent: 999.99 });
    expect(errors).toEqual([]);
  });
});
