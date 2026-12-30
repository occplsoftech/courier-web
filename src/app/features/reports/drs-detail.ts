import { reportCity } from '@shared/utils/report-city';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { DrsDetail, DrsShipmentRow, PartnerStatus } from '@core/models/shipment.model';
import { HttpErrorResponse } from '@angular/common/http';
import { CoLoaderService } from '@features/manifest/co-loader.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { SelectOption } from '@shared/components/ui-select/ui-select';
import { MasterDataService } from '@features/masters/master-data.service';
import { ShipmentMovementService } from '@features/shipment-movement/shipment-movement.service';
import { ReportStat, ReportStats, rupees } from './report-filters';
import { ReportColumn, reportGrid } from './report-grid';
import { ReportTable } from './report-table';
import { ShipmentStatusBadge } from '../shipment/components/shipment-status-badge';

/** DRS Report's detail page — every shipment on one DRS run (delivery user + delivery
 *  branch + calendar day), the same fields Out For Delivery's Print DRS renders. */
@Component({
  selector: 'app-drs-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, DecimalPipe, UiButton, ReportStats, ReportTable, ShipmentStatusBadge],
  template: `
    <div class="page">
      <header class="page__head">
        <div>
          <h1 class="text-h1">DRS Detail
            @if (detail()?.selfMade) { <span class="self-drs" title="The delivery boy made this DRS himself in the app">Self DRS</span> }
          </h1>
          @if (detail(); as d) {
            <p class="text-caption">
              @if (d.drsNumber) { <span class="mono">{{ d.drsNumber }}</span> · }
              {{ deliveryBy() }} · {{ branchLabel(d.deliveryBranchId) }} · {{ d.runDate }}
              @if (d.selfMade) { · <span data-verified>{{ d.verifiedBy ? 'Verified & printed by ' + (d.verifiedByName || 'staff') + ' on ' + (d.verifiedAt | date: 'd MMM y, h:mm a') : 'Not verified yet' }}</span> }
            </p>
          }
        </div>
        <div class="head-acts">
          @if (canCheck()) {
            <app-button data-check-now variant="stroked" icon="sync" [loading]="checking()" (pressed)="checkNow()">Check now</app-button>
          }
          <app-button variant="stroked" icon="arrow_back" (pressed)="back()">Back</app-button>
          <app-button icon="download" [disabled]="loading() || !grid.shown().length" (pressed)="exportCsv()">Export to Excel</app-button>
        </div>
      </header>

      <app-report-stats [stats]="stats()" [loading]="loading()" />

      <app-report-table [grid]="grid" [loading]="loading()" label="DRS Detail" noun="shipment(s)"
                        emptyTitle="No shipments" emptyHint="No shipments on this DRS run.">
        <ng-template #row let-s>
            <td class="mono">{{ s.shipmentNumber }}</td>
            <td>{{ s.bookingDate ? (s.bookingDate | date: 'dd-MM-yyyy') : '—' }}</td>
            @if (hasFwd()) { <td class="mono" data-fwd>{{ s.forwarderNumber || '—' }}</td> }
            @if (forwardedRun()) {
              <td data-partner class="partner" [class.partner--flag]="s.partnerStatus?.outcome === 'FLAGGED'" [class.partner--err]="!!s.partnerStatus?.error">
                @if (s.partnerStatus; as p) {
                  <span class="partner__text">{{ partnerText(p) }}</span>
                  <span class="partner__meta">{{ p.courier || 'Shipway' }}@if (p.checkedAt) { · checked {{ p.checkedAt | date: 'd MMM, h:mm a' }} }</span>
                  @if (p.outcome === 'FLAGGED') { <span class="partner__meta">Check with the courier and update by hand.</span> }
                  @if (p.error) { <span class="partner__meta">{{ p.error }}</span> }
                } @else { — }
              </td>
            }
            <td class="mono">{{ s.ewayBillNumber || '—' }}</td>
            <td>{{ s.receiverName }}</td>
            <td class="address">{{ s.receiverAddress || '—' }}</td>
            <td class="mono">{{ s.receiverContact }}</td>
            <td>{{ s.fromCity || '—' }}</td>
            <td>{{ reportCity(s) || '—' }}</td>
            <td>{{ paymentModeLabel(s.paymentModeId) }}</td>
            <td class="num">{{ s.netAmount != null ? ('₹' + (s.netAmount | number: '1.2-2')) : '—' }}</td>
            <td><app-shipment-status-badge [status]="s.status" /></td>
            <td>{{ s.deliveredAt ? (s.deliveredAt | date: 'dd MMM y, h:mm a') : '—' }}</td>
        </ng-template>
      </app-report-table>
    </div>
  `,
  styles: [`
    .head-acts { display:flex; gap:8px; flex-wrap:wrap; }
    .partner { white-space:normal; min-width:180px; }
    .partner__text { display:block; font-weight:600; }
    .partner__meta { display:block; font-size:13px; color:var(--content-muted); }
    .partner--flag .partner__text { color:var(--danger); }
    .partner--err .partner__meta:last-child { color:var(--warning, #B45309); }
    .page__head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; }
    .num { text-align:right; font-variant-numeric:tabular-nums; }
    .address { white-space:normal; min-width:200px; }
    .mono { font:600 14px var(--font-mono, ui-monospace); color:var(--content-fg); }
      .self-drs { display:inline-block; margin-left:8px; padding:2px 10px; border-radius:999px; font:600 14px var(--font-sans);
      color:#6D28D9; background:#EDE9FE; vertical-align:middle; }
  `]
})
export class DrsDetailPage implements OnInit {
  protected readonly reportCity = reportCity;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly masters = inject(MasterDataService);
  private readonly movementService = inject(ShipmentMovementService);
  private readonly coLoaderService = inject(CoLoaderService);
  /** The co-loader or vendor who takes the run out, when it is not a delivery boy. */
  private readonly coLoaderId = this.route.snapshot.queryParamMap.get('coLoader');
  private readonly vendorId = this.route.snapshot.queryParamMap.get('vendor');
  private readonly coLoaders = signal<Map<string, string>>(new Map());

