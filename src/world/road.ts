/**
 * A road is authored as a list of hand-written segments (length, bend, grade) and baked
 * into 1 m samples. Conventions used everywhere in the game:
 *   heading h: forward = (sin h, 0, cos h). Positive curvature / lateral offset = LEFT.
 */
export interface Segment {
  len: number;          // metres
  turn?: number;        // degrees over the segment, + left
  grade?: number;       // percent, negative = downhill
  width?: number;       // half width in metres
  bank?: number;        // degrees, + leans into the bend
  tag?: string;
}
export interface RoadDef {
  id: string; name: string; nameJa: string;
  segments: Segment[];
  startHeight: number;
  easing: number;       // metres of transition blended into each bend
  origin?: { x: number; z: number; h: number }; // where the first metre sits on the map, and its heading in degrees
}
/** A road laid through points on the map instead of written bend by bend. */
export interface PathDef {
  id: string; name: string; nameJa: string; points: { x: number; y: number; z: number }[];
  halfWidth: number | ((s: number, length: number) => number); closed?: boolean; median?: boolean; elevated?: boolean; bank?: boolean; smoothY?: number;
}
export interface RoadPoint {
  x: number; y: number; z: number; h: number;
  k: number; kv: number; grade: number; bank: number; halfWidth: number; d: number; s: number;
}
export interface Hairpin { s: number; number: number; left: boolean; radius: number; from: number; to: number }

function smooth(a: Float64Array, radius: number, passes: number): Float64Array {
  let src = a;
  for (let p = 0; p < passes; p++) {
    const out = new Float64Array(src.length);
    let sum = 0;
    const at = (i: number) => src[Math.max(0, Math.min(src.length - 1, i))];
    for (let i = -radius; i <= radius; i++) sum += at(i);
    for (let i = 0; i < src.length; i++) {
      out[i] = sum / (2 * radius + 1);
      sum += at(i + radius + 1) - at(i - radius);
    }
    src = out;
  }
  return src;
}

export class Road {
  readonly n: number;
  readonly length: number;
  readonly x: Float64Array; readonly y: Float64Array; readonly z: Float64Array;
  readonly h: Float64Array; readonly k: Float64Array; readonly kv: Float64Array;
  readonly grade: Float64Array; readonly bank: Float64Array; readonly halfWidth: Float64Array;
  readonly hairpins: Hairpin[] = [];
  readonly tags: { tag: string; from: number; to: number }[] = [];

  readonly closed: boolean = false; readonly median: boolean = false; readonly elevated: boolean = false;
  constructor(readonly def: RoadDef | PathDef) {
    if ('points' in def) {
      this.closed = !!def.closed; this.median = !!def.median; this.elevated = !!def.elevated;
      const b = bake(def); this.n = b.x.length; this.length = this.n - 1; ({ x: this.x, y: this.y, z: this.z, h: this.h, k: this.k, kv: this.kv, grade: this.grade, bank: this.bank, halfWidth: this.halfWidth } = b); return;
    }
    const total = Math.round(def.segments.reduce((a, s) => a + s.len, 0));
    const n = total + 1;
    this.n = n; this.length = total;
    let k = new Float64Array(n), g = new Float64Array(n), w = new Float64Array(n), b = new Float64Array(n);
    let i = 0, hairpinNo = 0, travelled = 0;
    for (const seg of def.segments) {
      const end = Math.min(n, Math.round(travelled + seg.len) + (travelled + seg.len >= total ? 1 : 0));
      const curv = ((seg.turn ?? 0) * Math.PI / 180) / seg.len;
      const start = i;
      for (; i < end; i++) {
        k[i] = curv; g[i] = (seg.grade ?? -6) / 100; w[i] = seg.width ?? 3.5;
        b[i] = (seg.bank ?? Math.min(5, Math.abs(curv) * 90)) * Math.sign(curv) * Math.PI / 180;
      }
      if (Math.abs(seg.turn ?? 0) >= 140) {
        this.hairpins.push({ s: (start + end) / 2, number: ++hairpinNo, left: curv > 0, radius: 1 / Math.abs(curv), from: start, to: end });
      }
      if (seg.tag) this.tags.push({ tag: seg.tag, from: start, to: end });
      travelled += seg.len;
    }
    k = smooth(k, def.easing, 2) as Float64Array<ArrayBuffer>;
    g = smooth(g, 14, 2) as Float64Array<ArrayBuffer>;
    w = smooth(w, 8, 2) as Float64Array<ArrayBuffer>;
    b = smooth(b, 12, 2) as Float64Array<ArrayBuffer>;
    this.k = k; this.grade = g; this.halfWidth = w; this.bank = b;
    this.x = new Float64Array(n); this.y = new Float64Array(n); this.z = new Float64Array(n);
    this.h = new Float64Array(n); this.kv = new Float64Array(n);
    this.y[0] = def.startHeight; if (def.origin) { this.x[0] = def.origin.x; this.z[0] = def.origin.z; this.h[0] = def.origin.h * Math.PI / 180; }
    for (let j = 1; j < n; j++) {
      this.h[j] = this.h[j - 1] + (k[j] + k[j - 1]) / 2;
      const hm = (this.h[j] + this.h[j - 1]) / 2;
      this.x[j] = this.x[j - 1] + Math.sin(hm);
      this.z[j] = this.z[j - 1] + Math.cos(hm);
      this.y[j] = this.y[j - 1] + (g[j] + g[j - 1]) / 2;
    }
    for (let j = 1; j < n - 1; j++) this.kv[j] = (g[j + 1] - g[j - 1]) / 2;
  }

