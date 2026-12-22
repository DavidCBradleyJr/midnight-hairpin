import { Vehicle } from '../physics/vehicle';
import { Driver, Line } from '../physics/driver';
import { Surface, type Mover } from '../world/surface';
import { newPoint } from '../world/road';
import type { Rival } from '../data/rivals';
import { Timer, Trace } from './race';
import type { Race } from './course';

const pt = newPoint(), spot = { x: 0, y: 0, z: 0 };
/** Puts a car on a course at (s, d), on whichever level the course runs there. */
export function setOn(car: Vehicle, race: Race, s: number, d: number, speed: number) { const p = race.road.at(s, pt), h = p.h, y = p.y; race.road.place(s, d, spot); const f = car.track as Surface; f.drop(spot.x, spot.z, y); if (race.way && !f.way) { race.way.road.locate(spot.x, spot.z, -1, pt); f.set(race.way, pt.s); } car.placeAt(spot.x, spot.z, h, speed); }
/** A car as something solid. */
export const moverOf = (c: Vehicle, y: number): Mover => ({ x: c.x, z: c.z, y: y, h: c.yaw, len: c.spec.wheelbase / 2 + 0.72, half: c.spec.halfWidth, vx: Math.sin(c.yaw) * c.u, vz: Math.cos(c.yaw) * c.u, bumped: 0, pushX: 0, pushZ: 0 });
/** Someone to race: a car, the person driving it, and their clock. */
export class Unit {
  readonly surface = new Surface(); readonly car: Vehicle; driver!: Driver; timer: Timer | null = null; trace: Trace | null = null; jam = Infinity;
  constructor(readonly rival: Rival, readonly index: number) { this.car = new Vehicle(rival.car, this.surface); }
  /** As something solid at the roadside. */
  get mover(): Mover { return moverOf(this.car, this.surface.y); }
  /** Both cars of a pair share the course but not the line. */
  enter(race: Race, lines: Line | null = null) {
    const st = this.index ? { ...this.rival.style, corner: this.rival.style.corner * 0.96, wander: this.rival.style.wander + 0.25 } : this.rival.style; const line = lines ?? new Line(race.road, st, this.rival.car.halfWidth, this.rival.mu, race.start - 80, race.finish + 400); this.driver = new Driver(this.car, line, st, 1.7 + this.index); if (!race.road.closed) this.driver.end = Math.min(race.finish + 260, race.road.length - 14) - this.index * 9; this.driver.recover = (p, d) => setOn(this.car, race, p.s, d, 4);
    this.timer = new Timer(race.start, race.splits, race.finish, race.start); this.trace = new Trace(race.start); return line;
  }
  readonly seen: Minder['seen'] = [];
  mind(movers: Mover[]) { return mind(this, movers); }
}
/** A driver on a course who has to share it. */
export interface Minder { car: Vehicle; driver: Driver; surface: { y: number }; seen: { gap: number; d: number; half: number; v: number; drift: number }[] }
/** Look down the course for other cars, pick a clear lane past them, or slow down behind them. */
export function mind(me: Minder, movers: Mover[]) {
  const { car, driver: { on, line } } = me, road = line.road, see = 20 + car.u * 2.6, sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), L = me.seen; L.length = 0; let limit = Infinity;
  for (const m of movers) { const dx = m.x - car.x, dz = m.z - car.z, f = dx * sy + dz * cy; if (f < -5 || f > see || Math.abs(m.y - me.surface.y) > 3) continue; const v = m.vx * sy + m.vz * cy, t = Math.max(0, Math.min(2.5, (f - 4) / Math.max(4, car.u - v))), p = road.locate(m.x, m.z, Math.min(road.length - 1, on.s + Math.max(0, f)), pt), drift = m.vx * Math.cos(p.h) - m.vz * Math.sin(p.h), d = p.d + drift * t; if (Math.min(Math.abs(p.d), Math.abs(d)) > p.halfWidth + 2) continue; const q = Math.abs(drift); L.push({ gap: f, d, half: m.half + car.spec.halfWidth + 0.5 + Math.min(2.4, q * 0.35), v, drift: q }); }
  if (!L.length) { me.driver.lane = null; return limit; }
  const n = road.n, u = car.u, d = line.d, was = me.driver.lane, ideal = (q: number) => d[Math.max(0, Math.min(n - 1, Math.round(q)))];
  // how far along the course we meet each of them, and whether the racing line is clear there
  const meet = (m: { gap: number; v: number }) => on.s + Math.min(see, Math.max(0, m.gap) * u / Math.max(4, u - m.v)), hit = (m: { gap: number; d: number; half: number; v: number }, at: number) => Math.abs(m.d - at) < m.half - 0.02;
  let straight = true; for (let q = 0; q < 60; q += 4) if (Math.abs(road.k[Math.min(n - 1, Math.round(on.s + q))]) > 0.015) straight = false;
  // moving over takes time: is there a car between here and there that we would reach first?
  const through = (m: { gap: number; d: number; v: number; drift: number }, at: number) => m.gap > 5 && m.drift < 1.5 && Math.abs(m.v) > 2 && straight && (m.d - on.d) * (m.d - at) < 0 && m.gap < 8 + Math.max(0, u - m.v) * (0.5 + Math.abs(at - on.d) / 4);
  const room = Math.max(0.5, road.halfWidth[Math.min(n - 1, Math.round(on.s + 12))] - car.spec.halfWidth - 0.2), free = L.every(m => !(m.v < -3 && m.gap > 6 && ideal(meet(m)) < m.d) && !hit(m, ideal(meet(m))) && !(m.gap < 9 && hit(m, ideal(on.s + 15))) && !through(m, ideal(on.s + 15)));
  let lane: number | null = null;
  if (!free) {
    let best = 1e9; const base = ideal(on.s + 15), from = was ?? base;
    const tryAt = (at: number) => { if (Math.abs(at) > room) return; let c = Math.abs(at - base) * 0.6 + Math.abs(at - on.d) * 0.5 + Math.abs(at - from) * 1.6; for (const m of L) if (m.v < -3 && m.gap > 0 && at < m.d) c += 45; else if (hit(m, at)) c += 30 + 900 / Math.max(6, m.gap); else if (through(m, at)) c += 60; if (c < best) { best = c; lane = at; } };
    tryAt(base); tryAt(from); for (const m of L) { tryAt(m.d + m.half); tryAt(m.d - m.half); }
  }
  me.driver.lane = lane;
  // leave something in hand in a bend with company
  if (L.some(m => m.gap > -4 && m.gap < 25 + (u - m.v) * 1.6)) limit = Math.min(limit, line.v[Math.max(0, Math.min(n - 1, Math.round(on.s + u * 0.4)))] * 0.93);
  for (const m of L) { const close = Math.max(0, u - m.v); if (m.gap > 2 && (hit(m, lane ?? ideal(meet(m)))) || m.gap > 2 && m.gap < 7 + close * 0.6 + close * close / 14 && Math.abs(m.d - on.d) < m.half - 0.35) limit = Math.min(limit, Math.max(0, m.v) + Math.sqrt(13 * Math.max(0, m.gap - 7))); }
  return limit;
}
