import { RIDER_FRAMES, Rider, RiderState, moveRider, riderFrame } from './rider-motion';
import { RIDER_LAMP } from './rider-lamp';

const riding = (over: Partial<Rider> = {}): Rider => ({ x: 400, dir: 1, state: 'ride', time: 0, armed: true, ...over });
const run = (rider: Rider, cursorX: number | null, seconds: number) => {
  const states: RiderState[] = [rider.state];
  for (let i = 0; i < seconds * 60; i++) {
    rider = moveRider(rider, cursorX, 1000, 1 / 60);
    if (rider.state !== states[states.length - 1]) states.push(rider.state);
  }
  return { rider, states };
};

describe('moveRider', () => {
  it('rides to the edge, turns round and rides back', () => {
    const { rider, states } = run(riding(), null, 9);
    expect(states).toEqual(['ride', 'turn', 'ride']);
    expect(rider.dir).toBe(-1);
    expect(rider.x).toBeLessThan(936);
  });

  it('falls when touched, stands up, lifts the bike, gets on and rides on', () => {
    const { rider, states } = run(riding(), 420, 6);
    expect(states).toEqual(['ride', 'down', 'dizzy', 'up', 'lift', 'mount', 'ride']);
    expect(rider.x).toBeGreaterThan(400);
  });

  it('does not fall again under a resting cursor, but does when touched anew', () => {
    const { rider } = run(riding(), 400, 8);
    expect(rider.state).toBe('ride');
    expect(rider.armed).toBe(true); // he has ridden clear of it
    expect(moveRider(rider, rider.x, 1000, 1 / 60).state).toBe('down');
  });

  it('shows only frames of the movement he is in, which follow each other on the sheet', () => {
    let next = 0;
    for (const [state, { first, count, seconds }] of Object.entries(RIDER_FRAMES)) {
      expect(first).toBe(next);
      next += count;
      for (const time of [0, seconds / 2, seconds * .999, seconds]) {
        const frame = riderFrame(riding({ state: state as RiderState, time }));
        expect(frame).toBeGreaterThanOrEqual(first);
        expect(frame).toBeLessThan(first + count);
      }
    }
    expect(next).toBe(89);
    expect(RIDER_LAMP.length).toBe(next);
  });
});
