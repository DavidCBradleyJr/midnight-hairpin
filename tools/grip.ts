// How each car behaves at and past the limit on an endless flat road: npx vite-node tools/grip.ts [wetness] [stability]
import { kaze, mochiKei, paperHatch, twinMid } from '../src/data/cars'; import { Vehicle, STEP } from '../src/physics/vehicle'; import { assistedLimit, slew } from '../src/input/calibration'; import { newPoint, type RoadPoint } from '../src/world/road';
const wet = +(process.argv[2] ?? 0.45), stability = +(process.argv[3] ?? 0.5), G = 9.81, deg = 57.3;
const flat: any = { length: 1e6, closed: true, barrier: () => true, at: (_: number, o: RoadPoint) => Object.assign(o, newPoint(), { halfWidth: 1e5 }), locate: (_x: number, _z: number, _s: number, o: RoadPoint) => Object.assign(o, newPoint(), { halfWidth: 1e5, s: 0 }) };
const make = (spec: any, v: number) => { const c = new Vehicle(spec, flat); c.wet = wet; c.assists.stability = stability; c.placeAt(0, 0, 0, v, 0); return c; };
/** A held arrow key, limited and eased the way the game does it. */
const key = (c: Vehicle, s: { v: number }, on: number) => { const lim = assistedLimit(c.u, c.spec.tires.peakAngle, c.spec.wheelbase, c.spec.steering.maxAngle, c.slipAngle, Math.sign(on)); s.v = slew(s.v, on * lim, 2.6 - Math.min(1, c.u / 40) * 1.2, 4.6 - Math.min(1, c.u / 40) * 1.2, STEP); c.controls.steer = s.v; };
const run = (c: Vehicle, sec: number, f: (t: number) => void) => { let slip = 0, lat = 0, n = 0, u0 = c.u, spin = false; for (let t = 0; t < sec; t += STEP) { f(t); c.step(STEP); slip = Math.max(slip, Math.abs(c.slipAngle)); if (t > sec / 2) { lat += Math.abs(c.ay); n++; } if (Math.abs(c.slipAngle) > 1.2) spin = true; } return `lat ${(lat / n / G).toFixed(2)}g  slip max ${(slip * deg).toFixed(0).padStart(3)} end ${(c.slipAngle * deg).toFixed(0).padStart(4)} deg  ${(u0 * 3.6).toFixed(0)}->${c.kmh.toFixed(0)} km/h${spin ? '  SPIN' : ''}`; };
for (const spec of [kaze, mochiKei, paperHatch, twinMid]) {
  console.log('\n' + spec.name);
  for (const v of [12, 18, 26, 38]) {
    const hold = (c: Vehicle) => { c.controls.throttle = Math.max(0, Math.min(1, (v - c.u) * 0.6 + 0.12)); };
    let best = 0, at = 0; { const c = make(spec, v); for (let t = 0; t < 9; t += STEP) { hold(c); c.controls.steer = t / 9 * 0.75; c.step(STEP); if (Math.abs(c.ay) > best && Math.abs(c.slipAngle) < 0.5) { best = Math.abs(c.ay); at = c.steerAngle; } } }
    let past = ''; { const c = make(spec, v), full = Math.min(1, Math.abs(at) * 2.2 / spec.steering.maxAngle); past = run(c, 3, t => { hold(c); c.controls.steer = Math.min(full, t * 2); }); }
    const row = (n: string, f: (c: Vehicle, s: { v: number }, t: number) => void, sec = 3.5) => { const c = make(spec, v), s = { v: 0 }; return `    ${n.padEnd(20)} ${run(c, sec, t => f(c, s, t))}`; };
    console.log(`  ${(v * 3.6).toFixed(0)} km/h: peak ${(best / G).toFixed(2)}g at ${(Math.abs(at) * deg).toFixed(1)} deg road wheel\n    ${'2.2x too much wheel'.padEnd(20)} ${past}`);
    console.log(row('key held', (c, s) => { key(c, s, 1); hold(c); }));
    console.log(row('key, flat out', (c, s, t) => { key(c, s, 1); t < 1.2 ? hold(c) : c.controls.throttle = 1; }));
    console.log(row('80% turn, flat out', (c, s, t) => { c.controls.steer = Math.min(1, t * 2) * Math.abs(at) * 0.55 / spec.steering.maxAngle; t < 1.2 ? hold(c) : c.controls.throttle = 1; }));
    console.log(row('key, lift', (c, s, t) => { key(c, s, 1); t < 1.2 ? hold(c) : c.controls.throttle = 0; }));
    console.log(row('key, full brake', (c, s, t) => { key(c, s, 1); if (t < 1) hold(c); else { c.controls.throttle = 0; c.controls.brake = 1; } }, 2));
    console.log(row('left right left', (c, s, t) => { key(c, s, Math.floor(t / 0.8) % 2 ? -1 : 1); hold(c); }, 4));
  }
}
