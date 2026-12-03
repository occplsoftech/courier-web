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

describe('Assign Permissions: a menu offers every action its module has', () => {
  const report: MenuPermissionNode = {
    id: 'user-performance-report', code: 'user-performance-report', title: 'User Performance', icon: null, route: '/reports/user-performance',
    module: 'REPORT', displayOrder: 0, effective: {}, overridden: {}, children: [],
    roleDefault: { READ: true, SEARCH: false, EXPORT: false, PRINT: false, DOWNLOAD: false }
  };

  it('a report shows Read in its column, then Search, Export, Print and Download as boxes that can be ticked', () => {
    TestBed.configureTestingModule({});
    const f = TestBed.createComponent(MenuPermissionNodeComponent);
    f.componentRef.setInput('node', report);
    f.componentRef.setInput('pending', new Map([['REPORT', { CREATE: false, READ: true, UPDATE: false, DELETE: false, EXPORT: false }]]));
    f.componentRef.setInput('expanded', new Set());
    const toggles: unknown[] = [];
    f.componentInstance.toggle.subscribe((e) => toggles.push(e));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const extras = Array.from(el.querySelectorAll('.node__action--extra > span:not(.node__custom-dot)')).map((s) => s.textContent?.trim());
    expect(extras).toEqual(['SEARCH', 'EXPORT', 'PRINT', 'DOWNLOAD']);
    expect(el.querySelectorAll('.node__action--na').length).toBe(3);          // Create, Update, Delete: not in REPORT
    (el.querySelectorAll('.node__action--extra input')[1] as HTMLInputElement).click();
    expect(toggles).toEqual([{ menuItemId: 'user-performance-report', action: 'EXPORT', checked: true }]);
  });

  it('select all covers the extra actions too', () => {
    TestBed.configureTestingModule({});
    const f = TestBed.createComponent(MenuPermissionNodeComponent);
    f.componentRef.setInput('node', report);
    f.componentRef.setInput('pending', new Map([['REPORT', { CREATE: false, READ: true, UPDATE: false, DELETE: false }]]));
    f.componentRef.setInput('expanded', new Set());
    f.detectChanges();
    expect(f.componentInstance.allChecked()).toBe(false);
    expect(f.componentInstance.someChecked()).toBe(true);
  });

  it('ticking Show on a sub-menu of a hidden group shows the group too (else the sidebar still leaves it out)', () => {
    const { shown, el } = render(new Set(['msrtc', 'msrtc-booking', 'msrtc-create-manifest']));
    const boxes = el.querySelectorAll('.node__all input');
    (boxes[1] as HTMLInputElement).click();   // msrtc-booking's Show
    expect(shown).toEqual([{ codes: ['msrtc', 'msrtc-booking'], visible: true }]);
  });

  it('hiding a sub-menu leaves the group as it is', () => {
    const { shown, el } = render(new Set());
    (el.querySelectorAll('.node__all input')[1] as HTMLInputElement).click();
    expect(shown).toEqual([{ codes: ['msrtc-booking'], visible: false }]);
  });
});
