import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { ApiService } from '@core/services/api.service';
import { Page } from '@core/models/page.model';
import { API } from '@core/config/api-endpoints';
import { UiSearch } from '@shared/components/ui-search/ui-search';
import { UiSelect, SelectOption } from '@shared/components/ui-select/ui-select';
import { UiTable, TableColumn } from '@shared/components/ui-table/ui-table';
import { UiPagination } from '@shared/components/ui-pagination/ui-pagination';
import { AuthService } from '@core/auth/auth.service';
import { NotificationService } from '@core/services/notification.service';
import { AppRole } from '@core/models/role.model';

/** One row of the pincode master sheet: every value is the text the sheet shows. */
export interface PincodeSheetRow {
  rowNo: number;
  pincode: string | null; city: string | null; state: string | null; region: string | null; zone: string | null;
  docIsOda: string | null; docServ: string | null; docTat: string | null;
  surfaceServ: string | null; surfaceTat: string | null; airService: string | null; airTat: string | null;
  // The 2026-11-27 sheet's cargo and premium columns (V185).
  airCargoTat?: string | null; surfaceCargoTat?: string | null; airCargoOda?: string | null; surfaceCargoOda?: string | null;
  premiumService?: string | null; premiumTat?: string | null;
  /** Live, from the pincode master (what bookings check); null when not set. */
  livePremium?: boolean | null; liveAirCargo?: boolean | null; liveSurfaceCargo?: boolean | null;
  livePremiumOda?: boolean | null; liveAirCargoOda?: boolean | null; liveSurfaceCargoOda?: boolean | null;
  livePremiumTat?: number | null; liveAirCargoTat?: number | null; liveSurfaceCargoTat?: number | null;
  liveDocument?: boolean | null; liveSurface?: boolean | null; liveAir?: boolean | null;
  liveDocumentOda?: boolean | null; liveSurfaceOda?: boolean | null; liveAirOda?: boolean | null;
  liveDocumentTat?: number | null; liveSurfaceTat?: number | null; liveAirTat?: number | null;
  /** The pincode's own on/off in the pincode master: when off, no network books whatever its switch says. */
  livePincodeServiceable?: boolean | null;
  /** The pincode is in the pincode master, so its coverage can be changed. */
  inMaster?: boolean;
  /** Km from the delivery point, for the ODA charge; null when not known. */
  distanceKm?: number | null;
}

/** One network's live coverage as the server returns it after a change. */
interface Live { serviceable: boolean | null; oda: boolean | null; tatHours: number | null; }
interface LiveCoverage {
  premium: Live; airCargo: Live; surfaceCargo: Live; document?: Live; surface?: Live; air?: Live;
  pincodeServiceable?: boolean;
}
type NetworkKey = 'premium' | 'airCargo' | 'surfaceCargo' | 'document' | 'surface' | 'air';

/** The networks the sheet can switch per pincode, with the row field holding each one's live state. */
export type SwitchNetwork = 'DOCUMENT' | 'SURFACE' | 'AIR' | 'PREMIUM' | 'AIR_CARGO' | 'SURFACE_CARGO';
type OnField = 'liveDocument' | 'liveSurface' | 'liveAir' | 'livePremium' | 'liveAirCargo' | 'liveSurfaceCargo';
type OdaField = 'liveDocumentOda' | 'liveSurfaceOda' | 'liveAirOda' | 'livePremiumOda' | 'liveAirCargoOda' | 'liveSurfaceCargoOda';
type TatField = 'liveDocumentTat' | 'liveSurfaceTat' | 'liveAirTat' | 'livePremiumTat' | 'liveAirCargoTat' | 'liveSurfaceCargoTat';
export interface SwitchDef {
  network: SwitchNetwork; on: OnField; oda: OdaField; tat: TatField; key: NetworkKey;
  /** Full name, used in messages and screen-reader labels. */
  label: string;
  /** Short name shown in the compact grid. */
  short: string;
}
export const SWITCHES: SwitchDef[] = [
  { network: 'DOCUMENT', on: 'liveDocument', oda: 'liveDocumentOda', tat: 'liveDocumentTat', key: 'document', label: 'Document', short: 'Doc' },
  { network: 'SURFACE', on: 'liveSurface', oda: 'liveSurfaceOda', tat: 'liveSurfaceTat', key: 'surface', label: 'Surface', short: 'Surface' },
  { network: 'AIR', on: 'liveAir', oda: 'liveAirOda', tat: 'liveAirTat', key: 'air', label: 'Air', short: 'Air' },
  { network: 'PREMIUM', on: 'livePremium', oda: 'livePremiumOda', tat: 'livePremiumTat', key: 'premium', label: 'Premium', short: 'Premium' },
  { network: 'AIR_CARGO', on: 'liveAirCargo', oda: 'liveAirCargoOda', tat: 'liveAirCargoTat', key: 'airCargo', label: 'Air Cargo', short: 'Air Cargo' },
  { network: 'SURFACE_CARGO', on: 'liveSurfaceCargo', oda: 'liveSurfaceCargoOda', tat: 'liveSurfaceCargoTat', key: 'surfaceCargo', label: 'Surface Cargo', short: 'Surf. Cargo' }
];

