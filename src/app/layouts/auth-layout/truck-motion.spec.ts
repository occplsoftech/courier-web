import { KEEP_AWAY, Point, Truck, driveTruck } from './truck-motion';

const AREA = { width: 1440, height: 860 };
const start = (): Truck => ({ x: 300, y: 400, vx: 0, vy: 0, angle: 0 });

describe('driveTruck', () => {
  it('drives to its target when no cursor is near', () => {
    let truck = start();
    for (let i = 0; i < 60 * 8; i++) truck = driveTruck(truck, { x: 900, y: 400 }, { x: 300, y: 850 }, AREA, 1 / 60);
    expect(Math.hypot(truck.x - 900, truck.y - 400)).toBeLessThan(60);
  });

  for (const speed of [200, 900, 6000]) {
    it(`is never caught by a cursor chasing at ${speed} px a second, corners included`, () => {
      let truck = start(), nearest = Infinity;
      const cursor: Point = { x: 700, y: 400 };
      for (let i = 0; i < 60 * 40; i++) {
        const dx = truck.x - cursor.x, dy = truck.y - cursor.y, d = Math.hypot(dx, dy) || 1, step = Math.min(d, speed / 60);
        // A real cursor cannot leave the page.
        cursor.x = Math.min(AREA.width, Math.max(0, cursor.x + dx / d * step));
        cursor.y = Math.min(AREA.height, Math.max(0, cursor.y + dy / d * step));
        truck = driveTruck(truck, { x: 100, y: 100 }, cursor, AREA, 1 / 60);
        nearest = Math.min(nearest, Math.hypot(truck.x - cursor.x, truck.y - cursor.y));
        expect(truck.x).toBeGreaterThanOrEqual(-50); expect(truck.x).toBeLessThanOrEqual(AREA.width + 50);
      }
      expect(nearest).toBeGreaterThanOrEqual(KEEP_AWAY - .01);
    });
  }
});
