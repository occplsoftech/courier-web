/** How the delivery rider behaves: rides along the footer, falls when the cursor touches him, gets up and rides on. */
export type RiderState = 'ride' | 'down' | 'up' | 'lift';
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

/** Bike down, rider stands up, rider lifts the bike: seconds each. The CSS animations use the same times. */
export const RIDER_SECONDS = { down: 1.6, up: 0.8, lift: 0.7 } as const;
const SPEED = 85;
const EDGE = 60;
const REACH = 42;
const NEXT = { down: 'up', up: 'lift', lift: 'ride' } as const;

/** Moves the rider on by `dt` seconds. `cursorX` is null unless the cursor is at his height. */
export function moveRider(rider: Rider, cursorX: number | null, width: number, dt: number): Rider {
  let { x, dir, state, time, armed } = rider;
  time += dt;
  const touched = cursorX !== null && Math.abs(cursorX - x) < REACH;
  if (state !== 'ride') {
    if (time < RIDER_SECONDS[state]) return { x, dir, state, time, armed };
    return { x, dir, state: NEXT[state], time: 0, armed };
  }
  if (touched && armed) return { x, dir, state: 'down', time: 0, armed: false };
  if (!touched) armed = true;
  x += dir * SPEED * dt;
  if (x > width - EDGE) { x = Math.max(EDGE, width - EDGE); dir = -1; } else if (x < EDGE) { x = EDGE; dir = 1; }
  return { x, dir, state, time, armed };
}
