import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, inject, viewChild } from '@angular/core';
import { isNight } from '@core/utils/night.util';
import { RIDER_LAMP } from './rider-lamp';
import { Rider, moveRider, riderFrame } from './rider-motion';

const SHEET = 'assets/images/delivery-rider.webp';
const COLUMNS = 10, WIDTH = 120, HEIGHT = 104;

/**
 * A 3D delivery rider on a motorbike who rides along the footer, played from pictures (see tools/delivery-rider).
 * Touch him with the cursor and the bike falls; he stands up, lifts it and rides on. His headlight glows at night.
 * Decoration only: it takes no clicks, so whatever is under him still works.
 */
@Component({
  selector: 'app-delivery-rider',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #sprite class="rider"><i class="rider__beam"></i><i class="rider__lamp"></i></div>`,
  styles: [`
    /* His wheels stand about 20px above the bottom, in the middle of the footer; the lowest part of the fallen bike just fits. */
    :host { position:absolute; left:0; right:0; bottom:0; height:94px; z-index:5; overflow:hidden; pointer-events:none; }
    .rider { position:absolute; left:-60px; top:0; width:120px; height:104px; background-size:1200px 936px; will-change:transform; }
    .rider__beam, .rider__lamp { position:absolute; left:0; top:0; opacity:0; transition:opacity .4s; }
    .rider--night .rider__beam, .rider--night .rider__lamp { opacity:1; }
    /* Drawn 100px long and turned, stretched and moved to fit each picture. */
    .rider__beam { width:100px; height:56px; margin-top:-28px; transform-origin:0 50%; clip-path:polygon(0 42%, 100% 0, 100% 100%, 0 58%);
      background:linear-gradient(90deg, rgb(255 205 84 / .85), rgb(255 214 112 / .4) 45%, rgb(255 222 140 / 0)); filter:blur(1.5px); }
    .rider__lamp { width:44px; height:44px; margin:-22px 0 0 -22px; border-radius:50%;
      background:radial-gradient(circle, #fffbe6 0 9%, rgb(255 214 94 / .85) 20%, rgb(255 190 50 / .3) 45%, transparent 70%); }
    @media print { :host { display:none; } }
  `],
  host: { 'aria-hidden': 'true' }
})
export class DeliveryRider {
  private readonly sprite = viewChild.required<ElementRef<HTMLElement>>('sprite');
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const zone = inject(NgZone);
    afterNextRender(() => zone.runOutsideAngular(() => this.start()));
  }

  private start(): void {
    const el = this.sprite().nativeElement, [beam, lamp] = Array.from(el.children) as HTMLElement[];
    let cursor: { x: number; y: number } | null = null, frame = 0, last = 0, shown = -1;
    let rider: Rider = { x: 64, dir: 1, state: 'ride', time: 0, armed: true };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, .05); // a hidden tab resumes where it stopped
      last = now;
      const box = this.host.getBoundingClientRect();
      const cursorX = cursor && cursor.y >= box.top && cursor.y <= box.bottom ? cursor.x - box.left : null;
      rider = moveRider(rider, cursorX, box.width, dt);
      el.classList.toggle('rider--night', isNight());
      const picture = riderFrame(rider);
      if (picture !== shown) {
        shown = picture;
        el.style.backgroundPosition = `${-(picture % COLUMNS) * WIDTH}px ${-Math.floor(picture / COLUMNS) * HEIGHT}px`;
        const [x, y, endX, endY] = RIDER_LAMP[picture], length = Math.hypot(endX - x, endY - y);
        lamp.style.transform = `translate(${x}px, ${y}px)`;
        beam.style.transform = `translate(${x}px, ${y}px) rotate(${Math.atan2(endY - y, endX - x)}rad) scaleX(${length / 100})`;
      }
      el.style.transform = `translateX(${rider.x.toFixed(1)}px) scaleX(${rider.dir})`;
    };
    const move = (e: PointerEvent) => { cursor = { x: e.clientX, y: e.clientY }; };
    const leave = () => { cursor = null; };

    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    const sheet = new Image();
    sheet.onload = () => {
      el.style.backgroundImage = `url(${SHEET})`;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    sheet.src = SHEET;
    this.destroyRef.onDestroy(() => {
      sheet.onload = null;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
    });
  }
}
