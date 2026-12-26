/**
 * A single navigation node. The tree may be authored nested (via `children`) or arrive flat
 * from an API and be assembled with `parentId` + `order` — {@link NavigationService} supports
 * both. `visible` and `expanded` are runtime-computed and never authored.
 */
export interface NavNode {
  /** Stable identifier; also the key for expand/collapse memory. */
  id: string;
  title: string;
  icon?: string;
  /** Absolute route for a leaf. A group (has children) has no route. */
  route?: string;
  /** For flat/API trees: the parent's id (`null`/absent = top level). */
  parentId?: string | null;
  /** Sort order within its parent; lower first. */
  order?: number;

  /**
   * Permission code required to see this node (e.g. `USER_VIEW`). Visibility is decided by
   * the PermissionService against the codes returned after login — no role literals here.
   */
  permission?: string;

  /**
   * Interim authority bridge: the roles that may see this node until the backend authorises
   * on permission codes (today the JWT carries roles, `permissions` is empty). This is
   * *declarative data*, consumed by PermissionService.canAccess — not a hardcoded role check
   * in a component. Drop it once permission codes ship.
   */
  roles?: string[];

  /** Roles that see this node whatever `permission`/`roles` say (e.g. admins, while others need `permission`). */
  orRoles?: string[];

  /** A permission code that shows this node whatever `permission`/`roles` say: a created role's per-menu tick (e.g. `OPS_TRACK_READ`). */
  orPermission?: string;

  /** Built-in roles that see this node only while they hold the right, beside whoever `permission`/`roles` already admits. */
  orRight?: { roles: string[]; permission: string };

  /**
   * Shown to every company staff user, whatever their role is called — a company's own custom role
   * (e.g. a "Branch Manager" role with its own code) or a legacy system role included. Not to platform
   * admins or customers. For pages whose API scopes the data to the user itself (e.g. User Performance).
   */
  companyStaff?: boolean;

  /** Track Shipment: shown to every company user, even one with no role. Not to platform admins or customers. */
  tracking?: boolean;

  /**
   * Only for a partner's user (a pickup-and-delivery partner branch): the partner's own billing pages. Hidden from
   * company staff even when their role matches.
   */
  partnerOnly?: boolean;

  /** Only for the manager of a franchise branch: the franchise's own PIN codes and cut-off times. */
  franchiseOnly?: boolean;

  children?: NavNode[];
  badge?: string;

  /** Runtime: passed the permission filter. */
  visible?: boolean;
  /** Runtime: group is open. */
  expanded?: boolean;
}
