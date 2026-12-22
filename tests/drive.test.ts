import { describe, expect, it } from 'vitest';
import { Gearbox } from '../src/physics/gearbox';
import { kaze, mochiKei } from '../src/data/cars';
import { mochi } from '../src/data/rivals';
import { Road } from '../src/world/road';
import { kurosugi } from '../src/data/kurosugi';
import { STEP, Vehicle } from '../src/physics/vehicle';
import { Driver, Line } from '../src/physics/driver';

const settle = (g: Gearbox, w = 0) => { for (let i = 0; i < 200; i++) g.update(0.01, w, 0, 0, 0, 0); };
const speed = (g: Gearbox, gear: number, rpm: number) => rpm / 9.5493 / g.ratio(gear);
describe('gears', () => {
  it('manual shifts only when asked, one gear at a time', () => { const g = new Gearbox(kaze); g.mode = 'manual'; const w = speed(g, 1, kaze.engine.redline); settle(g, w); expect(g.gear).toBe(1); expect(g.shiftUp(w)).toBe(true); expect(g.shifting).toBe(true); settle(g, w); expect(g.gear).toBe(2); });
  it('refuses a downshift that would over-rev', () => { const g = new Gearbox(kaze); g.mode = 'manual'; g.gear = g.target = 3; expect(g.shiftDown(speed(g, 2, kaze.engine.limiter * 1.2))).toBe(false); expect(g.gear).toBe(3); expect(g.shiftDown(speed(g, 2, 4000))).toBe(true); });
  it('will not take reverse while rolling, or a gear beyond top', () => { const g = new Gearbox(kaze); g.mode = 'manual'; expect(g.request(-1, 20)).toBe(false); g.gear = g.target = g.top; expect(g.shiftUp(50)).toBe(false); });
  it('automatic goes up under power, down under braking, and does not hunt', () => { const g = new Gearbox(kaze); const w = speed(g, 1, kaze.engine.redline * 0.99); for (let i = 0; i < 100; i++) g.update(0.01, w, 1, 0, 0, 0); expect(g.gear).toBe(2); let shifts = 0, last = g.gear; for (let i = 0; i < 500; i++) { g.update(0.01, w, 1, 0, 0, 0); if (g.gear !== last) { shifts++; last = g.gear; } } expect(shifts).toBe(0); for (let i = 0; i < 100; i++) g.update(0.01, speed(g, 1, 3000), 0, 1, 0, 0); expect(g.gear).toBe(1); });
});
describe('Mochi on the real pass', () => {
  it('finishes clean, in a beatable time', () => {
    const road = new Road(kurosugi), car = new Vehicle(mochiKei, road); car.wet = 0.45; const line = new Line(road, mochi.style, mochiKei.halfWidth, mochi.mu); const d = new Driver(car, line, mochi.style, 1.7);
    const start = road.tags.find(t => t.tag === 'layby')!.to + 14, end = road.tags.find(t => t.tag === 'finish')!.from + 72; car.reset(start, -1.65, 0); let t = 0, worst = 0; while (car.road.s < Math.min(end, road.length - 5) && t < 220) { d.update(STEP); car.step(STEP); t += STEP; worst = Math.max(worst, car.impact); car.impact = 0; }
    expect(t).toBeGreaterThan(100); expect(t).toBeLessThan(150); expect(worst).toBeLessThan(1.1);
  }, 30000);
});
