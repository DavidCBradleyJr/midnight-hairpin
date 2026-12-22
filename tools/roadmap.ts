import { writeFileSync } from 'node:fs';
import { Road } from '../src/world/road';
import { kurosugi } from '../src/data/kurosugi';
const r = new Road(kurosugi);
let min = Infinity, at = [0, 0];
for (let i = 0; i < r.n; i += 3) for (let j = i + 70; j < r.n; j += 3) {
  const d = Math.hypot(r.x[i] - r.x[j], r.z[i] - r.z[j]); if (d < min) { min = d; at = [i, j]; }
}
const bx = [Math.min(...r.x), Math.max(...r.x)], bz = [Math.min(...r.z), Math.max(...r.z)];
let kmax = 0; for (const k of r.k) kmax = Math.max(kmax, Math.abs(k));
console.log({ len: r.length, drop: r.y[0] - r.y[r.n - 1], closest: min.toFixed(1), at, bx, bz, minRadius: 1 / kmax, hairpins: r.hairpins.map(h => [Math.round(h.s), h.left ? 'L' : 'R', h.radius.toFixed(1)]) });
let p = ''; for (let i = 0; i < r.n; i += 4) p += `${i ? 'L' : 'M'}${-r.x[i]} ${-r.z[i]}`;
const t = r.tags.map(t => `<text x="${-r.x[t.from]}" y="${-r.z[t.from]}" font-size="16">${t.tag} ${t.from}</text>`).join('') + r.hairpins.map(h => `<text x="${-r.x[Math.round(h.s)]}" y="${-r.z[Math.round(h.s)]}" fill="red" font-size="22">${h.number}</text>`).join('');
writeFileSync('shots/map.html', `<body style="margin:0;background:#fff"><svg width="900" height="900" viewBox="${-bx[1] - 40} ${-bz[1] - 40} ${bx[1] - bx[0] + 80} ${bz[1] - bz[0] + 80}"><path d="${p}" fill="none" stroke="#333" stroke-width="7"/>${t}</svg>`);
