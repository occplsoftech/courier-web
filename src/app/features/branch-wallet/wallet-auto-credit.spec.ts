import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { BranchService } from '@features/branch/branch.service';
import { WalletAutoCredit } from './wallet-auto-credit';

const CONFIG = { enabled: true, below: 7000, target: 10000, maxDue: null };
const BRANCH = {
  branchId: 'b1', enabled: null, below: null, target: null, due: 3000,
  effective: { enabled: true, below: 7000, target: 10000, maxDue: null }
};

function setup(admin: boolean) {
  TestBed.configureTestingModule({
    imports: [WalletAutoCredit],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]), provideNoopAnimations(),
      { provide: AuthService, useValue: { hasAnyRole: vi.fn(() => admin), hasRole: vi.fn(() => admin) } },
      { provide: BranchService, useValue: { list: vi.fn(() => of({ content: [{ id: 'b1', branchName: 'HO PUNE', branchCode: 'PNQ' }] })) } }
    ]
  });
  const fixture = TestBed.createComponent(WalletAutoCredit);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/branch-wallet/auto-credit')).flush({ success: true, data: CONFIG });
  http.expectOne((r) => r.url.endsWith('/branch-wallet/auto-credit/branches')).flush({ success: true, data: [BRANCH] });
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

function type(el: HTMLElement, label: string, value: string) {
  const input = el.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('WalletAutoCredit', () => {
  it('shows the company setting and each branch with what it owes', () => {
    const { el } = setup(true);
    expect((el.querySelector('[aria-label="Credit below"]') as HTMLInputElement).value).toBe('7000');
    expect((el.querySelector('[aria-label="Keep balance at"]') as HTMLInputElement).value).toBe('10000');
    const row = el.querySelector('tbody tr')!.textContent!.replace(/\s+/g, ' ');
    expect(row).toContain('HO PUNE (PNQ)');
    expect(row).toContain('Below 7,000 → 10,000');
    expect(row).toContain('3,000.00');
  });

  it('saves the company setting', () => {
    const { fixture, http, el } = setup(true);
    type(el, 'Credit below', '5000');
    type(el, 'Most a branch may owe', '50000');
    fixture.detectChanges();
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Save')) as HTMLButtonElement).click();
    const req = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/branch-wallet/auto-credit'));
    expect(req.request.body).toEqual({ enabled: true, below: 5000, target: 10000, maxDue: 50000 });
    req.flush({ success: true, data: { ...CONFIG, below: 5000, maxDue: 50000 } });
    http.expectOne((r) => r.url.endsWith('/branch-wallet/auto-credit/branches')).flush({ success: true, data: [BRANCH] });
  });

  it('refuses a keep-at not above the credit-below amount without calling the server', () => {
    const { fixture, http, el } = setup(true);
    type(el, 'Keep balance at', '6000');
    fixture.detectChanges();
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Save')) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('more than');
    http.verify();
  });

  it('saves a branch\'s own values; blank falls back to the company', () => {
    const { fixture, http, el } = setup(true);
    type(el, 'Credit below for HO PUNE (PNQ)', '5000');
    fixture.detectChanges();
    (el.querySelector('tbody .lnk') as HTMLButtonElement).click();
    const req = http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/branch-wallet/auto-credit/branches/b1'));
    expect(req.request.body).toEqual({ enabled: null, below: 5000, target: null });
    req.flush({ success: true, data: { ...BRANCH, below: 5000, effective: { ...BRANCH.effective, below: 5000 } } });
  });

  it('is read-only for finance users', () => {
    const { el } = setup(false);
    expect((el.querySelector('[aria-label="Credit below"]') as HTMLInputElement).disabled).toBe(true);
    expect(Array.from(el.querySelectorAll('app-button')).length).toBe(0);
  });
});
