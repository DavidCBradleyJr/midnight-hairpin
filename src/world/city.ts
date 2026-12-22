/**
 * Tsukimori: a fictional city about 24 km across. No meshes here, only where everything is, so the
 * map, the physics, the traffic and the renderer all read the same plan.
 *
 * Map axes: +x is west, +z is north. Streets are straight in a (u, v) plane that is gently bent
 * into world space, so no two districts share quite the same angles.
 */
import { Road, newPoint, type RoadPoint } from './road';
import { fbm, smoothstep } from './rng';
import { kurosugi } from '../data/kurosugi';

export const PITCH = 96, SUPER = 4, EDGE_W = 76, EDGE = 124; // metres between streets, streets per superblock, western edge of the grid, outer limit
export const hash = (a: number, b: number, k = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(k | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const T = Math.PI * 2, clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;

// ------------------------------------------------------------------ the bent grid
export const line = (i: number, axis: 0 | 1) => PITCH * i + (i % SUPER === 0 ? 0 : (hash(i, axis, 5) - 0.5) * 26);
/** Half width of the carriageway on street line i. */
export const lineWidth = (i: number) => i % 16 === 0 ? 11.4 : i % SUPER === 0 ? 7.1 : 3.3;
export const walkWidth = (hw: number) => hw > 9 ? 4.6 : hw > 5 ? 3.4 : hw > 0 ? 1.1 : 0;
export interface XZ { x: number; z: number }
export function toWorld(u: number, v: number, o: XZ = { x: 0, z: 0 }): XZ {
  o.x = u + 150 * Math.sin(v * T / 5200 + 0.6) + 55 * Math.sin((u + v) * T / 3900 + 2);
  o.z = v + 150 * Math.sin(u * T / 5600 + 1.1) + 55 * Math.sin((u - v) * T / 4300); return o;
}
/** Unit directions of travel along +u and +v at a point, in world space. */
export function axes(u: number, v: number): { ux: number; uz: number; vx: number; vz: number; lu: number; lv: number } {
  const a = 55 * T / 3900 * Math.cos((u + v) * T / 3900 + 2), b = 55 * T / 4300 * Math.cos((u - v) * T / 4300);
  const ux = 1 + a, uz = 150 * T / 5600 * Math.cos(u * T / 5600 + 1.1) + b, vx = 150 * T / 5200 * Math.cos(v * T / 5200 + 0.6) + a, vz = 1 - b, lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
  return { ux: ux / lu, uz: uz / lu, vx: vx / lv, vz: vz / lv, lu, lv };
}
const tw = { x: 0, z: 0 };
export function toGrid(x: number, z: number, o = { u: 0, v: 0 }) {
  let u = x, v = z; for (let i = 0; i < 9; i++) { toWorld(u, v, tw); u += x - tw.x; v += z - tw.z; } o.u = u; o.v = v; return o;
}
/** Index of the street line at or below a grid coordinate. */
export const below = (q: number, axis: 0 | 1) => { let i = Math.floor(q / PITCH); if (q < line(i, axis)) i--; else if (q >= line(i + 1, axis)) i++; return i; };

// ------------------------------------------------------------------ land, sea and hills
/** Metres out to sea, positive in the water of Tsukimori Bay (the south-east). */
export const offshore = (x: number, z: number) => (-x - z) * 0.7071 - 7600 + 1900 * Math.exp(-(((x - z - 900) / 2700) ** 2)) - 420 * Math.sin((x - z) / 1900) - 180 * Math.sin((x - z) / 610 + 1);
const mountain = (x: number, z: number) => smoothstep(7350, 10400, x + 520 * Math.sin(z / 1700 + 0.7)) + 0.75 * smoothstep(9900, 12600, z + 500 * Math.sin(x / 1500));
/** Land height before any road is cut into it. */
export function rawLand(x: number, z: number): number {
  const roll = 5.5 * Math.sin(x / 1350 + 0.4) * Math.cos(z / 1600) + 3.2 * Math.sin((x - z) / 820 + 1.3), r = Math.hypot(x, z), flat = 0.25 + 0.75 * smoothstep(1500, 4200, r), sea = offshore(x, z);
  let y = 9 + roll * flat; y *= 1 - 0.85 * smoothstep(-1500, -150, sea); if (sea > -40) y -= 9 * smoothstep(-40, 60, sea);
  if (x > 6700 || z > 9200) { const m = mountain(x, z); if (m > 0) y += m * (150 + 330 * fbm(x / 1500 + 9, z / 1500 + 4, 5)) * (0.4 + 0.6 * m) + smoothstep(0, 0.3, m) * (fbm(x / 210, z / 210, 3) - 0.5) * 44; }
  return y;
}
export const SEA = 0;

// ------------------------------------------------------------------ what stands in each block
export type Zone = 'void' | 'neon' | 'office' | 'mixed' | 'homes' | 'docks' | 'park' | 'plaza';
export interface Hub { name: string; ja: string; u: number; v: number; r: number }
/** Station districts: tall, bright and busy. */
export const HUBS: Hub[] = [
  { name: 'Tsukimori Centre', ja: '月守', u: 0, v: 0, r: 1350 }, { name: 'Akatsuki', ja: '暁町', u: 3072, v: 2304, r: 720 }, { name: 'Kazahaya', ja: '風早', u: -2688, v: 3456, r: 640 },
  { name: 'Shiomi', ja: '汐見', u: -3456, v: -2688, r: 700 }, { name: 'Hinokuchi', ja: '樋口', u: 3840, v: -3456, r: 620 }, { name: 'Minamihara', ja: '南原', u: 5760, v: 384, r: 520 }, { name: 'Kitano', ja: '北野', u: 1152, v: 6912, r: 560 },
];
const PLAZA = new Map<string, string>(); // filled by places below
const zoneCache = new Map<number, Zone>();
export function zone(i: number, j: number): Zone {
  const key = (i + 512) * 1024 + j + 512; let z = zoneCache.get(key); if (z) return z;
  z = work(i, j); zoneCache.set(key, z); return z;
}
function work(i: number, j: number): Zone {
  if (i >= EDGE_W || i < -EDGE || j < -EDGE || j >= 106) return 'void';
  const u = (i + 0.5) * PITCH, v = (j + 0.5) * PITCH, p = toWorld(u, v), sea = offshore(p.x, p.z);
  const ang = Math.atan2(p.z, p.x); if (sea > -70 || (p.z > 9200 && mountain(p.x, p.z) > 0.02) || Math.hypot(p.x + 1200, p.z + 300) > 11300 + 600 * Math.sin(ang * 5 + 1) + 300 * Math.sin(ang * 13)) return 'void';
  if (PLAZA.has(i + ',' + j)) return 'plaza';
  if (i >= 6 && i < 12 && j >= 5 && j < 10) return 'park';
  let near = 9; for (const h of HUBS) near = Math.min(near, Math.hypot(u - h.u, v - h.v) / h.r);
  const h = hash(i, j, 1);
  if (near < 0.55) return h < 0.2 ? 'office' : 'neon'; if (near < 1) return h < 0.3 ? 'neon' : h < 0.75 ? 'office' : 'mixed';
  if (sea > -1500) return h < 0.03 ? 'park' : 'docks';
  if (h < 0.035) return 'park'; return near < 1.9 || hash(i >> 2, j >> 2, 2) < 0.22 ? 'mixed' : 'homes';
}
/** Width of street line i (axis 0: constant u) over the block row j. Zero means no street there. */
export function streetWidth(axis: 0 | 1, i: number, j: number): number {
  const a = axis ? zone(j, i - 1) : zone(i - 1, j), b = axis ? zone(j, i) : zone(i, j);
  if (a === 'void' && b === 'void') return 0; if (i % SUPER === 0) return lineWidth(i);
  if (a === 'void' || b === 'void') return 0; if (a === 'park' && b === 'park') return 0;
  if (a === 'plaza' || b === 'plaza') return lineWidth(i);
  const keep = a === 'homes' ? 0.95 : a === 'docks' ? 0.4 : a === 'office' ? 0.62 : 0.84; return hash(i, j, 11 + axis) < keep ? lineWidth(i) : 0;
}
export interface Cell { i: number; j: number; zone: Zone; u0: number; u1: number; v0: number; v1: number; w: [number, number, number, number]; in: [number, number, number, number] }
const cellCache = new Map<number, Cell>();
/** Block between four street lines. `w` is street half width on -u, +u, -v, +v; `in` is the built-up rectangle. */
export function cell(i: number, j: number): Cell {
  const key = (i + 512) * 1024 + j + 512; let c = cellCache.get(key); if (c) return c;
  const w: Cell['w'] = [streetWidth(0, i, j), streetWidth(0, i + 1, j), streetWidth(1, j, i), streetWidth(1, j + 1, i)], u0 = line(i, 0), u1 = line(i + 1, 0), v0 = line(j, 1), v1 = line(j + 1, 1), g = w.map(q => q + walkWidth(q));
  c = { i, j, zone: zone(i, j), u0, u1, v0, v1, w, in: [u0 + g[0], u1 - g[1], v0 + g[2], v1 - g[3]] }; if (cellCache.size > 9000) cellCache.clear(); cellCache.set(key, c); return c;
}

// ------------------------------------------------------------------ expressways and mountain roads
export interface Way { id: string; road: Road; kind: 'express' | 'ramp' | 'hill' | 'pass'; name: string; ja: string; oneWay: boolean; /** Per metre, 1 where that side has no barrier: [left, right] */ open: [Uint8Array, Uint8Array]; from?: Link; to?: Link; ground: Float32Array }
/** Where a ramp meets something: another way (at s, travelling dir) or a street. */
export interface Link { way?: Way; s: number; dir: 1 | -1; axis?: 0 | 1; line?: number; t?: number }
export interface Place { id: string; name: string; ja: string; kind: 'garage' | 'parking' | 'pass' | 'dock' | 'gas' | 'mart'; x: number; z: number; h: number; way?: string; s?: number }

const D2 = Math.PI / 180;
export const ways: Way[] = []; export const wayById = new Map<string, Way>();
const cells = new Map<number, number[]>(), CELL = 56, ck = (a: number, b: number) => (a + 600) * 1400 + b + 600;
function register(way: Way) {
  const n = ways.length; ways.push(way); wayById.set(way.id, way); const r = way.road;
  for (let i = 0; i < r.n; i += 8) { const k = ck(Math.floor(r.x[i] / CELL), Math.floor(r.z[i] / CELL)); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(n * 131072 + i); }
  return way;
}
const seen: number[] = [];
/** Every way passing near a point, with a sample index close to it. `f` returning true stops the search. */
export function waysNear(x: number, z: number, f: (w: Way, i: number) => boolean | void) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); seen.length = 0; const best: number[] = [], bd: number[] = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = cells.get(ck(cx + a, cz + b)); if (!l) continue; for (const e of l) { const n = Math.floor(e / 131072), i = e % 131072, r = ways[n].road, d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2; let q = seen.indexOf(n); if (q < 0) { q = seen.length; seen.push(n); best.push(i); bd.push(d); } else if (d < bd[q]) { bd[q] = d; best[q] = i; } } }
  const list = seen.slice(); for (let q = 0; q < list.length; q++) if (f(ways[list[q]], best[q])) return;
}
const make = (id: string, kind: Way['kind'], name: string, ja: string, road: Road, oneWay = false): Way => register({ id, road, kind, name, ja, oneWay, open: [new Uint8Array(road.n), new Uint8Array(road.n)], ground: new Float32Array(0) });

