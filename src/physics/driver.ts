import { Road, newPoint, type RoadPoint } from '../world/road';
import { Vehicle, type Controls } from './vehicle';

export interface DriverStyle {
  corner: number;     // share of available grip used in corners
  brake: number;      // m/s^2 the driver trusts
  cut: number;        // 0 keeps to the lane, 1 uses the whole road
  lift: number;       // throttle eagerness on exits
  wander: number;     // metres of untidiness
  late: number;       // metres a corner is braked late (+) or early (-)
}
/** The racing line: lateral offset and target speed for each metre, from the same road the player drives. */
export class Line {
  readonly d: Float64Array; readonly k: Float64Array; readonly v: Float64Array;
  constructor(readonly road: Road, style: DriverStyle, halfWidth: number, grip: number, from = 0, to = road.n) {
    const n = road.n, a0 = Math.max(0, Math.round(from)), b0 = Math.min(n, Math.round(to)), co = road.h.map(Math.cos), si = road.h.map(Math.sin);
    const d = new Float64Array(n), px = new Float64Array(n), pz = new Float64Array(n);
    const lane = -1.55; // Japan drives on the left; +d is left, so the resting lane is on the +d side
    const room = (i: number) => (road.halfWidth[i] - halfWidth - 0.35);
    const place = (i: number) => { px[i] = road.x[i] + co[i] * d[i]; pz[i] = road.z[i] - si[i] * d[i]; };
    for (let i = 0; i < n; i++) place(i);
    // Elastic band: pull every point toward the midpoint of its neighbours, inside the road.
    for (const span of [16, 8, 4, 2]) for (let it = 0; it < 260; it++) for (let i = a0 + span; i < b0 - span; i++) {
      const mx = (px[i - span] + px[i + span]) / 2 - px[i], mz = (pz[i - span] + pz[i + span]) / 2 - pz[i];
      const shift = mx * co[i] - mz * si[i];
      const lim = room(i);
      d[i] = Math.max(-lim, Math.min(lim, d[i] + shift * 0.5)); place(i);
    }
    // That is the shortest way through. Bending it as little as possible instead opens it up: wide in, clip the inside, wide out.
    for (const [span, times] of BEND) for (let it = 0; it < times; it++) for (let i = a0 + span * 2; i < b0 - span * 2; i++) {
      const mx = (4 * (px[i - span] + px[i + span]) - px[i - 2 * span] - px[i + 2 * span]) / 6 - px[i], mz = (4 * (pz[i - span] + pz[i + span]) - pz[i - 2 * span] - pz[i + 2 * span]) / 6 - pz[i], lim = room(i);
      d[i] = Math.max(-lim, Math.min(lim, d[i] + (mx * co[i] - mz * si[i]) * 0.6)); place(i);
    }
    this.d = new Float64Array(n); this.k = new Float64Array(n); this.v = new Float64Array(n);
    for (let i = 0; i < n; i++) this.d[i] = d[i] * style.cut + -lane * (1 - style.cut);
    const s1 = new Float64Array(n);
    for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let j = -4; j <= 4; j++) { const q = i + j; if (q >= 0 && q < n) { a += this.d[q]; c++; } } s1[i] = a / c; }
    this.d.set(s1);
    for (let i = 0; i < n; i++) { d[i] = this.d[i]; place(i); }
    for (let i = 4; i < n - 4; i++) {
      const h1 = Math.atan2(px[i] - px[i - 4], pz[i] - pz[i - 4]), h2 = Math.atan2(px[i + 4] - px[i], pz[i + 4] - pz[i]);
      let dh = h2 - h1; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
      this.k[i] = dh / Math.max(1, Math.hypot(px[i + 4] - px[i - 4], pz[i + 4] - pz[i - 4]) / 2);
    }
    const mu = grip * style.corner;
    for (let i = 0; i < n; i++) {
      const bank = Math.abs(road.bank[i]);
      this.v[i] = Math.min(85, Math.sqrt(9.81 * (mu + bank * 0.8) / Math.max(1e-4, Math.abs(this.k[i]))));
    }
    for (let i = n - 2; i >= 0; i--) {
      const lat = this.v[i + 1] ** 2 * Math.abs(this.k[i]) / (9.81 * mu);
      const a = style.brake * Math.sqrt(Math.max(0.12, 1 - lat * lat)) + 9.81 * road.grade[i];
      this.v[i] = Math.min(this.v[i], Math.sqrt(this.v[i + 1] ** 2 + 2 * Math.max(1.2, a)));
    }
    if (style.late) {
      const copy = this.v.slice();
      for (let i = 0; i < n; i++) this.v[i] = copy[Math.max(0, Math.min(n - 1, Math.round(i - style.late)))];
    }
  }
}

