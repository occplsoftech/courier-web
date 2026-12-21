import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { Manifest, Shipment } from '@core/models/shipment.model';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { CoLoaderService } from '../manifest/co-loader.service';
import { ManifestService } from '../manifest/manifest.service';
import { BillingPartner } from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

/** IN_TRANSIT → In transit. */
export function statusText(s: string): string {
  const t = String(s ?? '').toLowerCase().replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** One LR with the partners it is allocated to. */
export interface AllocationRow {
  lr: string; client: string; destination: string; boxes: number | null; weight: number; deliveryPartner: string;
  deliveryService: string; manifest: string; coLoader: string; status: string;
}

/**
 * One row per shipment on a manifest that names a co-loader or a vendor. The vendor named on the manifest is the delivery
 * partner (forward delivery); the co-loader carries the manifest.
 */
export function allocationRows(
  manifests: { manifest: Manifest; shipments: Shipment[] }[], partners: BillingPartner[], coLoaders: { id: string; name: string }[]
): AllocationRow[] {
  const vendor = new Map(partners.filter((p) => p.vendorBranchId).map((p) => [p.vendorBranchId as string, p.name]));
  const coName = new Map(coLoaders.map((c) => [c.id, c.name]));
  return manifests.filter((m) => m.manifest.coLoaderId || m.manifest.vendorBranchId).flatMap((m) =>
    m.shipments.map((s) => ({
      lr: s.shipmentNumber, client: s.senderName, destination: s.toCity ?? '', boxes: s.numberOfPackages ?? null,
      weight: s.chargeableWeight, deliveryPartner: m.manifest.vendorBranchId ? vendor.get(m.manifest.vendorBranchId) ?? 'Vendor' : '—',
      deliveryService: m.manifest.vendorBranchId ? 'Forward Delivery' : '—', manifest: m.manifest.manifestNumber,
      coLoader: m.manifest.coLoaderId ? coName.get(m.manifest.coLoaderId) ?? 'Co-loader' : '—', status: statusText(s.status)
    })));
}

/**
 * Vendor Billing → Allocation: which partner has each LR for delivery and which co-loader carries its manifest. Read-only; the
 * allocation itself is made on the manifest (Scan → Assign) and the DRS. Shows the newest manifests.
 */
@Component({
  selector: 'app-billing-allocation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ba">
      <header class="page__head"><div><h1 class="text-h1">Shipment &amp; Partner Allocation</h1>
        <p class="text-caption">Allocate delivery-side work and line-haul transport independently.</p></div></header>
      <div class="notice">One LR may have a delivery partner and a separate co-loader allocation. The same partner may be selected in both roles if it has both
        capabilities. Booking/allocation alone does not create a payable cost.</div>
      <section class="card">
        <h2 class="h2">Shipment allocation register</h2>
        @if (loading()) { <p class="muted">Loading…</p> }
        @else if (!rows().length) { <p class="muted">No shipment is on a manifest with a co-loader or vendor yet.</p> }
        @else {
          <div class="tw"><table class="t">
            <thead><tr><th>LR</th><th>Client</th><th>Destination</th><th>Boxes</th><th>Chargeable wt.</th><th>Delivery partner</th><th>Delivery service</th><th>Manifest</th><th>Co-loader</th><th>Status</th></tr></thead>
            <tbody>@for (r of rows(); track $index) {
              <tr><td><b>{{ r.lr }}</b></td><td>{{ r.client }}</td><td>{{ r.destination }}</td><td>{{ r.boxes ?? '—' }}</td><td>{{ r.weight }} kg</td>
                <td>{{ r.deliveryPartner }}</td><td>{{ r.deliveryService }}</td><td>{{ r.manifest }}</td><td>{{ r.coLoader }}</td><td><span class="st">{{ r.status }}</span></td></tr>
            }</tbody>
          </table></div>
        }
      </section>
      <section class="card"><b>Allocation controls</b>
        <ol class="ctl">
          <li>Forward delivery: allocate by destination depot / pincode serviceability.</li>
          <li>RTO: create a separate return allocation when a shipment is marked RTO and handed over for return movement; use the RTO rate.</li>
          <li>Reverse pickup: allocate against the reverse pickup request / reverse LR; use the reverse pickup rate.</li>
          <li>Co-loader: allocate to the manifest / route / mode, not as an independent cost per LR unless the contract says so.</li>
          <li>Validate partner capability, serviceability, effective rate and operational status before allocation.</li>
          <li>Partner or rate changes after completion need a reason, approval and an audit log.</li>
        </ol>
      </section>
    </div>
  `,
  styles: [`
    .ba { display: flex; flex-direction: column; gap: 16px; }
    .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 20px; box-shadow: var(--shadow-clay-sm); }
    .notice { background: #eff5ff; color: #3c5d96; padding: 12px 14px; border-radius: 8px; font: 400 15px/1.5 var(--font-sans); }
    .h2 { margin: 0 0 10px; font: 600 17px var(--font-sans); } .muted { color: var(--content-muted); margin: 0; } .tw { overflow-x: auto; }
    .t { width: 100%; border-collapse: collapse; } .t th, .t td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); white-space: nowrap; }
    .t th { color: var(--content-muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
    .st { padding: 2px 10px; border-radius: 999px; background: var(--surface-muted); font: 600 13px var(--font-sans); }
    .ctl { margin: 10px 0 0; padding-left: 20px; line-height: 1.9; color: var(--content-muted); font: 400 15px var(--font-sans); }
  `]
})
export class BillingAllocation {
  private readonly manifestsApi = inject(ManifestService);
  private readonly coLoadersApi = inject(CoLoaderService);
  private readonly partnersApi = inject(VendorBillingService);

  protected readonly loading = signal(true);
  private readonly data = signal<{ manifest: Manifest; shipments: Shipment[] }[]>([]);
  private readonly partners = signal<BillingPartner[]>([]);
  private readonly coLoaders = signal<{ id: string; name: string }[]>([]);
  protected readonly rows = computed(() => allocationRows(this.data(), this.partners(), this.coLoaders()));

  constructor() {
    inject(BreadcrumbService).set([{ label: 'Vendor Billing' }, { label: 'Allocation' }]);
    forkJoin({
      partners: this.partnersApi.list().pipe(catchError(() => of([] as BillingPartner[]))),
      coLoaders: this.coLoadersApi.list(true).pipe(catchError(() => of([]))),
      manifests: this.manifestsApi.list({ page: 0, size: 30 }).pipe(map((p) => p.content), catchError(() => of([] as Manifest[])))
    }).pipe(switchMap((r) => {
      const used = r.manifests.filter((m) => m.coLoaderId || m.vendorBranchId).slice(0, 30);
      const per$ = used.length ? forkJoin(used.map((m) => this.manifestsApi.shipments(m.id)
        .pipe(map((shipments) => ({ manifest: m, shipments })), catchError(() => of({ manifest: m, shipments: [] as Shipment[] }))))) : of([]);
      return per$.pipe(map((data) => ({ ...r, data })));
    })).subscribe((r) => {
      this.partners.set(r.partners);
      this.coLoaders.set((r.coLoaders as { id: string; name: string }[]).map((c) => ({ id: c.id, name: c.name })));
      this.data.set(r.data);
      this.loading.set(false);
    });
  }
}