/** Height along a path that never climbs faster than `max`, with both ends fixed. */
function grade(pts: XZ[], y0: number, y1: number, max: number) {
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const L = s[s.length - 1], y = pts.map((p, i) => { const lo = Math.max(y0 - s[i] * max, y1 - (L - s[i]) * max), hi = Math.min(y0 + s[i] * max, y1 + (L - s[i]) * max); return clamp(rawLand(p.x, p.z), lo, hi); });
  y[0] = y0; y[y.length - 1] = y1; for (let k = 0; k < 60; k++) for (let i = 1; i < y.length - 1; i++) { const m = (y[i - 1] + y[i + 1]) / 2; y[i] += (m - y[i]) * 0.4; const d = (s[i] - s[i - 1]) * max; y[i] = clamp(y[i], y[i - 1] - d, y[i - 1] + d); }
  return pts.map((p, i) => ({ x: p.x, y: y[i], z: p.z }));
}
/** Curve through a few marks, returned as evenly spaced points. */
function through(marks: [number, number][], step: number, closed = false) { const r = new Road({ id: '', name: '', nameJa: '', points: marks.map(([x, z]) => ({ x, y: 0, z })), halfWidth: 1, closed }), o: XZ[] = []; const n = Math.max(3, Math.round(r.length / step)); for (let i = 0; i < (closed ? n : n + 1); i++) { const p = r.at(i / n * r.length * (closed ? 1 : 0.999999), newPoint()); o.push({ x: p.x, z: p.z }); } return o; }

