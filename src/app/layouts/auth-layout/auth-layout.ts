import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { signInCompanyCode } from '@core/config/company-domain-map';
import { PUBLIC_PAGE_LINKS } from '@features/public/public-page.content';
import { INDIA_CITIES } from './india-routes';
import { RunawayTruck } from './runaway-truck';

/** Shorter footer names, so the public pages fit on one line. */
const SHORT_LABELS: Record<string, string> = {
  about: 'About', contact: 'Contact', terms: 'Terms', privacy: 'Privacy',
  'refund-policy': 'Refunds', 'shipping-policy': 'Shipping', 'payment-policy': 'Payments'
};

/**
 * Sign-in screens: a map of India with arrows from Pune beside the form outlet, tracking on top, the public pages below.
 * OCCPL's name, logo and routes show only where people sign in to OCCPL, not on another company's address.
 */
@Component({
  selector: 'app-auth-layout',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RunawayTruck],
  template: `
    <div class="auth">
      <app-runaway-truck [name]="occpl ? 'OCCPL' : ''" />
      <header class="auth__top">
        @if (occpl) {
          <img class="auth__logo" src="assets/images/occpl-logistics-logo.jpg" alt="OCCPL Logistics Pvt Ltd" width="360" height="185" />
        }
        <a class="auth__track" routerLink="/track-shipment">Track a shipment</a>
      </header>
      <div class="auth__body">
        <div class="auth__stage">
          <div class="auth__map" aria-hidden="true">
            <img src="assets/images/india-map.svg" alt="" />
            @if (occpl) {
              <svg viewBox="-14 -6 632 708">
                @for (city of cities; track city.name) {
                  @if (city.line) {
                    <path class="auth__line" pathLength="1" [attr.d]="city.line" />
                    <path class="auth__head" [attr.d]="city.head" />
                  }
                  @if (city.line) {
                    <circle class="auth__ping" [attr.cx]="city.x" [attr.cy]="city.y" r="4.6" [style.animation-delay.s]="start($index)" />
                  }
                  <circle class="auth__city" [attr.cx]="city.x" [attr.cy]="city.y" r="4.6" />
                  <text [attr.x]="city.labelX" [attr.y]="city.labelY" [attr.text-anchor]="city.anchor">{{ city.name }}</text>
                }
                @for (city of cities; track city.name) {
                  @if (city.line) {
                    <g class="auth__parcel" [style.offset-path]="'path(&quot;' + city.line + '&quot;)'" [style.animation-delay.s]="start($index)">
                      <rect x="-8" y="-7" width="16" height="14" rx="2.5" /><path d="M-2.2-7h4.4v6h-4.4z" />
                    </g>
                  }
                }
                <circle class="auth__pulse" cx="119" cy="441" r="10" />
                <circle class="auth__hub" cx="119" cy="441" r="10" />
                <text class="auth__hub-name" x="106" y="464" text-anchor="end">Pune</text>
              </svg>
            }
          </div>
        </div>
        <main class="auth__panel"><router-outlet /></main>
      </div>
      <footer class="auth__foot">
        <nav class="auth__links" aria-label="Public pages">
          @for (link of links; track link.key) { <a [routerLink]="'/' + link.key">{{ link.label }}</a> }
        </nav>
        <span>© {{ year }}{{ occpl ? ' OCCPL Logistics Pvt Ltd' : '' }}</span>
      </footer>
    </div>
  `,
  styles: [`
    .auth { color-scheme:light; --scene:#fbe9ec; --ink:#17193a; --route:#2a2490; --label:#3a0716; --link:#c01a40;
      position:relative; isolation:isolate; min-height:100vh; display:flex; flex-direction:column; background:var(--scene); color:var(--ink); font-family:var(--font-sans); }
    :host-context(html[data-theme='dark']) .auth { color-scheme:dark; --scene:#24060f; --ink:#fff; --route:#a9a5ff; --label:#fff; --link:#ffb3c1; }
    /* The truck drives over the map and behind everything people use. */
    app-runaway-truck { z-index:1; }
    .auth__top, .auth__panel, .auth__foot { position:relative; z-index:2; }
    .auth__top { display:flex; align-items:center; gap:16px; padding:24px 64px 0; }
    .auth__logo { width:152px; height:auto; border-radius:12px; }
    .auth__track { margin-left:auto; padding:10px 0; font:600 17px var(--font-sans); color:var(--link); text-decoration:none; }
    .auth__track:hover { text-decoration:underline; }
    .auth__body { flex:1; display:flex; align-items:center; gap:40px; padding:12px 64px 28px; }
    .auth__stage { flex:1; min-width:0; display:flex; justify-content:center; }
    .auth__map { position:relative; width:min(100%, max(400px, (100vh - 200px) * .892), 760px); aspect-ratio:632 / 708; }
    .auth__map img, .auth__map svg { position:absolute; inset:0; width:100%; height:100%; }
    :host-context(html[data-theme='dark']) .auth__map img { opacity:.3; }
    .auth__map text { font:600 14px var(--font-sans); fill:var(--label); stroke:var(--scene); stroke-width:3.5; stroke-linejoin:round; paint-order:stroke; }
    .auth__map .auth__hub-name { font-size:18px; font-weight:700; }
    .auth__city { fill:#d61f45; }
    .auth__hub { fill:#fff; stroke:#d61f45; stroke-width:5; }
    .auth__line { fill:none; stroke:var(--route); stroke-width:2.6; stroke-linecap:round; }
    .auth__head { fill:var(--route); }
    @media (prefers-reduced-motion: no-preference) {
      .auth__line { stroke-dasharray:1; animation:auth-draw 1.1s cubic-bezier(.3,0,.2,1) backwards; }
      .auth__head { animation:auth-show .2s 1s backwards; }
      .auth__panel { animation:auth-rise .6s cubic-bezier(.2,.8,.2,1) backwards; }
      .auth__parcel { animation:auth-travel 9s cubic-bezier(.45,.05,.55,.95) infinite backwards; }
      .auth__ping { animation:auth-ping 9s ease-out infinite backwards; }
      .auth__pulse { animation:auth-pulse 3s ease-out infinite; }
    }
    /* Parcels leave Pune in turn; a city rings as its parcel lands. Hidden when the person asked for less motion. */
    .auth__parcel { opacity:0; offset-rotate:0deg; }
    .auth__parcel rect { fill:#d9964f; stroke:var(--scene); stroke-width:1.5; }
    .auth__parcel path { fill:#fbe3c0; }
    .auth__ping, .auth__pulse { opacity:0; fill:none; stroke:#d61f45; stroke-width:2; transform-box:fill-box; transform-origin:center; }
    @keyframes auth-travel {
      0% { offset-distance:0%; opacity:0; } 3% { opacity:1; } 24% { opacity:1; }
      27%, 100% { offset-distance:100%; opacity:0; }
    }
    @keyframes auth-ping { 0%, 25% { opacity:0; transform:scale(1); } 26% { opacity:.9; } 38%, 100% { opacity:0; transform:scale(4); } }
    @keyframes auth-pulse { 0% { opacity:.7; transform:scale(1); } 70%, 100% { opacity:0; transform:scale(3); } }
    @keyframes auth-rise { from { opacity:0; transform:translateY(16px); } }
    @keyframes auth-draw { from { stroke-dashoffset:1; } }
    @keyframes auth-show { from { opacity:0; } }
    .auth__panel { flex:0 0 460px; max-width:100%; min-width:0; display:grid; grid-template-columns:minmax(0, 1fr); color:var(--content); }
    .auth__foot { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px 24px; padding:16px 64px;
      background:#8f0f30; color:#fff; font:500 15px var(--font-sans); }
    .auth__links { display:flex; flex-wrap:wrap; gap:6px 20px; }
    .auth__links a { color:inherit; text-decoration:none; }
    .auth__links a:hover { text-decoration:underline; }
    @media (max-width: 1279px) {
      .auth__top { padding:20px 32px 0; } .auth__body { padding:12px 32px 24px; gap:28px; } .auth__foot { padding:16px 32px; }
    }
    @media (max-width: 899px) {
      .auth__top { padding:16px 16px 0; } .auth__logo { width:118px; border-radius:10px; }
      .auth__track { font-size:16px; }
      .auth__stage { display:none; }
      .auth__body { justify-content:center; padding:20px 16px 32px; } .auth__panel { flex:0 1 460px; }
      .auth__foot, .auth__links { justify-content:center; } .auth__foot { padding:16px; }
    }
  `]
})
export class AuthLayout {
  protected readonly year = new Date().getFullYear();
  protected readonly occpl = signInCompanyCode(window.location.hostname) === 'OCCPL';
  protected readonly cities = INDIA_CITIES;
  /** Seconds before a city's first parcel leaves: after the arrows are drawn, one a second. */
  protected start(index: number): number { return 1.2 + index; }
  protected readonly links = PUBLIC_PAGE_LINKS.map((l) => ({ key: l.key, label: SHORT_LABELS[l.key] ?? l.label }));
}
