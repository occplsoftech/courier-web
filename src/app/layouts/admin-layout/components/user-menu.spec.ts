import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { describe, expect, it, vi } from 'vitest';
import { UserMenu } from './user-menu';
import { AuthService } from '@core/auth/auth.service';
import { RiderService } from '@core/services/rider.service';

function open(roles: string[], permissions: string[]) {
  TestBed.configureTestingModule({
    imports: [UserMenu],
    providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: RiderService, useValue: { possible: () => false, shown: () => false, toggle: () => undefined } },
      { provide: AuthService, useValue: {
        roles: signal(roles), permissions: signal(permissions), user: signal({ email: 'a@example.test' }), displayName: signal('Asha') } }
    ]
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const f = TestBed.createComponent(UserMenu);
  f.detectChanges();
  (f.nativeElement.querySelector('.um__trigger') as HTMLElement).click();
  f.detectChanges();
  const items = Array.from(TestBed.inject(OverlayContainer).getContainerElement().querySelectorAll<HTMLElement>('[mat-menu-item]'));
  return { navigate, item: (name: string) => items.find((i) => i.textContent!.includes(name)) };
}

describe('Account menu (ISO46)', () => {
  it('a Branch Manager is not offered Company Settings; My KYC opens their own details', () => {
    const { item, navigate } = open(['BRANCH_MANAGER'], ['SETTINGS_READ']);
    expect(item('Settings')).toBeUndefined();
    item('My KYC')!.click();
    expect(navigate).toHaveBeenCalledWith(['/kyc']);
  });

  it('a Company Admin still gets Settings', () => {
    const { item, navigate } = open(['COMPANY_ADMIN'], ['SETTINGS_READ']);
    item('Settings')!.click();
    expect(navigate).toHaveBeenCalledWith(['/settings']);
  });

  it('a Super Admin, who has no KYC page, gets neither', () => {
    const { item } = open(['SUPER_ADMIN'], []);
    expect(item('My KYC')).toBeUndefined();
    expect(item('Settings')).toBeUndefined();
    expect(item('Sign out')).toBeTruthy();
  });
});
