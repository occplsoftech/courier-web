import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import {
  ActionState, CRUD_ACTIONS, MenuPermissionNode, PermAction, extraActions, flattenLeaves, hasAction
} from '@core/models/menu-permission.model';

/** Why a menu stays out of the user's sidebar: a short mark and the explanation behind it. */
export interface MenuBlock { label: string; detail: string; }
/** Bubbled up when a single leaf's single checkbox changes. */
export interface PermissionToggle { menuItemId: string; action: PermAction; checked: boolean; }
/** Bubbled up by a "select all" checkbox — every available action of every leaf under it. */
export interface PermissionToggleMany { menuItemIds: string[]; checked: boolean; }
/** Show or hide menus (by code) for the role: this menu and its sub-menus only. */
export interface MenuVisibilityToggle { codes: string[]; visible: boolean; }

/**
 * One node of the menu tree, recursive — unlimited depth, same component renders every
 * level. A grouping node (no module) shows only its title, chevron and a "select all"
 * checkbox that cascades to every leaf beneath it; a leaf shows the four CRUD checkboxes,
 * each disabled/blank when its module has no such action, then any other action its module has (Search, Export…), and marked "Custom" the moment
 * its live value differs from the role default — the parent owns all state, this only
 * reflects it and emits what changed.
 */
@Component({
  selector: 'app-menu-permission-node',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatCheckboxModule, MatIconModule, MenuPermissionNodeComponent],
  template: `
    <li class="node" [style.--depth]="depth()">
      <div class="node__row" [class.node__row--group]="isGroup()">
        @if (hidden(); as h) {
          <!-- Show this menu (and its sub-menus) for the role: independent of the shared permissions on the right. -->
          <mat-checkbox class="node__all" [checked]="shown()" [indeterminate]="partlyShown()"
                        (change)="visibility.emit({ codes: subtreeCodes(), visible: $event.checked })"
                        [attr.aria-label]="'Show ' + node().title" title="Show this menu" />
        } @else {
          <mat-checkbox class="node__all" [checked]="allChecked()" [indeterminate]="someChecked()" [disabled]="readonly()"
                        (change)="toggleMany.emit({ menuItemIds: leafIds(), checked: $event.checked })"
                        [attr.aria-label]="'Select all under ' + node().title" />
        }

        @if (hasChildren()) {
          <button type="button" class="node__chevron" (click)="expandToggle.emit(node().id)"
                  [attr.aria-expanded]="isExpanded()">
            <mat-icon>{{ isExpanded() ? 'expand_more' : 'chevron_right' }}</mat-icon>
          </button>
        } @else {
          <span class="node__chevron node__chevron--spacer"></span>
        }

        <span class="node__title" [class.node__title--off]="hidden() && !shown() && !partlyShown()">{{ node().title }}</span>
        @if (isGroup() && !hasChildren()) {
          <span class="node__byrole" title="This page has no permission of its own: who sees it is set by the role.">Shown by role</span>
        }

        @if (notShown()?.get(node().id); as why) {
          <span class="node__blocked" data-not-shown [title]="why.detail">{{ why.label }}</span>
        }

        @if (!isGroup()) {
          <div class="node__actions">
            @for (action of actions; track action) {
              @if (available(action)) {
                <label class="node__action" [class.node__action--custom]="isCustom(action)">
                  <mat-checkbox [checked]="value(action)" [disabled]="readonly()"
                                (change)="toggle.emit({ menuItemId: node().id, action, checked: $event.checked })" />
                  <span>{{ action }}</span>
                  @if (isCustom(action)) { <span class="node__custom-dot" title="Overrides the role default"></span> }
                </label>
              } @else {
                <span class="node__action node__action--na">{{ action }}</span>
              }
            }
            <!-- Every other action the module has (Search, Export, Print, Download…), after the four columns. -->
            @for (action of extras(); track action) {
              <label class="node__action node__action--extra" [class.node__action--custom]="isCustom(action)">
                <mat-checkbox [checked]="value(action)" [disabled]="readonly()"
                              (change)="toggle.emit({ menuItemId: node().id, action, checked: $event.checked })" />
                <span>{{ action }}</span>
                @if (isCustom(action)) { <span class="node__custom-dot" title="Overrides the role default"></span> }
              </label>
            }
          </div>
        }
      </div>

      @if (hasChildren() && isExpanded()) {
        <ul class="node__children">
          @for (child of node().children; track child.id) {
            <app-menu-permission-node [node]="child" [pending]="pending()" [expanded]="expanded()" [hidden]="hidden()" [readonly]="readonly()" [notShown]="notShown()"
                                       (visibility)="onChildVisibility($event)"
                                       [depth]="depth() + 1" (toggle)="toggle.emit($event)"
                                       (toggleMany)="toggleMany.emit($event)" (expandToggle)="expandToggle.emit($event)" />
          }
        </ul>
      }
    </li>
  `,
  styles: [`
    .node { list-style:none; }
    /* Wraps: with many permission types the boxes go onto the next line, never over the menu's name. */
    .node__row { display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 8px 6px calc(8px + var(--depth) * 22px);
      border-radius:8px; }
    .node__row:hover { background:var(--surface-muted); }
    .node__row--group { font-weight:600; }
    .node__all { flex:0 0 auto; }
    .node__chevron { flex:0 0 auto; width:24px; height:24px; border:0; background:transparent; cursor:pointer;
      display:grid; place-items:center; color:var(--content-muted); padding:0; }
    .node__chevron mat-icon { font-size:19px; width:19px; height:19px; }
    .node__chevron--spacer { visibility:hidden; }
    .node__title { flex:1 0 220px; font:500 16px var(--font-sans); color:var(--content-fg); min-width:220px;
      overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .node__actions { display:flex; align-items:center; gap:14px; flex:0 1 auto; max-width:100%; margin-left:auto; flex-wrap:wrap; justify-content:flex-end; }
    .node__action--extra { min-width:0; }
    .node__action { display:flex; align-items:center; gap:2px; font:600 14px var(--font-sans);
      color:var(--content-muted); min-width:70px; position:relative; }
    .node__action--custom { color:var(--brand-700); }
    .node__action--na { min-width:70px; text-align:left; color:var(--surface-border); font:600 14px var(--font-sans); padding-left:26px; }
    .node__custom-dot { width:6px; height:6px; border-radius:50%; background:var(--brand-500); margin-left:2px; }
    .node__children { list-style:none; margin:0; padding:0; }
    .node__title--off { color:var(--content-muted); text-decoration:line-through; }
    .node__blocked { flex:0 0 auto; font:600 13px var(--font-sans); color:var(--warning); }
    .node__byrole { flex:0 0 auto; font:500 13px var(--font-sans); color:var(--content-muted); }
  `]
})
export class MenuPermissionNodeComponent {
  readonly node = input.required<MenuPermissionNode>();
  readonly pending = input.required<Map<string, ActionState>>();
  readonly expanded = input.required<ReadonlySet<string>>();
  readonly depth = input(0);
  /** View-only: every permission tick is disabled (a user who may read but not change them). */
  readonly readonly = input(false);

