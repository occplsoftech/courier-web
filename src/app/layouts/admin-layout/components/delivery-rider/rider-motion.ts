/** How the delivery rider behaves: rides along the footer, falls when the cursor touches him, gets up and rides on. */
export type RiderState = 'ride' | 'turn' | 'down' | 'dizzy' | 'up' | 'lift' | 'mount';
export interface Rider {
  x: number;
  /** 1 rides right, -1 left. */
  dir: 1 | -1;
  state: RiderState;
  /** Seconds in this state. */
  time: number;
  /** A cursor left resting on him knocks him over once, not again and again. */
  armed: boolean;
}

/** His movements on the sheet, in order: first frame, how many, and how long they take. `tools/delivery-rider` draws them. */
export const RIDER_FRAMES: Record<RiderState, { first: number; count: number; seconds: number }> = {
  ride: { first: 0, count: 6, seconds: .2 },
  turn: { first: 6, count: 12, seconds: .7 },
  down: { first: 18, count: 14, seconds: .7 },
  dizzy: { first: 32, count: 10, seconds: 1 },
  up: { first: 42, count: 20, seconds: 1.5 },
  lift: { first: 62, count: 16, seconds: 1.1 },
  mount: { first: 78, count: 11, seconds: .75 }
};
const NEXT: Record<Exclude<RiderState, 'ride'>, RiderState> =
  { turn: 'ride', down: 'dizzy', dizzy: 'up', up: 'lift', lift: 'mount', mount: 'ride' };
const SPEED = 85;
const EDGE = 64;
const REACH = 44;

/** Moves the rider on by `dt` seconds. `cursorX` is null unless the cursor is at his height. */
export function moveRider(rider: Rider, cursorX: number | null, width: number, dt: number): Rider {
  let { x, dir, state, time, armed } = rider;
  time += dt;
  const touched = cursorX !== null && Math.abs(cursorX - x) < REACH;
  if (state === 'ride' && touched && armed) return { x, dir, state: 'down', time: 0, armed: false };
  if (state !== 'ride') {
    if (time < RIDER_FRAMES[state].seconds) return { x, dir, state, time, armed };
    if (state === 'turn') dir = dir === 1 ? -1 : 1;
    return { x, dir, state: NEXT[state], time: 0, armed };
  }
  if (!touched) armed = true;
  x += dir * SPEED * dt;
  const right = Math.max(EDGE, width - EDGE);
  if ((dir === 1 && x >= right) || (dir === -1 && x <= EDGE)) return { x: dir === 1 ? right : EDGE, dir, state: 'turn', time: 0, armed };
  return { x, dir, state, time, armed };
}

/** The frame on the sheet that shows the rider now. */
export function riderFrame({ state, time }: Rider): number {
  const { first, count, seconds } = RIDER_FRAMES[state];
  const step = Math.floor(time / seconds * count);
  return first + (state === 'ride' ? step % count : Math.min(step, count - 1));
}