  protected readonly loading = signal(true);
  protected readonly detail = signal<DrsDetail | null>(null);
  /** The Forwarder No. column shows only when a number was added ("With Forwarder No." runs). */
  protected readonly hasFwd = computed(() => (this.detail()?.shipments ?? []).some((s) => !!s.forwarderNumber));
  protected readonly paymentModeOptions = signal<SelectOption[]>([]);
  /** Forwarded shipments tracked through Shipway: a co-loader run, or a delivery user's run Shipway already tracks. */
  protected readonly forwardedRun = computed(() => this.hasFwd()
    && (!!this.coLoaderId || (this.detail()?.shipments ?? []).some((s) => !!s.partnerStatus)));
  protected readonly canCheck = computed(() => this.forwardedRun() && !!this.detail()?.drsNumber);
  protected readonly checking = signal(false);

  private readonly branches = signal<Map<string, string>>(new Map());
  private readonly users = signal<Map<string, string>>(new Map());
  private readonly userContacts = signal<Map<string, { name: string; mobile: string }>>(new Map());

  protected readonly grid = reportGrid<DrsShipmentRow>(() => {
    const columns: (ReportColumn<DrsShipmentRow> | false)[] = [
      { key: 'shipmentNumber', header: 'Shipment No.' }, { key: 'bookingDate', header: 'Booking Date', type: 'date' },
      this.hasFwd() && { key: 'forwarderNumber', header: 'Forwarder No.' },
      this.forwardedRun() && { key: 'partner', header: 'Partner status', value: (s) => s.partnerStatus ? this.partnerText(s.partnerStatus) : '' },
      { key: 'ewayBillNumber', header: 'E-Way Bill No.' }, { key: 'receiverName', header: 'Receiver' }, { key: 'receiverAddress', header: 'Address' },
      { key: 'receiverContact', header: 'Contact' }, { key: 'fromCity', header: 'From' }, { key: 'toCity', header: 'To', value: (s) => reportCity(s) },
      { key: 'paymentModeId', header: 'Payment', value: (s) => this.paymentModeLabel(s.paymentModeId) },
      { key: 'netAmount', header: 'Amount', type: 'money', total: true }, { key: 'status', header: 'Status', shipmentStatus: true },
      { key: 'deliveredAt', header: 'Delivered At', type: 'datetime' }
    ];
    return columns.filter((c) => !!c);
  }, () => this.detail()?.shipments ?? [], { footer: true });
  protected readonly stats = computed<ReportStat[]>(() => {
    const rows = this.grid.shown();
    const delivered = rows.filter((s) => s.status === 'DELIVERED').length;
    return [
      { icon: 'inventory_2', label: 'Shipments', value: String(rows.length) }, { icon: 'done_all', label: 'Delivered', value: String(delivered) },
      { icon: 'pending_actions', label: 'Not delivered', value: String(rows.length - delivered) },
      { icon: 'payments', label: 'Amount', value: rupees(this.grid.sum('netAmount')) }
    ];
  });

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Reports' }, { label: 'DRS Report', route: '/reports/drs' }, { label: 'Detail' }]);
    this.masters.options('payment-modes').subscribe((o) => this.paymentModeOptions.set(o));
    this.masters.branchDirectory().subscribe((list) =>
      this.branches.set(new Map(list.map((b) => [b.id, `${b.branchName} (${b.branchCode})`]))));
    this.movementService.userOptions().subscribe((list) =>
      this.users.set(new Map(list.map((u) => [u.id, u.label]))));
    if (this.coLoaderId) {
      this.coLoaderService.list(true).subscribe({ next: (c) => this.coLoaders.set(new Map(c.map((x) => [x.id, x.name]))), error: () => undefined });
    }
    this.movementService.userDirectory().subscribe((m) => this.userContacts.set(m));

