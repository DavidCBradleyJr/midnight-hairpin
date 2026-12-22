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
/** Someone to race: a car, the person driving it, and their clock. */
export class Unit {
  readonly surface = new Surface(); readonly car: Vehicle; driver!: Driver; timer: Timer | null = null; trace: Trace | null = null; jam = Infinity;
  constructor(readonly rival: Rival, readonly index: number) { this.car = new Vehicle(rival.car, this.surface); }
  /** As something solid at the roadside. */
  get mover(): Mover { const c = this.car; return { x: c.x, z: c.z, y: this.surface.y, h: c.yaw, len: c.spec.wheelbase / 2 + 0.72, half: c.spec.halfWidth, vx: Math.sin(c.yaw) * c.u, vz: Math.cos(c.yaw) * c.u, bumped: 0, pushX: 0, pushZ: 0 }; }
  /** Both cars of a pair share the course but not the line. */
  enter(race: Race, lines: Line | null = null) {
    const st = this.index ? { ...this.rival.style, corner: this.rival.style.corner * 0.96, wander: this.rival.style.wander + 0.25 } : this.rival.style; const line = lines ?? new Line(race.road, st, this.rival.car.halfWidth, this.rival.mu, race.start - 80, race.finish + 400); this.driver = new Driver(this.car, line, st, 1.7 + this.index); if (!race.road.closed) this.driver.end = Math.min(race.finish + 260, race.road.length - 14) - this.index * 9; this.driver.recover = (p, d) => setOn(this.car, race, p.s, d, 4);
    this.timer = new Timer(race.start, race.splits, race.finish, race.start); this.trace = new Trace(race.start); return line;
  }
  private seen: { gap: number; d: number; half: number; v: number }[] = []; private lane = 0;
  /** Look down the course for other cars, pick a clear lane past them, or slow down behind them. */
  mind(movers: Mover[]) {
    const { car, driver: { on, line } } = this, road = line.road, see = 20 + car.u * 2.6, sy = Math.sin(car.yaw), cy = Math.cos(car.yaw), L = this.seen; L.length = 0; let limit = Infinity;
    for (const m of movers) { const dx = m.x - car.x, dz = m.z - car.z, f = dx * sy + dz * cy; if (f < -5 || f > see || Math.abs(m.y - this.surface.y) > 3) continue; const v = m.vx * sy + m.vz * cy, t = Math.max(0, Math.min(2.5, (f - 4) / Math.max(4, car.u - v))), p = road.locate(m.x, m.z, Math.min(road.length - 1, on.s + Math.max(0, f)), pt), drift = m.vx * Math.cos(p.h) - m.vz * Math.sin(p.h), d = p.d + drift * t; if (Math.min(Math.abs(p.d), Math.abs(d)) > p.halfWidth + 2) continue; const q = Math.abs(drift); L.push({ gap: f, d, half: m.half + car.spec.halfWidth + 0.65 + Math.min(2.4, q * 0.35), v }); }
    if (!L.length) { this.lane = 0; this.driver.dodge = 0; return limit; }
    const n = road.n, room = Math.max(0.5, road.halfWidth[Math.min(n - 1, Math.round(on.s + 12))] - car.spec.halfWidth - 0.2), base = line.d[Math.min(n - 1, Math.round(on.s + 15))]; let best = 1e9, pick = this.lane; const tryAt = (d: number) => { if (Math.abs(d) > room) return; let c = Math.abs(d - base) * 0.6 + Math.abs(d - on.d) * 0.5 + Math.abs(d - base - this.lane) * 0.6; for (const m of L) if (Math.abs(m.d - d) < m.half - 0.02) c += 30 + 900 / Math.max(6, m.gap); else if ((m.d - on.d) * (m.d - d) < 0 && m.gap < 8 + Math.max(0, car.u - m.v) * 0.9) c += 60; if (c < best) { best = c; pick = d - base; } };
    tryAt(base); for (const m of L) { tryAt(m.d + m.half); tryAt(m.d - m.half); } this.lane = pick; this.driver.dodge = pick;
    for (const m of L) if (m.gap > 2 && Math.abs(m.d - (base + pick)) < m.half - 0.02 || m.gap > 2 && m.gap < 7 + Math.max(0, car.u - m.v) * 0.6 + Math.max(0, car.u - m.v) ** 2 / 17 && Math.abs(m.d - on.d) < m.half - 0.35) limit = Math.min(limit, Math.sqrt(Math.max(0, m.v) ** 2 + 11 * Math.max(0, m.gap - 7)));
    return limit;
  }
}
