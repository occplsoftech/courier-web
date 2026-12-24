import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { HubList } from './hub-list';
import { HubService } from './hub.service';

function render(role: string) {
  const hub = { id: 'h1', branchName: 'Bhiwandi Hub', branchCode: 'BHI', city: 'Bhiwandi', status: 'ACTIVE' };
  TestBed.configureTestingModule({
    imports: [HubList],
    providers: [
      provideRouter([]),
      { provide: HubService, useValue: { list: () => of({ content: [hub], page: 0, size: 20, totalElements: 1, totalPages: 1, first: true, last: true }) } },
      { provide: AuthService, useValue: { roles: signal([role]), permissions: signal(['HUB_READ', 'BRANCH_READ']) } }
    ]
  });
  const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const f = TestBed.createComponent(HubList);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  (Array.from(el.querySelectorAll('td')).find((t) => t.textContent!.includes('Bhiwandi Hub')) as HTMLElement).click();
  return { el, go };
}

describe('Hubs page', () => {
  it('a Branch Manager reads the list; the branch screens behind New Hub and a row are the Company Admin\'s', () => {
    const { el, go } = render('BRANCH_MANAGER');
    expect(el.textContent).not.toContain('New Hub');
    expect(go).not.toHaveBeenCalled();
  });

  it('the Company Admin adds and opens hubs', () => {
    const { el, go } = render('COMPANY_ADMIN');
    expect(el.textContent).toContain('New Hub');
    expect(go).toHaveBeenCalledWith('/branches/h1');
  });
});
