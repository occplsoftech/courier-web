import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environment } from '@env/environment';
import { errorInterceptor, resetRefreshInFlight } from './error.interceptor';
import { TokenService } from '../auth/token.service';

const API = environment.apiBaseUrl;

describe('errorInterceptor: renewing the session', () => {
  let http: HttpClient;
  let ctl: HttpTestingController;
  let tokens: TokenService;
  let toLogin: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    resetRefreshInFlight();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([errorInterceptor])), provideHttpClientTesting(), provideRouter([])]
    });
    http = TestBed.inject(HttpClient);
    ctl = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenService);
    tokens.setTokens('access-old', 'refresh-1');
    toLogin = vi.fn().mockResolvedValue(true);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(toLogin as never);
  });

  afterEach(() => ctl.verify());

  const ok = (r: TestRequest) => r.flush({ success: true, data: 'ok' });
  const expired = (r: TestRequest) => r.flush({ success: false }, { status: 401, statusText: 'Unauthorized' });

  it('three requests failing at once share ONE renewal, then all retry with the new token', () => {
    const got: unknown[] = [];
    for (const p of ['/a', '/b', '/c']) http.get(`${API}${p}`).subscribe((v) => got.push(v));
    for (const p of ['/a', '/b', '/c']) expired(ctl.expectOne(`${API}${p}`));

    const refresh = ctl.match(`${API}/auth/refresh`);
    expect(refresh).toHaveLength(1);                         // not three: the same refresh token used once
    expect(refresh[0].request.body).toEqual({ refreshToken: 'refresh-1' });
    refresh[0].flush({ success: true, data: { accessToken: 'access-new', refreshToken: 'refresh-2' } });

    for (const p of ['/a', '/b', '/c']) {
      const retry = ctl.expectOne(`${API}${p}`);
      expect(retry.request.headers.get('Authorization')).toBe('Bearer access-new');
      ok(retry);
    }
    expect(got).toHaveLength(3);
    expect(tokens.refreshToken).toBe('refresh-2');
    expect(toLogin).not.toHaveBeenCalled();
  });

  it('another tab renewed meanwhile: carries on with its newer token instead of signing out', () => {
    let got: unknown;
    http.get(`${API}/a`).subscribe((v) => (got = v));
    expired(ctl.expectOne(`${API}/a`));
    // The other tab rotated first: this tab's refresh is refused, but storage now holds the newer pair.
    tokens.setTokens('access-from-other-tab', 'refresh-from-other-tab');
    ctl.expectOne(`${API}/auth/refresh`).flush({ success: false }, { status: 401, statusText: 'Unauthorized' });
    const retry = ctl.expectOne(`${API}/a`);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer access-from-other-tab');
    ok(retry);
    expect(got).toEqual({ success: true, data: 'ok' });
    expect(toLogin).not.toHaveBeenCalled();
  });

  it('a renewal that really fails signs out', () => {
    http.get(`${API}/a`).subscribe();
    expired(ctl.expectOne(`${API}/a`));
    ctl.expectOne(`${API}/auth/refresh`).flush({ success: false }, { status: 401, statusText: 'Unauthorized' });
    expect(toLogin).toHaveBeenCalledWith(['/login']);
    expect(tokens.refreshToken).toBeNull();
  });
});
