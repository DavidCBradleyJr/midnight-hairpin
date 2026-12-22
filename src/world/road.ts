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

  constructor(readonly def: RoadDef) {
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
    this.y[0] = def.startHeight;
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
    s = Math.max(0, Math.min(this.length, s));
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