  /** Nearest road point. `hint` is the previous s; pass -1 for a global search. */
  locate(px: number, pz: number, hint: number, out: RoadPoint): RoadPoint {
    let lo = 0, hi = this.n - 1;
    if (hint >= 0 && this.closed) {
      let bi = 0, bd2 = Infinity; const N = this.n - 1, c = Math.floor(hint);
      for (let q = c - 14; q <= c + 15; q++) { const i = ((q % N) + N) % N, dx = px - this.x[i], dz = pz - this.z[i], d = dx * dx + dz * dz; if (d < bd2) { bd2 = d; bi = i; } }
      const h = this.h[bi], along = (px - this.x[bi]) * Math.sin(h) + (pz - this.z[bi]) * Math.cos(h); let s = bi + Math.max(-1, Math.min(1, along)); if (s < 0) s += N; if (s >= N) s -= N;
      this.at(s, out); out.d = (px - out.x) * Math.cos(out.h) - (pz - out.z) * Math.sin(out.h); return out;
    }
    if (hint >= 0) { lo = Math.max(0, Math.floor(hint) - 14); hi = Math.min(this.n - 1, Math.ceil(hint) + 14); }
    let best = lo, bd = Infinity;
    for (let i = lo; i <= hi; i++) {
      const dx = px - this.x[i], dz = pz - this.z[i], d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    const h = this.h[best];
    const along = (px - this.x[best]) * Math.sin(h) + (pz - this.z[best]) * Math.cos(h);
    const s = Math.max(0, Math.min(this.length, best + Math.max(-1, Math.min(1, along))));
    this.at(s, out);
    // left normal = (cos h, -sin h)
    out.d = (px - out.x) * Math.cos(out.h) - (pz - out.z) * Math.sin(out.h);
    return out;
  }

  at(s: number, out: RoadPoint): RoadPoint {
    s = this.closed ? ((s % this.length) + this.length) % this.length : Math.max(0, Math.min(this.length, s));
    const i = Math.min(this.n - 2, Math.floor(s)), f = s - i, g = 1 - f;
    out.s = s; out.d = 0;
    out.x = this.x[i] * g + this.x[i + 1] * f; out.y = this.y[i] * g + this.y[i + 1] * f; out.z = this.z[i] * g + this.z[i + 1] * f;
    out.h = this.h[i] * g + this.h[i + 1] * f; out.k = this.k[i] * g + this.k[i + 1] * f; out.kv = this.kv[i] * g + this.kv[i + 1] * f;
    out.grade = this.grade[i] * g + this.grade[i + 1] * f; out.bank = this.bank[i] * g + this.bank[i + 1] * f;
    out.halfWidth = this.halfWidth[i] * g + this.halfWidth[i + 1] * f;
    return out;
  }

  /** World position of (s, d): d metres left of the centre line, following bank. */
  place(s: number, d: number, out: { x: number; y: number; z: number }) {
    const p = this.at(s, scratch);
    out.x = p.x + Math.cos(p.h) * d; out.z = p.z - Math.sin(p.h) * d;
    out.y = p.y - Math.tan(p.bank) * d;   // left bend leans left: left side lower
    return out;
  }
}
export const newPoint = (): RoadPoint => ({ x: 0, y: 0, z: 0, h: 0, k: 0, kv: 0, grade: 0, bank: 0, halfWidth: 3.5, d: 0, s: 0 });
const scratch = newPoint();

/** Catmull-Rom through the points, resampled to exactly one sample per metre. */
function bake(def: PathDef) {
  const P = def.points, m = P.length, c = !!def.closed, get = (i: number) => c ? P[((i % m) + m) % m] : i < 0 ? { x: 2 * P[0].x - P[1].x, y: P[0].y, z: 2 * P[0].z - P[1].z } : i >= m ? { x: 2 * P[m - 1].x - P[m - 2].x, y: P[m - 1].y, z: 2 * P[m - 1].z - P[m - 2].z } : P[i];
  const fx: number[] = [], fy: number[] = [], fz: number[] = [], len: number[] = [0];
  for (let i = 0; i < (c ? m : m - 1); i++) {
    const a = get(i - 1), b = get(i), d = get(i + 1), e = get(i + 2); const kn = (p: any, q: any) => Math.max(1e-3, Math.hypot(p.x - q.x, p.z - q.z) ** 0.5);
    const t0 = 0, t1 = t0 + kn(a, b), t2 = t1 + kn(b, d), t3 = t2 + kn(d, e), steps = Math.max(2, Math.ceil(Math.hypot(b.x - d.x, b.z - d.z) / 0.8));
    for (let j = 0; j < steps; j++) {
      const t = t1 + (t2 - t1) * j / steps, mix = (p: number, q: number, u: number, v: number) => (p * (v - t) + q * (t - u)) / (v - u);
      const v = (k: 'x' | 'z') => { const A1 = mix(a[k], b[k], t0, t1), A2 = mix(b[k], d[k], t1, t2), A3 = mix(d[k], e[k], t2, t3); return mix(mix(A1, A2, t0, t2), mix(A2, A3, t1, t3), t1, t2); };
      const f = j / steps; fx.push(v('x')); fz.push(v('z')); fy.push(b.y + (d.y - b.y) * f * f * (3 - 2 * f));
    }
  }
  const last = c ? P[0] : P[m - 1]; fx.push(last.x); fy.push(last.y); fz.push(last.z);
  for (let i = 1; i < fx.length; i++) len.push(len[i - 1] + Math.hypot(fx[i] - fx[i - 1], fz[i] - fz[i - 1]));
  const L = Math.max(4, Math.round(len[len.length - 1])), n = L + 1, F = () => new Float64Array(n), x = F(), z = F(), h = F(), k = F(), kv = F(), grade = F(), bank = F(), halfWidth = F(); let y = F();
  for (let i = 0, j = 0; i < n; i++) { const q = i / L * len[len.length - 1]; while (j < len.length - 2 && len[j + 1] < q) j++; const f = (q - len[j]) / Math.max(1e-9, len[j + 1] - len[j]); x[i] = fx[j] + (fx[j + 1] - fx[j]) * f; y[i] = fy[j] + (fy[j + 1] - fy[j]) * f; z[i] = fz[j] + (fz[j + 1] - fz[j]) * f; }
  const w = (i: number) => c ? ((i % L) + L) % L : Math.max(0, Math.min(L, i));
  if (def.smoothY) { const r = def.smoothY, y0 = y[0], y1 = y[L]; for (let p = 0; p < 2; p++) { const o = F(); let sum = 0; for (let i = -r; i <= r; i++) sum += y[w(i)]; for (let i = 0; i < n; i++) { o[i] = sum / (2 * r + 1); sum += y[w(i + r + 1)] - y[w(i - r)]; } y = o; } if (!c) for (let i = 0; i < Math.min(r, L / 2); i++) { const q = 1 - i / r; y[i] += (y0 - y[i]) * q; y[L - i] += (y1 - y[L - i]) * q; } }
  for (let i = 0; i < n; i++) { const a = w(i - 1), b = w(i + 1); let g = Math.atan2(x[b] - x[a], z[b] - z[a]); if (i) { while (g - h[i - 1] > Math.PI) g -= 2 * Math.PI; while (g - h[i - 1] < -Math.PI) g += 2 * Math.PI; } h[i] = g; grade[i] = (y[b] - y[a]) / Math.max(1, Math.hypot(x[b] - x[a], z[b] - z[a])); }
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 3), b = Math.min(L, i + 3); k[i] = (h[b] - h[a]) / (b - a); kv[i] = (grade[Math.min(L, i + 4)] - grade[Math.max(0, i - 4)]) / 8; }
  for (let i = 0; i < n; i++) { bank[i] = def.bank ? Math.max(-0.075, Math.min(0.075, k[i] * 1.6)) * Math.min(1, i / 60, (L - i) / 60) : 0; halfWidth[i] = typeof def.halfWidth === 'number' ? def.halfWidth : def.halfWidth(i, L); }
  return { x, y, z, h, k, kv, grade, bank, halfWidth };
}
