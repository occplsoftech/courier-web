import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BreadcrumbService } from '@core/services/breadcrumb.service';
import { NotificationService } from '@core/services/notification.service';
import { UiButton } from '@shared/components/ui-button/ui-button';
import { UiCard } from '@shared/components/ui-card/ui-card';
import {
  BillingPartner, CONSTITUTIONS, GST_TYPES, LinkOption, LinkOptions, PartnerRequest
} from './vendor-billing.model';
import { VendorBillingService } from './vendor-billing.service';

/** An empty form: no GST, TDS 194C at the default rate, 30 days' credit. */
export function blankPartner(): PartnerRequest {
  return {
    name: '', vendorBranchId: null, coLoaderId: null, contactPerson: null, mobile: null, email: null, city: null,
    pickupFromOffice: false, creditDays: 30, notes: null, gstin: null, vendorGstType: 'NONE', vendorGstRate: null,
    coLoaderGstType: 'NONE', coLoaderGstRate: null, pan: null, constitution: null, tdsSection: '194C', tdsRate: null,
    tdsSingleThreshold: 30000, tdsAnnualThreshold: 100000, tdsExempt: false, tdsExemptReason: null, carryNegativeBalance: true
  };
}

export function toRequest(p: BillingPartner): PartnerRequest {
  return {
    name: p.name, vendorBranchId: p.vendorBranchId, coLoaderId: p.coLoaderId, contactPerson: p.contactPerson, mobile: p.mobile,
    email: p.email, city: p.city, pickupFromOffice: p.pickupFromOffice, creditDays: p.creditDays, notes: p.notes, gstin: p.gstin,
    vendorGstType: p.vendorGstType, vendorGstRate: p.vendorGstRate, coLoaderGstType: p.coLoaderGstType, coLoaderGstRate: p.coLoaderGstRate,
    pan: p.pan, constitution: p.constitution, tdsSection: p.tdsSection, tdsRate: p.tdsRate, tdsSingleThreshold: p.tdsSingleThreshold,
    tdsAnnualThreshold: p.tdsAnnualThreshold, tdsExempt: p.tdsExempt, tdsExemptReason: p.tdsExemptReason,
    carryNegativeBalance: p.carryNegativeBalance
  };
}

/** The TDS rate the backend will use (TdsRules): exempt 0; no PAN 20; the set rate; individual/HUF 1; others 2. */
export function previewTdsRate(r: PartnerRequest): number {
  if (r.tdsExempt) return 0;
  if (!r.pan?.trim()) return 20;
  if (r.tdsRate != null) return r.tdsRate;
  return r.constitution === 'INDIVIDUAL' || r.constitution === 'HUF' ? 1 : 2;
}

/** Blank text → null, and a number field's text → number | null. */
const text = (v: string): string | null => (v.trim() ? v.trim() : null);
const num = (v: string): number | null => (v.trim() === '' || isNaN(+v) ? null : +v);

/**
 * Vendor Billing → Partners → Add / Edit. The roles come from links: a vendor is a Pickup-Delivery Partner branch, a
 * co-loader is a co-loader; a partner may be both. A new bank account is a request that someone else approves.
 */
