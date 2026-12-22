import type { VehicleSpec } from './spec';
import { Gearbox } from './gearbox';
import { newPoint, type RoadPoint } from '../world/road';

/** What a car stands on: a single road, or the whole city. */
export interface Track {
  readonly length: number; readonly closed?: boolean;
  at(s: number, out: RoadPoint): RoadPoint;
  locate(x: number, z: number, hint: number, out: RoadPoint): RoadPoint;
  /** Extra solid things (buildings, pillars, traffic) and gaps in the barriers. */
  solve?(car: Vehicle, dt: number): void;
  barrier?(road: RoadPoint, side: number): boolean;
}

export const STEP = 1 / 480;
const G = 9.81;

export interface Controls {
  steer: number;        // road-wheel request, -1 left .. +1 right
  throttle: number; brake: number; handbrake: number;
  clutch: number;       // 0 engaged .. 1 pressed
}
export interface Assists { abs: boolean; tc: boolean; stability: number; autoClutch: boolean }
export const defaultAssists = (): Assists => ({ abs: true, tc: true, stability: 0.5, autoClutch: true });

export interface WheelState {
  omega: number; angle: number; kappa: number; tan: number;
  load: number; fx: number; fy: number; sat: number; // sat: 1 = at the grip peak
  compression: number; locked: boolean; surface: number; // surface 0 road, 1 gutter/gravel
}
const wheel = (): WheelState => ({ omega: 0, angle: 0, kappa: 0, tan: 0, load: 0, fx: 0, fy: 0, sat: 0, compression: 0, locked: false, surface: 0 });
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Normalised grip curve: rises to 1 at rho = 1 and settles at `slide`. Slope is continuous. */
export function gripCurve(rho: number, slide: number): number {
  if (rho <= 1) return rho * (1.5 - 0.5 * rho * rho);
  const f = (2 * rho) / (1 + rho * rho);
  return slide + (1 - slide) * f;
}
/** Share of dry grip left on this road: a damp street costs a few percent, standing water costs the tire's full wet penalty. */
export const wetShare = (wetGrip: number, wet: number) => 1 - (1 - wetGrip) * clamp((wet - 0.3) / 0.5, 0, 1);
export function lookup(curve: [number, number][], x: number): number {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) if (x <= curve[i][0]) {
    const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return curve[curve.length - 1][1];
}
/** Deterministic road roughness in metres, shared by every car. */
export function roughness(s: number, d: number, surface: number): number {
  const a = Math.sin(s * 1.9 + d * 0.7) * 0.0011 + Math.sin(s * 4.7 + d * 2.1) * 0.0007 + Math.sin(s * 0.63 - d) * 0.0022;
  const joint = Math.max(0, 1 - Math.abs(((s + 1000) % 23.5) - 0.12) * 8) * 0.004;
  return (a + joint) + surface * (Math.sin(s * 6.1 + d * 3) * 0.006 + Math.sin(s * 9.7) * 0.004);
}

