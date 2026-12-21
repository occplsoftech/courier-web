import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { AppRole } from '@core/models/role.model';
import { PincodeSheet } from './pincode-sheet';

const row = {
  rowNo: 1, pincode: '413102', city: 'Baramati', state: 'MAHARASHTRA', region: 'X - PUNE', zone: 'WEST',
  docIsOda: 'N', docServ: 'Y', docTat: '48', surfaceServ: 'Y', surfaceTat: '72', airService: 'N', airTat: null,
  premiumService: 'No', premiumTat: null, livePremium: false, liveAirCargo: true, liveSurfaceCargo: null,
  livePremiumOda: false, liveAirCargoOda: true, liveSurfaceCargoOda: null, livePremiumTat: 24, liveAirCargoTat: 72, liveSurfaceCargoTat: null,
  liveDocument: false, liveSurface: true, liveAir: null, liveDocumentOda: false, liveSurfaceOda: false, liveAirOda: null,
  liveDocumentTat: null, liveSurfaceTat: 72, liveAirTat: null, livePincodeServiceable: true,
  inMaster: true
};

function create(roles: AppRole[], over: Record<string, unknown> = {}) {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: AuthService, useValue: { roles: () => roles } }]
  });
  const fixture = TestBed.createComponent(PincodeSheet);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne((r) => r.url.endsWith('/pincode-sheet')).flush({
    success: true, data: { content: [{ ...row, ...over }], totalElements: 1, totalPages: 1, number: 0, size: 50 }
  });
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

describe('PincodeSheet live switches', () => {
  it('shows Premium, Air Cargo and Surface Cargo switches with their live state for a company admin', () => {
    const { el } = create([AppRole.COMPANY_ADMIN]);
    const premium = el.querySelector<HTMLInputElement>('input[aria-label="Premium at 413102"]')!;
    const air = el.querySelector<HTMLInputElement>('input[aria-label="Air Cargo at 413102"]')!;
    expect(premium.checked).toBe(false);
    expect(air.checked).toBe(true);
    expect(el.querySelector('input[aria-label="Surface Cargo at 413102"]')).not.toBeNull();
  });

  it('switching Premium on saves it at once and shows the server state', () => {
    const { fixture, http, el } = create([AppRole.COMPANY_ADMIN]);
    const premium = el.querySelector<HTMLInputElement>('input[aria-label="Premium at 413102"]')!;
    premium.checked = true;
    premium.dispatchEvent(new Event('change'));
    const req = http.expectOne((r) => r.url.endsWith('/pincode-sheet/413102/coverage'));
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ network: 'PREMIUM', serviceable: true });
    req.flush({ success: true, data: { premium: { serviceable: true, oda: false, tatHours: 24 },
      airCargo: { serviceable: true, oda: true, tatHours: 72 }, surfaceCargo: { serviceable: null, oda: null, tatHours: null } } });
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Premium at 413102"]')!.checked).toBe(true);
  });

  it('a refused switch puts the row back as it was', () => {
    const { fixture, http, el } = create([AppRole.COMPANY_ADMIN]);
    const premium = el.querySelector<HTMLInputElement>('input[aria-label="Premium at 413102"]')!;
    premium.checked = true;
    premium.dispatchEvent(new Event('change'));
    http.expectOne((r) => r.url.endsWith('/coverage')).flush({ success: false, message: 'denied' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Premium at 413102"]')!.checked).toBe(false);
  });

  it('shows ODA and TAT, and saves a new TAT on its own', () => {
    const { fixture, http, el } = create([AppRole.COMPANY_ADMIN]);
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Air Cargo ODA at 413102"]')!.checked).toBe(true);
    const tat = el.querySelector<HTMLInputElement>('input[aria-label="Premium TAT hours at 413102"]')!;
    expect(tat.value).toBe('24');
    tat.value = '48';
    tat.dispatchEvent(new Event('blur'));
    const req = http.expectOne((r) => r.url.endsWith('/pincode-sheet/413102/coverage'));
    expect(req.request.body).toEqual({ network: 'PREMIUM', tatHours: 48 });
    req.flush({ success: true, data: { premium: { serviceable: false, oda: false, tatHours: 48 },
      airCargo: { serviceable: true, oda: true, tatHours: 72 }, surfaceCargo: { serviceable: null, oda: null, tatHours: null } } });
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Premium TAT hours at 413102"]')!.value).toBe('48');
  });

  it('a TAT outside 1–2400 hours is not sent and goes back', () => {
    const { http, el } = create([AppRole.COMPANY_ADMIN]);
    const tat = el.querySelector<HTMLInputElement>('input[aria-label="Premium TAT hours at 413102"]')!;
    tat.value = '0';
    tat.dispatchEvent(new Event('blur'));
    http.expectNone((r) => r.url.endsWith('/coverage'));
    expect(tat.value).toBe('24');
  });

  it('other users see On / Off, not switches', () => {
    const { el } = create([AppRole.BRANCH_MANAGER]);
    expect(el.querySelector('input[aria-label="Premium at 413102"]')).toBeNull();
    expect(el.textContent).toContain('On');
    expect(el.textContent).toContain('Off');
    expect(el.textContent).toContain('ODA Yes');
    expect(el.textContent).toContain('72 h');
  });

  it('shows all six networks, Document, Surface and Air included', () => {
    const { el } = create([AppRole.COMPANY_ADMIN]);
    for (const n of ['Document', 'Surface', 'Air', 'Premium', 'Air Cargo', 'Surface Cargo']) {
      expect(el.querySelector(`input[aria-label="${n} at 413102"]`)).not.toBeNull();
      expect(el.querySelector(`input[aria-label="${n} ODA at 413102"]`)).not.toBeNull();
      expect(el.querySelector(`input[aria-label="${n} TAT hours at 413102"]`)).not.toBeNull();
    }
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Surface at 413102"]')!.checked).toBe(true);
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Surface TAT hours at 413102"]')!.value).toBe('72');
  });

  it('switching Document on sends DOCUMENT and clears the "pincode off" note when the server switches the pincode on', () => {
    const { fixture, http, el } = create([AppRole.SUPER_ADMIN], { livePincodeServiceable: false });
    expect(el.textContent).toContain('Pincode off');
    const doc = el.querySelector<HTMLInputElement>('input[aria-label="Document at 413102"]')!;
    doc.checked = true;
    doc.dispatchEvent(new Event('change'));
    const req = http.expectOne((r) => r.url.endsWith('/pincode-sheet/413102/coverage'));
    expect(req.request.body).toEqual({ network: 'DOCUMENT', serviceable: true });
    req.flush({ success: true, data: { premium: { serviceable: false, oda: false, tatHours: 24 },
      airCargo: { serviceable: true, oda: true, tatHours: 72 }, surfaceCargo: { serviceable: null, oda: null, tatHours: null },
      document: { serviceable: true, oda: false, tatHours: 48 }, surface: { serviceable: true, oda: false, tatHours: 72 },
      air: { serviceable: null, oda: null, tatHours: null }, pincodeServiceable: true } });
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Document at 413102"]')!.checked).toBe(true);
    expect(el.querySelector<HTMLInputElement>('input[aria-label="Document TAT hours at 413102"]')!.value).toBe('48');
    expect(el.textContent).not.toContain('Pincode off');
  });
});
