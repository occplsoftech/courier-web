import { describe, expect, it } from 'vitest';
import { MenuItemNode } from '@core/models/menu-permission.model';
import { NavNode } from '@core/navigation/navigation.model';
import { NAVIGATION } from '@core/navigation/navigation.config';
import { sidebarMenuItems } from './sidebar-menu-tree.util';

const db = (code: string, route: string | null, module: string | null): MenuItemNode =>
  ({ id: 'db-' + code, parentId: null, code, title: code, icon: null, route, permissionModule: module, displayOrder: 0, active: true, children: [] });

describe('Assign Permissions lists every sidebar page', () => {
  const nav: NavNode[] = [{ id: 'mis', title: 'MIS', children: [
    { id: 'mis-shipment', title: 'Shipment Report', route: '/mis/shipment', permission: 'REPORT_READ' },
    { id: 'old-code-page', title: 'Old', route: '/old', permission: 'SHIPMENT_READ' },
    { id: 'by-role', title: 'By role', route: '/by-role' }] }];

  it('a page added to the sidebar after the database list still appears, with its module from its permission', () => {
    const tree = sidebarMenuItems(nav, [db('legacy-code', '/old', 'TRACKING')], (c) => c.split('_')[0]);
    expect(tree[0].code).toBe('mis');
    expect(tree[0].permissionModule).toBeNull();                       // a group
    expect(tree[0].children.map((c) => [c.code, c.permissionModule])).toEqual([
      ['mis-shipment', 'REPORT'],      // not in the database list: from REPORT_READ
      ['old-code-page', 'TRACKING'],   // matched by route: the database's module wins
      ['by-role', null]]);             // no permission: shown by role
  });

  it('every page of the real sidebar is in the tree', () => {
    const count = (n: { children?: unknown[] }[]): number => n.reduce((a, x) => a + 1 + count((x.children ?? []) as { children?: unknown[] }[]), 0);
    expect(count(sidebarMenuItems(NAVIGATION, [], () => null))).toBe(count(NAVIGATION));
  });
});