export class Vehicle {
  x = 0; z = 0; yaw = 0;
  u = 0; v = 0; r = 0;                       // body-frame velocity: forward, left, yaw rate (left +)
  heave = 0; heaveV = 0; pitch = 0; pitchV = 0; roll = 0; rollV = 0;
  ax = 0; ay = 0;
  steerAngle = 0;                            // road-wheel angle, left positive
  readonly wheels = [wheel(), wheel(), wheel(), wheel()]; // FL FR RL RR
  readonly gearbox: Gearbox;
  rpm: number; boost = 0; throttleOpen = 0; engineTorque = 0; limiterCut = 0; clutchEngaged = 0;
  oilTemp = 62; oilPressure = 2.5;
  blowOff = 0;                               // set to boost at lift-off; the audio system consumes it
  impact = 0; impactSide = 0; scrape = 0;    // guard-rail contact, consumed by audio / camera / FFB
  tcCut = 0; absActive = false;
  readonly road: RoadPoint = newPoint();
  distance = 0; time = 0; stalled = false;
  wet = 0.45;
  readonly assists: Assists;
  controls: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0 };

  constructor(public spec: VehicleSpec, readonly track: Track, assists: Assists = defaultAssists()) {
    this.gearbox = new Gearbox(spec); this.rpm = spec.engine.idle; this.assists = assists;
  }

  reset(s: number, d: number, speed = 0) {
    const p = this.track.at(s, this.road); this.placeAt(p.x + Math.cos(p.h) * d, p.z - Math.sin(p.h) * d, p.h, speed, s);
  }
  placeAt(x: number, z: number, h: number, speed = 0, s = this.road.s) {
    this.x = x; this.z = z; this.yaw = h;
    this.u = speed; this.v = this.r = 0;
    this.heave = this.heaveV = this.pitch = this.pitchV = this.roll = this.rollV = 0;
    this.ax = this.ay = this.steerAngle = 0; this.boost = 0; this.impact = this.scrape = this.blowOff = 0;
    for (const w of this.wheels) { w.omega = speed / this.spec.tireRadius; w.kappa = w.tan = w.fx = w.fy = w.sat = 0; w.locked = false; }
    const g = this.gearbox; g.timer = 0; g.gear = 1; g.sinceShift = 10;
    while (g.gear < g.top && g.rpmIn(g.gear, speed / this.spec.tireRadius) > this.spec.engine.redline * 0.72) g.gear++;
    g.target = g.gear;
    this.rpm = Math.max(this.spec.engine.idle, g.rpmIn(g.gear, speed / this.spec.tireRadius));
    this.track.locate(this.x, this.z, s, this.road);
  }
  get speed() { return Math.hypot(this.u, this.v); }
  get kmh() { return this.speed * 3.6; }
  get slipAngle() { return Math.abs(this.u) + Math.abs(this.v) < 2 ? 0 : Math.atan2(this.v, Math.abs(this.u)); }
  get drivenSpeed() {
    const w = this.wheels, f = this.spec.drive.frontShare;
    return f * (w[0].omega + w[1].omega) / 2 + (1 - f) * (w[2].omega + w[3].omega) / 2;
  }
  maxSteer() { return this.spec.steering.maxAngle; }

  step(dt: number) {
    const { spec, wheels: w, controls: c, road } = this;
    const t = spec.tires, susp = spec.suspension, lr = spec.wheelbase - spec.cgToFront, lf = spec.cgToFront;
    this.track.locate(this.x, this.z, road.s, road);
    this.time += dt;

    // --- steering -----------------------------------------------------------------
    const speed = this.speed;
    let want = -clamp(c.steer, -1, 1) * spec.steering.maxAngle;
    if (this.assists.stability > 0 && this.u > 6) {
      // Forgiving slides: blend in counter-steer toward the direction of travel.
      const excess = this.slipAngle, dead = 0.05;
      if (Math.abs(excess) > dead) want += (excess - Math.sign(excess) * dead) * this.assists.stability * 0.85;
    }
    want = clamp(want, -spec.steering.maxAngle, spec.steering.maxAngle);
    this.steerAngle += clamp(want - this.steerAngle, -7 * dt, 7 * dt);

    // --- gearbox and engine --------------------------------------------------------
    const driven = this.drivenSpeed, gb = this.gearbox;
    const drivenSlip = Math.max(...(spec.drive.frontShare > 0.5 ? [w[0].kappa, w[1].kappa] : [w[2].kappa, w[3].kappa]));
    gb.update(dt, driven, c.throttle, c.brake, drivenSlip, Math.abs(this.ay) / G);
    let throttle = clamp(c.throttle, 0, 1);
    if (gb.shifting) {
      const up = gb.target > gb.gear;
      const matched = gb.rpmIn(gb.target, driven);
      throttle = up ? 0 : clamp((matched - this.rpm) / 900, 0, 0.9); // downshift blip
    }
    if (this.assists.tc && gb.gear !== 0) {
      // A tire that is already busy cornering has less left to drive with, so the slip allowed shrinks with it.
      const a = spec.drive.frontShare > 0.5 ? 0 : 2, busy = Math.max(Math.abs(w[a].tan), Math.abs(w[a + 1].tan)) / t.peakAngle;
      const over = clamp((drivenSlip - t.peakSlip * Math.max(0.3, Math.sqrt(Math.max(0, 1.2 - busy * busy)))) * 11, 0, 0.94);
      this.tcCut += (over - this.tcCut) * Math.min(1, dt * 40);
      throttle *= 1 - this.tcCut;
    } else this.tcCut = 0;
    this.throttleOpen += (throttle - this.throttleOpen) * Math.min(1, dt * 28);

    const e = spec.engine, tb = spec.turbo;
    const spool = clamp((this.rpm - tb.spoolRpm) / (tb.fullRpm - tb.spoolRpm), 0, 1);
    const boostTarget = tb.maxBoost * spool * spool * (3 - 2 * spool) * this.throttleOpen;
    if (this.throttleOpen < 0.15 && this.boost > 0.28) { this.blowOff = Math.max(this.blowOff, this.boost); }
    this.boost += (boostTarget - this.boost) * Math.min(1, dt / (boostTarget > this.boost ? tb.spoolTime * (1.6 - spool * 0.8) : tb.decay));
    if (this.rpm > e.limiter) this.limiterCut = 0.045;
    this.limiterCut = Math.max(0, this.limiterCut - dt);
    const fuel = this.limiterCut > 0 ? 0 : 1;
    const idleAssist = clamp((e.idle - this.rpm) / 250, 0, 1) * 0.6;
    const pull = lookup(e.curve, this.rpm) * (1 + tb.gain * this.boost) * Math.max(this.throttleOpen, idleAssist) * fuel;
    const drag = e.friction * (0.55 + this.rpm / e.redline) * (1 - 0.55 * this.throttleOpen);
    this.engineTorque = pull - drag;

    const ratio = gb.shifting ? 0 : gb.ratio();
    let engage = 1 - c.clutch;
    if (this.assists.autoClutch) {
      // Slip the clutch from rest, never stall.
      const launch = clamp((this.rpm - e.idle * 0.95) / (e.idle * 1.4), 0, 1);
      const gearRpm = Math.abs(driven * ratio) * 9.5493;
      const rolling = gearRpm > e.idle * 1.15;
      engage = Math.min(engage, rolling ? 1 : launch * Math.max(0.15, this.throttleOpen));
      if (c.handbrake > 0.5 && speed > 3) engage = 0; // handbrake turns: clutch in
      const since = gb.sinceShift - spec.gearbox.shiftTime;
      if (since < 0.14) engage *= clamp(since / 0.14, 0.12, 1);
    }
    if (ratio === 0) engage = 0;
    this.clutchEngaged = engage;
    const omegaE = this.rpm / 9.5493, omegaG = driven * ratio;
    const capacity = 620 * engage;
    const stiffness = Math.min(60, e.inertia / dt * 0.6);
    const clutchTorque = clamp((omegaE - omegaG) * stiffness, -capacity, capacity);
    this.rpm = clamp((omegaE + (this.engineTorque - clutchTorque) / e.inertia * dt) * 9.5493, 0, e.limiter * 1.12);
    this.stalled = !this.assists.autoClutch && this.rpm < e.idle * 0.35;
    if (this.rpm < e.idle * 0.5) this.rpm = Math.min(e.idle * 0.5, this.rpm + 2000 * dt); // self-restart
    const axleTorque = clutchTorque * ratio * spec.gearbox.efficiency;
    this.oilTemp += ((74 + 38 * (this.rpm / e.redline) * (0.4 + 0.6 * this.throttleOpen)) - this.oilTemp) * dt / 45;
    this.oilPressure += ((0.9 + 4.9 * clamp(this.rpm / 5200, 0, 1) - (this.oilTemp - 80) * 0.012) - this.oilPressure) * dt * 6;

    // --- suspension: each corner is a spring, damper and share of an anti-roll bar --
    const down = G * Math.cos(road.grade) + road.kv * this.u * this.u;
    let sumFz = 0, mPitch = 0, mRoll = 0;
    const comp = [0, 0, 0, 0], rate = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const front = i < 2, left = i % 2 === 0;
      const lx = front ? lf : -lr, ly = (left ? 1 : -1) * (front ? spec.trackFront : spec.trackRear) / 2;
      // pitch + = nose down, roll + = left side down
      const wd = road.d + ly * Math.cos(this.yaw - road.h) + lx * Math.sin(this.yaw - road.h);
      const off = Math.abs(wd) - (road.halfWidth - 0.05);
      w[i].surface = clamp(off * 3, 0, 1);
      const bump = roughness(road.s + lx, wd, w[i].surface);
      const cNew = -this.heave + this.pitch * lx + this.roll * ly + bump;
      comp[i] = cNew; rate[i] = -this.heaveV + this.pitchV * lx + this.rollV * ly + (bump - (w[i] as any).bump0 || 0) / dt * 0.35;
      (w[i] as any).bump0 = bump;
    }
    const staticF = spec.mass * G * lr / spec.wheelbase / 2, staticR = spec.mass * G * lf / spec.wheelbase / 2;
    for (let i = 0; i < 4; i++) {
      const front = i < 2, other = i ^ 1, left = i % 2 === 0;
      const lx = front ? lf : -lr, ly = (left ? 1 : -1) * (front ? spec.trackFront : spec.trackRear) / 2;
      const f = (front ? staticF : staticR) + (front ? susp.kFront : susp.kRear) * comp[i]
        + (front ? susp.cFront : susp.cRear) * clamp(rate[i], -1.2, 1.2) + (front ? susp.arbFront : susp.arbRear) * (comp[i] - comp[other]);
      w[i].load = Math.max(0, f); w[i].compression = comp[i];
      sumFz += w[i].load; mPitch -= w[i].load * lx; mRoll -= w[i].load * ly;
    }

    // --- brakes and driveline split -------------------------------------------------
    const fs = spec.drive.frontShare;
    const lsdTorque = (a: number, b: number, share: number) => {
      if (share <= 0) return 0;
      const cap = spec.drive.lsdPreload + Math.abs(axleTorque) * share * spec.drive.lsd;
      return clamp((a - b) * 90, -cap, cap);
    };
    const tF = lsdTorque(w[0].omega, w[1].omega, fs), tR = lsdTorque(w[2].omega, w[3].omega, 1 - fs);
    const drive = [axleTorque * fs / 2 - tF, axleTorque * fs / 2 + tF, axleTorque * (1 - fs) / 2 - tR, axleTorque * (1 - fs) / 2 + tR];
    this.absActive = false;

    // --- tires ------------------------------------------------------------------------
    let Fx = 0, Fy = 0, Mz = 0;
    const wetMu = wetShare(t.wetGrip, this.wet);
    // Reflected inertia keeps the driven wheels stable against the engine.
    const refl = e.inertia * ratio * ratio * engage / 2;
    for (let i = 0; i < 4; i++) {
      const wh = w[i], front = i < 2, left = i % 2 === 0;
      const lx = front ? lf : -lr, ly = (left ? 1 : -1) * (front ? spec.trackFront : spec.trackRear) / 2;
      let delta = 0;
      if (front) {
        const inner = this.steerAngle > 0 === left;
        delta = this.steerAngle * (inner ? 1 + 0.12 * spec.steering.ackermann * Math.min(1, Math.abs(this.steerAngle) * 3) : 1);
      }
      wh.angle = delta;
      const vx = this.u - this.r * ly, vy = this.v + this.r * lx;
      const cd = Math.cos(delta), sd = Math.sin(delta);
      const wx = vx * cd + vy * sd, wy = -vx * sd + vy * cd;
      const ref = Math.max(Math.abs(wx), 2.2);
      const kss = clamp((wh.omega * spec.tireRadius - wx) / ref, -3, 3), tss = clamp(-wy / ref, -4, 4);
      const lag = Math.min(1, ref / t.relaxation * dt);
      const lagY = Math.min(1, ref / (t.relaxation * 1.5) * dt);
      wh.kappa += (kss - wh.kappa) * lag; wh.tan += (tss - wh.tan) * lagY;
      const k = wh.kappa + (kss - wh.kappa) * 0.06;
      const sx = k / t.peakSlip, sy = wh.tan / t.peakAngle;
      const rho = Math.hypot(sx, sy) + 1e-6;
      const base = front ? staticF : staticR;
      const mu = (front ? t.muFront : t.muRear) * wetMu * (1 - 0.24 * wh.surface) * (1 - t.loadSensitivity * (wh.load / base - 1));
      const F = Math.max(0.3, mu) * wh.load * gripCurve(rho, t.slide);
      wh.fx = F * sx / rho; wh.fy = F * sy / rho; wh.sat = rho;

      // wheel spin
      let brake = c.brake * spec.brakes.max * (front ? spec.brakes.bias : 1 - spec.brakes.bias) / 2;
      if (this.assists.abs && c.brake > 0 && wx > 3) {
        const lock = clamp((-k - t.peakSlip * 1.05) * 9, 0, 0.9);
        if (lock > 0.15) this.absActive = true;
        brake *= 1 - lock;
      }
      if (!front) brake += c.handbrake * spec.brakes.handbrake / 2 * 1.6;
      const inertia = spec.wheelInertia + (front ? (fs > 0 ? refl * fs : 0) : (fs < 1 ? refl * (1 - fs) : 0));
      let om = wh.omega + (drive[i] - wh.fx * spec.tireRadius) / inertia * dt;
      const bd = (brake + 4) / inertia * dt;
      wh.locked = brake > 50 && Math.abs(om) <= bd;
      om = Math.abs(om) <= bd ? 0 : om - Math.sign(om) * bd;
      wh.omega = om;

      const bx = wh.fx * cd - wh.fy * sd, by = wh.fx * sd + wh.fy * cd;
      Fx += bx; Fy += by; Mz += by * lx - bx * ly;
    }

    // --- body -----------------------------------------------------------------------
    const aero = spec.aero.drag * this.u * Math.abs(this.u) + 0.012 * spec.mass * G * Math.sign(this.u) * Math.min(1, Math.abs(this.u));
    const rel = this.yaw - road.h;
    const gLong = -G * Math.sin(Math.atan(road.grade)), gLat = G * Math.sin(road.bank); // bank + = left side lower
    const gu = gLong * Math.cos(rel) + gLat * Math.sin(rel), gv = gLat * Math.cos(rel) - gLong * Math.sin(rel);
    const axT = (Fx - aero) / spec.mass, ayT = Fy / spec.mass;
    this.ax += (axT - this.ax) * Math.min(1, dt * 30); this.ay += (ayT - this.ay) * Math.min(1, dt * 30);
    this.u += (axT + gu + this.r * this.v) * dt;
    this.v += (ayT + gv - this.r * this.u) * dt;
    this.r += Mz / spec.yawInertia * dt;
    if (this.assists.stability > 0 && speed > 6) {
      // Stability control: about what one braked front wheel can do, and only once the tail is past a normal cornering angle.
      const slip = this.slipAngle, excess = Math.abs(slip) - 0.09, over = this.r - ayT / Math.max(8, speed);
      if (excess > 0 && c.handbrake < 0.3) this.r += clamp(Math.sign(slip) * excess * 14 - over * 2.5, -2.4, 2.4) * this.assists.stability * dt;
    }
    if (speed < 0.6 && (c.brake > 0.05 || c.handbrake > 0.05)) { const q = Math.max(0, 1 - dt * 25); this.u *= q; this.v *= q; this.r *= q; }

    // Tire forces act at the ground, the CG sits above: pitch and roll moments.
    const hcg = spec.cgHeight;
    mPitch += -Fx * hcg * (1 - susp.antiPitch); mRoll += -(-Fy) * hcg * -1;
    this.heaveV += (sumFz / spec.mass - down) * dt; this.heave += this.heaveV * dt;
    this.pitchV += mPitch / spec.pitchInertia * dt; this.pitch += this.pitchV * dt;
    this.rollV += mRoll / spec.rollInertia * dt; this.roll += this.rollV * dt;
    this.heave = clamp(this.heave, -0.12, 0.12); this.pitch = clamp(this.pitch, -0.12, 0.12); this.roll = clamp(this.roll, -0.16, 0.16);

    this.yaw += this.r * dt;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.x += (this.u * sy + this.v * cy) * dt; this.z += (this.u * cy - this.v * sy) * dt;
    this.distance += Math.abs(this.u) * dt;
    this.collide(dt);
  }

  /** One solid contact: n points out of the obstacle, p is the touching point, other is the obstacle's velocity. Returns the hit speed. */
  hit(nx: number, nz: number, depth: number, px: number, pz: number, ox = 0, oz = 0, share = 1): number {
    this.x += nx * depth * share; this.z += nz * depth * share; const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), rx = px - this.x, rz = pz - this.z;
    let vx = this.u * sy + this.v * cy, vz = this.u * cy - this.v * sy; const cx = vx + this.r * rz - ox, cz = vz - this.r * rx - oz, vn = cx * nx + cz * nz; // yaw rate + turns forward toward +x
    if (vn >= 0) return 0; const arm = rz * nx - rx * nz, inv = 1 / this.spec.mass + arm * arm / (this.spec.yawInertia * 1.6), j = -1.2 * vn / inv * share, tx = -nz, tz = nx, vt = cx * tx + cz * tz, jt = Math.max(-0.22 * j, Math.min(0.22 * j, -vt * this.spec.mass * 0.25)), ta = rz * tx - rx * tz;
    vx += (nx * j + tx * jt) / this.spec.mass; vz += (nz * j + tz * jt) / this.spec.mass; this.r += (arm * j + ta * jt) / (this.spec.yawInertia * 1.6); this.r = clamp(this.r, -3, 3);
    this.u = vx * sy + vz * cy; this.v = vx * cy - vz * sy; if (-vn > 0.5) { this.impact = Math.max(this.impact, -vn); this.impactSide = Math.sign(-(nx * cy - nz * sy)); } this.scrape = Math.max(this.scrape, Math.min(1, Math.abs(this.u) / 25)); return -vn;
  }

  /** Guard rails and walls follow the road edge, so contact is solved in road space. */
  private collide(dt: number) {
    const { spec, road } = this;
    this.track.locate(this.x, this.z, road.s, road);
    this.scrape *= Math.max(0, 1 - dt * 12);
    const rel = this.yaw - road.h, len = spec.wheelbase / 2 + 0.75;
    const reach = Math.abs(Math.cos(rel)) * spec.halfWidth + Math.abs(Math.sin(rel)) * len;
    const limit = road.halfWidth + 0.62 - reach;
    const over = Math.abs(road.d) - limit;
    // Blocks at both ends of the road.
    if (!this.track.closed && (road.s <= 2 || road.s >= this.track.length - 6)) { const q = Math.max(0, 1 - 4 * dt); this.u *= q; this.v *= q; }
    this.track.solve?.(this, dt);
    if (over <= 0 || this.track.barrier && !this.track.barrier(road, Math.sign(road.d))) return;
    const side = Math.sign(road.d);
    const nx = Math.cos(road.h) * side, nz = -Math.sin(road.h) * side;
    this.x -= nx * over; this.z -= nz * over;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let vx = this.u * sy + this.v * cy, vz = this.u * cy - this.v * sy;
    const vn = vx * nx + vz * nz;
    if (vn > 0) {
      const tx = Math.sin(road.h), tz = Math.cos(road.h);
      let vt = vx * tx + vz * tz;
      if (vn > 0.5) { this.impact = Math.max(this.impact, vn); this.impactSide = side; }
      vt *= 1 - Math.min(0.35, vn * 0.022) - Math.min(0.02, dt * 0.35);
      const bounce = -vn * 0.18;
      vx = tx * vt + nx * bounce; vz = tz * vt + nz * bounce;
      this.u = vx * sy + vz * cy; this.v = vx * cy - vz * sy;
      // The rail turns the nose back along the road instead of spinning the car.
      this.r += clamp(-Math.sin(rel) * vn * 0.55, -1.2, 1.2) - this.r * 0.25;
    }
    this.scrape = Math.max(this.scrape, Math.min(1, Math.abs(this.u) / 25));
  }
}