export const PASS_ORIGIN = { x: 10514, z: 2655, h: -90 };
export const passRoad = new Road({ ...kurosugi, startHeight: 215, origin: PASS_ORIGIN });
const gate = (j: number) => { const p = toWorld(line(EDGE_W, 0), line(j, 1)), a = axes(line(EDGE_W, 0), line(j, 1)); return { p, a, y: rawLand(p.x, p.z) }; };
function hills() {
  make('kurosugi', 'pass', 'Kurosugi Pass', '黒杉峠', passRoad);
  const e = passRoad.at(passRoad.length, newPoint()), st = passRoad.at(0, newPoint()), dir = (h: number, k: number): [number, number] => [Math.sin(h) * k, Math.cos(h) * k];
  { const g = gate(44), a = dir(e.h, 70), pts = through([[e.x, e.z], [e.x + a[0], e.z + a[1]], [8580, 3390], [8420, 3700], [8130, 3640], [7900, 3830], [g.p.x + g.a.ux * 150, g.p.z + g.a.uz * 150], [g.p.x, g.p.z]], 22); make('valley', 'hill', 'Sugisawa Road', '杉沢道', new Road({ id: 'valley', name: 'Sugisawa Road', nameJa: '杉沢道', points: grade(pts, e.y, g.y, 0.06), halfWidth: 4.1, bank: true, smoothY: 30 })); }
  { const g = gate(-36), a = dir(st.h, -70), pts = through([[st.x, st.z], [st.x + a[0], st.z + a[1]], [10850, 2560], [11080, 2300], [10990, 1960], [11240, 1690], [11420, 1290], [11180, 980], [11330, 560], [11060, 260], [10740, 330], [10520, 60], [10700, -330], [10540, -760], [10820, -1130], [10610, -1540], [10210, -1500], [9960, -1790], [10100, -2200], [9780, -2520], [9330, -2440], [9080, -2760], [8760, -3080], [8330, -2990], [7960, -3190], [g.p.x + g.a.ux * 170, g.p.z + g.a.uz * 170], [g.p.x, g.p.z]], 24);
    make('skyline', 'hill', 'Tsukimi Skyline', '月見スカイライン', new Road({ id: 'skyline', name: 'Tsukimi Skyline', nameJa: '月見スカイライン', points: grade(pts, st.y, g.y, 0.065), halfWidth: 4.6, bank: true, smoothY: 34 })); }
}
const DECK = 11.5;
function express(id: string, name: string, ja: string, marks: [number, number][], closed: boolean, hw: number, lift: (x: number, z: number) => number = () => 0) {
  const pts = through(marks, 60, closed).map(p => ({ ...p, y: Math.max(rawLand(p.x, p.z), 0) + DECK + lift(p.x, p.z) }));
  return make(id, 'express', name, ja, new Road({ id, name, nameJa: ja, points: pts, halfWidth: hw, closed, median: true, elevated: true, smoothY: 130 }));
}
const pt = newPoint(), pq = newPoint();
/** Smooth one-way path from one heading to another. Returns null if it would be too tight. */
function sweepTo(a: { x: number; z: number; h: number }, b: { x: number; z: number; h: number }, rMin: number): XZ[] | null {
  const D = Math.hypot(b.x - a.x, b.z - a.z), k = D * 0.42, P = [[a.x, a.z], [a.x + Math.sin(a.h) * k, a.z + Math.cos(a.h) * k], [b.x - Math.sin(b.h) * k, b.z - Math.cos(b.h) * k], [b.x, b.z]], o: XZ[] = [], n = Math.max(8, Math.round(D / 9));
  for (let i = 0; i <= n; i++) { const t = i / n, q = 1 - t, c = [q * q * q, 3 * q * q * t, 3 * q * t * t, t * t * t]; o.push({ x: c[0] * P[0][0] + c[1] * P[1][0] + c[2] * P[2][0] + c[3] * P[3][0], z: c[0] * P[0][1] + c[1] * P[1][1] + c[2] * P[2][1] + c[3] * P[3][1] }); }
  for (let i = 1; i < n; i++) { const h1 = Math.atan2(o[i].x - o[i - 1].x, o[i].z - o[i - 1].z), h2 = Math.atan2(o[i + 1].x - o[i].x, o[i + 1].z - o[i].z); let d = h2 - h1; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) / Math.hypot(o[i + 1].x - o[i].x, o[i + 1].z - o[i].z) > 1 / rMin) return null; }
  return o;
}
const RAMP = 3.3;
/** Way state for a car leaving the outside lane of a deck at s, travelling dir. */
const lip = (w: Way, s: number, dir: 1 | -1) => { const p = w.road.at(s, pt), d = dir * (p.halfWidth - RAMP + 0.4); return { x: p.x + Math.cos(p.h) * d, z: p.z - Math.sin(p.h) * d, h: p.h + (dir < 0 ? Math.PI : 0), y: p.y }; };
let rampNo = 0;
function addRamp(path: XZ[], y: (f: number, p: XZ) => number, name: string, ja: string, from: Link, to: Link) {
  const L = path.reduce((s, p, i) => i ? s + Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z) : 0, 0); let s = 0; const pts = path.map((p, i) => { if (i) s += Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z); return { x: p.x, z: p.z, y: y(s / L, p) }; });
  const w = make('ramp' + rampNo++, 'ramp', name, ja, new Road({ id: 'ramp', name, nameJa: ja, points: pts, halfWidth: RAMP, elevated: true, smoothY: 14 }), true); w.from = from; w.to = to; return w;
}
const TAIL = 56;
/** Would this path come down across a main street, other than over the kerb it lands on? */
function blocks(path: XZ[], top: number, axis: 0 | 1, L: number, side: number): boolean {
  const n = path.length - 1; for (let i = Math.floor(n * 0.4); i <= n; i++) { const p = path[i], f = i / n, over = (top - rawLand(p.x, p.z)) * (1 - smoothstep(0.16, 0.97, f)); if (over > 6.2) continue; const g = toGrid(p.x, p.z);
    for (const ax of [0, 1] as const) { const across = ax ? g.v : g.u, along = ax ? g.u : g.v, l = Math.round(across / PITCH / SUPER) * SUPER, hw = streetWidth(ax, l, below(along, ax ? 0 : 1)); if (hw < 5) continue; const d = across - line(l, ax); if (Math.abs(d) - hw > RAMP + 0.9) continue; if (ax !== axis || l !== L || d * side < hw - 0.2) return true; } } return false;
}
/** Ramp between a deck and the nearest main street it can reach without a tight bend. */
function streetRamp(w: Way, s: number, dir: 1 | -1, off: boolean): boolean {
  const a = lip(w, s, dir); if (!off) a.h += Math.PI; // an on-ramp is laid backwards from the deck, then reversed
  let best: { path: XZ[]; score: number; link: Link; landed: number } | null = null; const g = toGrid(a.x + Math.sin(a.h) * 220, a.z + Math.cos(a.h) * 220);
  for (const axis of [0, 1] as const) { const c = Math.round((axis ? g.v : g.u) / PITCH / SUPER) * SUPER; for (const L of [c - 4, c, c + 4]) for (const way of [1, -1] as const) for (let t0 = -340; t0 <= 340; t0 += 20) {
    const t = (axis ? g.u : g.v) + t0, near = Math.abs(((t / (PITCH * SUPER)) % 1 + 1.5) % 1 - 0.5) * PITCH * SUPER; if (near < 46) continue; const t2 = t + way * TAIL, near2 = Math.abs(((t2 / (PITCH * SUPER)) % 1 + 1.5) % 1 - 0.5) * PITCH * SUPER; if (near2 < 24 || Math.floor(t / (PITCH * SUPER)) !== Math.floor(t2 / (PITCH * SUPER))) continue; const along = below(t, axis ? 0 : 1), hw = streetWidth(axis, L, along); if (hw < 5 || streetWidth(axis, L, along + way) < 5) continue;
    const u = axis ? t : line(L, 0), v = axis ? line(L, 1) : t, q = axes(u, v), p = toWorld(u, v), travel = off ? way : -way, dx = (axis ? q.ux : q.vx) * travel, dz = (axis ? q.uz : q.vz) * travel; // direction cars drive on the street
    const lane = hw + 0.3; p.x += dz * lane; p.z -= dx * lane; const h = Math.atan2(dx, dz) + (off ? 0 : Math.PI), D = Math.hypot(p.x - a.x, p.z - a.z); if (D < 200 || D > 470) continue;
    let turn = h - a.h; turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))); if (turn > 1.75) continue; const side = ((p.x - a.x) * Math.cos(a.h) - (p.z - a.z) * Math.sin(a.h)) * (off ? 1 : -1); if (side < 18) continue;
    const path = sweepTo(a, { x: p.x, z: p.z, h }, 48); if (!path) continue; if (blocks(path, a.y, axis, L, Math.sign(dz * (axis ? 0 : 1) - dx * (axis ? 1 : 0)))) continue;
    // the last stretch lies flat on the outside lane and slides in from the kerb
    const landed = path.length; for (let k = 1; k <= 7; k++) { const f = k / 7, tt = t + way * TAIL * f, U = axis ? tt : line(L, 0), V = axis ? line(L, 1) : tt, qq = axes(U, V), P = toWorld(U, V), l = lane - 3.6 * smoothstep(0, 1, f), X = (axis ? qq.ux : qq.vx) * travel, Z = (axis ? qq.uz : qq.vz) * travel; path.push({ x: P.x + Z * l, z: P.z - X * l }); } const score = turn * 60 + Math.abs(D - 260) * 0.3 + hash(L, Math.round(t), 3) * 6; if (!best || score < best.score) best = { path, score, landed, link: { s: 0, dir: travel as 1 | -1, axis, line: L, t } };
  } }
  if (!best) return false; let clear = true; const P = best.path; P.forEach((p, i) => { if (i / P.length > 0.3) waysNear(p.x, p.z, (o, k) => { const r = o.road; if (Math.hypot(r.x[k] - p.x, r.z[k] - p.z) < r.halfWidth[k] + RAMP + 5) clear = false; }); }); if (!clear) return false;
  const top = a.y, end = P[P.length - 1], yEnd = rawLand(end.x, end.z); const len = (n: number) => P.slice(1, n).reduce((q, p, i) => q + Math.hypot(p.x - P[i].x, p.z - P[i].z), 0), fl = len(best.landed) / len(P.length); const drop = (f0: number, p: XZ) => { const f = f0 / fl; return f < 0.2 ? w.road.locate(p.x, p.z, s, pq).y : f > 0.95 ? rawLand(p.x, p.z) + 0.03 : top + (yEnd - top) * smoothstep(0.16, 0.97, f); };
  const deck: Link = { way: w, s, dir }, n = `${w.name} ${off ? 'exit' : 'entrance'}`, ja = off ? '出口' : '入口'; if (off) addRamp(P, drop, n, ja, deck, best.link); else { P.reverse(); addRamp(P, (f, p) => drop(1 - f, p), n, ja, best.link, deck); } return true;
}
function build() {
  hills();
  const C1 = express('c1', 'Inner Loop', '都心環状線', [[2050, -250], [1900, 760], [1240, 1180], [900, 1840], [-60, 2010], [-820, 1620], [-1010, 980], [-1880, 700], [-2060, -200], [-1580, -860], [-1440, -1610], [-560, -1960], [260, -1620], [760, -1850], [1500, -1420]], true, 8.6);
  const bay = (x: number, z: number) => 24 * smoothstep(-300, 260, offshore(x, z));
  const C2 = express('c2', 'Outer Loop', '外環状線', [[6350, -300], [6180, 1700], [5480, 3500], [3850, 5350], [1500, 6350], [-1100, 6050], [-3300, 5450], [-5050, 3850], [-6150, 1700], [-6750, -500], [-6350, -2450], [-5150, -4050], [-4050, -5350], [-2300, -6450], [-300, -6700], [2100, -6150], [4100, -5050], [5550, -3250], [6250, -1700]], true, 11.6, bay);
  /** Radial from the inner to the outer loop, stopping short of both and joined by one-way connectors. */
  const radial = (id: string, name: string, ja: string, s1: number, s2: number, mids: [number, number][]) => {
    const p = C1.road.at(s1 * C1.road.length, newPoint()), q = C2.road.at(s2 * C2.road.length, newPoint()), end = (r: RoadPoint, tx: number, tz: number, k: number): [number, number][] => { const side = Math.sign(Math.cos(r.h) * (tx - r.x) - Math.sin(r.h) * (tz - r.z)), nx = Math.cos(r.h) * side, nz = -Math.sin(r.h) * side; return [[r.x + nx * k, r.z + nz * k], [r.x + nx * (k + 200), r.z + nz * (k + 200)]]; };
    const a = end(p, ...mids[0], 235), b = end(q, ...mids[mids.length - 1], 250).reverse(); const w = express(id, name, ja, [...a, ...mids, ...b], false, 8.6);
    for (const [loop, ls, atStart] of [[C1, s1 * C1.road.length, true], [C2, s2 * C2.road.length, false]] as const) {
      const lp = loop.road.at(ls, newPoint()), e = atStart ? 1 : w.road.length - 1, ep = w.road.at(e, newPoint()), side = (Math.cos(lp.h) * (ep.x - lp.x) - Math.sin(lp.h) * (ep.z - lp.z)) > 0 ? 1 : -1, loopDir = side as 1 | -1; // the near carriageway runs +s on the left side
      for (const leaving of [true, false]) for (const reach of [250, 300, 210, 360]) { // radial -> loop, then loop -> radial
        const rd = (atStart ? -1 : 1) * (leaving ? 1 : -1) as 1 | -1, rp = lip(w, e, rd), jp = lip(loop, loop.road.closed ? ls + (leaving ? 1 : -1) * loopDir * reach : ls, loopDir); const from = leaving ? rp : jp, to = leaving ? jp : rp, path = sweepTo(from, to, 70); if (!path) continue;
        const js = ((ls + (leaving ? 1 : -1) * loopDir * reach) % loop.road.length + loop.road.length) % loop.road.length, y0 = from.y, y1 = to.y; addRamp(path, f => y0 + (y1 - y0) * smoothstep(0.1, 0.9, f), leaving ? loop.name : name, leaving ? loop.ja : ja, leaving ? { way: w, s: e, dir: rd } : { way: loop, s: js, dir: loopDir }, leaving ? { way: loop, s: js, dir: loopDir } : { way: w, s: e, dir: rd }); break; } }
    return w; };
  const near = (r: Road, x: number, z: number) => { let b = 0, m = 1e18; for (let i = 0; i < r.n; i += 5) { const d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2; if (d < m) { m = d; b = i; } } return b / r.length; };
  const at = (x: number, z: number, X: number, Z: number): [number, number] => [near(C1.road, x, z), near(C2.road, X, Z)];
  const R = [radial('r1', 'West Line', '西部線', ...at(2000, 200, 6300, 700), [[3300, 700], [4700, 380]]), radial('r2', 'North Line', '北部線', ...at(250, 1980, 200, 6270), [[700, 3300], [250, 4700]]), radial('r3', 'East Line', '東部線', ...at(-1990, 250, -6430, 900), [[-3300, 900], [-4700, 420]]), radial('r4', 'South Line', '南部線', ...at(-150, -1800, 700, -6540), [[-500, -3100], [550, -4500]])];
  for (const [w, gap] of [[C1, 1900], [C2, 3100], ...R.map(r => [r, 2300] as const)] as const) for (let s = gap * 0.35; s < w.road.length - 420; s += gap) for (const dir of [1, -1] as const) for (const off of [true, false]) for (const shift of [0, 90, -90, 190, -190, 300, -300, 420, -420, 560, 700]) { const q = s + dir * (off ? 180 : -180) + shift; if (!w.road.closed && (q < 420 || q > w.road.length - 420)) continue; if (!busy(w, q, dir) && streetRamp(w, ((q % w.road.length) + w.road.length) % w.road.length, dir, off)) break; }
  finish();
}
/** Keeps ramps on one carriageway well apart. */
function busy(w: Way, s: number, dir: 1 | -1) { return ways.some(r => r.kind === 'ramp' && [r.from, r.to].some(l => { if (l?.way !== w || l.dir !== dir) return false; let d = Math.abs(l.s - s) % w.road.length; d = Math.min(d, w.road.length - d); return d < 520; })); }
function finish() {
  for (const w of ways) { const r = w.road; if (w.kind === 'hill' || w.kind === 'pass') { for (const o of w.open) for (let i = 0; i < 26; i++) { o[i] = 1; o[r.n - 1 - i] = 1; } if (w.kind === 'pass') continue; }
    for (let i = 0; i < r.n; i++) for (const k of [0, 1]) { if (w.kind !== 'express' && w.kind !== 'ramp') continue; const d = (k ? -1 : 1) * (r.halfWidth[i] + 0.35), x = r.x[i] + Math.cos(r.h[i]) * d, z = r.z[i] - Math.sin(r.h[i]) * d;
      if (w.kind === 'ramp' && r.y[i] - rawLand(x, z) < 0.12) { w.open[k][i] = 1; continue; }
      waysNear(x, z, (o, j) => { if (o === w || Math.abs(o.road.y[j] - r.y[i]) > 3) return; const p = o.road.locate(x, z, j, pq); if (Math.abs(p.d) < p.halfWidth - 0.1 && Math.abs(p.y - r.y[i]) < 1.1 && p.s > 0.3 && p.s < o.road.length - 0.3) { w.open[k][i] = 1; return true; } }); } }
}

