import * as THREE from 'three';
import type { Station } from '../world/city';
import { box, join, tube } from './shapes';
import { canvas, tex, JP, glow } from './textures';
import { retro } from './shared';

/** Everything lit on a forecourt, painted on one sheet: shop fronts, fascias, price board, pole sign. */
function sheet(shops: HTMLCanvasElement) {
  const [c, g] = canvas(2048, 1024), text = (t: string, x: number, y: number, size: number, col: string, w = 2000) => { g.font = `900 ${size}px ${JP}`; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y, w); };
  // mart front: three window bays from the convenience store cell, doors in the middle
  const bay = (sx: number, sw: number, x: number, w: number) => g.drawImage(shops, sx, 84, sw, 254, x, 0, w, 300); g.fillStyle = '#f2f6f5'; g.fillRect(0, 0, 2048, 300); bay(18, 476, 0, 820); bay(18, 476, 1228, 820); bay(120, 200, 820, 408); g.fillStyle = '#d5dcdc'; for (const x of [0, 270, 545, 812, 1016, 1222, 1500, 1776, 2036]) g.fillRect(x, 0, 12, 300); g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(0, 262, 2048, 38); g.fillStyle = '#5a2fb0'; g.fillRect(0, 120, 812, 9); g.fillRect(1236, 120, 812, 9); g.fillStyle = '#ffd34a'; g.fillRect(0, 131, 812, 5); g.fillRect(1236, 131, 812, 5);
  // fascias
  g.fillStyle = '#f7f7fb'; g.fillRect(0, 300, 2048, 150); g.fillStyle = '#5a2fb0'; g.fillRect(0, 300, 2048, 26); g.fillRect(0, 414, 2048, 36); g.fillStyle = '#ffd34a'; g.fillRect(0, 404, 2048, 10); g.fillStyle = '#5a2fb0'; g.beginPath(); g.arc(610, 365, 34, 0, 7); g.fill(); g.fillStyle = '#f7f7fb'; g.beginPath(); g.arc(626, 356, 29, 0, 7); g.fill(); text('ツキマート', 900, 367, 72, '#5a2fb0'); text('TSUKI MART', 1310, 367, 50, '#5a2fb0');
  g.fillStyle = '#0d6b4a'; g.fillRect(0, 450, 2048, 130); g.fillStyle = '#ffe14a'; g.fillRect(0, 556, 2048, 24); g.shadowColor = '#eaff6a'; g.shadowBlur = 26; g.fillStyle = '#eaff6a'; g.beginPath(); g.ellipse(700, 503, 20, 30, 0.6, 0, 7); g.fill(); g.shadowBlur = 0; text('ホタル石油', 930, 505, 76, '#ffffff'); text('HOTARU OIL', 1350, 505, 50, '#ffe14a');
  // price board
  g.fillStyle = '#0d6b4a'; g.fillRect(0, 580, 400, 444); g.fillStyle = '#ffe14a'; g.fillRect(0, 690, 400, 8); text('ホタル石油', 200, 640, 62, '#fff', 370); [['レギュラー', '168'], ['ハイオク', '179'], ['軽油', '147']].forEach(([a, b], i) => { const y = 750 + i * 96; g.fillStyle = '#08120e'; g.fillRect(14, y - 42, 372, 84); text(a, 105, y, 36, '#fff', 160); g.font = '700 74px "Courier New", monospace'; g.fillStyle = '#ff5a2a'; g.fillText(b, 290, y + 4); });
  // mart pole sign, meet board, pump face
  g.fillStyle = '#f7f7fb'; g.fillRect(400, 580, 400, 444); g.fillStyle = '#5a2fb0'; g.fillRect(400, 580, 400, 230); g.fillStyle = '#ffd34a'; g.fillRect(400, 810, 400, 14); g.fillStyle = '#ffe9a0'; g.beginPath(); g.arc(600, 695, 82, 0, 7); g.fill(); g.fillStyle = '#5a2fb0'; g.beginPath(); g.arc(638, 674, 70, 0, 7); g.fill(); text('ツキマート', 600, 875, 70, '#5a2fb0', 370); text('24時間 駐車場 Ｐ', 600, 965, 44, '#1c1c28', 370);
  g.fillStyle = '#e8ecea'; g.fillRect(800, 580, 200, 444); g.fillStyle = '#0d6b4a'; g.fillRect(800, 580, 200, 90); text('ホタル', 900, 626, 48, '#ffe14a', 180); g.fillStyle = '#0b1512'; g.fillRect(822, 690, 156, 96); g.font = '700 40px "Courier New", monospace'; g.fillStyle = '#7dffb0'; g.fillText('42.10', 900, 716); g.fillText('168', 900, 760); [['#d42a1c', 'R'], ['#e8c21c', 'H'], ['#1c7a3a', 'D']].forEach(([q], i) => { g.fillStyle = q; g.fillRect(822 + i * 54, 810, 46, 130); });
  // kiosk front for the gas station
  g.drawImage(shops, 18, 84, 476, 254, 1000, 580, 800, 444); g.fillStyle = '#2a2f30'; for (const x of [1000, 1196, 1392, 1588, 1790]) g.fillRect(x, 580, 12, 444);
  return tex(c, true, false, 8);
}
let made: { lit: THREE.Material; pool: THREE.Material; flood: THREE.Material; gas: THREE.BufferGeometry; kiosk: THREE.BufferGeometry; mart: THREE.BufferGeometry; pole: THREE.BufferGeometry; light: THREE.BufferGeometry; poolG: THREE.BufferGeometry } | null = null;
/** A picture off the sheet, w by h metres, facing +z. Pixel rectangle in 2048 x 1024. */
const pic = (w: number, h: number, x: number, y: number, z: number, r: [number, number, number, number], turn = 0) => { const g = new THREE.PlaneGeometry(w, h), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, (r[0] + u.getX(i) * r[2]) / 2048, 1 - (r[1] + (1 - u.getY(i)) * r[3]) / 1024); return new THREE.Mesh(g.rotateY(turn).translate(x, y, z)); };
function make(shops: THREE.Texture) {
  const map = sheet(shops.image as HTMLCanvasElement), lit = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.95, roughness: 0.35, side: THREE.DoubleSide });
  const white = 0xe8ecea, grey = 0x8b9294, dark = 0x24282b, green = 0x0d6b4a, purple = 0x5a2fb0;
  const gas = join(box(25, 0.75, 14, 0, 5.35, 0, white), box(25.1, 0.12, 14.1, 0, 5.06, 0, 0xffe14a, 0.5), box(24.6, 0.1, 13.6, 0, 4.98, 0, 0xc9d2d2, 0.12), ...[-9, -3, 3, 9].flatMap(x => [-4.4, 0, 4.4].map(z => box(2.3, 0.06, 0.75, x, 4.93, z, 0xf2fbff, 5))), ...[-3.3, 3.3].flatMap(z => [box(13, 0.18, 1.3, 0, 0.09, z, 0xb9beb9), box(0.42, 5, 0.42, -5.4, 2.5, z, white), box(0.42, 5, 0.42, 5.4, 2.5, z, white), ...[-2.6, 2.6].map(x => box(1.1, 1.75, 0.62, x, 1.05, z, white)), ...[-6.3, 6.3].map(x => tube(0.08, 0.08, 0.9, x, 0.6, z, 0xffc21a))]));
  const kiosk = join(box(18, 4.2, 8, 0, 2.1, 0, 0x9aa19f), box(18.3, 0.25, 8.3, 0, 4.3, 0, dark), box(5.2, 3.2, 0.1, -5.8, 1.7, 4.02, 0x3a4144), ...[0, 1, 2, 3].map(i => tube(0.36, 0.36, 0.26, 8.1, 0.14 + i * 0.27, 4.6, 0x101214, 12)));
  const mart = join(box(28, 4.7, 13, 0, 2.35, 0, 0xb9bfbe), box(28.3, 0.2, 13.3, 0, 4.8, 0, dark), box(28, 0.12, 1.6, 0, 3.32, 7.1, white), ...[-11, -5.5, 0, 5.5, 11].map(x => box(3.6, 0.05, 0.22, x, 3.24, 7.3, 0xf4fbff, 5)), ...[-10, -7, -4, 4, 7, 10].map(x => box(0.09, 0.02, 5, x, 0.06, 11, 0xd8dcd8)), ...[-8.5, -5.5, 5.5, 8.5].map(x => box(1.7, 0.13, 0.16, x, 0.1, 8.9, 0xc9cdc8)), box(1, 1.2, 0.6, -12.6, 0.6, 7, 0x3a6a8a), box(1, 1.2, 0.6, -11.4, 0.6, 7, 0x8a8a3a), box(0.4, 0.06, 0.4, 0, 0.03, 0, purple));
  const pole = join(box(0.3, 7.6, 0.3, -1.1, 3.8, 0, grey), box(0.3, 7.6, 0.3, 1.1, 3.8, 0, grey), box(3.3, 3.6, 0.36, 0, 6.2, 0, dark), box(3, 0.4, 1.1, 0, 0.2, 0, 0x7c8280)); void green;
  const light = join(tube(0.07, 0.11, 7, 0, 3.5, 0, grey), box(1.7, 0.1, 0.5, 0, 7, 0.2, dark), box(1.5, 0.03, 0.36, 0, 6.93, 0.22, 0xf4fbff, 13));
  const gt = glow(128, 1.5), add = (c: number) => new THREE.MeshBasicMaterial({ map: gt, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 });
  return made = { lit: retro(lit, 0.05, false), pool: add(0x4c565c), flood: add(0x5a6470), gas, kiosk, mart, pole, light, poolG: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2) };
}
/** One station, ready to add to a street chunk whose origin is `o`. Shapes are shared between stations. */
export function stationGroup(s: Station, o: { x: number; z: number }, plain: THREE.Material, shops: THREE.Texture): THREE.Group {
  const m = made ?? make(shops), G = new THREE.Group(); const at = (d: number, along: number, turn = 0) => { const p = s.at(d, along), q = new THREE.Group(); q.position.set(p.x - o.x, p.y - 0.04, p.z - o.z); q.rotation.y = p.h + turn; G.add(q); return q; }, put = (to: THREE.Group, ...l: (THREE.BufferGeometry | THREE.Mesh)[]) => { for (const e of l) { const k = e instanceof THREE.Mesh ? e : new THREE.Mesh(e, plain); if (e instanceof THREE.Mesh) { k.material = m.lit; k.userData.own = true; } k.castShadow = false; k.receiveShadow = e instanceof THREE.BufferGeometry; to.add(k); } };
  const spill = (to: THREE.Group, w: number, d: number, z: number, mat: THREE.Material) => { const k = new THREE.Mesh(m.poolG, mat); k.scale.set(w, 1, d); k.position.set(0, 0.12, z); k.renderOrder = 1; to.add(k); };
  if (s.kind === 'gas') { const c = at(19, 30); put(c, m.gas, pic(25, 0.75, 0, 5.36, 7.02, [380, 450, 1290, 130]), pic(25, 0.75, 0, 5.36, -7.02, [380, 450, 1290, 130], Math.PI), pic(14, 0.75, 12.52, 5.36, 0, [560, 450, 800, 130], Math.PI / 2), pic(14, 0.75, -12.52, 5.36, 0, [560, 450, 800, 130], -Math.PI / 2)); for (const z of [-3.3, 3.3]) for (const x of [-2.6, 2.6]) put(c, pic(0.9, 1.6, x, 1.1, z + 0.32, [800, 580, 200, 444]), pic(0.9, 1.6, x, 1.1, z - 0.32, [800, 580, 200, 444], Math.PI)); spill(c, 42, 32, 0, m.pool);
    const k = at(37, 30); put(k, m.kiosk, pic(11, 2.9, 3, 1.75, 4.03, [1000, 580, 800, 444]), pic(18, 0.95, 0, 3.75, 4.04, [380, 450, 1290, 130])); }
  else { const k = at(35, 30); put(k, m.mart, pic(27.4, 3.1, 0, 1.62, 6.52, [0, 0, 2048, 300]), pic(28, 1.4, 0, 4.05, 6.54, [160, 300, 1740, 150]), pic(13, 1.4, 14.02, 4.05, 0, [560, 300, 900, 150], Math.PI / 2), pic(13, 1.4, -14.02, 4.05, 0, [560, 300, 900, 150], -Math.PI / 2)); spill(k, 44, 24, 13, m.pool); }
  const p = at(2.6, 5, Math.PI / 2), r: [number, number, number, number] = s.kind === 'gas' ? [0, 580, 400, 444] : [400, 580, 400, 444]; put(p, m.pole, pic(3.1, 3.4, 0, 6.2, 0.2, r), pic(3.1, 3.4, 0, 6.2, -0.2, r, Math.PI));
  for (const a of [54, 68]) { const l = at(21, a); put(l, m.light); spill(l, 26, 24, 8, m.flood); }
  G.traverse(q => q.layers.enable(1)); return G;
}
