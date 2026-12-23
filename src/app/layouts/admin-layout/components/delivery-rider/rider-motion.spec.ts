import { Rider, RiderState, moveRider } from './rider-motion';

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
  it('rides from edge to edge and turns round', () => {
    expect(run(riding(), null, 5).rider.x).toBeGreaterThan(780);
    const back = run(riding(), null, 9).rider;
    expect(back.dir).toBe(-1);
    expect(back.x).toBeLessThan(940);
  });

  it('falls when touched, stands up, lifts the bike and rides on', () => {
    const { rider, states } = run(riding(), 420, 4);
    expect(states).toEqual(['ride', 'down', 'up', 'lift', 'ride']);
    expect(rider.x).toBeGreaterThan(400);
  });

  it('does not fall again under a resting cursor, but does when touched anew', () => {
    const { rider } = run(riding(), 400, 6);
    expect(rider.state).toBe('ride');
    expect(rider.armed).toBe(true); // he has ridden clear of it
    expect(moveRider(rider, rider.x, 1000, 1 / 60).state).toBe('down');
  });
});
