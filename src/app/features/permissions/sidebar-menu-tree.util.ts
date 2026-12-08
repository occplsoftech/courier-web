import { NavNode } from '@core/navigation/navigation.model';
import { MenuItemNode } from '@core/models/menu-permission.model';

/**
 * The Assign Permissions tree, built from the sidebar itself (NAVIGATION) so every page the sidebar has is listed,
 * including ones added after the database menu list was last updated. Codes are the sidebar's node ids (what menu
 * visibility hides). A page's permission module comes from the database menu row with the same code or route, else
 * from the page's own permission code (e.g. SHIPMENT_CREATE → SHIPMENT); none means "shown by role".
 */
export function sidebarMenuItems(nav: NavNode[], db: MenuItemNode[], moduleOfPermission: (code: string) => string | null): MenuItemNode[] {
  const byCode = new Map<string, MenuItemNode>();
  const byRoute = new Map<string, MenuItemNode>();
  const walk = (n: MenuItemNode) => { byCode.set(n.code, n); if (n.route) byRoute.set(n.route, n); n.children.forEach(walk); };
  db.forEach(walk);
  const build = (nodes: NavNode[], parentId: string | null): MenuItemNode[] =>
    [...nodes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((n, i) => {
      const children = build(n.children ?? [], n.id);
      const row = byCode.get(n.id) ?? (n.route ? byRoute.get(n.route) : undefined);
      const module = children.length ? null
        : row?.permissionModule ?? (n.permission ? moduleOfPermission(n.permission) : null);
      return { id: n.id, parentId, code: n.id, title: n.title, icon: n.icon ?? null, route: n.route ?? null,
        permissionModule: module, displayOrder: i + 1, active: true, children };
    });
  return build(nav, null);
}
