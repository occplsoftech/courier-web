import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, inject, input, viewChild } from '@angular/core';
import { isNight } from '@core/utils/night.util';
import { Point, Truck, driveTruck } from './truck-motion';

/**
 * A little truck that roams the sign-in page and runs from the cursor. Decoration only: it takes no clicks and drives
 * behind the form. It stays away on touch screens, narrow windows, and for people who asked for less motion.
 */
@Component({
  selector: 'app-runaway-truck',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg #truck class="truck" viewBox="-54 -20 108 40" width="124" height="46">
      <g class="truck__light">
        <path d="M46-10 150-44v52L46-5zM46 5 150-8v52L46 10z" fill="url(#truck-beam)" />
        <circle cx="47" cy="-7.5" r="5" /><circle cx="47" cy="7.5" r="5" />
      </g>
      <path d="M-47-10h92v25h-92z" opacity=".16" />
      <path fill="#17193a" d="M-37-16h13v3h-13zM-37 13h13v3h-13zM26-15h10v3H26zM26 12h10v3H26z" />
      <rect x="-48" y="-14" width="70" height="28" rx="3" fill="#fff" stroke="#2a2490" stroke-width="1.6" />
      @if (name()) {
        <path fill="#d61f45" d="M-47-12.5h68v3h-68zM-47 9.5h68v3h-68z" />
        <text #label x="-13" y="6" text-anchor="middle" textLength="56" lengthAdjust="spacingAndGlyphs">{{ name() }}</text>
      } @else {
        <path fill="#2a2490" d="M-47-4h68v8h-68z" />
      }
      <path fill="#d61f45" d="M24-12h15q8 0 8 8v8q0 8-8 8H24z" />
      <path fill="#d5e9fb" d="M34-9q6 0 6 5v8q0 5-6 5z" />
      <path fill="#ffd873" d="M44.5-10h3v5h-3zM44.5 5h3v5h-3z" />
      <defs><linearGradient id="truck-beam" gradientUnits="userSpaceOnUse" x1="46" x2="150" y1="0" y2="0">
        <stop stop-color="#ffcd54" stop-opacity=".8" /><stop offset="1" stop-color="#ffde8c" stop-opacity="0" />
      </linearGradient></defs>
    </svg>
  `,
  styles: [`
    :host { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
    .truck { position:absolute; left:-62px; top:-23px; overflow:visible; visibility:hidden; will-change:transform; }
    .truck text { font:800 18px var(--font-display); fill:#d61f45; }
    .truck__light { opacity:0; fill:#ffe9a3; transition:opacity .4s; }
    .truck--night .truck__light { opacity:1; }
  `],
  host: { 'aria-hidden': 'true' }
})
export class RunawayTruck {
  /** The company name on its roof; none on another company's address. */
  readonly name = input('');
  private readonly label = viewChild<ElementRef<SVGTextElement>>('label');
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('truck');
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => this.drive()));
  }

  private drive(): void {
    const allowed = window.matchMedia?.('(hover: hover) and (pointer: fine) and (min-width: 900px) and (prefers-reduced-motion: no-preference)');
    if (!allowed) return;
    const el = this.svg().nativeElement;
    let cursor: Point | null = null, target: Point = { x: 0, y: 0 }, targetAge = Infinity, last = 0, frame = 0;
    let truck: Truck = { x: -45, y: this.host.clientHeight * .6, vx: 0, vy: 0, angle: 0 };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, .05); // a hidden tab resumes where it stopped
      last = now;
      const area = { width: this.host.clientWidth, height: this.host.clientHeight };
      targetAge += dt;
      if (targetAge > 9 || Math.hypot(target.x - truck.x, target.y - truck.y) < 40) {
        // Left of the form and above the footer, where it can be seen.
        target = { x: area.width * (.05 + .55 * Math.random()), y: area.height * (.12 + .72 * Math.random()) };
        targetAge = 0;
      }
      truck = driveTruck(truck, target, cursor, area, dt);
      el.style.transform = `translate(${truck.x.toFixed(1)}px, ${truck.y.toFixed(1)}px) rotate(${truck.angle.toFixed(3)}rad)`;
      el.classList.toggle('truck--night', isNight());
      // Heading left would put the name upside down, so it turns round on the roof.
      this.label()?.nativeElement.setAttribute('transform', Math.cos(truck.angle) < 0 ? 'rotate(180 -13 0)' : '');
    };
    const move = (e: PointerEvent) => {
      const box = this.host.getBoundingClientRect();
      cursor = { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const leave = () => { cursor = null; };
    const update = () => {
      cancelAnimationFrame(frame);
      el.style.visibility = allowed.matches ? 'visible' : 'hidden';
      if (allowed.matches) { last = performance.now(); frame = requestAnimationFrame(tick); }
    };

    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    allowed.addEventListener('change', update);
    update();
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      allowed.removeEventListener('change', update);
    });
  }
}
