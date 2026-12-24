import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { UiCard } from '@shared/components/ui-card/ui-card';
import { UiLoader } from '@shared/components/ui-loader/ui-loader';
import { CompanyLetterhead, CompanyProfileService } from './company-profile.service';

/** Company Details: the company as printed on its papers, read-only. The company admin changes it in Company Settings. */
@Component({
  selector: 'app-company-details',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UiCard, UiLoader],
  template: `
    <div class="page">
      <header class="page__head">
        <div><h1 class="text-h1">Company Details</h1><p class="text-caption">As printed on bilties, DRS and manifests.</p></div>
      </header>
      @if (state(); as s) {
        @if (s.company; as c) {
          <app-card [title]="c.companyName">
            <dl class="kv">
              <dt>Address</dt><dd>{{ address(c) }}</dd>
              <dt>GST Number</dt><dd>{{ c.gstNumber || '—' }}</dd>
              <dt>Mobile</dt><dd>{{ c.mobile || '—' }}</dd>
              <dt>Email</dt><dd>{{ c.email || '—' }}</dd>
              <dt>Website</dt><dd>{{ c.website || '—' }}</dd>
            </dl>
          </app-card>
        } @else {
          <app-card><p class="empty">Could not load the company details. Reload the page to try again.</p></app-card>
        }
      } @else {
        <app-loader [minHeight]="200" caption="Loading…" />
      }
    </div>
  `,
  styles: [`
    .kv { display:grid; grid-template-columns:160px 1fr; gap:10px 16px; margin:0; }
    .kv dt { font:500 16px var(--font-sans); color:var(--content-muted); }
    .kv dd { font:600 17px var(--font-sans); color:var(--content-fg); margin:0; overflow-wrap:anywhere; }
    .empty { font:400 17px var(--font-sans); color:var(--content-muted); text-align:center; padding:24px; }
    @media (max-width:600px){ .kv { grid-template-columns:1fr; gap:2px; } .kv dd { margin-bottom:10px; } }
  `]
})
export class CompanyDetails {
  protected readonly state = toSignal(inject(CompanyProfileService).get().pipe(
    map((company): { company: CompanyLetterhead | null } => ({ company })), catchError(() => of({ company: null }))));

  protected address(c: CompanyLetterhead): string {
    return [c.addressLine1, c.addressLine2, c.city, c.state, c.postalCode].filter(Boolean).join(', ') || '—';
  }
}