// ------------------------------------------------------------------ places
export const places: Place[] = [];
const put = (id: string, name: string, ja: string, kind: Place['kind'], i: number, j: number) => { PLAZA.set(i + ',' + j, id); const u = (line(i, 0) + line(i + 1, 0)) / 2, v = (line(j, 1) + line(j + 1, 1)) / 2, p = toWorld(u, v), a = axes(u, v); places.push({ id, name, ja, kind, x: p.x, z: p.z, h: Math.atan2(a.vx, a.vz) }); };
put('garage', 'Tsubame Garage', '燕ガレージ', 'garage', 4, -3); put('neon-lot', 'Akatsuki Car Park', '暁町駐車場', 'parking', 33, 25); put('dock-lot', 'Shiomi Pier', '汐見埠頭', 'dock', -49, -30); put('north-lot', 'Kitano Market', '北野市場', 'parking', 12, 70); put('west-lot', 'Hinokuchi Rest Stop', '樋口休憩所', 'parking', 41, -35); put('east-lot', 'Kazahaya Yard', '風早車庫', 'parking', -29, 37);

/** A lit forecourt on a street corner, where people with fast cars stop. Distances are metres in from the kerb and along it. */
export interface Station { id: string; rival: string; kind: 'gas' | 'mart'; name: string; ja: string; i: number; j: number; at(d: number, along: number): { x: number; y: number; z: number; h: number } }
export const stations: Station[] = [];
/** Solid things standing on forecourts. */
export interface Solid { x: number; z: number; y: number; h: number; len: number; half: number; vx: number; vz: number; bumped: number; pushX: number; pushZ: number }
export const solids = new Map<string, Solid[]>();
for (const [rival, kind, area, areaJa, i, j] of [['mochi', 'mart', 'Centre', '月守', 4, 0], ['centre', 'gas', 'Tsukimori West', '月守西', -8, 4], ['akatsuki', 'gas', 'Akatsuki', '暁町', 28, 20], ['hinokuchi', 'mart', 'Hinokuchi', '樋口', 40, -32], ['shiomi', 'gas', 'Shiomi', '汐見', -32, -24], ['paperboy', 'mart', 'Skyline', '月見', 72, -36], ['tanuki', 'gas', 'Inner Loop', '環状', 16, 12], ['kazahaya', 'mart', 'Kazahaya', '風早', -28, 36], ['minamihara', 'gas', 'Minamihara', '南原', 60, 0], ['kitano', 'mart', 'Kitano', '北野', 12, 72]] as const) {
  put('stop-' + rival, kind === 'gas' ? `Hotaru Oil ${area}` : `Tsuki Mart ${area}`, kind === 'gas' ? `ホタル石油 ${areaJa}` : `ツキマート ${areaJa}`, kind, i, j); const pl = places[places.length - 1];
  // the lot fills the block on the left of street line i, going up the grid
  const at = (d: number, along: number) => { const c = cell(i, j), u = c.in[0] + d, v = c.in[2] + along, p = toWorld(u, v), a = axes(u, v); return { x: p.x, z: p.z, y: rawLand(p.x, p.z), h: Math.atan2(-a.ux, -a.uz) }; };
  stations.push({ id: pl.id, rival, kind, name: pl.name, ja: pl.ja, i, j, at });
}
build();
for (const s of stations) { const list: Solid[] = [], add = (d: number, along: number, len: number, half: number, turn = 0) => { const p = s.at(d, along); list.push({ x: p.x, z: p.z, y: p.y, h: p.h + turn, len, half, vx: 0, vz: 0, bumped: 0, pushX: 0, pushZ: 0 }); }; if (s.kind === 'gas') { add(37, 30, 4.1, 9.1); add(15.7, 30, 0.65, 6.5); add(22.3, 30, 0.65, 6.5); } else add(35, 30, 6.6, 14.1); add(2.6, 5, 0.6, 1.5, Math.PI / 2); add(21, 54, 0.2, 0.2); add(21, 68, 0.2, 0.2); solids.set(s.i + ',' + s.j, list); }
{ const s = passRoad.at(130, newPoint()), l = wayById.get('skyline')!, m = l.road.at(l.road.length * 0.32, newPoint()); places.push({ id: 'summit', name: 'Kurosugi Summit', ja: '黒杉峠', kind: 'pass', x: s.x, z: s.z, h: s.h, way: 'kurosugi', s: 130 }, { id: 'lookout', name: 'Tsukimi Lookout', ja: '月見展望台', kind: 'pass', x: m.x, z: m.z, h: m.h, way: 'skyline', s: l.road.length * 0.32 }); }

