import { Route } from '@angular/router';
import { routes } from '../../app.routes';
import { NAVIGATION } from '../../core/navigation/navigation.config';
import { NavNode } from '../../core/navigation/navigation.model';

/** Every route below the app shell, flattened. */
function flatten(list: Route[]): Route[] {
  return list.flatMap((r) => [r, ...flatten(r.children ?? [])]);
}

describe('Vendor page titles', () => {
  const vendor = NAVIGATION.find((n) => n.id === 'vendor-billing') as NavNode;
  const all = flatten(routes);

  it('each Vendor page is titled as its sidebar item', () => {
    const items = (vendor.children ?? []).filter((c) => c.route);
    expect(items.length).toBe(7);
    for (const item of items) {
      const route = all.find((r) => r.path === item.route!.replace(/^\//, ''));
      expect(route?.title, item.route).toBe(item.title);
    }
  });
});
