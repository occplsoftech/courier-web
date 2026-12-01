import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MenuPermissionNode } from '@core/models/menu-permission.model';
import { MenuPermissionNodeComponent, MenuVisibilityToggle } from './menu-permission-node';

const node = (code: string, module: string | null, children: MenuPermissionNode[] = []): MenuPermissionNode => ({
  id: code, code, title: code, icon: null, route: null, module, displayOrder: 0,
  roleDefault: module ? { CREATE: true, READ: true } : {}, effective: {}, overridden: {}, children
});
const msrtc = node('msrtc', null, [node('msrtc-booking', 'SHIPMENT'), node('msrtc-create-manifest', 'MANIFEST')]);

function render(hidden: ReadonlySet<string> | null) {
  TestBed.configureTestingModule({});
  const f = TestBed.createComponent(MenuPermissionNodeComponent);
  f.componentRef.setInput('node', msrtc);
  f.componentRef.setInput('pending', new Map());
  f.componentRef.setInput('expanded', new Set(['msrtc']));
  f.componentRef.setInput('hidden', hidden);
  const shown: MenuVisibilityToggle[] = [];
  const perms: unknown[] = [];
  f.componentInstance.visibility.subscribe((e) => shown.push(e));
  f.componentInstance.toggleMany.subscribe((e) => perms.push(e));
  f.detectChanges();
  return { f, shown, perms, el: f.nativeElement as HTMLElement };
}

describe('Assign Permissions: the Show tick changes only that menu', () => {
  it('unticking MSRTC hides MSRTC and its sub-menus only, and touches no permission', () => {
    const { shown, perms, el } = render(new Set());
    (el.querySelector('.node__all input') as HTMLInputElement).click();
    expect(shown).toEqual([{ codes: ['msrtc', 'msrtc-booking', 'msrtc-create-manifest'], visible: false }]);
    expect(perms).toEqual([]);   // the shared SHIPMENT / MANIFEST permissions are not changed
  });

  it('a sub-menu shows its own state; the group is partly shown', () => {
    const { f } = render(new Set(['msrtc-booking']));
    expect(f.componentInstance.partlyShown()).toBe(true);
    expect(f.componentInstance.shown()).toBe(false);
  });

  it('without per-menu visibility (User Permissions) the box still selects the permissions', () => {
    const { shown, perms, el } = render(null);
    (el.querySelector('.node__all input') as HTMLInputElement).click();
    expect(shown).toEqual([]);
    expect(perms.length).toBe(1);
  });
});
