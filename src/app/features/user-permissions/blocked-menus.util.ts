import { isCompanyStaff, mayTrack, meetsAccess } from '@core/auth/permission.service';
import { MenuPermissionNode } from '@core/models/menu-permission.model';
import { NAVIGATION } from '@core/navigation/navigation.config';
import { NavNode } from '@core/navigation/navigation.model';
import { menuRequirement } from '@core/navigation/navigation.service';
import { MenuBlock } from './components/menu-permission-node';

const NOT_FOR_ROLE: MenuBlock = {
  label: 'Not for this role',
  detail: 'The user’s role does not open this menu, so it stays hidden whatever is ticked here.'
};
const HIDDEN_FOR_ROLE: MenuBlock = {
  label: 'Hidden for this role',
  detail: 'This menu is hidden for the user’s role on Assign Permissions. Show it there first.'
};

/**
 * The menus someone with these roles never sees, even with every permission ticked, by node id. Uses the sidebar's own
 * rule. A menu the sidebar does not list, or lists only for partners, is left out: nothing certain can be said of it.
 */
export function blockedMenus(leaves: MenuPermissionNode[], roles: string[], hidden: ReadonlySet<string>,
                             nav: NavNode[] = NAVIGATION): Map<string, MenuBlock> {
  const held = new Set(roles);
  const byId = new Map<string, NavNode>();
  const byRoute = new Map<string, NavNode>();
  const walk = (n: NavNode): void => {
    if (n.children?.length) { n.children.forEach(walk); return; }
    byId.set(n.id, n);
    if (n.route) byRoute.set(n.route, n);
  };
  nav.forEach(walk);

  const blocked = new Map<string, MenuBlock>();
  for (const leaf of leaves) {
    const menu = byId.get(leaf.code) ?? (leaf.route ? byRoute.get(leaf.route) : undefined);
    if (!menu || menu.partnerOnly || menu.franchiseOnly) continue;
    const opens = menu.tracking ? mayTrack(held) : menu.companyStaff ? isCompanyStaff(held) : meetsAccess(menuRequirement(menu), held, () => true);
    if (!opens) blocked.set(leaf.id, NOT_FOR_ROLE);
    else if (hidden.has(leaf.code) || hidden.has(menu.id)) blocked.set(leaf.id, HIDDEN_FOR_ROLE);
  }
  return blocked;
}
