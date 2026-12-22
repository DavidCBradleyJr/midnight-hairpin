import { Road } from './road';
import { fbm, smoothstep } from './rng';

export type EdgeKind = 'rail' | 'wall';
/** Height field shaped by the road: every bend cuts into, or hangs off, the mountain. */
export class Terrain {
  private readonly cell = 40;
  private readonly grid = new Map<number, number[]>();
  readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number;
  /** Per metre: [left side, right side]. */
  readonly edge: [EdgeKind[], EdgeKind[]] = [[], []];
  constructor(readonly road: Road, private readonly outer?: (x: number, z: number) => { y: number; gap: number }) {
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (let i = 0; i < road.n; i += 3) {
      const key = this.key(road.x[i], road.z[i]);
      (this.grid.get(key) ?? this.grid.set(key, []).get(key)!).push(i);
      a = Math.min(a, road.x[i]); b = Math.max(b, road.x[i]); c = Math.min(c, road.z[i]); d = Math.max(d, road.z[i]);
    }
    const m = 260; this.minX = a - m; this.maxX = b + m; this.minZ = c - m; this.maxZ = d + m;
    const p = { x: 0, y: 0, z: 0 };
    for (const [n, side] of [[0, 1], [1, -1]] as const) {
      const rise: number[] = [];
      for (let i = 0; i < road.n; i++) {
        road.place(i, side * (road.halfWidth[i] + 7), p);
        rise.push(this.height(p.x, p.z) - road.y[i]);
      }
      let kind: EdgeKind = rise[0] > 0.8 ? 'wall' : 'rail', since = 0;
      for (let i = 0; i < road.n; i++) {
        let avg = 0; for (let j = -6; j <= 6; j++) avg += rise[Math.max(0, Math.min(road.n - 1, i + j))] / 13;
        since++;
        if (since > 24 && kind === 'rail' && avg > 1.3) { kind = 'wall'; since = 0; }
        if (since > 24 && kind === 'wall' && avg < 0.5) { kind = 'rail'; since = 0; }
        this.edge[n].push(kind);
      }
    }
  }
  private key(x: number, z: number) { return (Math.floor(x / this.cell) + 500) * 2000 + Math.floor(z / this.cell) + 500; }

  /** Clear distance to any other road. */
  gap(x: number, z: number) { return this.outer ? this.outer(x, z).gap : 1e9; }
  /** Distance to the nearest road sample (capped at ~120 m) and blended road height. */
  near(x: number, z: number): { dist: number; y: number; i: number } {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let best = 1e9, bi = 0, sw = 0, sy = 0;
    for (let gx = cx - 3; gx <= cx + 3; gx++) for (let gz = cz - 3; gz <= cz + 3; gz++) {
      const list = this.grid.get((gx + 500) * 2000 + gz + 500);
      if (!list) continue;
      for (const i of list) {
        const dx = x - this.road.x[i], dz = z - this.road.z[i], d2 = dx * dx + dz * dz + 0.5;
        if (d2 < best) { best = d2; bi = i; }
        const w = 1 / (d2 * d2); sw += w; sy += w * this.road.y[i];
      }
    }
    if (best > 1e8) {
      let i0 = 0; best = 1e12;
      for (let i = 0; i < this.road.n; i += 24) { const d2 = (x - this.road.x[i]) ** 2 + (z - this.road.z[i]) ** 2; if (d2 < best) { best = d2; i0 = i; } }
      return { dist: Math.sqrt(best), y: this.road.y[i0], i: i0 };
    }
    return { dist: Math.sqrt(best), y: sy / sw, i: bi };
  }
  height(x: number, z: number): number {
    const { dist, y } = this.near(x, z);
    const away = smoothstep(7, 70, dist), far = smoothstep(40, 230, dist);
    // The mountain climbs to the west (+x, the driver's left at the summit) and drops away east.
    const side = (x - 95) * 0.42;
    const ridges = (fbm(x * 0.011, z * 0.011, 4) - 0.5) * 46;
    const small = (fbm(x * 0.06 + 40, z * 0.06, 3) - 0.5) * 4;
    const own = y - 0.35 + away * (side * 0.85 + ridges * 0.8 + small) + far * (side * 0.5 + (side < 0 ? -30 : 26));
    if (!this.outer || dist < 9) return own;
    // Meet the country around it, and make way where another road leaves from either end.
    const o = this.outer(x, z), k = Math.max(smoothstep(150, 245, dist), smoothstep(0.38, 0.62, dist / (dist + o.gap))); return own + (o.y - own) * k;
  }
}
