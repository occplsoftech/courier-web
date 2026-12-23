import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { MenuPermissionNode } from '@core/models/menu-permission.model';
import { PermissionService as RolePermissionService } from '@features/permissions/permission.service';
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

function render(admin: boolean, roles: string[] | 'fails' = ['BOOKING_OPERATOR'], tree = root, hidden: string[] = []) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { hasAnyRole: (r: string[]) => admin && r.includes('COMPANY_ADMIN') } },
      { provide: UserService, useValue: {
        listAll: () => of({ content: [user] }),
        get: () => roles === 'fails' ? throwError(() => new Error('no')) : of({ roles }) } },
      { provide: RolePermissionService, useValue: { hiddenMenus: () => of(hidden) } },
      { provide: UserPermissionService, useValue: { menuPermissions: () => of(tree), save: () => of({}) } }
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

describe('User Permissions: ticks that will not show', () => {
  const menu = (code: string, title: string, module: string, ticked: boolean): MenuPermissionNode =>
    ({ ...leaf, id: code, code, title, module, roleDefault: { READ: false }, effective: { READ: ticked } });
  const tree: MenuPermissionNode = { ...root, children: [
    menu('track', 'Track Shipment', 'OPS_TRACK', true), menu('business-customers', 'Customer', 'CUSTOMER', true),
    menu('customer-rates', 'Rate', 'CUSTOMER_RATE', false)] };
  const text = (el: HTMLElement, sel: string) => el.querySelector(sel)?.textContent?.replace(/\s+/g, ' ') ?? null;
  const marks = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-not-shown]')).map((m) => m.textContent?.trim());

  it('a user with no role: says so and links to the user, without marking every menu', () => {
    const el = render(true, [], tree);
    expect(text(el, '[data-no-role]')).toContain('This user has no role.');
    expect(el.querySelector('[data-no-role] a')?.getAttribute('href')).toBe('/users/u1');
    expect(marks(el)).toEqual([]);
  });

  it('names the ticked menus the role does not open, and marks every such menu', () => {
    const el = render(true, ['ANCHAL'], tree);
    expect(el.querySelector('[data-no-role]')).toBeNull();
    expect(text(el, '[data-ticked-blocked]')).toContain('will not show for this user: Customer.');
    expect(marks(el)).toEqual(['Not for this role', 'Not for this role']);
  });

  it('a menu hidden for the role is marked too', () => {
    const el = render(true, ['ANCHAL'], tree, ['track']);
    expect(text(el, '[data-ticked-blocked]')).toContain('Track Shipment, Customer.');
    expect(marks(el)[0]).toBe('Hidden for this role');
  });

  it('warns about nothing when every tick works or the roles cannot be read', () => {
    const none = (el: HTMLElement) => !el.querySelector('[data-no-role], [data-ticked-blocked], [data-not-shown]');
    expect(none(render(true, ['COMPANY_ADMIN'], tree, ['track']))).toBe(true);
    TestBed.resetTestingModule();
    const el = render(true, 'fails', tree);
    expect(none(el)).toBe(true);
    expect(boxes(el).length).toBeGreaterThan(0);
  });
});
