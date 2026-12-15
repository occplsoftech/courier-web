import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Observable, of } from 'rxjs';
import { MasterDataService } from '@features/masters/master-data.service';
import { BranchAssignmentService, BranchMemberType } from '@core/services/branch-assignment.service';

/**
 * Tick the branches a co-loader, vendor or delivery boy works for; several can be ticked. Loads the member's current
 * branches; the parent form calls {@link saveFor} after saving the member itself. None ticked = every branch.
 *
 * A vendor or co-loader starts with every branch ticked (new ones too). Every branch ticked is saved as no rows, which
 * the pickers read as "every branch", so a branch opened later is served too until someone unticks it.
 */
@Component({
  selector: 'app-branch-ticks',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset class="bt" data-branch-ticks>
      <legend class="bt__l">{{ label() }}</legend>
      <div class="bt__bar">
        <span class="bt__hint">{{ hint() }}</span>
        <button type="button" class="bt__lnk" (click)="all()" [disabled]="!branches().length">Tick all</button>
        <button type="button" class="bt__lnk" (click)="clear()" [disabled]="!picked().size">Clear</button>
      </div>
      @if (!branches().length) { <p class="bt__hint">Loading branches…</p> }
      <div class="bt__grid">
        @for (b of branches(); track b.id) {
          <label class="bt__opt"><input type="checkbox" [checked]="picked().has(b.id)" (change)="toggle(b.id, $any($event.target).checked)" />
            <span>{{ b.label }}</span></label>
        }
      </div>
    </fieldset>
  `,
  styles: [`
    .bt { border: 1px solid var(--surface-border); border-radius: var(--r-field, 8px); padding: 10px 14px 14px; margin: 0; min-width: 0; }
    .bt__l { font: 500 14px var(--font-sans); color: var(--content-muted); padding: 0 4px; }
    .bt__bar { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; flex-wrap: wrap; }
    .bt__hint { font: 400 13px var(--font-sans); color: var(--content-muted); margin: 0; flex: 1; }
    .bt__lnk { border: 0; background: none; color: var(--primary, #1565c0); font: 600 13px var(--font-sans); cursor: pointer; padding: 0; }
    .bt__lnk:disabled { color: var(--content-muted); cursor: default; }
    .bt__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 6px 14px; max-height: 240px; overflow-y: auto; }
    .bt__opt { display: flex; align-items: center; gap: 8px; font: 400 14px var(--font-sans); cursor: pointer; }
  `]
})
export class BranchTicks {
  readonly memberType = input.required<BranchMemberType>();
  /** The member being edited; null for a new one (nothing ticked yet). */
  readonly memberId = input<string | null>(null);
  readonly label = input('Branches');

  private readonly masterData = inject(MasterDataService);
  private readonly service = inject(BranchAssignmentService);

  protected readonly branches = signal<{ id: string; label: string }[]>([]);
  readonly picked = signal<Set<string>>(new Set());
  /** The ticks as loaded, so {@link saveFor} can skip an unchanged list. */
  private readonly loaded = signal<Set<string>>(new Set());
  readonly selected = computed(() => [...this.picked()]);
  /** Vendors and co-loaders default to every branch; a delivery boy defaults to his home branch only. */
  private readonly allByDefault = computed(() => this.memberType() !== 'DELIVERY_BOY');
  /** Waiting for the branch list to tick every box (member with no rows yet, or a new one). */
  private readonly fillAll = signal(false);
  /** The ticks differ from what was loaded. */
  readonly changed = computed(() => !same(this.toSave(), this.loaded()));
  protected readonly hint = computed(() => {
    const n = this.picked().size;
    if (!n) return 'None ticked: listed at every branch';
    if (this.allByDefault() && this.everyBranch(this.picked())) return 'All branches ticked (new branches included)';
    return n + ' ticked';
  });

  constructor() {
    this.masterData.branchDirectory().subscribe((rows) => this.branches.set(rows
      .filter((b) => b.branchType !== 'PICKUP_DELIVERY_PARTNER')
      .map((b) => ({ id: b.id, label: `${b.branchName} (${b.branchCode})` }))
      .sort((a, b) => a.label.localeCompare(b.label))));
    effect(() => {
      const list = this.branches();
      if (list.length && this.fillAll()) {
        untracked(() => { this.picked.set(new Set(list.map((b) => b.id))); this.fillAll.set(false); });
      }
    });
    effect(() => {
      const id = this.memberId();
      const type = this.memberType();
      untracked(() => {
        const all = type !== 'DELIVERY_BOY';
        if (!id) { this.picked.set(new Set()); this.loaded.set(new Set()); this.fillAll.set(all); return; }
        this.service.ticks(type).subscribe((t) => {
          const set = new Set(t.get(id) ?? []);
          this.picked.set(new Set(set));
          this.loaded.set(set);
          this.fillAll.set(all && !set.size);
        });
      });
    });
  }

  protected toggle(id: string, on: boolean): void {
    const next = new Set(this.picked());
    if (on) next.add(id); else next.delete(id);
    this.picked.set(next);
  }

  protected all(): void { this.picked.set(new Set(this.branches().map((b) => b.id))); }
  protected clear(): void { this.picked.set(new Set()); }

  /** Saves the ticks for `memberId` (the new id after a create); nothing to send when unchanged. */
  saveFor(memberId: string): Observable<unknown> {
    const now = this.toSave();
    const before = this.memberId() === memberId ? this.loaded() : new Set<string>();
    if (same(now, before)) return of(null);
    return this.service.save(this.memberType(), memberId, [...now]);
  }

  private everyBranch(set: Set<string>): boolean {
    const list = this.branches();
    return list.length > 0 && list.every((b) => set.has(b.id));
  }

  /** What to store: for a vendor or co-loader, every branch ticked is stored as none (= every branch, new ones too). */
  private toSave(): Set<string> {
    const now = this.picked();
    return this.allByDefault() && this.everyBranch(now) ? new Set() : now;
  }
}

function same(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((x) => b.has(x));
}
