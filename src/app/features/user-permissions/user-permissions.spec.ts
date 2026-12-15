import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { MenuPermissionNode } from '@core/models/menu-permission.model';
import { UserService } from '@features/users/user.service';
import { UserPermissions } from './user-permissions';
import { UserPermissionService } from './user-permission.service';

const leaf: MenuPermissionNode = {
  id: 'm1', code: 'bookings', title: 'Bookings', icon: null, route: null, module: 'SHIPMENT', displayOrder: 0,
  roleDefault: { CREATE: true, READ: true }, effective: { CREATE: true, READ: true }, overridden: {}, children: []
};
const root: MenuPermissionNode = {
  id: '', code: 'root', title: 'Menu', icon: null, route: null, module: null, displayOrder: 0,
  roleDefault: {}, effective: {}, overridden: {}, children: [leaf]
};
const user = { id: 'u1', displayName: 'Asha', email: 'a@x.in', employeeCode: null };

function render(admin: boolean) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { hasAnyRole: (r: string[]) => admin && r.includes('COMPANY_ADMIN') } },
      { provide: UserService, useValue: { listAll: () => of({ content: [user] }) } },
      { provide: UserPermissionService, useValue: { menuPermissions: () => of(root), save: () => of({}) } }
    ]
  });
  const f = TestBed.createComponent(UserPermissions);
  f.detectChanges();
  (f.componentInstance as any).userCtrl.setValue('u1');
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

const boxes = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLInputElement>('app-menu-permission-node input[type=checkbox]'));
const hasSave = (el: HTMLElement) => (el.textContent ?? '').includes('Save permissions');

describe('User Permissions: only a company admin changes ticks', () => {
  it('a branch manager sees the ticks disabled and no Save button', () => {
    const el = render(false);
    expect(boxes(el).length).toBeGreaterThan(0);
    expect(boxes(el).every((b) => b.disabled)).toBe(true);
    expect(hasSave(el)).toBe(false);
    expect(el.querySelector('[data-testid=next-sign-in-note]')).toBeNull();
  });

  it('a company admin sees enabled ticks and the Save button', () => {
    const el = render(true);
    expect(boxes(el).length).toBeGreaterThan(0);
    expect(boxes(el).every((b) => !b.disabled)).toBe(true);
    expect(hasSave(el)).toBe(true);
    expect(el.querySelector('[data-testid=next-sign-in-note]')?.textContent).toContain('Changes apply the next time the user signs in.');
  });
});
