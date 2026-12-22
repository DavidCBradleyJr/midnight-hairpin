import * as THREE from 'three';
import { mulberry, fbm, noise, smoothstep } from '../world/rng';

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: false })!];
}
export function tex(c: HTMLCanvasElement, srgb = true, repeat = true, aniso = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
/** Tileable value-noise field */
function field(size: number, cells: number, seed: number, oct: number): Float32Array {
  const r = mulberry(seed), out = new Float32Array(size * size); let amp = 0.5, total = 0;
  for (let o = 0; o < oct; o++, cells *= 2, amp *= 0.55) {
    const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = r();
    total += amp;
    for (let y = 0; y < size; y++) {
      const gy = y / size * cells, y0 = Math.floor(gy), fy = gy - y0, v = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % cells;
      for (let x = 0; x < size; x++) {
        const gx = x / size * cells, x0 = Math.floor(gx), fx = gx - x0, u = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % cells;
        const a = g[y0 * cells + x0] * (1 - u) + g[y0 * cells + x1] * u, b = g[y1 * cells + x0] * (1 - u) + g[y1 * cells + x1] * u;
        out[y * size + x] += amp * (a * (1 - v) + b * v);
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
export function normalFrom(h: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const [c, g] = canvas(size, size), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const l = h[y * size + (x + size - 1) % size], r = h[y * size + (x + 1) % size], u = h[((y + size - 1) % size) * size + x], d = h[((y + 1) % size) * size + x];
    let nx = (l - r) * strength, ny = (d - u) * strength; const n = 1 / Math.hypot(nx, ny, 1);
    const i = (y * size + x) * 4; img.data[i] = (nx * n * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * n * 0.5 + 0.5) * 255; img.data[i + 2] = (n * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return tex(c, false);
}

/** Asphalt albedo (rgb), its aggregate normal and a wetness/roughness map. Covers 8 m x 8 m. */
export function asphalt(size = 1024) {
  const r = mulberry(7), big = field(size, 4, 3, 5), fine = field(size, 128, 5, 3), wet = field(size, 3, 12, 4);
  const height = new Float32Array(size * size);
  const [c, g] = canvas(size, size), img = g.createImageData(size, size);
  const [rc, rg] = canvas(size, size), rough = rg.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const x = i % size, u = x / size;
    const grain = r();
    height[i] = fine[i] * 0.75 + grain * 0.25;
    let v = 42 + (big[i] - 0.5) * 26 + (fine[i] - 0.5) * 40 + (grain > 0.985 ? 38 * r() : 0);
    // two wheel paths per lane polished darker and holding water
    const lane = Math.min(...[0.18, 0.38, 0.62, 0.82].map(p => Math.abs(u - p)));
    const path = 1 - smoothstep(0.02, 0.075, lane);
    v -= path * 7;
    img.data[i * 4] = v * 0.98; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v * 1.05; img.data[i * 4 + 3] = 255;
    const puddle = smoothstep(0.5, 0.66, wet[i] * 0.85 + path * 0.16);
    // G channel = roughness, R channel = puddle mask
    rough.data[i * 4] = puddle * 255; rough.data[i * 4 + 1] = (0.5 + fine[i] * 0.25 - path * 0.1) * 255 * (1 - puddle * 0.82); rough.data[i * 4 + 2] = 0; rough.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0); rg.putImageData(rough, 0, 0);
  // tar-sealed cracks
  g.lineCap = 'round';
  for (let k = 0; k < 7; k++) {
    let x = r() * size, y = r() * size, a = r() * 6.3; g.strokeStyle = `rgba(10,10,12,${0.5 + r() * 0.4})`; g.lineWidth = 2 + r() * 5; g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 30; j++) { a += (r() - 0.5) * 0.9; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); } g.stroke();
  }
  return { map: tex(c, true, true, 16), normalMap: normalFrom(height, size, 2.3), roughnessMap: tex(rc, false, true, 16) };
}
export function concrete(size = 512) {
  const a = field(size, 4, 21, 6), b = field(size, 64, 22, 3), r = mulberry(4);
  const [c, g] = canvas(size, size), img = g.createImageData(size, size); const h = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) { const v = 96 + (a[i] - 0.5) * 70 + (b[i] - 0.5) * 30; img.data.set([v * 0.97, v, v * 0.95, 255], i * 4); h[i] = b[i] * 0.6 + a[i]; }
  g.putImageData(img, 0, 0);
  // water stains and moss from the top
  for (let k = 0; k < 40; k++) { const x = r() * size, w = 4 + r() * 22, l = size * (0.25 + r() * 0.7); const gr = g.createLinearGradient(0, 0, 0, l); gr.addColorStop(0, `rgba(${20 + r() * 18},${28 + r() * 22},18,${0.35 + r() * 0.3})`); gr.addColorStop(1, 'rgba(20,25,18,0)'); g.fillStyle = gr; g.fillRect(x, 0, w, l); }
  // formwork joints
  g.fillStyle = 'rgba(14,16,16,.75)'; g.fillRect(0, 0, 5, size); g.fillRect(0, size * 0.5 - 2, size, 3);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) { g.beginPath(); g.arc(size * (x + 0.5) / 3, size * (y + 0.25) / 2 + 60, 6, 0, 7); g.fill(); }
  return { map: tex(c), normalMap: normalFrom(h, size, 1.6) };
}
export function forestFloor(size = 512) {
  const a = field(size, 4, 31, 6), r = mulberry(9), [c, g] = canvas(size, size), img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const m = a[i], v = 30 + m * 42; img.data.set([v * 0.95 + 8, v * 0.95 + (m > 0.52 ? 9 : 0), v * 0.55, 255], i * 4); }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 5200; k++) { const x = r() * size, y = r() * size, an = r() * 6.3, l = 4 + r() * 10; g.strokeStyle = r() > 0.6 ? `rgba(${110 + r() * 50},${66 + r() * 30},28,.65)` : `rgba(${34 + r() * 26},${50 + r() * 32},24,.7)`; g.lineWidth = 1 + r(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(an) * l, y + Math.sin(an) * l); g.stroke(); }
  return tex(c);
}
export function cedarBranch(): THREE.CanvasTexture {
  const w = 512, h = 512, [c, g] = canvas(w, h), r = mulberry(77);
  // A drooping sugi bough: attached at left centre, tufts of short needles.
  g.lineCap = 'round';
  const tuft = (x: number, y: number, a: number, s: number) => {
    for (let i = 0; i < 16; i++) { const q = a + (r() - 0.5) * 1.7, l = s * (0.6 + r() * 0.7), v = r(); g.strokeStyle = `rgb(${30 + v * 40},${54 + v * 52},${26 + v * 26})`; g.lineWidth = 1.2 + r() * 2.2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(q) * l * 0.6, y + Math.sin(q) * l * 0.6, x + Math.cos(q) * l, y + Math.sin(q) * l + l * 0.25); g.stroke(); }
  };
  for (let b = 0; b < 9; b++) {
    const a0 = (b / 8 - 0.5) * 1.5; let x = 6, y = h * 0.42, a = a0; const len = 1 - Math.abs(a0) * 0.42;
    g.strokeStyle = '#2b2016'; g.lineWidth = 6;
    for (let j = 0; j < 26 * len; j++) { const nx = x + Math.cos(a) * 18, ny = y + Math.sin(a) * 18; g.strokeStyle = '#2c2117'; g.lineWidth = Math.max(1, 6 - j * 0.2); g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); x = nx; y = ny; a += 0.022 + (r() - 0.5) * 0.12; if (j > 2) { tuft(x, y, a - 0.9, 30 + r() * 16); tuft(x, y, a + 0.9, 34 + r() * 18); } }
  }
  const t = tex(c, true, false, 4); return t;
}
export function bark(): THREE.CanvasTexture {
  const w = 256, h = 512, [c, g] = canvas(w, h), r = mulberry(5);
  g.fillStyle = '#4a3527'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { const x = r() * w, y = r() * h - 60, l = 40 + r() * 160, v = r(); g.strokeStyle = v > 0.5 ? `rgba(${116 + r() * 40},${84 + r() * 26},62,.45)` : 'rgba(24,15,10,.55)'; g.lineWidth = 1 + r() * 3; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 4, y + l / 3, x - 4, y + l / 1.5, x + (r() - 0.5) * 8, y + l); g.stroke(); }
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(70,96,52,${r() * 0.25})`; g.beginPath(); g.ellipse(r() * w, r() * h, 10 + r() * 20, 20 + r() * 40, 0, 0, 7); g.fill(); }
  return tex(c);
}
export function fern(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256), r = mulberry(6); g.lineCap = 'round';
  for (let f = 0; f < 15; f++) {
    const a0 = -Math.PI / 2 + (f / 14 - 0.5) * 2.3; let x = 128, y = 252, a = a0;
    for (let j = 0; j < 22; j++) { const s = 8, nx = x + Math.cos(a) * s, ny = y + Math.sin(a) * s, v = 40 + r() * 46; g.strokeStyle = `rgb(${v * 0.7},${v * 1.35},${v * 0.55})`; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); const l = 15 * Math.sin((j + 2) / 25 * Math.PI); for (const q of [-1.1, 1.1]) { g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(a + q) * l, ny + Math.sin(a + q) * l); g.stroke(); } x = nx; y = ny; a += (a0 + Math.PI / 2) * 0.05 + (a0 < -Math.PI / 2 ? -0.025 : 0.025); }
  }
  return tex(c, true, false, 2);
}
export const JP = '"Noto Sans CJK JP","Noto Sans JP","Hiragino Sans","Yu Gothic","Meiryo",sans-serif';
export function sign(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const [c, g] = canvas(w, h); g.textAlign = 'center'; g.textBaseline = 'middle'; draw(g, w, h); return tex(c, true, false, 8);
}
export function glow(size = 128, power = 2): THREE.CanvasTexture {
  const [c, g] = canvas(size, size), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const d = Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2), v = Math.max(0, 1 - d) ** power * 255; img.data.set([v, v, v, 255], (y * size + x) * 4); }
  g.putImageData(img, 0, 0); return tex(c, false, false, 1);
}
/** Light on the road around a car's sills: brightest along the edge, dark once past it. */
export function underglow(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 128), img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const a = Math.max(0, Math.abs(x - 31.5) / 32 - 0.42) / 0.58, b = Math.max(0, Math.abs(y - 63.5) / 64 - 0.6) / 0.4, v = Math.max(0, 1 - Math.hypot(a, b)) ** 2.2 * 255; img.data.set([v, v, v, 255], (y * 64 + x) * 4); }
  g.putImageData(img, 0, 0); return tex(c, false, false, 1);
}
/** Low beam with a sharp upper cut-off kicked up toward the left kerb (Japanese pattern), plus high beam. */
export function beamCookie(high: boolean): THREE.CanvasTexture {
  const s = 512, [c, g] = canvas(s, s), img = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const u = (x / s - 0.5) * 2, v = (0.5 - y / s) * 2; // v up
    const cutoff = -0.03 + Math.max(0, -u - 0.02) * 0.22;
    const spread = Math.exp(-(u * u) / 0.42), low = smoothstep(cutoff + 0.035, cutoff - 0.03, v) * Math.exp(-Math.pow((v + 0.09) / 0.33, 2)) * spread;
    const hot = Math.exp(-((u + 0.1) ** 2) / 0.05 - ((v + 0.07) ** 2) / 0.006) * smoothstep(cutoff + 0.03, cutoff - 0.02, v);
    const spill = 0.05 * Math.exp(-(u * u + v * v) / 0.35);
    const lattice = 0.94 + 0.06 * noise(u * 16, v * 24);
    let k = (low * 0.55 + hot * 0.8 + spill) * lattice;
    if (high) k += Math.exp(-(u * u) / 0.12 - ((v - 0.02) ** 2) / 0.035) * 0.9;
    const e = smoothstep(1, 0.86, Math.hypot(u, v)); const q = Math.min(255, k * e * 255);
    img.data.set([q, q * 0.965, q * 0.87, 255], (y * s + x) * 4);
  }
  g.putImageData(img, 0, 0); const t = tex(c, true, false, 1); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t;
}
