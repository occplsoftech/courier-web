import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { BILLING_CSS } from './billing-styles';
import { HubManifest, stageLabel } from './forwarding.model';
import { ForwardingService } from './forwarding.service';

/**
 * PDP Management → Receive Manifests (vendor billing phase 8): the manifests coming to the vendor's hub, by co-loader
 * or by our own vehicle. The vendor opens one and scans its boxes in; short and excess boxes go to the office.
 */
@Component({
  selector: 'app-hub-manifests',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink],
  template: `
    <div class="pg">
      <header class="page__head">
        <div><h1 class="text-h1">Receive Manifests</h1>
          <p class="text-caption">Manifests on their way to your hub. Open one and scan every box you received.</p></div>
      </header>
      <section class="card">
        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (error()) { <p class="bad">{{ error() }}</p> }
        @else if (!rows().length) { <p class="muted">Nothing on its way to you. Manifests show here once they leave our branch.</p> }
        @else {
          <div class="tw"><table class="t">
            <thead><tr><th>Manifest</th><th>From</th><th>With</th><th>Left</th><th class="num">Boxes</th><th>Status</th></tr></thead>
            <tbody>@for (m of rows(); track m.id) {
              <tr><td><a [routerLink]="['/partner-billing/manifests', m.id]"><b>{{ m.manifestNumber }}</b></a>
                    <div class="sub">{{ m.shipments }} shipment(s)@if (m.sealNumber) { · seal {{ m.sealNumber }} }</div></td>
                <td>{{ m.fromBranch || '—' }}</td>
                <td>{{ m.coLoader || 'Our vehicle' }}@if (m.forwardingNumber) { <div class="sub">LR {{ m.forwardingNumber }}</div> }</td>
                <td class="nw">{{ m.dispatchedAt | date: 'd MMM, h:mm a' }}</td>
                <td class="num">{{ m.boxes }}</td>
                <td><span class="st" [attr.data-s]="m.hubReceivedAt ? 'RESOLVED' : 'OPEN'">{{ stage(m.stage) }}</span>
                  @if (m.shortBoxes || m.excessBoxes) { <div class="sub bad">{{ m.shortBoxes }} short · {{ m.excessBoxes }} extra</div> }</td></tr>
            }</tbody>
          </table></div>
        }
      </section>
    </div>
  `,
  styles: [BILLING_CSS]
})
export class HubManifests implements OnInit {
  private readonly api = inject(ForwardingService);
  private readonly breadcrumb = inject(BreadcrumbService);
  protected readonly rows = signal<HubManifest[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly stage = stageLabel;

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Pickup Delivery Partner Management' }, { label: 'Receive Manifests' }]);
    this.api.hubManifests().subscribe({
      next: (r) => { this.rows.set(r); this.loading.set(false); },
      error: (e: HttpErrorResponse) => { this.loading.set(false); this.error.set(e.error?.message ?? 'Could not load your manifests.'); }
    });
  }
}
