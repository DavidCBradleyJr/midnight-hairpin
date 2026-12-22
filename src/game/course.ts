import * as C from '../world/city';
import { Road, newPoint } from '../world/road';
import { route, type Step } from './nav';
import type { Course } from '../data/rivals';

/** A race: one road to follow, with a start and a finish somewhere along it. */
export interface Race { road: Road; start: number; finish: number; splits: number[]; /** The way it runs on, when it is a single road. */ way: C.Way | null; /** Sideways room at the start line. */ side: number; /** Metres and direction of each sharp turn. */ turns: { s: number; left: boolean }[]; street: boolean }
const pt = newPoint();
/** Rounds off right-angle junctions so the line through them can be driven. */
export function soften(p: Step[], cut = 25): Step[] {
  const o: Step[] = [p[0]]; for (let i = 1; i < p.length - 1; i++) { const a = o[o.length - 1], b = p[i], c = p[i + 1], ax = b.x - a.x, az = b.z - a.z, bx = c.x - b.x, bz = c.z - b.z, la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); if (la < 4) continue; const t = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)); if (t < 0.45 || lb < 1) { o.push(b); continue; } const r = Math.min(cut, la * 0.48, lb * 0.48), s = { x: b.x - ax / la * r, z: b.z - az / la * r }, e = { x: b.x + bx / lb * r, z: b.z + bz / lb * r }; for (const f of [0, 0.25, 0.5, 0.75, 1]) { const g = 1 - f; o.push({ x: g * g * s.x + 2 * g * f * b.x + f * f * e.x, z: g * g * s.z + 2 * g * f * b.z + f * f * e.z, y: b.y, w: b.w }); } } o.push(p[p.length - 1]); return o;
}
export function toRoad(steps: Step[], id = 'route'): Road {
  const p = soften(steps), at = [0]; for (let i = 1; i < p.length; i++) at.push(at[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z)); const total = at[at.length - 1]; let k = 0;
  return new Road({ id, name: '', nameJa: '', points: p, halfWidth: (s, L) => { const q = s / L * total; if (q < at[k]) k = 0; while (k < at.length - 2 && at[k + 1] < q) k++; return Math.min(p[k].w ?? 6, p[k + 1].w ?? 6); } });
}
/** Ramps rise out of the outside lane, so the course narrows beside them. */
function clearOfRamps(r: Road): Road {
  const w = new Float64Array(r.halfWidth); for (let i = 0; i < r.n; i += 3) C.waysNear(r.x[i], r.z[i], (q, k) => { if (q.kind !== 'ramp') return; const o = q.road; for (let j = Math.max(0, k - 12); j < Math.min(o.n, k + 12); j += 4) { const y = o.y[j] - C.rawLand(o.x[j], o.z[j]); if (y < -0.5 || y > 6) continue; const e = Math.abs((o.x[j] - r.x[i]) * Math.cos(r.h[i]) - (o.z[j] - r.z[i]) * Math.sin(r.h[i])); if (e < w[i] + 5) { const lim = Math.max(2, e - 5); for (let a = Math.max(0, i - 45); a < Math.min(r.n, i + 45); a++) r.halfWidth[a] = Math.min(r.halfWidth[a], lim + Math.max(0, Math.abs(a - i) - 25) * 0.1); } } }); return r;
}
export const crossing = (i: number, j: number): Step => { const p = C.toWorld(C.line(i, 0), C.line(j, 1)); return { x: p.x, z: p.z, y: C.rawLand(p.x, p.z), w: C.lineWidth(i) - 1 }; };
const turnsOf = (r: Road, from: number, to: number) => { const o: Race['turns'] = []; let acc = 0, s0 = -1; for (let s = Math.round(from); s < Math.min(r.n, to); s++) { const k = r.k[s]; if (Math.abs(k) > 0.012) { if (s0 < 0) s0 = s; acc += k; } else if (s0 >= 0) { if (Math.abs(acc) > 0.6) o.push({ s: (s0 + s) / 2, left: acc > 0 }); acc = 0; s0 = -1; } } return o; };
const thirds = (a: number, b: number) => [0.25, 0.5, 0.75].map(f => Math.round(a + (b - a) * f));
export function buildRace(c: Course, pass?: { start: number; finish: number; splits: number[] }): Race {
  if (c.on === 'way') { const way = C.wayById.get(c.way)!; if (way.kind === 'pass') return { road: way.road, start: pass!.start, finish: pass!.finish, splits: pass!.splits, way, side: 1.65, turns: [], street: false };
    if (way.kind !== 'express') return { road: way.road, start: c.from, finish: c.to, splits: thirds(c.from, c.to), way, side: 1.8, turns: [], street: false };
    const pts: Step[] = [], hw = way.road.halfWidth[0], off = hw * 0.53; for (let s = c.from - 60; s <= c.to + 420; s += 14) { way.road.at(s, pt); pts.push({ x: pt.x + Math.cos(pt.h) * off, z: pt.z - Math.sin(pt.h) * off, y: pt.y, w: hw * 0.53 - 1.2 }); } const road = toRoad(pts, 'c1-race'); return { road, start: 60, finish: road.length - 420, splits: thirds(60, road.length - 420), way, side: 1.7, turns: [], street: false }; }
  const steps = route(crossing(...c.from), crossing(...c.to), null, 1, true), a = steps[0], b = steps.find(q => Math.hypot(q.x - a.x, q.z - a.z) > 20) ?? steps[1], n = steps.length, y = steps[n - 1], z = [...steps].reverse().find(q => Math.hypot(q.x - y.x, q.z - y.z) > 20) ?? steps[n - 2], L = Math.hypot(b.x - a.x, b.z - a.z), M = Math.hypot(y.x - z.x, y.z - z.z);
  // run-off past the finish and room behind the start, straight on along the same streets
  const first = { ...a, x: a.x - (b.x - a.x) / L * 30, z: a.z - (b.z - a.z) / L * 30 }, g1 = C.toGrid(y.x, y.z), ex = (y.x - z.x) / M, ez = (y.z - z.z) / M, g2 = C.toGrid(y.x + ex * 20, y.z + ez * 20), alongU = Math.abs(g2.u - g1.u) > Math.abs(g2.v - g1.v), way1 = Math.sign(alongU ? g2.u - g1.u : g2.v - g1.v), on: Step[] = [75, 150, 225, 300].map(d => { const p = C.toWorld(g1.u + (alongU ? way1 * d : 0), g1.v + (alongU ? 0 : way1 * d)); return { ...y, x: p.x, z: p.z, y: C.rawLand(p.x, p.z) }; }); const road = clearOfRamps(toRoad([first, ...steps, ...on], 'street-race')), start = 62, finish = road.length - 300; return { road, start, finish, splits: thirds(start, finish), way: null, side: 2.4, turns: turnsOf(road, start, finish), street: true };
}