// ------------------------------------------------------------------ finished ground
const hillWays = ways.filter(w => w.kind === 'hill' || w.kind === 'pass');
/** Land height with the mountain roads cut into it. The city's streets lie directly on this. */
export let hillGap = 1e9;
export function land(x: number, z: number): number {
  hillGap = 1e9; const y = rawLand(x, z); if (x < 6700) return y; let w = 0, sum = 0, near = 1e9;
  for (const h of hillWays) { const r = h.road; if (h.kind === 'pass') continue; let bi = -1, bd = 160 * 160; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const l = cells.get(ck(Math.floor(x / CELL) + a, Math.floor(z / CELL) + b)); if (l) for (const e of l) { if (ways[Math.floor(e / 131072)] !== h) continue; const i = e % 131072, d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } } }
    if (bi >= 0) { const p = r.locate(x, z, bi, pq), d = Math.max(0, Math.abs(p.d) - p.halfWidth), q = 1 / (d * d + 1); near = Math.min(near, d); w += q; sum += q * p.y; } }
  hillGap = near; if (near > 150) return y; const f = smoothstep(3, 95, near); return sum / w + (y - sum / w) * f - 0.06 * (1 - f);
}
/** Streets, blocks and plazas are only laid where a zone exists. */
export const inCity = (x: number, z: number) => { const g = toGrid(x, z, tg); return zone(below(g.u, 0), below(g.v, 1)) !== 'void'; };
const tg = { u: 0, v: 0 };
/** Height of whatever a pillar or building clears: the lowest deck over a point, or Infinity. */
export function deckOver(x: number, z: number, margin: number): number { let y = Infinity; waysNear(x, z, (w, i) => { if (w.kind !== 'express' && w.kind !== 'ramp') return; const p = w.road.locate(x, z, i, pq); if (Math.abs(p.d) < p.halfWidth + margin && Math.hypot(p.x - x, p.z - z) < p.halfWidth + margin + 4) y = Math.min(y, p.y); }); return y; }
for (const w of ways) if (w.kind !== 'pass') { w.ground = new Float32Array(w.road.n); for (let i = 0; i < w.road.n; i++) w.ground[i] = w.kind === 'hill' ? w.road.y[i] : Math.max(-3, rawLand(w.road.x[i], w.road.z[i])); }
export interface Pillar { x: number; z: number; y0: number; y1: number; h: number; r: number }
export const pillars: Pillar[] = []; const pillarCells = new Map<number, Pillar[]>();
/** 0 on a street, growing into the block. */
export function streetGap(x: number, z: number) { const g = toGrid(x, z, tg), c = cell(below(g.u, 0), below(g.v, 1)); if (c.zone === 'void') return 9; return Math.min(...[g.u - c.u0, c.u1 - g.u, g.v - c.v0, c.v1 - g.v].map((d, k) => c.w[k] ? d - c.w[k] : 99)); }
for (const w of ways) if (w.kind === 'express' || w.kind === 'ramp') for (let s = 20; s < w.road.length - 12; s += 36) for (const o of [0, 5, -5, 10, -10, 15, -15]) { const i = Math.round(s + o); if (i < 4 || i > w.road.n - 4 || w.road.y[i] - w.ground[i] < 5.5) break; const x = w.road.x[i], z = w.road.z[i]; if (streetGap(x, z) < 1.8) continue; let low = false; waysNear(x, z, (q, k) => { if (q !== w && q.road.y[k] < w.road.y[i] - 2 && Math.abs(q.road.locate(x, z, k, pq).d) < 9) low = true; }); if (low) continue; const p = { x, z, y0: w.ground[i] - 1, y1: w.road.y[i] - 1.1, h: w.road.h[i], r: w.kind === 'ramp' ? 0.8 : 1.25 }; pillars.push(p); const k = ck(Math.floor(x / CELL), Math.floor(z / CELL)); (pillarCells.get(k) ?? pillarCells.set(k, []).get(k)!).push(p); break; }
export const pillarsNear = (x: number, z: number, f: (p: Pillar) => void) => { const a = Math.floor(x / CELL), b = Math.floor(z / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) pillarCells.get(ck(a + i, b + j))?.forEach(f); };

