import { newPoint, type RoadPoint } from './road';
import * as C from './city';
import type { Track, Vehicle } from '../physics/vehicle';

/** Anything a car can bump into that also moves. */
export interface Mover { x: number; z: number; y: number; h: number; len: number; half: number; vx: number; vz: number; bumped: number; pushX: number; pushZ: number }
const p2 = newPoint(), g = { u: 0, v: 0 }, corner = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** The whole city as one drivable surface. Each car owns one, because it remembers which level the car is on. */
export class Surface implements Track {
  way: C.Way | null = null; y = 0; ground = 0; movers: Mover[] = []; readonly length = Infinity; readonly closed = true; hint = 0; /** Blocks solid at street level only. */ private tick = 0;
  at(_s: number, out: RoadPoint) { return out; }
  /** Put the car on a given way, or on the street when `way` is null. */
  set(way: C.Way | null, s = 0, y?: number) { this.way = way; this.hint = s; this.y = y ?? (way ? way.road.at(s, p2).y : 0); }
  /** Finds the right level for a spot on the map; `near` is a height to prefer. */
  drop(x: number, z: number, near = -1e9) { this.way = null; this.y = near > -1e8 ? near : C.land(x, z); if (near > -1e8 || !C.inCity(x, z)) this.pick(x, z, near > -1e8 ? 2.5 : 1e9); }
  private pick(x: number, z: number, tol: number) {
    let best = 1e9, bw: C.Way | null = null, bs = 0;
    C.waysNear(x, z, (w, i) => { if (Math.abs(w.road.y[i] - this.y) > tol + 5) return; const p = w.road.locate(x, z, i, p2); if (p.s < 0.2 || p.s > w.road.length - 0.2) return; const over = Math.abs(p.d) - p.halfWidth, dy = Math.abs(p.y - Math.tan(p.bank) * p.d - this.y); if (over < 0.4 && dy < tol) { const c = dy + (w === this.way ? 0.3 : 0) + Math.max(0, over) * 3; if (c < best) { best = c; bw = w; bs = p.s; } } });
    if (bw) { this.way = bw; this.hint = bs; } return !!bw;
  }
  locate(x: number, z: number, _hint: number, out: RoadPoint): RoadPoint {
    this.tick++;
    if (this.way) {
      const r = this.way.road; r.locate(x, z, this.hint, out); const ended = !r.closed && (out.s <= 0.3 || out.s >= r.length - 0.3), off = Math.abs(out.d) - out.halfWidth;
      if (ended || off > 0.15) { const was = this.way, y = out.y; if (ended || !this.wall(was, out.s, out.d) || off > 3) { this.way = null; this.y = y; if (!this.pick(x, z, 1.6)) { this.way = null; const gy = C.rawLand(x, z); if (gy < y - 2.2 && !ended) { this.way = was; } } if (this.way) { if (this.way !== was) this.way.road.locate(x, z, this.hint, out); this.hint = out.s; this.y = out.y; return out; } } }
      if (this.way) { this.hint = out.s; this.y = out.y - Math.tan(out.bank) * out.d; return out; }
    } else if (this.tick % 5 === 0) { // step up onto a ramp or a hill road where it meets the street
      let up: C.Way | null = null, us = 0; C.waysNear(x, z, (w, i) => { if (w.kind === 'express' || Math.abs(w.road.y[i] - this.y) > 6) return; const p = w.road.locate(x, z, i, p2); if (p.s > 0.6 && p.s < w.road.length - 0.6 && Math.abs(p.d) < p.halfWidth && Math.abs(p.y - this.y) < 0.55 && (w.kind === 'hill' || p.y - C.rawLand(x, z) > 0.05)) { up = w; us = p.s; return true; } });
      if (up) { this.way = up; this.hint = us; (up as C.Way).road.locate(x, z, us, out); this.y = out.y; return out; }
    }
    const e = 1.2, y = C.rawLand(x, z); this.y = y; out.x = x; out.z = z; out.y = y; out.h = 0; out.k = out.kv = 0; out.d = 0; out.s = z + 20000; out.halfWidth = 1e6; out.grade = (C.rawLand(x, z + e) - y) / e; out.bank = -Math.atan((C.rawLand(x + e, z) - y) / e); return out;
  }
  /** Same answer as locate, for drawing: never changes which level the car is on. */
  probe(x: number, z: number, out: RoadPoint): RoadPoint {
    if (this.way) { const r = this.way.road; r.locate(x, z, this.hint, out); out.y -= Math.tan(out.bank) * out.d; return out; }
    const e = 1.2, y = C.rawLand(x, z); out.x = x; out.z = z; out.y = y; out.h = out.d = 0; out.halfWidth = 1e6; out.grade = (C.rawLand(x, z + e) - y) / e; out.bank = -Math.atan((C.rawLand(x + e, z) - y) / e); return out;
  }
  /** Nearest proper lane to a car, facing the way it was going. */
  lane(x: number, z: number, h: number): { x: number; y: number; z: number; h: number; way: C.Way | null; s: number } {
    if (this.way) { const w = this.way, p = w.road.locate(x, z, this.hint, p2), fwd = w.oneWay || Math.cos(h - p.h) >= 0, s = Math.max(8, Math.min(w.road.length - 8, p.s)), q = w.road.at(s, p2), d = w.kind === 'ramp' ? 0 : q.halfWidth * (fwd ? 0.5 : -0.5), o = { x: 0, y: 0, z: 0 }; const hh = q.h; w.road.place(s, d, o); return { ...o, h: hh + (fwd ? 0 : Math.PI), way: w, s }; }
    const c = C.toGrid(x, z, g), u = c.u, v = c.v; let best = 1e9, out = { x, y: 0, z, h, way: null as C.Way | null, s: 0 };
    for (const axis of [0, 1] as const) { const across = axis ? v : u, along = axis ? u : v, i0 = Math.round(across / C.PITCH); for (let i = i0 - 4; i <= i0 + 4; i++) for (const t of [along, along + 60, along - 60]) { const hw = C.streetWidth(axis, i, C.below(t, axis ? 0 : 1)); if (!hw) continue; const L = C.line(i, axis), d = Math.abs(L - across) + Math.abs(t - along) + (hw < 5 ? 40 : 0); if (d > best) continue; const q = C.axes(axis ? t : L, axis ? L : t), dx = axis ? q.ux : q.vx, dz = axis ? q.uz : q.vz, dir = dx * Math.sin(h) + dz * Math.cos(h) >= 0 ? 1 : -1, off = hw * 0.5, w = axis ? C.toWorld(t, L - dir * off) : C.toWorld(L + dir * off, t); best = d; out = { x: w.x, y: C.rawLand(w.x, w.z), z: w.z, h: Math.atan2(dx * dir, dz * dir), way: null, s: 0 }; } }
    return out;
  }
  private wall(w: C.Way, s: number, d: number) { return !w.open[d > 0 ? 0 : 1][Math.max(0, Math.min(w.road.n - 1, Math.round(s)))]; }
  barrier(road: RoadPoint, side: number) { return !!this.way && this.wall(this.way, road.s, side); }
  solve(car: Vehicle, dt: number) {
    const L = car.spec.wheelbase / 2 + 0.72, W = car.spec.halfWidth, sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
    for (const m of this.movers) { if (Math.abs(m.y - this.y) > 2.5) continue; const dx = car.x - m.x, dz = car.z - m.z; if (dx * dx + dz * dz > 60) continue; box(car, m, L, W); }
    if (this.way) { // the divider on a two-way deck
      const r = car.road; if (this.way.road.median) { const rel = car.yaw - r.h, reach = Math.abs(Math.cos(rel)) * W + Math.abs(Math.sin(rel)) * L, over = 0.42 + reach - Math.abs(r.d); if (over > 0) { const q = Math.sign(r.d) || 1, nx = Math.cos(r.h) * q, nz = -Math.sin(r.h) * q; car.hit(nx, nz, Math.min(over, 0.3), car.x - nx * reach + sy * L * Math.sign(Math.cos(rel)) * 0.4, car.z - nz * reach + cy * L * Math.sign(Math.cos(rel)) * 0.4); } }
      return;
    }
    if (this.tick % 2) return; void dt;
    // buildings: test the car's outline against the built-up part of the blocks
    let worst = 0, nx = 0, nz = 0, px = 0, pz = 0; const c0 = C.toGrid(car.x, car.z, g), lot = C.solids.get(C.below(c0.u, 0) + ',' + C.below(c0.v, 1)); if (lot) for (const m of lot) box(car, m, L, W); const ax = C.axes(c0.u, c0.v), u0 = c0.u, v0 = c0.v, det = ax.ux * ax.lu * ax.vz * ax.lv - ax.uz * ax.lu * ax.vx * ax.lv;
    for (const [a, b] of corner) { const ox = sy * L * a + cy * W * b, oz = cy * L * a - sy * W * b, u = u0 + (ox * ax.vz * ax.lv - oz * ax.vx * ax.lv) / det, v = v0 + (oz * ax.ux * ax.lu - ox * ax.uz * ax.lu) / det, c = C.cell(C.below(u, 0), C.below(v, 1)); if (c.zone === 'plaza') continue; if (c.zone === 'void') { const back = Math.hypot(car.x, car.z); if (0.5 > worst) { worst = 0.5; nx = -car.x / back; nz = -car.z / back; px = car.x + ox; pz = car.z + oz; } continue; }
      const q = [u - c.in[0], c.in[1] - u, v - c.in[2], c.in[3] - v]; if (q.some(t => t <= 0)) continue; let k = -1, m = 1e9; q.forEach((t, i) => { if (c.w[i] && t < m) { m = t; k = i; } }); if (k < 0 || m < worst) continue; worst = m; px = car.x + ox; pz = car.z + oz;
      // face normals: +-u faces run along v, +-v faces run along u
      const s = k % 2 ? 1 : -1; if (k < 2) { nx = ax.vz * s; nz = -ax.vx * s; } else { nx = -ax.uz * s; nz = ax.ux * s; } }
    if (worst > 0) car.hit(nx, nz, Math.min(worst, 0.6), px, pz);
    C.pillarsNear(car.x, car.z, p => post(car, p.x, p.z, p.r, L, W));
    // the side of a ramp or deck low enough to hit
    C.waysNear(car.x, car.z, (w, i) => { if (w.kind !== 'ramp' && w.kind !== 'express') return; const p = w.road.locate(car.x, car.z, i, p2), up = p.y - this.y; if (up < 0.6 || up > 3.4 || p.s < 1 || p.s > w.road.length - 1) return; const over = p.halfWidth + 0.6 + W * 0.8 - Math.abs(p.d); if (over > 0 && over < 4) { const q = Math.sign(p.d) || 1; car.hit(Math.cos(p.h) * q, -Math.sin(p.h) * q, Math.min(over, 0.4), car.x, car.z); } });
  }
}
function post(car: Vehicle, x: number, z: number, r: number, L: number, W: number) {
  const dx = x - car.x, dz = z - car.z, sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), f = dx * sy + dz * cy, l = dx * cy - dz * sy, cf = Math.max(-L, Math.min(L, f)), cl = Math.max(-W, Math.min(W, l)), ef = cf - f, el = cl - l, d = Math.hypot(ef, el); if (d >= r) return;
  let nf = ef / (d || 1), nl = el / (d || 1); if (d < 1e-4) { nf = -Math.sign(f) || 1; nl = 0; } car.hit(nf * sy + nl * cy, nf * cy - nl * sy, Math.min(r - d, 0.5), car.x + cf * sy + cl * cy, car.z + cf * cy - cl * sy);
}
/** Oriented boxes: separate along the axis of least overlap. */
function box(car: Vehicle, m: Mover, L: number, W: number) {
  const dx = car.x - m.x, dz = car.z - m.z; let best = 1e9, nx = 0, nz = 0; const A = [[Math.sin(car.yaw), Math.cos(car.yaw), L, W], [Math.sin(m.h), Math.cos(m.h), m.len, m.half]];
  for (const [sx, cz] of A) for (const [ax, az] of [[sx, cz], [cz, -sx]]) { let r = 0; for (const [fx, fz, l, w] of A) r += Math.abs(fx * ax + fz * az) * l + Math.abs(fz * ax - fx * az) * w; const d = dx * ax + dz * az, o = r - Math.abs(d); if (o <= 0) return; if (o < best) { best = o; const s = Math.sign(d) || 1; nx = ax * s; nz = az * s; } }
  const f = -nx, k = -nz, sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), a = f * sy + k * cy, b = f * cy - k * sy, px = car.x + sy * L * Math.sign(a) * (Math.abs(a) > 0.3 ? 1 : 0) + cy * W * Math.sign(b) * (Math.abs(b) > 0.3 ? 1 : 0), pz = car.z + cy * L * Math.sign(a) * (Math.abs(a) > 0.3 ? 1 : 0) - sy * W * Math.sign(b) * (Math.abs(b) > 0.3 ? 1 : 0);
  const v = car.hit(nx, nz, Math.min(best, 0.4), px, pz, m.vx, m.vz, 0.62); if (v > 0.4) { m.bumped = Math.max(m.bumped, v); m.pushX -= nx * v * 0.45; m.pushZ -= nz * v * 0.45; }
}
