import { describe, expect, it } from 'vitest';
import { kaze } from '../src/data/cars';
import { assistedLimit, slew } from '../src/input/calibration';
import { STEP, Vehicle, type Track } from '../src/physics/vehicle';
import { newPoint, type RoadPoint } from '../src/world/road';

const put = (o: RoadPoint) => Object.assign(o, newPoint(), { halfWidth: 1e5 });
const flat: Track = { length: 1e6, closed: true, barrier: () => true, at: (_, o) => put(o), locate: (_x, _z, _s, o) => put(o) };
/** Drives on an endless flat street and reports the worst slide angle and the average cornering force at the end. */
function drive(speed: number, seconds: number, wet: number, act: (car: Vehicle, t: number, key: (side: number) => void) => void) {
  const car = new Vehicle(kaze, flat); car.wet = wet; car.placeAt(0, 0, 0, speed, 0); let steer = 0, slip = 0, lat = 0, n = 0;
  const key = (side: number) => { const sp = Math.min(1, car.u / 40); steer = slew(steer, side * assistedLimit(car.u, kaze.tires.peakAngle, kaze.wheelbase, kaze.steering.maxAngle, car.slipAngle, side), 2.6 - sp * 1.2, 4.6 - sp * 1.2, STEP); car.controls.steer = steer; };
  for (let t = 0; t < seconds; t += STEP) { act(car, t, key); car.step(STEP); slip = Math.max(slip, Math.abs(car.slipAngle) * 57.3); if (t > seconds / 2) { lat += Math.abs(car.ay) / 9.81; n++; } }
  return { slip, lat: lat / n };
}
const hold = (car: Vehicle, v: number) => { car.controls.throttle = Math.max(0, Math.min(1, (v - car.u) * 0.6 + 0.12)); };
describe('grip', () => {
  for (const v of [18, 26, 38]) {
    it(`holds a full-key turn at ${Math.round(v * 3.6)} km/h without sliding`, () => { const q = drive(v, 3.5, 0.45, (c, _t, key) => { key(1); hold(c, v); }); expect(q.slip).toBeLessThan(9); expect(q.lat).toBeGreaterThan(0.9); expect(q.lat).toBeLessThan(1.1); });
    it(`stays in line flat out or lifting mid-turn at ${Math.round(v * 3.6)} km/h`, () => { for (const pedal of [0, 1]) expect(drive(v, 3.5, 0.45, (c, t, key) => { key(-1); if (t < 1.2) hold(c, v); else c.controls.throttle = pedal; }).slip).toBeLessThan(10); });
  }
  it('has less grip in the rain than on a damp street', () => { const at = (wet: number) => drive(26, 3.5, wet, (c, _t, key) => { key(1); hold(c, 26); }).lat; expect(at(0.8)).toBeLessThan(at(0.45) * 0.95); });
  it('still slides on the handbrake', () => { expect(drive(20, 2.5, 0.45, (c, t, key) => { key(1); hold(c, 20); c.controls.handbrake = t > 0.8 && t < 1.6 ? 1 : 0; }).slip).toBeGreaterThan(15); });
});