// ------------------------------------------------------------------ buildings
export interface Lot { x: number; z: number; y: number; yaw: number; w: number; d: number; h: number; style: 0 | 1 | 2 | 3 | 4; seed: number; lit: number; /** Which walls face a street: -u, +u, -v, +v. */ face: [boolean, boolean, boolean, boolean]; zone: Zone; roof: boolean }
/** Every building in a block. Styles: 0 glass office, 1 flats with balconies, 2 small mixed-use, 3 shed, 4 house. */
export function lots(c: Cell): Lot[] {
  const o: Lot[] = []; if (c.zone === 'void' || c.zone === 'park' || c.zone === 'plaza') return o; const [a0, a1, b0, b1] = c.in, W = a1 - a0, D = b1 - b0; if (W < 8 || D < 8) return o;
  const rnd = (k: number) => hash(c.i, c.j, 100 + k); let n = 0;
  const add = (u0: number, u1: number, v0: number, v1: number, h: number, style: Lot['style'], roof = false) => { const k = n++, u = (u0 + u1) / 2, v = (v0 + v1) / 2, p = toWorld(u, v), q = axes(u, v), w = (u1 - u0) * q.lu, d = (v1 - v0) * q.lv, r = Math.hypot(w, d) * 0.42; const y = Math.min(rawLand(p.x, p.z), rawLand(p.x + w / 2, p.z + d / 2), rawLand(p.x - w / 2, p.z - d / 2)); let deck = Infinity; for (const [e, f] of [[0, 0], [0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]]) deck = Math.min(deck, deckOver(p.x + e * w, p.z + f * d, 3 + (style === 0 ? 0 : r * 0.1))); if (deck < y + h + 3) { h = deck - y - 4.5; if (h < 4.5) return; roof = false; }
    const s = hash(c.i * 7 + k, c.j * 13 - k, 9); o.push({ x: p.x, z: p.z, y: y - 0.6, yaw: Math.atan2(q.vx - q.uz, q.vz + q.ux), w: w - 0.25, d: d - 0.25, h: h + 0.6, style, seed: s, lit: style === 0 ? 0.12 + 0.4 * s : style === 4 ? 0.3 : 0.3 + 0.3 * s, face: [u0 - a0 < 1.5 && c.w[0] > 0, a1 - u1 < 1.5 && c.w[1] > 0, v0 - b0 < 1.5 && c.w[2] > 0, b1 - v1 < 1.5 && c.w[3] > 0], zone: c.zone, roof }); };
  const row = (v0: number, v1: number, lo: number, hi: number, gap: number, f: (k: number, u0: number, u1: number) => void) => { let u = a0, k = 0; while (u < a1 - 3) { let w = lo + (hi - lo) * hash(c.i * 31 + k, c.j * 17 + Math.round(v0), 21); if (a1 - u - w < lo * 0.7) w = a1 - u; f(k++, u, Math.min(a1, u + w) - gap); u += w; } void v1; };
  if (c.zone === 'office' && W > 45) { const h = 38 + 130 * rnd(1) ** 1.8 * (Math.hypot(c.u0, c.v0) < 1400 ? 1.25 : 0.75), m = Math.min(W, D) * (0.1 + 0.08 * rnd(2)); if (W > 90 && rnd(5) > 0.3 || rnd(6) > 0.72) { const x = a0 + W * (0.42 + 0.16 * rnd(7)); add(a0, x - 2.5, b0, b1, h, 0); add(x + 2.5, a1, b0, b1, h * (0.45 + 0.5 * rnd(8)), rnd(9) > 0.5 ? 0 : 2); } else { add(a0, a1, b0, b1, 9 + 9 * rnd(3), 2); add(a0 + m, a1 - m, b0 + m, b1 - m, h, 0); } }
  else if (c.zone === 'docks') { const k = rnd(1); if (k < 0.72) row(b0, b1, 30, 62, 5, (i, x, y) => add(x, y, b0, b1 - 3, 8 + 7 * rnd(20 + i), 3)); }
  else if (c.zone === 'homes') { const rows = Math.max(1, Math.floor(D / 17)), dd = D / rows, block = rnd(3) < 0.1; for (let r = 0; r < rows; r++) row(b0 + r * dd, 0, block ? 24 : 9, block ? 40 : 14, 1.3, (k, x, y) => { const h = hash(c.i * 5 + k, c.j * 3 + r, 33); if (h < 0.05) return; if (block || h > 0.93) add(x, y, b0 + r * dd, b0 + (r + 1) * dd - 1.6, 12 + 14 * h, 1); else add(x, y, b0 + r * dd, b0 + (r + 1) * dd - (rows > 1 ? 2 : 0), 5.4 + 2.4 * h, 4, true); }); }
  else { const neon = c.zone === 'neon' || c.zone === 'office', rows = Math.max(1, Math.round(D / (neon ? 38 : 27))), dd = D / rows; for (let r = 0; r < rows; r++) row(b0 + r * dd, 0, neon ? 11 : 10, neon ? 25 : 20, 0.3, (k, x, y) => { const h = hash(c.i * 11 + k, c.j * 19 + r, 41), t = hash(c.i + k * 3, c.j - r, 42), centre = Math.hypot(c.u0, c.v0) < 1500 ? 1.3 : 1; add(x, y, b0 + r * dd, b0 + (r + 1) * dd - 0.3, neon ? (15 + 34 * h + (t > 0.9 ? 45 * h : 0)) * centre : 8 + 24 * h * h + (t > 0.93 ? 14 : 0), neon ? (t < 0.4 ? 0 : 2) : t < 0.45 ? 1 : 2); }); }
  return o;
}