const YG = 0.008, YC = 0.15, TRIM = 0.3, GRIP = 1.06, SLIP = 0.07, LK = 0.35;
const BEND: [number, number][] = [[24, 200], [12, 200], [6, 160], [3, 120]];
/** Drives a Vehicle through the same controls and physics the player has. */
export class Driver {
  hold = false; private steer = 0; private stuck = 0;
  /** Where the car is along its own line, which need not be the road it stands on. */
  readonly on = newPoint();
  /** Where to be across the road because of traffic ahead, or null to keep to the racing line. */
  lane: number | null = null; private dodge = 0; private trim = 0; private read = false;
  limit = Infinity;
  /** Where to have stopped, in metres along the line. */
  end = Infinity;
  recover?: (p: RoadPoint, d: number) => void;
  constructor(readonly car: Vehicle, readonly line: Line, readonly style: DriverStyle, readonly seed = 1) {}
  update(dt: number) {
    const { car, line, style } = this, c: Controls = car.controls, road = this.on; const own = car.track === (line.road as unknown);
    if (own) Object.assign(road, car.road); else line.road.locate(car.x, car.z, this.read && Math.hypot(road.x - car.x, road.z - car.z) < 40 ? road.s : -1, road); this.read = true;
    if (this.hold || road.s > this.end - 1.5) { c.throttle = 0; c.brake = 1; c.steer = 0; return; }
    const s = road.s, n = line.road.n, loop = line.road.closed, at = (a: Float64Array, q: number) => a[loop ? ((Math.round(q) % (n - 1)) + n - 1) % (n - 1) : Math.max(0, Math.min(n - 1, Math.round(q)))];
    const look = 3.2 + car.u * 0.36 + Math.max(0, car.u - 30) * LK;
    const wander = Math.sin(s * 0.031 * this.seed + this.seed) * style.wander;
    const p = line.road.at(s + look, tmp), ideal = at(line.d, s + look); this.dodge += ((this.lane === null ? 0 : this.lane - ideal) - this.dodge) * Math.min(1, dt * 3);
    // aiming ahead cuts a long bend a little wide: lean on the aim until the car is where it should be
    const miss = at(line.d, s) + this.dodge - road.d; this.trim += ((Math.abs(this.dodge) < 0.3 ? Math.max(-1, Math.min(1, miss)) * TRIM : 0) - this.trim * 0.6) * dt; const td = ideal + wander + this.dodge + this.trim;
    const tx = p.x + Math.cos(p.h) * td - car.x, tz = p.z - Math.sin(p.h) * td - car.z;
    const fwd = tx * Math.sin(car.yaw) + tz * Math.cos(car.yaw), left = tx * Math.cos(car.yaw) - tz * Math.sin(car.yaw);
    const kappa = 2 * left / Math.max(4, fwd * fwd + left * left);
    let delta = Math.atan(kappa * car.spec.wheelbase) + (kappa * car.u * car.u) * 0.0026;
    delta += Math.sign(car.slipAngle) * Math.max(0, Math.abs(car.slipAngle) - SLIP) * 0.9; // a few degrees of slip belong to any fast bend; only catch what is beyond that
    delta += Math.max(-YC, Math.min(YC, (kappa * car.u - car.r) * YG * car.u)); // settle the car instead of chasing it at speed
    const want = Math.max(-1, Math.min(1, -delta / car.spec.steering.maxAngle));
    this.steer += (want - this.steer) * Math.min(1, dt * 14);
    c.steer = this.steer;
    const wide = Math.min(1.6, Math.max(0, Math.abs(miss) - 0.9)), target = Math.min(at(line.v, s + 2 + car.u * 0.08) - wide * 2.5, this.limit, Math.sqrt(14 * Math.max(0, this.end - s))), err = target - car.u;
    // tyres that are busy turning have less left for braking
    const busy = Math.min(1, Math.abs(at(line.k, s)) * car.u * car.u / (9.81 * GRIP)); c.brake = err < -0.4 ? Math.min(1, -err * 0.3, Math.max(0.4, Math.sqrt(1 - busy * busy))) : 0;
    const spin = Math.max(0, 1 - Math.abs(car.steerAngle) * 0.9);
    c.throttle = err > 0 ? Math.min(1, 0.18 + err * style.lift) * (0.55 + 0.45 * spin) : 0;
    c.handbrake = 0; c.clutch = 0;
    // Recover from a stop against the rail.
    this.stuck = car.u < 1.5 ? this.stuck + (this.limit < 3 ? dt * 0.3 : dt) : 0; // slower to give up when it is a queue
    if (this.stuck > 1.6) { const q = line.road.at(Math.min(line.road.length - 10, s + 2), tmp), d = at(line.d, s + 2); if (own) car.reset(q.s, d, 4); else this.recover?.(q, d); this.stuck = 0; }
  }
}
const tmp = newPoint();
