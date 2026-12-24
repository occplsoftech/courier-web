import { describe, expect, it } from 'vitest';
import { AppRole } from '../models/role.model';
import { NAVIGATION } from './navigation.config';
import { NavNode } from './navigation.model';

function leaf(id: string): NavNode {
  const stack = [...NAVIGATION];
  while (stack.length) {
    const node = stack.shift()!;
    if (node.id === id) {
      return node;
    }
    if (node.children) {
      stack.push(...node.children);
    }
  }
  throw new Error(`No nav node with id "${id}"`);
}

/**
 * The branch's four staff roles (Branch Manager, Booking Operator, Delivery Operator,
 * Accounts) each hold a different slice of DefaultRoleCatalog's permissions, so each
 * should see a different slice of the nav. These pin that mapping down.
 */
describe('NAVIGATION — branch staff visibility', () => {
  // Shipment Movement (V19) split "the road" in two: Loading Sheet/Trip Hire Challan (THC) happen at the
  // booking branch (before the run leaves), In Scan/Out For Delivery/Deliver at the
  // delivery branch (after it arrives) — see MEMORY/modules/shipment-movement.md. The
  // aspirational placeholder this replaced had guessed the whole block was delivery-desk
  // work; the real module's own business flow says otherwise for the first two steps.
  it('the booking desk sees booking, loading sheet and dispatch, not masters or the delivery-branch steps', () => {
    expect(leaf('booking').roles).toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('manifest').roles).toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('dispatch').roles).toContain(AppRole.BOOKING_OPERATOR);
    // Masters is company-admin-only now — not even the booking desk's own lists.
    expect(leaf('vehicle-types').roles).not.toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('routes').roles).not.toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('receive').roles).not.toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('out-for-delivery').roles).not.toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('delivery').roles).not.toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('branch-wallet').roles).not.toContain(AppRole.BOOKING_OPERATOR);
  });

  it('the road sees in scan through delivery, not booking, loading sheet/dispatch, or masters', () => {
    expect(leaf('receive').roles).toContain(AppRole.DELIVERY_OPERATOR);
    expect(leaf('out-for-delivery').roles).toContain(AppRole.DELIVERY_OPERATOR);
    expect(leaf('delivery').roles).toContain(AppRole.DELIVERY_OPERATOR);
    expect(leaf('manifest').roles).not.toContain(AppRole.DELIVERY_OPERATOR);
    expect(leaf('dispatch').roles).not.toContain(AppRole.DELIVERY_OPERATOR);
    expect(leaf('booking').roles).not.toContain(AppRole.DELIVERY_OPERATOR);
    expect(leaf('vehicle-types').roles).not.toContain(AppRole.DELIVERY_OPERATOR);
    expect(leaf('branch-wallet').roles).not.toContain(AppRole.DELIVERY_OPERATOR);
  });

  it('the money desk sees the wallet, not the road', () => {
    expect(leaf('branch-wallet').roles).toContain(AppRole.ACCOUNTS);
    expect(leaf('wallet-transactions').roles).toContain(AppRole.ACCOUNTS);
    expect(leaf('finance-reports').roles).toContain(AppRole.ACCOUNTS);
    expect(leaf('dispatch').roles).not.toContain(AppRole.ACCOUNTS);
    expect(leaf('booking').roles).not.toContain(AppRole.ACCOUNTS);
  });

  it('every branch staff role reads the branch and shipment reports', () => {
    for (const role of [AppRole.BRANCH_MANAGER, AppRole.BOOKING_OPERATOR,
      AppRole.DELIVERY_OPERATOR, AppRole.ACCOUNTS]) {
      expect(leaf('booking-report').roles).toContain(role);
      expect(leaf('branch-reports').roles).toContain(role);
    }
  });

  it('none of the four branch-staff roles reach Administration', () => {
    for (const role of [AppRole.BOOKING_OPERATOR, AppRole.DELIVERY_OPERATOR, AppRole.ACCOUNTS]) {
      expect(leaf('users').roles).not.toContain(role);
      expect(leaf('roles').roles).not.toContain(role);
      expect(leaf('permissions').roles).not.toContain(role);
    }
  });

  it('customers is every company role, SUPER_ADMIN excluded', () => {
    expect(leaf('customers').roles).not.toContain(AppRole.SUPER_ADMIN);
    expect(leaf('customers').roles).toContain(AppRole.BOOKING_OPERATOR);
    expect(leaf('customers').roles).toContain(AppRole.DELIVERY_OPERATOR);
  });
});

/**
 * SUPER_ADMIN is the platform tier — a company's own setup (Rate Master, Company
 * Settings, Branches, Masters) and day-to-day operations are not theirs to see.
 */
