import * as C from './city';
import { newPoint } from './road';
import type { Mover } from './surface';

/** One ordinary driver. Streets are followed in grid space, expressways by distance along the deck. */
export interface Agent extends Mover { kind: 0 | 1 | 2; color: number; axis: 0 | 1; line: number; dir: 1 | -1; lane: number; t: number; way: C.Way | null; v: number; want: number; brake: number; stopped: number; /** Seconds spent blocked by other traffic. */ jam: number; turn: { f: number; len: number; k: number; a: [number, number, number]; b: [number, number, number]; next: { axis: 0 | 1; line: number; dir: 1 | -1; lane: number; t: number } } | null; plan: number; pitch: number; ox: number; oz: number; /** Distance from the centre line right now, which trails the lane while changing over. */ off: number; dead: boolean }
export interface Other { x: number; z: number; y: number; speed: number; h: number }
const pt = newPoint(), w = { x: 0, z: 0 }, TAU = Math.PI * 2;
const SEDAN = [0xe9e9e4, 0x15171a, 0x8a9096, 0x5a0f18, 0x1b2c4c, 0xc9c4b8, 0x2f4a3c, 0x6a7078], CAB = [0xf2b400, 0x0c6b45, 0x14161a, 0xe25a14, 0x2456b0];
export const laneCount = (hw: number) => hw > 9 ? 3 : 2;
/** Middle of a lane, measured from the centre line. */
const laneAt = (hw: number, lane: number) => 0.35 + (hw - 0.7) / laneCount(hw) * (lane + 0.5);
export const deckLanes = (hw: number) => hw > 10 ? 3 : 2;
export const deckLaneAt = (hw: number, lane: number) => 1.15 + (hw - 1.15 - (hw > 10 ? 1.2 : 0.7)) / deckLanes(hw) * (lane + 0.5);