  /** Menus the user will not see whatever is ticked, by node id (User Permissions); null marks nothing. */
  readonly notShown = input<ReadonlyMap<string, MenuBlock> | null>(null);

  readonly toggle = output<PermissionToggle>();
  readonly toggleMany = output<PermissionToggleMany>();
  /** Menus hidden from the role (codes); null on screens without per-menu visibility (User Permissions). */
  readonly hidden = input<ReadonlySet<string> | null>(null);
  readonly visibility = output<MenuVisibilityToggle>();

  /** This menu's code and every sub-menu's. */
  /** Showing a menu also shows this group (and, passed up, every group above): the sidebar leaves out a hidden
   *  group with everything under it, so a group code left hidden would keep the shown menu out of sight. */
  onChildVisibility(e: MenuVisibilityToggle): void {
    const own = this.node().code;
    this.visibility.emit(e.visible && own ? { codes: [own, ...e.codes], visible: true } : e);
  }

  readonly subtreeCodes = computed(() => {
    const out: string[] = [];
    const walk = (n: MenuPermissionNode) => { if (n.code) out.push(n.code); n.children.forEach(walk); };
    walk(this.node());
    return out;
  });
  readonly shown = computed(() => { const h = this.hidden(); return !h || this.subtreeCodes().every((c) => !h.has(c)); });
  readonly partlyShown = computed(() => {
    const h = this.hidden(); if (!h) return false;
    const off = this.subtreeCodes().filter((c) => h.has(c)).length;
    return off > 0 && off < this.subtreeCodes().length;
  });
  readonly expandToggle = output<string>();

  readonly actions = CRUD_ACTIONS;
  /** Actions beyond the four columns that this leaf's module has (role screen only). */
  readonly extras = computed(() => extraActions(this.node().roleDefault));

  readonly isGroup = computed(() => !this.node().module);
  readonly hasChildren = computed(() => this.node().children.length > 0);
  readonly isExpanded = computed(() => this.expanded().has(this.node().id));

  readonly leaves = computed(() => flattenLeaves(this.node()));
  readonly leafIds = computed(() => this.leaves().map((l) => l.id));

  private state(): ActionState | undefined {
    const module = this.node().module;
    return module ? this.pending().get(module) : undefined;
  }

  available(action: PermAction): boolean {
    return hasAction(this.node().roleDefault, action);
  }

  value(action: PermAction): boolean {
    return this.state()?.[action] ?? false;
  }

  isCustom(action: PermAction): boolean {
    const state = this.state();
    if (!state) return false;
    const roleDefault = this.node().roleDefault[action] === true;
    return state[action] !== roleDefault;
  }

  /** Across every leaf under this node, every available action currently checked. */
  readonly allChecked = computed(() => {
    const p = this.pending();
    const leaves = this.leaves();
    const cells = leaves.flatMap((leaf) =>
      Object.keys(leaf.roleDefault)
        .map((a) => (leaf.module ? p.get(leaf.module)?.[a] : false) === true));
    return cells.length > 0 && cells.every(Boolean);
  });

  readonly someChecked = computed(() => {
    const p = this.pending();
    const leaves = this.leaves();
    const cells = leaves.flatMap((leaf) =>
      Object.keys(leaf.roleDefault)
        .map((a) => (leaf.module ? p.get(leaf.module)?.[a] : false) === true));
    const checkedCount = cells.filter(Boolean).length;
    return checkedCount > 0 && checkedCount < cells.length;
  });
}