// ------------------------------------------------------------------ street lamps and signals: one rule for meshes, light pools and shaders
export const LAMP_GAP = 32, SIGNAL = 44;
/** 0 cold white downtown, 1 sodium orange at the edges. */
export const warmth = (u: number, v: number) => { let n = 9; for (const h of HUBS) n = Math.min(n, Math.hypot(u - h.u, v - h.v) / h.r); return smoothstep(0.8, 1.7, n) * (0.55 + 0.45 * smoothstep(-400, 400, 900 * Math.sin(u / 1700 + 2) * Math.cos(v / 1500))); };
export const lampHeight = (hw: number) => hw > 5 ? 8.6 : 5.2;
export function eachLamp(c: Cell, f: (u: number, v: number, hw: number, toStreet: [number, number]) => void) {
  for (let k = 0; k < 4; k++) { const hw = c.w[k]; if (!hw) continue; const alongV = k < 2, from = alongV ? c.v0 : c.u0, to = alongV ? c.v1 : c.u1, wa = alongV ? c.w[2] : c.w[0], wb = alongV ? c.w[3] : c.w[1]; if (hw < 5 && k % 2) continue; // small streets are lit from one side
    for (let t = Math.ceil((from - 16) / LAMP_GAP) * LAMP_GAP + 16; t < to; t += LAMP_GAP) { if (t < from || t - from < wa + 0.5 || to - t < wb + 0.5) continue; const s = k % 2 ? -1 : 1, at = (alongV ? (k ? c.u1 : c.u0) : k === 2 ? c.v0 : c.v1) + s * (hw + 0.55); f(alongV ? at : t, alongV ? t : at, hw, alongV ? [-s, 0] : [0, -s]); } }
}
/** Signal colour for cars driving along an axis: 0 go, 1 amber, 2 stop. */
export function signal(i: number, j: number, axis: 0 | 1, time: number): 0 | 1 | 2 { const t = (((time + (i + j) * 2.75 + (axis ? 0 : SIGNAL / 2)) % SIGNAL) + SIGNAL) % SIGNAL; return t < 17.5 ? 0 : t < 20 ? 1 : 2; }