export class Traffic {
  agents: Agent[] = []; max = 44; time = 0; private r: () => number; private wait = 0;
  constructor(random: () => number = Math.random) { this.r = random; }
  clear() { this.agents.length = 0; }
  update(dt: number, me: Other, way: C.Way | null, others: Other[]) {
    this.time += dt; for (const a of this.agents) { const d = Math.hypot(a.x - me.x, a.z - me.z); if (d > 520 || a.dead) a.dead = true; } this.agents = this.agents.filter(a => !a.dead);
    this.wait -= dt; if (this.wait <= 0) { this.wait = 0.05; for (let k = 0; k < 3 && this.agents.length < this.max; k++) this.spawn(me, way); }
    for (const a of this.agents) this.drive(a, dt, others);
  }
  private spawn(me: Other, on: C.Way | null, fill = false) {
    const r = this.r, kind = (r() < 0.27 ? 0 : r() < 0.8 ? 1 : 2) as 0 | 1 | 2, base = { x: 0, z: 0, y: 0, h: 0, len: kind === 2 ? 2.36 : 2.3, half: kind === 2 ? 0.92 : 0.84, vx: 0, vz: 0, bumped: 0, pushX: 0, pushZ: 0, kind, color: kind === 0 ? CAB[Math.floor(r() * CAB.length)] : kind === 1 ? SEDAN[Math.floor(r() * SEDAN.length)] : r() < 0.7 ? 0xe9ebe8 : 0x2a4a7a, brake: 0, stopped: 0, jam: 0, turn: null, plan: r(), pitch: 0, ox: 0, oz: 0, off: -1, dead: false };
    let deck: C.Way | null = on?.kind === 'express' ? on : null, s0 = 0; if (deck) { deck.road.locate(me.x, me.z, -1, pt); s0 = pt.s; if (r() < 0.15) deck = null; } else if (r() < 0.2) C.waysNear(me.x + (r() - 0.5) * 100, me.z + (r() - 0.5) * 100, (q, i) => { if (q.kind === 'express') { deck = q; s0 = i; } });
    const gap = (fill ? 40 : 190) + r() * 280; let a: Agent;
    if (deck) { const R = (deck as C.Way).road; let s = s0 + (r() < 0.62 ? 1 : -1) * gap * (Math.cos(R.at(s0, pt).h - me.h) >= 0 ? 1 : -1); if (R.closed) s = (s % R.length + R.length) % R.length; else if (s < 30 || s > R.length - 30) return; const hw = R.at(s, pt).halfWidth, dir = (r() < 0.5 ? 1 : -1) as 1 | -1, lane = Math.floor(r() * deckLanes(hw)), v = 21 + (deckLanes(hw) - 1 - lane) * 2.6 + r() * 3.5; a = { ...base, axis: 0, line: 0, dir, lane, t: s, way: deck, v, want: v }; }
    else { const g = C.toGrid(me.x, me.z), axis = (r() < 0.5 ? 0 : 1) as 0 | 1, S = C.PITCH * C.SUPER, across = axis ? g.v : g.u, along = axis ? g.u : g.v, line = (Math.round(across / S) + (r() < 0.62 ? 0 : r() < 0.5 ? 1 : -1)) * C.SUPER, t = along + (r() < 0.5 ? 1 : -1) * gap, hw = C.streetWidth(axis, line, C.below(t, axis ? 0 : 1)); if (hw < 5) return; const dir = (r() < 0.5 ? 1 : -1) as 1 | -1, lane = Math.floor(r() * (laneCount(hw) - (r() < 0.75 ? 1 : 0))), v = 11.5 + r() * 4.5; a = { ...base, axis, line, dir, lane, t, way: null, v, want: v }; if (!this.fits(a, t - 14, t + 14)) return; }
    this.place(a, 0); if (Math.hypot(a.x - me.x, a.z - me.z) < (fill ? 24 : 165)) return; for (const b of this.agents) if (Math.hypot(a.x - b.x, a.z - b.z) < 14) return; if (a.way?.kind !== 'express' && !C.inCity(a.x, a.z)) return; this.agents.push(a);
  }
  /** Populate at once, after a jump across the map. */
  fill(me: Other, way: C.Way | null) { this.clear(); for (let i = 0; i < 260 && this.agents.length < this.max * 0.85; i++) this.spawn(me, way, true); }
  /** Is the lane clear of ramps coming down beside the street? */
  private fits(a: Agent, t0: number, t1: number, lane = a.lane) { return laneAt(C.lineWidth(a.line), lane) + a.half + 0.2 < C.freeWidth(a.axis, a.line, a.dir, t0, t1); }
  private lateral(a: Agent) { if (a.off < 0) a.off = this.wanted(a); return a.off; }
  private wanted(a: Agent) { if (a.way) return deckLaneAt(a.way.road.halfWidth[0], a.lane); return laneAt(C.lineWidth(a.line), a.lane); }
  private spot(axis: 0 | 1, line: number, dir: 1 | -1, off: number, t: number): [number, number, number] { const L = C.line(line, axis), u = axis ? t : L + dir * off, v = axis ? L - dir * off : t, q = C.axes(u, v); C.toWorld(u, v, w); return [w.x, w.z, Math.atan2((axis ? q.ux : q.vx) * dir, (axis ? q.uz : q.vz) * dir)]; }
  private place(a: Agent, dt: number) {
    const px = a.x, pz = a.z; let x: number, z: number, h: number, y: number;
    if (a.way) { const R = a.way.road; R.at(a.t, pt); const d = a.dir * this.lateral(a); x = pt.x + Math.cos(pt.h) * d; z = pt.z - Math.sin(pt.h) * d; h = pt.h + (a.dir < 0 ? Math.PI : 0); y = pt.y; a.pitch = -Math.atan(pt.grade) * a.dir; }
    else if (a.turn) { const { f, a: p, b: q } = a.turn, k = a.turn.len * a.turn.k, c1x = p[0] + Math.sin(p[2]) * k, c1z = p[1] + Math.cos(p[2]) * k, c2x = q[0] - Math.sin(q[2]) * k, c2z = q[1] - Math.cos(q[2]) * k, g = 1 - f; x = g * g * g * p[0] + 3 * g * g * f * c1x + 3 * g * f * f * c2x + f * f * f * q[0]; z = g * g * g * p[1] + 3 * g * g * f * c1z + 3 * g * f * f * c2z + f * f * f * q[1]; const dx = 3 * g * g * (c1x - p[0]) + 6 * g * f * (c2x - c1x) + 3 * f * f * (q[0] - c2x), dz = 3 * g * g * (c1z - p[1]) + 6 * g * f * (c2z - c1z) + 3 * f * f * (q[1] - c2z); h = Math.atan2(dx, dz); y = C.rawLand(x, z); a.pitch = 0; }
    else { [x, z, h] = this.spot(a.axis, a.line, a.dir, this.lateral(a), a.t); y = C.rawLand(x, z); a.pitch = -Math.atan((C.rawLand(x + Math.sin(h) * 2, z + Math.cos(h) * 2) - y) / 2); }
    a.ox += a.pushX * dt; a.oz += a.pushZ * dt; if (a.stopped <= 0) { const k = Math.exp(-dt * Math.min(0.9, a.v * 0.2)); a.ox *= k; a.oz *= k; } { const m = Math.hypot(a.ox, a.oz); if (m > 2.6) { a.ox *= 2.6 / m; a.oz *= 2.6 / m; } } a.pushX *= Math.exp(-dt * 3); a.pushZ *= Math.exp(-dt * 3); a.x = x + a.ox; a.z = z + a.oz; a.y = y; let dh = h - a.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); a.h = dt ? (a.h + dh * Math.min(1, dt * 9)) % TAU : h; if (dt) { a.vx = (a.x - px) / dt; a.vz = (a.z - pz) / dt; }
  }
  private drive(a: Agent, dt: number, others: Other[]) {
    let go = a.want, room = 1e9, lead = 0; const sh = Math.sin(a.h), ch = Math.cos(a.h), see = 12 + a.v * 2.2;
    const look = (x: number, z: number, y: number, v: number, h: number, half: number) => { const dx = x - a.x, dz = z - a.z; if (Math.abs(dx) + Math.abs(dz) > see * 1.5 || Math.abs(y - a.y) > 3) return; const f = dx * sh + dz * ch, l = dx * ch - dz * sh; if (f < 1 || f > see || Math.abs(l) > half + (half > 1.6 ? 1.3 * Math.abs(Math.sin(h - a.h)) : 0)) return; const g = f - 4.9; if (g < room) { room = g; lead = v * Math.cos(h - a.h); } };
    // cars that block each other in a junction would wait for ever, so after a while they squeeze past one another
    const squeeze = a.jam > 7 && others.every(o => Math.abs(o.x - a.x) + Math.abs(o.z - a.z) > 30); let red = false; if (!squeeze) for (const b of this.agents) if (b !== a) look(b.x, b.z, b.y, b.v, b.h, 1.5); if (squeeze) go = Math.min(go, 3); for (const o of others) look(o.x, o.z, o.y, o.speed, o.h, 1.75);
    if (!a.way && !a.turn) { const S = C.SUPER, L = C.PITCH * S, next = (a.dir > 0 ? Math.floor(a.t / L + 1e-6) + 1 : Math.ceil(a.t / L - 1e-6) - 1) * S, other = (a.axis ? 0 : 1) as 0 | 1, hw = C.streetWidth(other, next, a.line - (a.axis ? 0 : 0)), hw2 = Math.max(hw, C.streetWidth(other, next, a.line - 1)), gap = (next * C.PITCH - a.t) * a.dir - hw2 - 9.4;
      if (hw2 > 0 && gap > -1.5) { const i = a.axis ? next : a.line, j = a.axis ? a.line : next, s = C.signal(i, j, a.axis === 0 ? 1 : 0, this.time); if (s === 2 && gap > -0.5 || s === 1 && gap > a.v * a.v / 7) { red = gap < 90; if (gap < room) { room = gap + 1.2; lead = 0; } }
        if (gap > -0.5 && gap < 26) { const jx = a.x + sh * (gap + hw2 + 9), jz = a.z + ch * (gap + hw2 + 9); for (const o of others) { if (o.speed < 19 || Math.abs(o.y - a.y) > 3) continue; const dx = jx - o.x, dz = jz - o.z, d = Math.hypot(dx, dz), t = d / o.speed; if (t < 4.5 && (dx * Math.sin(o.h) + dz * Math.cos(o.h)) / Math.max(1, d) > 0.8 && Math.abs(Math.sin(o.h - a.h)) > 0.5 && gap + 1.2 < room) { room = gap + 1.2; lead = 0; } } } }
      if (gap < -1.5 && gap > -8 && a.plan < 0.34) { const left = a.plan < 0.2; a.plan = 1; const dir2 = (a.axis === 0 ? (left ? 1 : -1) * a.dir : (left ? -1 : 1) * a.dir) as 1 | -1, lane = left ? laneCount(C.lineWidth(next)) - 1 : 0, off = laneAt(C.lineWidth(next), lane), t1 = C.line(a.line, a.axis) + dir2 * (C.lineWidth(a.line) + 8), seg = C.below(t1, a.axis); if (C.streetWidth(other, next, seg) > 5 && (!left || a.lane === laneCount(C.lineWidth(a.line)) - 1) && laneAt(C.lineWidth(next), lane) + 1.2 < C.freeWidth(other, next, dir2, t1 - 4, t1 + dir2 * 40)) { const b = this.spot(other, next, dir2, off, t1), len = Math.hypot(b[0] - a.x, b[1] - a.z) * 1.12; a.turn = { f: 0, len, k: left ? 0.58 : 0.36, a: [a.x - a.ox, a.z - a.oz, a.h], b, next: { axis: other, line: next, dir: dir2, lane, t: t1 } }; } }
      if (gap < -30) a.plan = Math.min(a.plan, 1); if (gap > 60 && a.plan === 1 && this.r() < dt * 0.2) a.plan = this.r();
      const ahead = a.t + a.dir * 14; if (C.streetWidth(a.axis, a.line, C.below(ahead, a.axis ? 0 : 1)) < 5) { a.dead = true; return; } }
    // move over before a ramp takes the outside lane, or wait for a gap
    if (!a.way && !a.turn) { if (a.lane > 0 && !this.fits(a, a.t - a.dir * 4, a.t + a.dir * (30 + a.v * 3))) { const L = laneAt(C.lineWidth(a.line), a.lane - 1); let clear = true; for (const b of this.agents) if (b !== a && !b.way && b.axis === a.axis && b.line === a.line && b.dir === a.dir && Math.abs(b.off - L) < 2 && Math.abs(b.t - a.t) < 9) clear = false; if (clear) a.lane--; else if (!this.fits(a, a.t, a.t + a.dir * (8 + a.v))) go = Math.min(go, 2); } }
    // keep left for anyone coming up fast behind
    if (!a.turn && a.lane === 0 && (a.way ? deckLanes(a.way.road.halfWidth[0]) : laneCount(C.lineWidth(a.line))) > 1) for (const o of others) { const dx = a.x - o.x, dz = a.z - o.z, f = dx * sh + dz * ch, l = Math.abs(dx * ch - dz * sh); if (o.speed < a.v + 6 || f < (o.speed - a.v) * 2.4 || f > 20 + (o.speed - a.v) * 5 || l > 1.3 + f * 0.02 || Math.abs(o.y - a.y) > 3 || Math.cos(o.h - a.h) < 0.8) continue;
      const L = this.wanted({ ...a, lane: 1 }); let clear = a.way !== null || this.fits(a, a.t - a.dir * 4, a.t + a.dir * (40 + a.v * 4), 1); for (const b of this.agents) if (b !== a && b.way === a.way && b.dir === a.dir && (a.way || b.axis === a.axis && b.line === a.line) && Math.abs(b.off - L) < 2 && Math.abs(b.t - a.t) < 11) clear = false; for (const q of others) { const x = a.x - q.x, z = a.z - q.z, back = x * sh + z * ch, side = x * ch - z * sh; if (q !== o && Math.abs(q.y - a.y) < 3 && back > -8 && back < 12 + Math.max(0, q.speed - a.v) * 3 && side < -1.5 && side > -6) clear = false; } if (clear) a.lane = 1; break; }
    { const to = this.wanted(a), d = to - this.lateral(a); a.off += Math.sign(d) * Math.min(Math.abs(d), dt * Math.min(1.5, a.v * 0.16)); }
    a.jam = red || a.stopped > 0 ? 0 : a.v < 0.6 && !squeeze ? a.jam + dt : squeeze ? (a.jam > 11 ? 0 : a.jam + dt) : 0;
    if (a.turn) go = Math.min(go, 6.5); if (a.bumped > 0) { a.stopped = 3.5 + a.bumped * 0.3; a.bumped = 0; } if (a.stopped > 0) { a.stopped -= dt; go = 0; }
    if (room < see) go = Math.min(go, room < 1 ? 0 : Math.max(0, lead + (room - 2 - a.v * 0.5) * 0.7)); const acc = Math.max(-7.5, Math.min(2.1, (go - a.v) * 1.6)); a.brake = acc < -0.8 || a.v < 0.3 ? 1 : 0; a.v = Math.max(0, a.v + acc * dt);
    if (a.turn) { a.turn.f += a.v * dt / a.turn.len; if (a.turn.f >= 1) { Object.assign(a, a.turn.next); a.off = this.wanted(a); a.turn = null; } } else a.t += a.dir * a.v * dt; if (a.way) { const R = a.way.road; if (R.closed) a.t = (a.t + R.length) % R.length; else if (a.t < 8 || a.t > R.length - 8) a.dead = true; }
    this.place(a, dt);
  }
}
