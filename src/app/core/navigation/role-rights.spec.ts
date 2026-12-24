import { Route } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { routes } from '../../app.routes';
import { AccessRequirement, meetsAccess } from '../auth/permission.service';
import { NAVIGATION } from './navigation.config';
import { menuRequirement } from './navigation.service';
import { NavNode } from './navigation.model';

const BM = 'BRANCH_MANAGER';
const CS = 'CUSTOMER_SERVICE';
/** A company-created role, as in the issue sheet. */
const CRM = 'CRM';

function route(path: string): Route {
  const stack: Route[] = [...routes];
  while (stack.length) {
    const r = stack.shift()!;
    if (r.path === path && r.data) return r;
    stack.push(...(r.children ?? []));
  }
  throw new Error(`No route "${path}"`);
}
function menu(path: string): NavNode {
  const stack: NavNode[] = [...NAVIGATION];
  while (stack.length) {
    const n = stack.shift()!;
    if (n.route === path) return n;
    stack.push(...(n.children ?? []));
  }
  throw new Error(`No menu for "${path}"`);
}
const holds = (codes: string[]) => (c: string) => codes.includes(c);
const routeOpens = (path: string, role: string, codes: string[]) =>
  meetsAccess(route(path).data as AccessRequirement, new Set([role]), holds(codes));
const menuShows = (path: string, role: string, codes: string[]) =>
  meetsAccess(menuRequirement(menu(path)), new Set([role]), holds(codes));

describe('a right the role holds shows its menu and opens its page (issue sheet)', () => {
  const cases: [string, string, string, string][] = [
    ['ISO34', BM, '/customers', 'CUSTOMER_READ'],
    ['ISO37', BM, '/drivers', 'DRIVER_READ'],
    ['ISO38', BM, '/hubs', 'HUB_READ'],
    ['ISO43', BM, '/branches', 'BRANCH_READ'],
    ['ISO44', BM, '/company-profile', 'COMPANY_READ'],
    ['ISO45', BM, '/roles', 'ROLE_READ'],
    ['ISO47', CRM, '/partner-applications', 'PARTNER_APPLICATION_READ'],
    ['ISO50', CRM, '/users', 'USER_READ'],
    ['ISO51', CS, '/branches', 'BRANCH_READ'],
    ['ISO52', CS, '/company-profile', 'COMPANY_READ'],
    ['ISO54', CS, '/drivers', 'DRIVER_READ'],
    ['ISO55', CS, '/hubs', 'HUB_READ'],
    ['ISO56', CS, '/masters/service-types', 'MASTER_DATA_READ'],
    ['ISO57', CS, '/rates', 'RATE_MASTER_READ'],
    ['ISO58', CS, '/movement/out-for-delivery', 'SHIPMENT_ASSIGN'],
    ['ISO58', CS, '/movement/pending-delivery', 'SHIPMENT_ASSIGN'],
    ['ISO61', CS, '/shipments', 'SHIPMENT_READ'],
    ['ISO62', CS, '/track', 'SHIPMENT_READ']
  ];
  for (const [issue, role, path, code] of cases) {
    it(`${issue}: ${role} with ${code} opens ${path}; not without it`, () => {
      const page = (path.startsWith('/masters/') ? 'masters/:master' : path.slice(1));
      expect(menuShows(path, role, [code])).toBe(true);
      expect(routeOpens(page, role, [code])).toBe(true);
      expect(menuShows(path, role, [])).toBe(false);
      // Customers and Hubs were always open to a branch manager by role; only their menu asks for the right.
      if (!['ISO34', 'ISO38'].includes(issue)) expect(routeOpens(page, role, [])).toBe(false);
    });
  }

  it('the pages opened from those lists follow the same right', () => {
    expect(routeOpens('branches/:id', CS, ['BRANCH_READ'])).toBe(true);
    expect(routeOpens('roles/:id', BM, ['ROLE_READ'])).toBe(true);
    expect(routeOpens('users/:id', CRM, ['USER_READ'])).toBe(true);
    expect(routeOpens('rates/:id', CS, ['RATE_MASTER_READ'])).toBe(true);
    expect(routeOpens('partner-applications/:id', CRM, ['PARTNER_APPLICATION_READ'])).toBe(true);
    for (const p of ['shipments/:id', 'shipments/:id/charges', 'shipments/:id/history', 'shipments/:id/documents', 'shipments/:id/timeline']) {
      expect(routeOpens(p, CS, ['SHIPMENT_READ']), p).toBe(true);
    }
  });

  it('ISO49 / ISO63: editing a shipment follows SHIPMENT_UPDATE', () => {
    for (const role of [CS, CRM]) {
      expect(routeOpens('shipments/:id/edit', role, ['SHIPMENT_UPDATE']), role).toBe(true);
      expect(routeOpens('shipments/:id/edit', role, ['SHIPMENT_READ']), role).toBe(false);
    }
  });

  it('reading opens no create or edit page, and the platform\'s Companies stay the platform\'s', () => {
    expect(routeOpens('branches/new', CS, ['BRANCH_READ'])).toBe(false);
    expect(routeOpens('roles/:id/edit', BM, ['ROLE_READ'])).toBe(false);
    expect(routeOpens('users/new', CRM, ['USER_READ'])).toBe(false);
    expect(routeOpens('masters/:master/new', CS, ['MASTER_DATA_READ'])).toBe(false);
    expect(routeOpens('companies', BM, ['COMPANY_READ'])).toBe(false);
  });

  it('the company admin keeps every page whatever the ticks say', () => {
    for (const p of ['branches', 'hubs', 'roles', 'users', 'rates', 'shipments', 'shipments/:id/edit', 'masters/:master']) {
      expect(routeOpens(p, 'COMPANY_ADMIN', []), p).toBe(true);
    }
  });
});