describe('NAVIGATION — SUPER_ADMIN excluded from company-side sections', () => {
  it('Rate Master is company and branch only', () => {
    for (const id of ['rates', 'rate-calculator']) {
      expect(leaf(id).roles).not.toContain(AppRole.SUPER_ADMIN);
      expect(leaf(id).roles).toContain(AppRole.COMPANY_ADMIN);
      expect(leaf(id).roles).toContain(AppRole.BRANCH_MANAGER);
    }
  });

  it('Company Settings, Branches and Masters are COMPANY_ADMIN only', () => {
    for (const id of ['company-settings', 'settings', 'branches',
      'vehicle-types', 'package-types', 'service-types', 'payment-modes', 'weight-slabs', 'routes']) {
      expect(leaf(id).roles).toEqual([AppRole.COMPANY_ADMIN]);
    }
  });

  it('Operations excludes SUPER_ADMIN but keeps COMPANY_ADMIN', () => {
    for (const id of ['booking', 'shipment-search', 'manifest', 'receive', 'dispatch',
      'out-for-delivery', 'delivery']) {
      expect(leaf(id).roles).not.toContain(AppRole.SUPER_ADMIN);
      expect(leaf(id).roles).toContain(AppRole.COMPANY_ADMIN);
    }
  });

  it('Finance excludes SUPER_ADMIN but keeps branch/finance roles', () => {
    expect(leaf('branch-wallet').roles).not.toContain(AppRole.SUPER_ADMIN);
    expect(leaf('branch-wallet').roles).toContain(AppRole.BRANCH_MANAGER);
    expect(leaf('branch-wallet').roles).toContain(AppRole.ACCOUNTS);
  });

  it('shows no "(Soon)" placeholder menus', () => {
    const titles: string[] = [];
    const walk = (nodes: NavNode[]) => nodes.forEach((n) => { titles.push(n.title); if (n.children) walk(n.children); });
    walk(NAVIGATION);
    expect(titles.filter((t) => /soon/i.test(t))).toEqual([]);
    expect(NAVIGATION.some((n) => n.id === 'pricing')).toBe(false);
  });

  it('of the shared geography (under Masters) only Pincode is shown to COMPANY_ADMIN, unlike the company-only catalogues', () => {
    expect(leaf('global-pincodes').roles).toEqual([AppRole.SUPER_ADMIN, AppRole.COMPANY_ADMIN]);
    for (const id of ['global-countries', 'global-states', 'global-districts', 'global-cities', 'global-areas']) {
      expect(leaf(id).roles).toEqual([AppRole.SUPER_ADMIN]);
    }
    for (const id of ['vehicle-types', 'package-types', 'service-types', 'payment-modes', 'weight-slabs', 'routes']) {
      expect(leaf(id).roles).toEqual([AppRole.COMPANY_ADMIN]);
    }
  });

  it('puts Delivery Updation under OCCPL Operation (after Scan), not Operations', () => {
    const group = (id: string) => NAVIGATION.find((n) => n.id === id)!.children!.map((c) => c.id);
    expect(group('occpl-operation')).toEqual(['domestic-cash-booking', 'credit-booking', 'bulk-booking', 'quick-booking', 'scan', 'delivery-updation', 'shipment-booking-report', 'import-old-shipments', 'old-status-check', 'bulk-correction', 'intl-booking', 'intl-shipments']);
    expect(group('operations')).not.toContain('delivery-updation');
  });
});

describe('NAVIGATION — Petty Cash (formerly User Performance)', () => {
  // The page and its API go by role alone (operators see their own row, a branch manager the branch), so the menu
  // does too: a branch manager whose permissions lack REPORT_READ still finds it. Hiding it is the role's menu
  // visibility setting.
  it('shows to every company role, branch manager included, with no REPORT_READ needed', () => {
    const node = leaf('user-performance-report');
    expect(node.permission).toBeUndefined();
    expect(node.roles).toBeUndefined();
    expect(node.companyStaff).toBe(true);
    expect(node.title).toBe('Petty Cash');
    expect(node.route).toBe('/finance/petty-cash');
  });
});

describe('NAVIGATION — International booking (V248)', () => {
  it('books under OCCPL Operation and keeps the courier master under Masters for company admins', () => {
    const group = (id: string) => NAVIGATION.find((n) => n.id === id)!.children!;
    const booking = group('occpl-operation').find((c) => c.id === 'intl-booking')!;
    expect(booking.route).toBe('/shipments/international/new');
    expect(booking.roles).toContain(AppRole.BOOKING_OPERATOR);
    expect(group('occpl-operation').find((c) => c.id === 'intl-shipments')!.route).toBe('/shipments/international');
    const master = group('masters').find((c) => c.id === 'intl-couriers')!;
    expect(master.route).toBe('/masters/international-couriers');
    expect(master.roles).toEqual([AppRole.COMPANY_ADMIN]);
  });
});

describe('Hubs menu (ISO38)', () => {
  it('asks for HUB_READ, the code the server really grants', () => {
    expect(leaf('hubs').permission).toBe('HUB_READ');
  });
});
