import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { ManifestService } from '@features/manifest/manifest.service';
import { BILLING_CSS } from './billing-styles';
import { BoxException } from './forwarding.model';
import { ForwardingService } from './forwarding.service';

/**
 * Vendor Billing → Short and Extra Boxes (phase 8): boxes a vendor hub found missing from a manifest, or found on it that
 * should not be, waiting for the office to resolve them (found later, charged back with a note...). Admins also check a
 * manifest in here for a co-loader or a vendor without a login.
 */
@Component({
  selector: 'app-box-exceptions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink],
  template: `
    <div class="pg">
      <header class="page__head">
        <div><h1 class="text-h1">Short and Extra Boxes</h1>
          <p class="text-caption">What vendor hubs found when they checked manifests in. Resolve each one with what was done.</p></div>
      </header>

      <section class="card">
        <h2>Check a manifest in for a partner</h2>
        <div class="filters">
          <label class="fld">Manifest number<input #mn class="in" id="bx-mn" (keydown.enter)="open(mn.value)" placeholder="MFT-…" /></label>
          <button type="button" class="pill" (click)="open(mn.value)" [disabled]="finding()">Open</button>
        </div>
      </section>

      <section class="card">
        <div class="tabs" role="tablist">
          <button type="button" class="tab" role="tab" [class.on]="openOnly()" [attr.aria-selected]="openOnly()" (click)="show(true)">Open</button>
          <button type="button" class="tab" role="tab" [class.on]="!openOnly()" [attr.aria-selected]="!openOnly()" (click)="show(false)">All</button>
        </div>
        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (!rows().length) { <p class="muted">{{ openOnly() ? 'Nothing open.' : 'Nothing found yet.' }}</p> }
        @else {
          <div class="tw"><table class="t">
            <thead><tr><th>Box</th><th>Manifest</th><th>Found</th><th>When</th><th>Resolution</th></tr></thead>
            <tbody>@for (x of rows(); track x.id) {
              <tr><td class="nw"><b>{{ x.label }}</b></td>
                <td><a [routerLink]="['/partner-billing/manifests', x.manifestId]">{{ x.manifestNumber }}</a></td>
                <td><span class="st" [attr.data-s]="x.kind === 'SHORT' ? 'REJECTED' : 'OPEN'">{{ x.kind === 'SHORT' ? 'Short' : 'Extra' }}</span></td>
                <td class="nw">{{ x.foundAt | date: 'd MMM, h:mm a' }}</td>
                <td>@if (x.resolvedAt) { {{ x.resolution }} <div class="sub">{{ x.resolvedAt | date: 'd MMM' }}</div> }
                  @else {
                    <div class="res"><input #r class="in" maxlength="300" [attr.aria-label]="'How ' + x.label + ' was resolved'" placeholder="Found later, note raised…" />
                      <button type="button" class="pill" [disabled]="busy() === x.id" (click)="resolve(x, r.value)">Resolve</button></div>
                  }</td></tr>
            }</tbody>
          </table></div>
        }
      </section>
    </div>
  `,
  styles: [BILLING_CSS + ` .res { display: flex; gap: 8px; } .res .in { flex: 1; min-width: 160px; } `]
})
export class BoxExceptions implements OnInit {
  private readonly api = inject(ForwardingService);
  private readonly manifests = inject(ManifestService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly breadcrumb = inject(BreadcrumbService);
  protected readonly rows = signal<BoxException[]>([]);
  protected readonly openOnly = signal(true);
  protected readonly loading = signal(true);
  protected readonly busy = signal<string | null>(null);
  protected readonly finding = signal(false);

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Vendor Billing' }, { label: 'Short and Extra Boxes' }]);
    this.load();
  }

  protected show(open: boolean): void { this.openOnly.set(open); this.load(); }

  private load(): void {
    this.loading.set(true);
    this.api.exceptions(this.openOnly()).subscribe({
      next: (r) => { this.rows.set(r); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loading.set(false); this.notify.error(e.error?.message ?? 'Could not load them.'); }
    });
  }

  protected resolve(x: BoxException, text: string): void {
    if (!text.trim()) { this.notify.error('Say how it was resolved.'); return; }
    this.busy.set(x.id);
    this.api.resolve(x.id, text.trim()).subscribe({
      next: () => { this.busy.set(null); this.notify.success(`${x.label} resolved.`); this.load(); },
      error: (e: HttpErrorResponse) => { this.busy.set(null); this.notify.error(e.error?.message ?? 'Could not resolve it.'); }
    });
  }

  protected open(number: string): void {
    const q = number.trim();
    if (!q) return;
    this.finding.set(true);
    this.manifests.list({ page: 0, size: 1, search: q }).subscribe({
      next: (p) => {
        this.finding.set(false);
        const m = p.content[0];
        if (!m) { this.notify.error(`No manifest ${q}.`); return; }
        if (m.status === 'CREATED') { this.notify.error(`Manifest ${m.manifestNumber} has not left yet.`); return; }
        this.router.navigate(['/partner-billing/manifests', m.id]);
      },
      error: (e: HttpErrorResponse) => { this.finding.set(false); this.notify.error(e.error?.message ?? 'Could not find it.'); }
    });
  }
}
