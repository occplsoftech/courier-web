import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, inject, viewChild } from '@angular/core';
import { Rider, moveRider } from './rider-motion';

/**
 * A delivery rider on a motorbike who rides along the footer. Touch him with the cursor and the bike falls; he stands up,
 * lifts it and rides on. Decoration only: it takes no clicks, so whatever is under him still works.
 */
@Component({
  selector: 'app-delivery-rider',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg #svg class="r" data-state="ride" viewBox="0 0 108 84" width="90" height="70">
      <g class="r__bike">
        <g class="r__wheel"><circle cx="24" cy="66" r="11.5" /><path d="M24 55v22M13 66h22" /></g>
        <g class="r__wheel"><circle cx="86" cy="66" r="11.5" /><path d="M86 55v22M75 66h22" /></g>
        <path class="r__frame" d="M24 66 40 57M12 43h20l4 10M86 66 75 35M75 35l-7-3" />
        <path fill="#17193a" d="M40 50h24l-3 14H45z" />
        <path fill="#d61f45" d="M27 53q3-9 12-9h22l10-9 6 3-5 14q-1 4-6 4H31q-5 0-4-3z" />
        <rect x="33" y="40" width="29" height="5.5" rx="2.7" fill="#17193a" />
        <rect x="5" y="15" width="28" height="26" rx="3" fill="#2a2490" /><path fill="#fff" d="M5 25.5h28v5H5z" />
        <circle cx="80" cy="41" r="4" fill="#ffd873" />
      </g>
      <g class="r__riding">
        <path class="r__leg" d="M46 41 62 46 57 61h6" />
        <path class="r__shirt" d="M46 39 51 23" />
        <path class="r__arm" d="M52 24 60 35 69 32" />
        <circle cx="55" cy="10" r="6.5" fill="#c98a5b" /><path fill="#ffb31a" d="M46.5 10.5a8.5 8.5 0 0 1 17-1.5h2v2.5h-11v4h-5q-3-1.5-3-5z" />
      </g>
      <g class="r__standing">
        <path class="r__leg" d="M60 78h-3l2-25M66 78h4l-4-25" />
        <path class="r__shirt" d="M62.5 51V35" />
        <path class="r__arm" d="M64 35 72 43 76 37" />
        <circle cx="63" cy="22" r="6.5" fill="#c98a5b" /><path fill="#ffb31a" d="M54.5 22.5a8.5 8.5 0 0 1 17-1.5h2v2.5h-11v4h-5q-3-1.5-3-5z" />
      </g>
      <path class="r__stars" d="M78 46l1.5 3.5 3.5 1.5-3.5 1.5L78 56l-1.5-3.5L73 51l3.5-1.5zM94 40l1.5 3.5 3.5 1.5-3.5 1.5L94 50l-1.5-3.5L89 45l3.5-1.5z" />
    </svg>
  `,
  styles: [`
    :host { position:absolute; left:0; right:0; bottom:0; height:70px; z-index:5; overflow:hidden; pointer-events:none; }
    .r { position:absolute; left:-45px; bottom:0; overflow:visible; will-change:transform; }
    .r__wheel circle { fill:#fff; stroke:#17193a; stroke-width:4.5; }
    .r__wheel path { stroke:#8a8fae; stroke-width:1.6; }
    .r__wheel { transform-box:fill-box; transform-origin:center; animation:r-spin .8s linear infinite; }
    .r__frame { fill:none; stroke:#8a8fae; stroke-width:4; stroke-linecap:round; }
    .r__leg, .r__shirt, .r__arm { fill:none; stroke-linecap:round; stroke-linejoin:round; }
    .r__leg { stroke:#2d3357; stroke-width:6.5; } .r__shirt { stroke:#d61f45; stroke-width:12; } .r__arm { stroke:#f0506e; stroke-width:5; }
    :host-context(html[data-theme='dark']) .r__leg { stroke:#7d86c4; }
    .r__bike, .r__standing { transform-origin:60px 78px; }
    .r__riding { animation:r-bob .4s ease-in-out infinite alternate; }
    .r__standing, .r__stars { visibility:hidden; }
    .r__stars { fill:#ffb31a; }

    .r:not([data-state='ride']) .r__wheel { animation-play-state:paused; }
    .r:not([data-state='ride']) .r__riding { visibility:hidden; }
    .r:not([data-state='ride']) .r__standing { visibility:visible; }
    /* On its side the bike is seen nearly flat. */
    .r[data-state='down'] .r__bike { transform:scaleY(.34) skewX(-14deg); animation:r-fall .5s cubic-bezier(.5,0,.9,.6); }
    .r[data-state='up'] .r__bike { transform:scaleY(.34) skewX(-14deg); }
    .r[data-state='lift'] .r__bike { animation:r-lift .7s ease-in-out; }
    .r[data-state='down'] .r__standing { transform:translate(-4px, -9px) rotate(88deg); animation:r-tumble .55s cubic-bezier(.4,0,.8,.6); }
    .r[data-state='up'] .r__standing { animation:r-stand .8s cubic-bezier(.3,0,.2,1); }
    .r[data-state='down'] .r__stars { visibility:visible; animation:r-stars .5s .5s steps(2, jump-none) infinite alternate backwards; }

    @keyframes r-spin { to { transform:rotate(360deg); } }
    @keyframes r-bob { to { transform:translateY(-1.2px); } }
    @keyframes r-fall { from { transform:none; } 80% { transform:scaleY(.26) skewX(-18deg); } }
    @keyframes r-lift { from { transform:scaleY(.34) skewX(-14deg); } }
    @keyframes r-tumble { from { transform:translate(-8px, -20px) rotate(0); } 55% { transform:translate(-2px, -24px) rotate(45deg); } 85% { transform:translate(-4px, -7px) rotate(93deg); } }
    @keyframes r-stand { from { transform:translate(-4px, -9px) rotate(88deg); } }
    @keyframes r-stars { from { opacity:.2; } to { opacity:1; } }
    @media print { :host { display:none; } }
  `],
  host: { 'aria-hidden': 'true' }
})
export class DeliveryRider {
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');
  private readonly host: HTMLElement = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const zone = inject(NgZone);
    afterNextRender(() => zone.runOutsideAngular(() => this.start()));
  }

  private start(): void {
    const el = this.svg().nativeElement;
    let cursor: { x: number; y: number } | null = null, frame = 0, last = performance.now();
    let rider: Rider = { x: 60, dir: 1, state: 'ride', time: 0, armed: true };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, .05); // a hidden tab resumes where it stopped
      last = now;
      const box = this.host.getBoundingClientRect();
      const cursorX = cursor && cursor.y >= box.top && cursor.y <= box.bottom ? cursor.x - box.left : null;
      rider = moveRider(rider, cursorX, box.width, dt);
      if (el.dataset['state'] !== rider.state) el.dataset['state'] = rider.state;
      el.style.transform = `translateX(${rider.x.toFixed(1)}px) scaleX(${rider.dir})`;
    };
    const move = (e: PointerEvent) => { cursor = { x: e.clientX, y: e.clientY }; };
    const leave = () => { cursor = null; };

    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    frame = requestAnimationFrame(tick);
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
    });
  }
}