/** Where a ramp comes down beside a main street, how much of that side is still free: metres from the centre line. */
const taken = new Map<string, { a: number; b: number; free: number }[]>();
for (const w of ways) if (w.kind === 'ramp') for (let i = 2; i < w.road.n; i += 4) { const x = w.road.x[i], z = w.road.z[i], up = w.road.y[i] - rawLand(x, z); if (up < 0.05 || up > 4.6) continue; const g = toGrid(x, z); for (const ax of [0, 1] as const) { const across = ax ? g.v : g.u, along = ax ? g.u : g.v, l = Math.round(across / PITCH / SUPER) * SUPER, hw = streetWidth(ax, l, below(along, ax ? 0 : 1)), d = across - line(l, ax); if (hw < 5 || Math.abs(d) > hw + RAMP + 1) continue; const key = ax + ',' + l + ',' + (d > 0 === !ax ? 1 : -1); let q = taken.get(key); if (!q) taken.set(key, q = []); q.push({ a: along - 5, b: along + 5, free: Math.abs(d) - RAMP - 0.95 }); } }
/** Free width on one side of a main street between two points along it. */
export function freeWidth(axis: 0 | 1, l: number, dir: 1 | -1, t0: number, t1: number): number { const q = taken.get(axis + ',' + l + ',' + dir); let m = 99; if (q) for (const e of q) if (e.b > Math.min(t0, t1) && e.a < Math.max(t0, t1) && e.free < m) m = e.free; return m; }
