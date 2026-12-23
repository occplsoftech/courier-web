import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, inject, viewChild } from '@angular/core';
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
    <svg #truck class="truck" viewBox="-36 -18 72 36" width="72" height="36">
      <path d="M-32-9h64v22h-64z" opacity=".16" />
      <path fill="#17193a" d="M-24-14h11v3h-11zM-24 11h11v3h-11zM15-13h9v3h-9zM15 10h9v3h-9z" />
      <rect x="-33" y="-12" width="45" height="24" rx="3" fill="#fff" stroke="#2a2490" stroke-width="1.6" />
      <path fill="#2a2490" d="M-33-3.5h45v7h-45z" />
      <path fill="#d61f45" d="M13-10.5h13q7 0 7 7v7q0 7-7 7H13z" />
      <path fill="#d5e9fb" d="M22-7.5q5 0 5 4v7q0 4-5 4z" />
      <path fill="#ffd873" d="M31-8.5h3v4h-3zM31 4.5h3v4h-3z" />
    </svg>
  `,
  styles: [`
    :host { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
    .truck { position:absolute; left:-36px; top:-18px; visibility:hidden; will-change:transform; }
  `],
  host: { 'aria-hidden': 'true' }
})
export class RunawayTruck {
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
    let truck: Truck = { x: -40, y: this.host.clientHeight * .6, vx: 0, vy: 0, angle: 0 };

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
