import { Road } from '../src/world/road';
import { kurosugi } from '../src/data/kurosugi';
import { kaze, mochiKei } from '../src/data/cars';
import { Vehicle, STEP, wetShare } from '../src/physics/vehicle';
import { Line, Driver, type DriverStyle } from '../src/physics/driver';
const road = new Road(kurosugi);
// straight-line figures on a flat road
const flat = new Road({ ...kurosugi, segments: [{ len: 3000, grade: 0 }] });
for (const spec of [kaze, mochiKei]) {
  const c = new Vehicle(spec, flat); c.reset(10, 0); c.controls.throttle = 1; let t100 = 0, q = 0, t = 0;
  while (t < 40 && c.road.s < 2900) { c.step(STEP); t += STEP; if (!t100 && c.kmh > 100) t100 = t; if (!q && c.road.s > 412) q = t; }
  const top = c.kmh; c.reset(100, 0, 27.8); c.controls.throttle = 0; c.controls.brake = 1; const s0 = c.road.s; t = 0; while (c.u > 0.2 && t < 9) { c.step(STEP); t += STEP; }
  console.log(spec.name, { t100: t100.toFixed(2), quarter: q.toFixed(2), top: top.toFixed(0), stop100: (c.road.s - s0).toFixed(1), drift: c.road.d.toFixed(2) });
}
const run = (spec: typeof kaze, style: DriverStyle, from = 560, to = 2560, log = false) => {
  const car = new Vehicle(spec, road); const mu = Math.min(spec.tires.muFront, spec.tires.muRear) * wetShare(spec.tires.wetGrip, 0.45);
  const line = new Line(road, style, spec.halfWidth, mu); const drv = new Driver(car, line, style);
  car.reset(from, line.d[from], 0);
  let t = 0, hits = 0, maxSlip = 0, maxLat = 0, was = 0, maxV = 0;
  while (car.road.s < to && t < 300) {
    drv.update(STEP); car.step(STEP); t += STEP;
    if (car.impact > 0.8 && was === 0) { hits++; if (log) console.log('hit', car.road.s.toFixed(0), car.impact.toFixed(1)); } was = car.impact > 0.8 ? 1 : 0; car.impact = 0;
    maxSlip = Math.max(maxSlip, Math.abs(car.slipAngle)); maxLat = Math.max(maxLat, Math.abs(car.ay)); maxV = Math.max(maxV, car.kmh);
    if (!Number.isFinite(car.x)) throw new Error('NaN at ' + t);
  }
  return { car: spec.name, t: t.toFixed(2), hits, slipDeg: (maxSlip * 57.3).toFixed(0), latG: (maxLat / 9.81).toFixed(2), maxV: maxV.toFixed(0) };
};
const S = (corner: number, brake: number, cut = 0.9, lift = 0.35, wander = 0, late = 0): DriverStyle => ({ corner, brake, cut, lift, wander, late });
console.time('sim');
for (const c of [0.7, 0.8, 0.9, 0.96]) console.log(c, run(kaze, S(c, 5 + c * 2), 560, 2560, true), run(mochiKei, S(c, 5 + c * 2), 560, 2560, true));
console.timeEnd('sim');
