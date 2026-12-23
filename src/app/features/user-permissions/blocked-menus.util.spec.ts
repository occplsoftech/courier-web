import { describe, expect, it } from 'vitest';
import { MenuPermissionNode } from '@core/models/menu-permission.model';
import { blockedMenus } from './blocked-menus.util';

const leaf = (code: string, route: string | null = null): MenuPermissionNode => ({
  id: `id-${code}`, code, title: code, icon: null, route, module: 'X', displayOrder: 0,
  roleDefault: { READ: false }, effective: {}, overridden: {}, children: []
});
/** Real sidebar menus. */
const leaves = [leaf('dashboard'), leaf('track'), leaf('receive'), leaf('business-customers'), leaf('my-petty-cash')];
const blocked = (roles: string[], hidden: string[] = []) => [...blockedMenus(leaves, roles, new Set(hidden)).keys()];

describe('blockedMenus', () => {
  it('a company-made role reaches the Operations menus by tick, not the admin-only ones', () => {
    expect(blocked(['ANCHAL'])).toEqual(['id-business-customers']);
  });

  it('a built-in role reaches only the menus meant for it', () => {
    expect(blocked(['BOOKING_OPERATOR'])).toEqual(['id-receive', 'id-business-customers']);
    expect(blocked(['ANCHAL', 'BOOKING_OPERATOR'])).toEqual(['id-receive', 'id-business-customers']);
  });

  it('marks a menu hidden for the role with its own reason', () => {
    const marks = blockedMenus(leaves, ['ANCHAL'], new Set(['track']));
    expect(marks.get('id-track')?.label).toBe('Hidden for this role');
    expect(marks.get('id-business-customers')?.label).toBe('Not for this role');
  });

  it('finds a menu by its route when the code differs, and says nothing about one the sidebar lacks', () => {
    const marks = blockedMenus([leaf('old-code', '/business-customer/customers'), leaf('gone', '/gone')], ['ANCHAL'], new Set());
    expect([...marks.keys()]).toEqual(['id-old-code']);
  });
});