@Component({
  selector: 'app-partner-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, UiButton, UiCard],
  template: `
    <div class="pf">
      <header class="page__head">
        <div><h1 class="text-h1">{{ id ? 'Edit partner' : 'Add partner' }}</h1>
          <p class="text-caption">@if (saved(); as s) { {{ s.name }} · } Tax, TDS and payment terms for one vendor or co-loader.</p></div>
        <a class="pill" routerLink="/vendor-billing/partners">Back to partners</a>
      </header>

      <app-card title="Partner and role" subtitle="Link the Pickup-Delivery Partner branch (vendor), the co-loader, or both if it is the same business.">
        <div class="g">
          <label class="f f--2"><span class="f__l">Name <b class="req">*</b></span>
            <input class="in" id="pf-name" maxlength="150" [value]="f().name" (input)="set('name', $any($event.target).value)" /></label>
          <label class="f"><span class="f__l">Vendor (PDP branch)</span>
            <select class="in" aria-label="Vendor branch" (change)="set('vendorBranchId', $any($event.target).value || null)">
              <option value="" [selected]="!f().vendorBranchId">Not a vendor</option>
              @if (missing('vendor'); as m) { <option [value]="m.id" selected>{{ m.name }}</option> }
              @for (o of options()?.vendorBranches ?? []; track o.id) {
                <option [value]="o.id" [selected]="f().vendorBranchId === o.id" [disabled]="takenByOther(o)">{{ optionLabel(o) }}</option>
              }
            </select></label>
          <label class="f"><span class="f__l">Co-loader</span>
            <select class="in" aria-label="Co-loader" (change)="set('coLoaderId', $any($event.target).value || null)">
              <option value="" [selected]="!f().coLoaderId">Not a co-loader</option>
              @if (missing('coLoader'); as m) { <option [value]="m.id" selected>{{ m.name }}</option> }
              @for (o of options()?.coLoaders ?? []; track o.id) {
                <option [value]="o.id" [selected]="f().coLoaderId === o.id" [disabled]="takenByOther(o)">{{ optionLabel(o) }}</option>
              }
            </select></label>
          <label class="f"><span class="f__l">Contact person</span><input class="in" maxlength="150" [value]="f().contactPerson ?? ''" (input)="setText('contactPerson', $event)" /></label>
          <label class="f"><span class="f__l">Mobile</span><input class="in" maxlength="20" inputmode="tel" [value]="f().mobile ?? ''" (input)="setText('mobile', $event)" /></label>
          <label class="f"><span class="f__l">Email</span><input class="in" maxlength="255" type="email" [value]="f().email ?? ''" (input)="setText('email', $event)" /></label>
          <label class="f"><span class="f__l">City</span><input class="in" maxlength="100" [value]="f().city ?? ''" (input)="setText('city', $event)" /></label>
          <label class="chk f--2"><input type="checkbox" [checked]="f().pickupFromOffice" (change)="set('pickupFromOffice', $any($event.target).checked)" />
            Picks parcels up from our office (no pickup charge)</label>
          <label class="f f--2"><span class="f__l">Notes</span><input class="in" maxlength="1000" [value]="f().notes ?? ''" (input)="setText('notes', $event)" /></label>
        </div>
      </app-card>

      <app-card title="GST" subtitle="Most partners are unregistered. GST is set per role: a business can bill vendor work and co-loading differently.">
        <div class="g">
          <label class="f"><span class="f__l">GSTIN</span><input class="in up" maxlength="15" [value]="f().gstin ?? ''" (input)="setText('gstin', $event)" placeholder="27ABCDE1234F1Z5" /></label>
          @if (f().vendorBranchId) {
            <label class="f"><span class="f__l">Vendor work: GST</span>
              <select class="in" aria-label="Vendor GST type" (change)="set('vendorGstType', $any($event.target).value)">
                @for (t of gstTypes; track t.value) { <option [value]="t.value" [selected]="f().vendorGstType === t.value">{{ t.label }}</option> }
              </select></label>
            @if (f().vendorGstType !== 'NONE') {
              <label class="f"><span class="f__l">Vendor GST rate %</span><input class="in" inputmode="decimal" [value]="f().vendorGstRate ?? ''" (input)="setNum('vendorGstRate', $event)" placeholder="18" /></label>
            }
          }
          @if (f().coLoaderId) {
            <label class="f"><span class="f__l">Co-loading: GST</span>
              <select class="in" aria-label="Co-loader GST type" (change)="set('coLoaderGstType', $any($event.target).value)">
                @for (t of gstTypes; track t.value) { <option [value]="t.value" [selected]="f().coLoaderGstType === t.value">{{ t.label }}</option> }
              </select></label>
            @if (f().coLoaderGstType !== 'NONE') {
              <label class="f"><span class="f__l">Co-loader GST rate %</span><input class="in" inputmode="decimal" [value]="f().coLoaderGstRate ?? ''" (input)="setNum('coLoaderGstRate', $event)" placeholder="5 or 12" /></label>
            }
          }
        </div>
        @if (!f().vendorBranchId && !f().coLoaderId) { <p class="muted">Choose the vendor branch or co-loader above to set its GST.</p> }
      </app-card>

      <app-card title="TDS" subtitle="Deducted on payments under section 194C unless exempt. The rate below is what the bills will use.">
        <div class="g">
          <label class="f"><span class="f__l">PAN</span><input class="in up" maxlength="10" [value]="f().pan ?? ''" (input)="setText('pan', $event)" placeholder="ABCDE1234F" /></label>
          <label class="f"><span class="f__l">Constitution</span>
            <select class="in" aria-label="Constitution" (change)="set('constitution', $any($event.target).value || null)">
              <option value="" [selected]="!f().constitution">Not known</option>
              @for (c of constitutions; track c.value) { <option [value]="c.value" [selected]="f().constitution === c.value">{{ c.label }}</option> }
            </select></label>
          <label class="f"><span class="f__l">TDS section</span><input class="in" maxlength="10" [value]="f().tdsSection ?? ''" (input)="setText('tdsSection', $event)" /></label>
          <label class="f"><span class="f__l">Rate override %</span><input class="in" inputmode="decimal" [value]="f().tdsRate ?? ''" (input)="setNum('tdsRate', $event)" placeholder="Leave blank for the rule" /></label>
          <label class="f"><span class="f__l">Single payment threshold ₹</span><input class="in" inputmode="numeric" [value]="f().tdsSingleThreshold ?? ''" (input)="setNum('tdsSingleThreshold', $event)" /></label>
          <label class="f"><span class="f__l">Yearly threshold ₹</span><input class="in" inputmode="numeric" [value]="f().tdsAnnualThreshold ?? ''" (input)="setNum('tdsAnnualThreshold', $event)" /></label>
          <label class="chk f--2"><input type="checkbox" [checked]="f().tdsExempt" (change)="set('tdsExempt', $any($event.target).checked)" /> No TDS (exempt)</label>
          @if (f().tdsExempt) {
            <label class="f f--4"><span class="f__l">Why no TDS <b class="req">*</b></span>
              <input class="in" maxlength="300" [value]="f().tdsExemptReason ?? ''" (input)="setText('tdsExemptReason', $event)"
                     placeholder="e.g. transporter declaration: 10 or fewer goods vehicles, PAN given" /></label>
          }
        </div>
        <p class="rate">TDS rate used: <b>{{ tdsRate() }}%</b>
          @if (!f().tdsExempt && !f().pan?.trim()) { <span class="warn-inline">· no PAN, so the higher 20% applies</span> }</p>
      </app-card>

      <app-card title="Payment terms">
        <div class="g">
          <label class="f"><span class="f__l">Credit days</span><input class="in" inputmode="numeric" [value]="f().creditDays ?? ''" (input)="setNum('creditDays', $event)" /></label>
          <label class="chk f--3"><input type="checkbox" [checked]="f().carryNegativeBalance" (change)="set('carryNegativeBalance', $any($event.target).checked)" />
            When a statement comes out negative (they owe us, e.g. COD kept), carry it to the next statement</label>
        </div>
        <div class="acts">
          <app-button icon="save" [loading]="busy()" (pressed)="save()">{{ id ? 'Save changes' : 'Add partner' }}</app-button>
        </div>
      </app-card>

      @if (saved(); as s) {
        <app-card title="Bank account" subtitle="A new or changed account is used only after someone other than you approves it (Approvals).">
          @if (s.activeBank; as b) {
            <p class="bank"><b>In use:</b> {{ b.accountHolder }} · {{ b.accountNumber }} · {{ b.ifsc }}@if (b.bankName) { · {{ b.bankName }} }</p>
          } @else { <p class="muted">No bank account approved yet.</p> }
          @if (s.pendingBank; as b) {
            <p class="bank pending"><b>Waiting for approval:</b> {{ b.accountHolder }} · {{ b.accountNumber }} · {{ b.ifsc }}
              · <a routerLink="/approvals">Open approvals</a></p>
          } @else {
            <div class="g">
              <label class="f"><span class="f__l">Account holder <b class="req">*</b></span><input class="in" maxlength="150" [value]="bankHolder()" (input)="bankHolder.set($any($event.target).value)" /></label>
              <label class="f"><span class="f__l">Account number <b class="req">*</b></span><input class="in" inputmode="numeric" maxlength="24" autocomplete="off" [value]="bankNumber()" (input)="bankNumber.set($any($event.target).value)" /></label>
              <label class="f"><span class="f__l">IFSC <b class="req">*</b></span><input class="in up" maxlength="11" [value]="bankIfsc()" (input)="bankIfsc.set($any($event.target).value)" placeholder="SBIN0001234" /></label>
              <label class="f"><span class="f__l">Bank name</span><input class="in" maxlength="150" [value]="bankName()" (input)="bankName.set($any($event.target).value)" /></label>
            </div>
            <div class="acts"><app-button icon="send" variant="stroked" [loading]="bankBusy()" (pressed)="proposeBank()">{{ s.activeBank ? 'Request change' : 'Send for approval' }}</app-button></div>
          }
        </app-card>
      }
    </div>
  `,
  styles: [`
    .pf { display: flex; flex-direction: column; gap: 16px; }
    .g { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; align-items: end; }
    .f { display: flex; flex-direction: column; gap: 6px; } .f--2 { grid-column: span 2; } .f--3 { grid-column: span 3; } .f--4 { grid-column: span 4; }
    .f__l { font: 500 14px var(--font-sans); color: var(--content-muted); } .req { color: var(--danger); }
    .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); min-width: 0; }
    .up { text-transform: uppercase; }
    .chk { display: flex; gap: 8px; align-items: center; min-height: 44px; font: 500 15px var(--font-sans); }
    .acts { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
    .pill { border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; font: 600 14px var(--font-sans); text-decoration: none; }
    .rate { margin: 14px 0 0; font: 400 16px var(--font-sans); } .warn-inline { color: #8a5300; }
    .bank { margin: 0 0 12px; font: 400 16px var(--font-sans); } .bank.pending { padding: 10px 14px; border-radius: 10px; background: #fff4e0; color: #8a5300; }
    .muted { color: var(--content-muted); margin: 8px 0 12px; }
    @media (max-width: 900px) { .g { grid-template-columns: 1fr; } .f--2, .f--3, .f--4 { grid-column: auto; } }
  `]
})
export class PartnerForm {
  private readonly service = inject(VendorBillingService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  protected readonly id: string | null;
  protected readonly gstTypes = GST_TYPES;
  protected readonly constitutions = CONSTITUTIONS;
  protected readonly f = signal<PartnerRequest>(blankPartner());
  protected readonly saved = signal<BillingPartner | null>(null);
  protected readonly options = signal<LinkOptions | null>(null);
  protected readonly busy = signal(false);
  protected readonly tdsRate = computed(() => previewTdsRate(this.f()));

  protected readonly bankHolder = signal('');
  protected readonly bankNumber = signal('');
  protected readonly bankIfsc = signal('');
  protected readonly bankName = signal('');
  protected readonly bankBusy = signal(false);

  constructor() {
    const param = inject(ActivatedRoute).snapshot.paramMap.get('id');
    this.id = param && param !== 'new' ? param : null;
    inject(BreadcrumbService).set([{ label: 'Vendor Billing' }, { label: 'Partners', route: '/vendor-billing/partners' }, { label: this.id ? 'Edit' : 'Add' }]);
    this.service.linkOptions().subscribe({ next: (o) => this.options.set(o), error: () => this.notify.error('Could not load the branches and co-loaders.') });
    if (this.id) {
      this.service.get(this.id).subscribe({
        next: (p) => this.loaded(p),
        error: () => this.notify.error('Could not load the partner.')
      });
    }
  }

  private loaded(p: BillingPartner): void {
    this.saved.set(p);
    this.f.set(toRequest(p));
    if (!this.bankHolder()) this.bankHolder.set(p.name);
  }

  protected set<K extends keyof PartnerRequest>(key: K, value: PartnerRequest[K]): void {
    this.f.update((r) => {
      const next = { ...r, [key]: value };
      // Default the partner's name from the first link picked on a new partner.
      if (!this.id && !r.name.trim() && (key === 'vendorBranchId' || key === 'coLoaderId') && value) {
        const all = [...(this.options()?.vendorBranches ?? []), ...(this.options()?.coLoaders ?? [])];
        next.name = all.find((o) => o.id === value)?.name ?? '';
      }
      return next;
    });
  }
  protected setText(key: keyof PartnerRequest, e: Event): void { this.set(key, text((e.target as HTMLInputElement).value) as never); }
  protected setNum(key: keyof PartnerRequest, e: Event): void { this.set(key, num((e.target as HTMLInputElement).value) as never); }

  /** The saved link when it is not in the choices (e.g. the branch or co-loader was deleted), so it still shows. */
  protected missing(kind: 'vendor' | 'coLoader'): { id: string; name: string } | null {
    const o = this.options();
    const s = this.saved();
    if (!o || !s) return null;
    const id = kind === 'vendor' ? this.f().vendorBranchId : this.f().coLoaderId;
    if (!id || (kind === 'vendor' ? o.vendorBranches : o.coLoaders).some((x) => x.id === id)) return null;
    if (id !== (kind === 'vendor' ? s.vendorBranchId : s.coLoaderId)) return null;
    const name = kind === 'vendor' ? `${s.vendorBranchName ?? 'Branch'} (${s.vendorBranchCode ?? '?'})` : s.coLoaderName ?? 'Co-loader';
    return { id, name: `${name} · no longer available` };
  }

  /** Linked to a different partner: shown but not choosable (one branch / co-loader → one partner). */
  protected takenByOther(o: LinkOption): boolean { return !!o.partnerId && o.partnerId !== this.id; }
  protected optionLabel(o: LinkOption): string {
    const base = o.code ? `${o.name} (${o.code})` : o.name;
    if (this.takenByOther(o)) return `${base} · linked to ${o.partnerName}`;
    return o.active ? base : `${base} · inactive`;
  }

  /** Quick checks before the server's full ones; the server's message is shown as-is otherwise. */
  protected problem(): string | null {
    const r = this.f();
    if (!r.name.trim()) return 'Enter the partner name.';
    if (!r.vendorBranchId && !r.coLoaderId) return 'Choose the vendor branch, the co-loader, or both.';
    if (r.tdsExempt && !r.tdsExemptReason?.trim()) return 'Say why no TDS is deducted.';
    return null;
  }

  protected save(): void {
    const p = this.problem();
    if (p) { this.notify.error(p); return; }
    const body: PartnerRequest = {
      ...this.f(),
      name: this.f().name.trim(),
      gstin: this.f().gstin?.toUpperCase() ?? null,
      pan: this.f().pan?.toUpperCase() ?? null,
      vendorGstType: this.f().vendorBranchId ? this.f().vendorGstType : 'NONE',
      coLoaderGstType: this.f().coLoaderId ? this.f().coLoaderGstType : 'NONE'
    };
    this.busy.set(true);
    (this.id ? this.service.update(this.id, body) : this.service.create(body)).subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.notify.success(this.id ? 'Partner saved.' : 'Partner added. Add its bank account below.');
        if (this.id) this.loaded(saved);
        else this.router.navigate(['/vendor-billing/partners', saved.id]);
      },
      error: (e: HttpErrorResponse) => { this.busy.set(false); this.notify.error(e.error?.message ?? 'Could not save the partner.'); }
    });
  }

  protected proposeBank(): void {
    const s = this.saved();
    if (!s) return;
    const number = this.bankNumber().replace(/\s/g, '');
    const ifsc = this.bankIfsc().trim().toUpperCase();
    if (!this.bankHolder().trim() || !number || !ifsc) { this.notify.error('Enter the account holder, account number and IFSC.'); return; }
    if (!/^\d{9,18}$/.test(number)) { this.notify.error('The account number should be 9 to 18 digits.'); return; }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) { this.notify.error('The IFSC is 11 characters, e.g. SBIN0001234.'); return; }
    this.bankBusy.set(true);
    this.service.proposeBank(s.id, { accountHolder: this.bankHolder().trim(), accountNumber: number, ifsc, bankName: text(this.bankName()) }).subscribe({
      next: () => {
        this.bankBusy.set(false);
        this.bankNumber.set(''); this.bankIfsc.set(''); this.bankName.set('');
        this.notify.success('Sent for approval. The account is used once someone else approves it.');
        this.service.get(s.id).subscribe((p) => this.loaded(p));
      },
      error: (e: HttpErrorResponse) => { this.bankBusy.set(false); this.notify.error(e.error?.message ?? 'Could not send the bank account.'); }
    });
  }
}