    this.reload();
  }

  private reload(): void {
    const { deliveryUserId, deliveryBranchId, runDate } = this.route.snapshot.params;
    const drsNumber = this.route.snapshot.queryParamMap.get('drs');
    this.movementService.drsDetail(deliveryUserId === '-' ? null : deliveryUserId, deliveryBranchId, runDate, this.coLoaderId, drsNumber).subscribe({
      next: (d) => { this.detail.set(d); this.loading.set(false); },
      error: () => { this.loading.set(false); this.notify.error('Could not load this DRS run.'); }
    });
  }

  protected deliveryBy(): string {
    if (this.coLoaderId) return `${this.coLoaders().get(this.coLoaderId) ?? '—'} (co-loader)`;
    if (this.vendorId) return `${this.branches().get(this.vendorId) ?? '—'} (vendor)`;
    const id = this.detail()?.deliveryUserId;
    return id ? `${this.users().get(id) ?? id} (${this.userContacts().get(id)?.mobile ?? '—'})` : '—';
  }
  protected branchLabel(id: string): string { return this.branches().get(id) ?? id; }
  protected paymentModeLabel(id: string): string { return this.paymentModeOptions().find((o) => o.value === id)?.label ?? '—'; }

  protected partnerText(p: PartnerStatus): string {
    if (p.text) return p.text;
    if (p.code) return p.code;
    return p.error ? 'Not registered with Shipway' : 'Waiting for the first check';
  }

  protected checkNow(): void {
    const drs = this.detail()?.drsNumber;
    if (!drs) return;
    this.checking.set(true);
    this.coLoaderService.shipwayCheck(drs).subscribe({
      next: (r) => {
        this.checking.set(false);
        this.notify.success(r.asked ? `Asked Shipway about ${r.asked} shipment(s).` : 'Nothing on this DRS is tracked through Shipway yet.');
        this.reload();
      },
      error: (err: HttpErrorResponse) => { this.checking.set(false); this.notify.error(err.error?.message ?? 'Could not check with Shipway.'); }
    });
  }

  exportCsv(): void {
    this.notify.info(`Exported ${this.grid.export(this.detail()?.drsNumber ?? 'drs-detail')} shipment(s).`);
  }

  back(): void { this.router.navigate(['/reports/drs']); }
}
