/** How the sign-in page's truck drives: it roams between random points and always escapes the cursor. */
export interface Point { x: number; y: number }
export interface Truck extends Point { vx: number; vy: number; /** Heading in radians, 0 = right. */ angle: number }
export interface Area { width: number; height: number }

/** The truck notices a cursor closer than this. */
const SCARE = 200;
/** The cursor never gets closer than this, however fast it moves. */
export const KEEP_AWAY = 70;
/** How far past an edge the truck goes before it comes back in from the opposite one, so it cannot be cornered. */
const OUTSIDE = 50;
const ROAM_SPEED = 110;

/** Moves the truck by `dt` seconds towards `target`, or away from `cursor` when that is near. */
export function driveTruck(truck: Truck, target: Point, cursor: Point | null, area: Area, dt: number): Truck {
  let { x, y, vx, vy, angle } = truck;
  let goX = target.x - x, goY = target.y - y, speed = ROAM_SPEED, grip = 2.5;
  const gap = cursor ? Math.hypot(x - cursor.x, y - cursor.y) : Infinity;
  if (cursor && gap < SCARE) {
    goX = x - cursor.x; goY = y - cursor.y;
    speed = 260 + 900 * (1 - gap / SCARE); grip = 9;
  }
  const length = Math.hypot(goX, goY) || 1, blend = 1 - Math.exp(-grip * dt);
  vx += (goX / length * speed - vx) * blend;
  vy += (goY / length * speed - vy) * blend;
  x += vx * dt; y += vy * dt;

  if (cursor) {
    const dx = x - cursor.x, dy = y - cursor.y, now = Math.hypot(dx, dy);
    if (now < KEEP_AWAY) {
      const ux = now ? dx / now : Math.cos(angle), uy = now ? dy / now : Math.sin(angle);
      x = cursor.x + ux * KEEP_AWAY; y = cursor.y + uy * KEEP_AWAY;
    }
  }
  if (x < -OUTSIDE) x = area.width + OUTSIDE; else if (x > area.width + OUTSIDE) x = -OUTSIDE;
  if (y < -OUTSIDE) y = area.height + OUTSIDE; else if (y > area.height + OUTSIDE) y = -OUTSIDE;

  const turn = Math.atan2(vy, vx) - angle;
  angle += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * dt));
  return { x, y, vx, vy, angle };
}