const PAGE_SIZE = 50;
const REGIONS = ['PUNE', 'X - PUNE', 'MAHARASHTRA', 'X - MAHARASHTRA', 'VIDHARBHA', 'REST OF INDIA', 'NORTH EAST', 'INTERNATIONAL'];
const ZONES = ['NORTH', 'SOUTH', 'EAST', 'WEST', 'CENTRAL', 'INTERNATIONAL'];

/**
 * OCCPL's pincode master sheet (Pincode_Master_NEW_DT_15-4-2024) exactly as given: same columns, same values, same
 * row order, read only. The working data built from it lives on the pincodes and the tariff zones.
 *
 * Beside the sheet's columns, six live switches per row — Document, Surface, Air, Premium, Air Cargo, Surface Cargo,
 * grouped in one compact cell — show and change what the pincode master says (what a booking on those services checks).
 * Switching a network on also switches the pincode itself on when it was off. They never change the sheet's own text. Company and
 * super admins switch them; everyone else sees On / Off.
 */
@Component({
  selector: 'app-pincode-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, UiSearch, UiSelect, UiTable, UiPagination],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Pincode Master Sheet</h1>
          <p class="text-caption">The pincode master as provided in Excel, row for row — {{ page()?.totalElements ?? 0 }} rows shown.</p></div>
        <div class="page__actions">
          <app-search placeholder="Search pincode, city or state…" (changed)="onSearch($event)" />
        </div>
      </header>

      <div class="filters">
        <app-select [control]="regionCtl" label="Region" [options]="regionOpts" [allowEmpty]="true" emptyLabel="All" placeholder="All" />
        <app-select [control]="zoneCtl" label="zone" [options]="zoneOpts" [allowEmpty]="true" emptyLabel="All" placeholder="All" />
        <label class="miss"><input type="checkbox" [checked]="missingDistance()" (change)="setMissing($any($event.target).checked)" /> ODA pincodes without distance</label>
      </div>

      <app-table [columns]="columns" [rows]="page()?.content ?? []" [loading]="loading()"
                 emptyTitle="No rows" emptyHint="Nothing in the sheet matches this search.">
        <ng-template #row let-r>
          <td class="pin">{{ r.pincode }}</td>
          <td>{{ r.city }}</td>
          <td>{{ r.state }}</td>
          <td>{{ r.region }}</td>
          <td>{{ r.zone }}</td>
          <td>
            @if (!r.inMaster) { <span class="muted">—</span> }
            @else if (canSwitch) {
              <label class="tat"><input type="number" min="1" max="5000" [value]="r.distanceKm ?? ''" [disabled]="busy().has(r.pincode + 'KM')"
                     (keydown.enter)="$any($event.target).blur()" (blur)="saveDistance(r, $any($event.target))"
                     [attr.aria-label]="'Distance in km of ' + r.pincode" placeholder="—" /><span>km</span></label>
            } @else { {{ r.distanceKm != null ? r.distanceKm + ' km' : '—' }} }
          </td>
          <td class="live">
            @if (!r.inMaster) { <span class="muted" title="Not in the pincode master">—</span> }
            @else {
              @if (r.livePincodeServiceable === false) {
                <div class="pin-off" title="Switching any network on also switches the pincode on">Pincode off — no network books</div>
              }
              <div class="grid">
                @for (sw of switches; track sw.network) {
                  <div class="cov" [class.cov--busy]="busy().has(r.pincode + sw.network)">
                    <span class="net" [title]="sw.label">{{ sw.short }}</span>
                    @if (canSwitch) {
                      <label class="sw">
                        <input type="checkbox" [checked]="!!r[sw.on]" [disabled]="busy().has(r.pincode + sw.network)"
                               (change)="save(r, sw, { serviceable: $any($event.target).checked }, $any($event.target))"
                               [attr.aria-label]="sw.label + ' at ' + r.pincode" />
                        <span [class.on]="r[sw.on]">{{ r[sw.on] ? 'On' : 'Off' }}</span>
                      </label>
                      <label class="sw sw--sm">
                        <input type="checkbox" [checked]="!!r[sw.oda]" [disabled]="busy().has(r.pincode + sw.network)"
                               (change)="save(r, sw, { oda: $any($event.target).checked }, $any($event.target))"
                               [attr.aria-label]="sw.label + ' ODA at ' + r.pincode" />
                        <span>ODA</span>
                      </label>
                      <label class="tat">
                        <input type="number" min="1" max="2400" [value]="r[sw.tat] ?? ''" [disabled]="busy().has(r.pincode + sw.network)"
                               (keydown.enter)="$any($event.target).blur()" (blur)="saveTat(r, sw, $any($event.target))"
                               [attr.aria-label]="sw.label + ' TAT hours at ' + r.pincode" placeholder="—" />
                        <span>h</span>
                      </label>
                    } @else {
                      <span [class.on]="r[sw.on]">{{ r[sw.on] ? 'On' : 'Off' }}</span>
                      <span class="muted">· ODA {{ r[sw.oda] ? 'Yes' : 'No' }} · {{ r[sw.tat] != null ? r[sw.tat] + ' h' : '—' }}</span>
                    }
                  </div>
                }
              </div>
            }
          </td>
          <td>{{ r.docIsOda }}</td>
          <td>{{ r.docServ }}</td>
          <td>{{ r.docTat }}</td>
          <td>{{ r.surfaceServ }}</td>
          <td>{{ r.surfaceTat }}</td>
          <td>{{ r.airService }}</td>
          <td>{{ r.airTat }}</td>
          <td>{{ r.airCargoTat }}</td>
          <td>{{ r.surfaceCargoTat }}</td>
          <td>{{ r.airCargoOda }}</td>
          <td>{{ r.surfaceCargoOda }}</td>
          <td>{{ r.premiumService }}</td>
          <td>{{ r.premiumTat }}</td>
        </ng-template>
      </app-table>
      @if (page(); as pg) {
        @if (pg.totalPages > 1) { <app-pagination [page]="pg" (pageChange)="load($event)" /> }
      }
    </div>
  `,
  styles: [`
    .filters { display:grid; grid-template-columns:repeat(2,minmax(0,280px)) auto; gap:16px; margin:16px 0; align-items:end; justify-content:start; }
    .miss { display:inline-flex; align-items:center; gap:8px; padding-bottom:14px; font:500 15px var(--font-sans); cursor:pointer; }
    .miss input { width:16px; height:16px; accent-color:var(--brand-600); }
    .pin { font-weight:600; font-variant-numeric:tabular-nums; }
    .live { white-space:nowrap; }
    .grid { display:grid; grid-template-columns:repeat(3, auto); gap:4px 18px; justify-content:start; }
    .cov { display:flex; align-items:center; gap:8px; }
    .net { min-width:66px; font-size:12px; font-weight:600; color:var(--content-muted); }
    .pin-off { margin-bottom:4px; font-size:12px; font-weight:600; color:var(--danger-600, #b91c1c); }
    .cov--busy { opacity:.55; cursor:progress; }
    .sw { display:inline-flex; align-items:center; gap:5px; cursor:pointer; }
    .sw input { width:16px; height:16px; accent-color:var(--brand-600); cursor:pointer; }
    .sw--sm span { font-size:13px; color:var(--content-muted); }
    .tat { display:inline-flex; align-items:center; gap:3px; font-size:13px; color:var(--content-muted); }
    .tat input { width:58px; padding:3px 6px; border:1px solid var(--surface-border); border-radius:6px; font:inherit;
      color:var(--content-fg); background:var(--surface-card, #fff); text-align:right; }
    .on { font-weight:600; color:var(--success-600, #15803d); }
    .muted { color:var(--content-muted); }
    @media (max-width:640px){ .filters { grid-template-columns:1fr; } }
  `]
})
export class PincodeSheet implements OnInit {
  private readonly api = inject(ApiService);
  private readonly breadcrumb = inject(BreadcrumbService);
  private readonly notify = inject(NotificationService);
  private readonly auth = inject(AuthService);

  protected readonly switches = SWITCHES;
  /** Same rule as the server's pincode edit: company admin or super admin. */
  protected readonly canSwitch = this.auth.roles().some((r) => r === AppRole.COMPANY_ADMIN || r === AppRole.SUPER_ADMIN);
  /** Cells saving now, keyed pincode + network. */
  protected readonly busy = signal<Set<string>>(new Set());

  protected readonly regionCtl = new FormControl<string>('', { nonNullable: true });
  protected readonly zoneCtl = new FormControl<string>('', { nonNullable: true });
  protected readonly regionOpts: SelectOption[] = REGIONS.map((r) => ({ value: r, label: r }));
  protected readonly zoneOpts: SelectOption[] = ZONES.map((z) => ({ value: z, label: z }));
  protected readonly page = signal<Page<PincodeSheetRow> | null>(null);
  protected readonly loading = signal(true);
  private search = '';
  private readonly route = inject(ActivatedRoute, { optional: true });
  /** Only ODA pincodes without a distance: no ODA charge can be worked out there. ODA Charges links here with it on. */
  protected readonly missingDistance = signal(this.route?.snapshot?.queryParamMap?.get('missingDistance') === '1');

  /** The sheet's own column headings, as written in the Excel file. */
  protected readonly columns: TableColumn<PincodeSheetRow>[] = [
    { key: 'pincode', header: 'Pincode' },
    { key: 'city', header: 'City' },
    { key: 'state', header: 'State' },
    { key: 'region', header: 'Region' },
    { key: 'zone', header: 'zone' },
    { key: 'distanceKm', header: 'Distance (km)' },
    { key: 'liveCoverage', header: 'Live coverage (what bookings check) · On · ODA · TAT' },
    { key: 'docIsOda', header: 'Doc Is ODA' },
    { key: 'docServ', header: 'Doc Serv y/n' },
    { key: 'docTat', header: 'Doc TAT' },
    { key: 'surfaceServ', header: 'Surface Serv Y/N' },
    { key: 'surfaceTat', header: 'Surface TAT' },
    { key: 'airService', header: 'Air Service Y/N' },
    { key: 'airTat', header: 'Air TAT' },
    { key: 'airCargoTat', header: 'Air Cargo TAT' },
    { key: 'surfaceCargoTat', header: 'Surface Cargo TAT' },
    { key: 'airCargoOda', header: 'Air Cargo ODA' },
    { key: 'surfaceCargoOda', header: 'Surface Cargo ODA' },
    { key: 'premiumService', header: 'Premium Service' },
    { key: 'premiumTat', header: 'Premium TAT' }
  ];

  ngOnInit(): void {
    this.breadcrumb.set([{ label: 'Zone Tariff' }, { label: 'Pincode Master Sheet' }]);
    this.regionCtl.valueChanges.subscribe(() => this.load(0));
    this.zoneCtl.valueChanges.subscribe(() => this.load(0));
    this.load(0);
  }

  onSearch(text: string): void { this.search = text; this.load(0); }

  load(page: number): void {
    this.loading.set(true);
    this.api.page<PincodeSheetRow>(`${API.globalMasters}/pincode-sheet`, {
      page, size: PAGE_SIZE, search: this.search || undefined,
      region: this.regionCtl.value || undefined, zone: this.zoneCtl.value || undefined,
      missingDistance: this.missingDistance() || undefined
    }).subscribe({
      next: (p) => { this.page.set(p); this.loading.set(false); },
      error: () => { this.page.set(null); this.loading.set(false); }
    });
  }

  protected setMissing(on: boolean): void { this.missingDistance.set(on); this.load(0); }

  /** Distance box left: saves when it changed; empty clears it, anything but 1–5000 whole km puts the old value back. */
  saveDistance(row: PincodeSheetRow, box: HTMLInputElement): void {
    const before = row.distanceKm ?? null;
    const text = box.value.trim();
    const km = text === '' ? null : Number(text);
    const back = () => { box.value = before == null ? '' : String(before); };
    if (km === before || !row.pincode) return;
    if (box.validity?.badInput || (km !== null && (!Number.isInteger(km) || km < 1 || km > 5000))) {
      back();
      this.notify.error('Distance must be full km between 1 and 5000.');
      return;
    }
    const key = row.pincode + 'KM';
    this.busy.update((s) => new Set(s).add(key));
    this.api.put<{ distanceKm: number | null }>(`${API.globalMasters}/pincode-sheet/${encodeURIComponent(row.pincode)}/distance`, { distanceKm: km }).subscribe({
      next: () => { this.patch(row.pincode!, { distanceKm: km }); this.done(key); this.notify.success(km == null ? `Distance cleared at ${row.pincode}.` : `${row.pincode} is ${km} km away.`); },
      error: (e) => { back(); this.done(key); this.notify.error(e?.error?.message ?? `Could not save the distance of ${row.pincode}.`); }
    });
  }

  /** TAT box left: saves when the hours changed and are 1–2400; anything else puts the old value back. */
  saveTat(row: PincodeSheetRow, sw: SwitchDef, box: HTMLInputElement): void {
    const before = row[sw.tat] ?? null;
    const text = box.value.trim();
    const hours = text === '' ? null : Number(text);
    if (hours === before) return;
    if (hours === null || !Number.isInteger(hours) || hours < 1 || hours > 2400) {
      box.value = before == null ? '' : String(before);
      this.notify.error('TAT must be whole hours between 1 and 2400.');
      return;
    }
    this.save(row, sw, { tatHours: hours }, box);
  }

  /**
   * Saves one change to a network's coverage at once (on/off, ODA or TAT; what is not sent stays). On failure the box goes
   * back to what it showed and the reason is shown.
   */
  save(row: PincodeSheetRow, sw: SwitchDef, change: { serviceable?: boolean; oda?: boolean; tatHours?: number }, box: HTMLInputElement): void {
    if (!row.pincode) return;
    const key = row.pincode + sw.network;
    this.busy.update((s) => new Set(s).add(key));
    this.api.put<LiveCoverage>(`${API.globalMasters}/pincode-sheet/${encodeURIComponent(row.pincode)}/coverage`,
      { network: sw.network, ...change }).subscribe({
      next: (live) => {
        const patch: Partial<PincodeSheetRow> = {};
        for (const d of SWITCHES) {
          const l = live?.[d.key];
          if (l) { patch[d.on] = l.serviceable; patch[d.oda] = l.oda; patch[d.tat] = l.tatHours; }
        }
        if (live && typeof live.pincodeServiceable === 'boolean') patch.livePincodeServiceable = live.pincodeServiceable;
        this.patch(row.pincode!, patch);
        this.done(key);
        const what = change.serviceable !== undefined ? (change.serviceable ? 'on' : 'off')
          : change.oda !== undefined ? `ODA ${change.oda ? 'on' : 'off'}` : `TAT ${change.tatHours} h`;
        this.notify.success(`${sw.label} ${what} at ${row.pincode}.`);
      },
      error: (e) => {
        // The bound value did not change, so Angular would leave the box as edited: put it back by hand.
        if (box.type === 'checkbox') box.checked = change.serviceable !== undefined ? !!row[sw.on] : !!row[sw.oda];
        else box.value = row[sw.tat] == null ? '' : String(row[sw.tat]);
        this.done(key);
        this.notify.error(e?.error?.message ?? `Could not update ${sw.label} at ${row.pincode}.`);
      }
    });
  }

  private done(key: string): void {
    this.busy.update((s) => { const n = new Set(s); n.delete(key); return n; });
  }

  private patch(pincode: string, change: Partial<PincodeSheetRow>): void {
    const p = this.page();
    if (!p) return;
    this.page.set({ ...p, content: p.content.map((r) => (r.pincode === pincode ? { ...r, ...change } : r)) });
  }
}
