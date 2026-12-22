import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Road, newPoint } from './road';
import { Terrain } from './terrain';
import { mulberry, fbm, smoothstep } from './rng';
import * as T from '../render/textures';
import { retro, chain, addWorld, shared } from '../render/shared';

export interface Lamp { pos: THREE.Vector3; color: THREE.Color; power: number; range: number; flicker?: number }
export interface World {
  group: THREE.Group; road: Road; terrain: Terrain; lamps: Lamp[];
  chunks: { object: THREE.Object3D; s: number; near?: boolean }[];
  laybyS: number; startS: number; finishS: number; splits: number[];
  finishLight: THREE.Mesh[]; flora: { trunk: THREE.BufferGeometry; crowns: THREE.BufferGeometry[]; far: THREE.BufferGeometry; leaf: THREE.Material; bark: THREE.Material; ground: THREE.Material };
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Collects quads into one geometry. */
export class Quads {
  p: number[] = []; uv: number[] = []; idx: number[] = []; c: number[] = [];
  vert(x: number, y: number, z: number, u: number, v: number, col = 1) { this.p.push(x, y, z); this.uv.push(u, v); this.c.push(col, col, col); return this.p.length / 3 - 1; }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d); }
  build(colors = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.idx); g.computeVertexNormals(); return g;
  }
}

/** Sweep a cross-section along the road. profile: [lateral d, height, v] per point, evaluated for each s. */
export function sweep(road: Road, from: number, to: number, step: number, uScale: number, profile: (s: number) => [number, number, number][], shade?: (s: number, j: number) => number) {
  const q = new Quads(), p = V(); let prev: number[] = [];
  for (let s = from; ; s = Math.min(to, s + step)) {
    const row = profile(s).map(([d, h, v], j) => { road.place(s, d, p); return q.vert(p.x, p.y + h, p.z, v, s * uScale, shade ? shade(s, j) : 1); });
    if (prev.length) for (let j = 0; j < row.length - 1; j++) q.quad(prev[j], row[j], row[j + 1], prev[j + 1]);
    prev = row; if (s >= to) break;
  }
  return q;
}

export function buildWorld(road: Road, outer?: (x: number, z: number) => { y: number; gap: number }): World {
  const group = new THREE.Group(), terrain = new Terrain(road, outer), lamps: Lamp[] = [], chunks: World['chunks'] = [];
  const r = mulberry(2024), pt = newPoint(), p = V(), n = road.length;
  const tag = (name: string) => road.tags.find(t => t.tag === name)!;
  const CH = 120;
  const add = (o: THREE.Object3D, s: number, near = false) => { group.add(o); chunks.push({ object: o, s, near }); return o; };

  // ---------------------------------------------------------------- materials
  const asphalt = T.asphalt();
  const roadMat = new THREE.MeshStandardMaterial({ map: asphalt.map, normalMap: asphalt.normalMap, roughnessMap: asphalt.roughnessMap, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 0.9 });
  chain(roadMat, 'wetroad', sh => {
    sh.uniforms.uWet = shared.uWet; addWorld(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWet; float gPud = 0.;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // break up tiling with a second, larger sample
        vec3 big = texture2D(map, vMapUv * .173 + .31).rgb; diffuseColor.rgb *= .55 + big / .17 * .45;
        diffuseColor.rgb *= mix(1., .5, uWet);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
        { vec4 a = texture2D(roughnessMap, vRoughnessMapUv); vec4 b = texture2D(roughnessMap, vRoughnessMapUv * .213 + .17);
          float level = uWet * 1.5 - .42;
          gPud = smoothstep(.18, .75, (a.r * .55 + b.r * .75) * .8 + level * .55) * step(.02, uWet);
          float film = mix(a.g + .25, a.g * .62 + .1, clamp(uWet * 1.7, 0., 1.));
          roughnessFactor = clamp(mix(film, .055, gPud), .05, 1.); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, gPud * .93));`);
  });
  const conc = T.concrete();
  const wallMat = new THREE.MeshStandardMaterial({ map: conc.map, normalMap: conc.normalMap, roughness: 0.82, vertexColors: true });
  const curbMat = new THREE.MeshStandardMaterial({ map: conc.map, roughness: 0.75, color: 0x9a9c98 });
  const floorTex = T.forestFloor();
  const groundMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95, vertexColors: true });
  const paintTex = (() => { const [c, g] = T.canvas(128, 512), q = mulberry(3); g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 512); g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 1500; i++) { g.globalAlpha = q() * 0.75; g.fillRect(q() * 128, q() * 512, 1 + q() * 5, 1 + q() * 7); } return T.tex(c); })();
  const paint = (color: number, k = 0.55) => retro(new THREE.MeshStandardMaterial({ map: paintTex, color, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, depthWrite: false }), k);
  const white = paint(0xd9dcd8), amber = paint(0xe08a1a), red = paint(0x9c2a1c, 0.4);
  const steel = retro(new THREE.MeshStandardMaterial({ color: 0xc9cdca, metalness: 0.35, roughness: 0.42 }), 0.1, false);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xa9aeac, metalness: 0.4, roughness: 0.5 });
  const pole = new THREE.MeshStandardMaterial({ color: 0x86877f, roughness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xd9581a, roughness: 0.5 });
  const refl = (c: number) => retro(new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 }), 9, false);
  const reflOrange = refl(0xff7a18), reflWhite = refl(0xe8f0ff), reflRed = refl(0xff2a14);

  // ---------------------------------------------------------------- road, paint, gutters, walls, rails, verge
  for (let a = 0; a < n; a += CH) {
    const b = Math.min(n, a + CH), mid = (a + b) / 2;
    const W = (s: number) => road.at(s, pt).halfWidth;
    const surf = new THREE.Mesh(sweep(road, a, b, 1, 1 / 8, s => { const w = W(s); return [-1, -0.5, 0, 0.5, 1].map(f => [f * w, (1 - f * f) * 0.035, 0.5 + f * w / 8] as [number, number, number]); }).build(), roadMat);
    surf.receiveShadow = true; add(surf, mid);
    const strip = (d: (s: number) => number, w: number, mat: THREE.Material, from = a, to = b) => {
      const m = new THREE.Mesh(sweep(road, from, to, 1, 0.25, s => { const c = d(s), hw = W(s), y = (q: number) => (1 - (q / hw) ** 2) * 0.035 + 0.006; return [[c - w / 2, y(c - w / 2), 0], [c + w / 2, y(c + w / 2), 1]]; }).build(), mat);
      m.receiveShadow = true; m.renderOrder = 1; add(m, mid);
    };
    strip(s => W(s) - 0.28, 0.13, white); strip(s => -W(s) + 0.28, 0.13, white);
    strip(() => 0, 0.14, amber);
    for (const side of [1, -1]) {
      // concrete gutter with a channel
      const g = new THREE.Mesh(sweep(road, a, b, 2, 0.5, s => { const w = W(s) * side; const o = side; const row: [number, number, number][] = [[w, 0, 0], [w + 0.09 * o, 0.012, 0.1], [w + 0.13 * o, -0.13, 0.25], [w + 0.4 * o, -0.13, 0.5], [w + 0.44 * o, 0.05, 0.7], [w + 0.6 * o, 0.05, 0.85], [w + 0.61 * o, -0.2, 1]]; return side > 0 ? row : row.reverse(); }).build(), curbMat);
      g.receiveShadow = true; add(g, mid);
      // verge down/up to the terrain
      const edge = terrain.edge[side > 0 ? 0 : 1];
      const V0 = 0.58, far = 11;
      const verge = sweep(road, a, b, 2, 0.16, s => {
        const w = W(s), wall = edge[Math.round(s)] === 'wall', row: [number, number, number][] = [];
        const y0 = road.at(s, pt).y;
        road.place(s, side * (w + far), p); const end = terrain.height(p.x, p.z) - 0.02 - y0 + Math.tan(pt.bank) * side * (w + far);
        const start = wall ? 2.35 : 0;
        for (const f of [0, 0.12, 0.3, 0.55, 0.8, 1]) {
          const d = V0 + (wall ? 0.35 : 0) + (far - V0) * f; road.place(s, side * (w + d), p);
          const bump = f > 0 && f < 1 ? (fbm(p.x * 0.5, p.z * 0.5, 2) - 0.5) * 0.8 : 0;
          row.push([side * (w + d), start + (end - start) * smoothstep(0, 1, f) + bump * f, d * 0.16]);
        }
        return side > 0 ? row : row.reverse();
      }, (_, j) => 0.75 + 0.25 * Math.abs(j - 2.5) / 2.5);
      const vm = new THREE.Mesh(verge.build(true), groundMat); vm.receiveShadow = true; add(vm, mid);
    }
  }
  // Hairpins: red zebra bands on the approach and painted text that reads from the driver's seat.
  const band = (s: number, len: number) => { const m = new THREE.Mesh(sweep(road, s, s + len, 0.5, 0.25, q => { const w = road.at(q, pt).halfWidth - 0.4; return [[-w, 0.012, 0], [0, 0.044, 2], [w, 0.012, 4]]; }).build(), red); m.renderOrder = 1; m.receiveShadow = true; add(m, s); };
  for (const h of road.hairpins) for (let k = 0; k < 6; k++) band(h.from - 20 - k * 6, 2.4);
  const roadText = (s: number, text: string, d: number) => {
    const t = T.sign(160, 1024, (g, w, hh) => { g.fillStyle = '#fff'; const N = text.length, ch = hh / N; g.font = `900 ${150}px ${T.JP}`; [...text].forEach((c, i) => { g.save(); g.translate(w / 2, ch * (i + 0.5)); g.scale(1, ch / 165); g.fillText(c, 0, 0); g.restore(); }); });
    const len = text.length * 3.4;
    // First character is met first by the driver.
    const q = sweep(road, s, s + len, 1, 1, u => { const f = (u - s) / len; return [[d - 0.95, 0.03, f], [d + 0.95, 0.03, f]]; });
    for (let i = 0; i < q.uv.length; i += 2) { const right = (i / 2) % 2 === 0, f = q.uv[i]; q.uv[i] = right ? 1 : 0; q.uv[i + 1] = f; }
    // characters stay upright: flip each cell
    const m = new THREE.Mesh(q.build(), retro(new THREE.MeshStandardMaterial({ map: t, transparent: true, color: 0xdfe2de, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, depthWrite: false }), 0.55));
    m.renderOrder = 2; add(m, s);
  };
  // Japanese road lettering is laid far-to-near so each glyph reads upright; write it reversed along s.
  for (const h of road.hairpins) roadText(h.from - 78, [...'速度落せ'].reverse().join(''), 1.75);

  // Walls and guard rails, in runs
  const wave: [number, number][] = [[0.0, 0.46], [0.055, 0.5], [0.075, 0.555], [0.02, 0.61], [0.02, 0.65], [0.075, 0.705], [0.055, 0.76], [0.0, 0.8]];
  const posts: { m: THREE.Matrix4; s: number }[] = [], caps: { m: THREE.Matrix4; s: number; left: boolean }[] = [];
  for (const side of [1, -1]) {
    const edge = terrain.edge[side > 0 ? 0 : 1];
    for (let a = 0; a < n;) {
      let b = a; while (b < n && edge[b] === edge[a] && b - a < CH) b++;
      const W = (s: number) => side * (road.at(s, pt).halfWidth + 0.72), mid = (a + b) / 2;
      if (edge[a] === 'wall') {
        const g = sweep(road, a, b, 2, 0.28, s => { const w = W(s) - side * 0.1; const row: [number, number, number][] = [[w, -0.1, 0], [w + side * 0.16, 1.1, 0.5], [w + side * 0.32, 2.35, 1], [w + side * 0.62, 2.42, 1.12], [w + side * 0.64, 1.9, 1.3]]; return (side > 0 ? row : row.reverse()).map(([d, h, v]) => [d, h, v] as [number, number, number]); }, (_, j) => [0.6, 0.9, 1, 1, 0.6][j]).build(true);
        // texture runs vertically up the wall
        const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
        const m = new THREE.Mesh(g, wallMat); m.receiveShadow = true; add(m, mid);
      } else {
        const g = sweep(road, a, b, 1, 1, s => { const w = W(s); const row = wave.map(([o, h]) => [w - side * o, h, h] as [number, number, number]); return side > 0 ? row : row.reverse(); }).build();
        const m = new THREE.Mesh(g, steel); m.castShadow = true; m.receiveShadow = true; add(m, mid);
        const back = new THREE.Mesh(sweep(road, a, b, 2, 1, s => { const w = W(s) + side * 0.03; const row: [number, number, number][] = [[w, 0.8, 0], [w, 0.46, 1]]; return side > 0 ? row : row.reverse(); }).build(), postMat); add(back, mid);
        for (let s = Math.ceil(a / 4) * 4; s < b; s += 4) { road.place(s, W(s) + side * 0.09, p); posts.push({ s, m: new THREE.Matrix4().compose(V(p.x, p.y + 0.36, p.z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), road.at(s, pt).h), V(1, 1, 1)) }); }
      }
      for (let s = Math.ceil(a / 20) * 20; s < b; s += Math.abs(road.k[Math.round(s)]) > 0.02 ? 5 : 20) { const wall = edge[a] === 'wall'; road.place(s, W(s) - side * (wall ? 0.03 : 0.02), p); caps.push({ s, left: side > 0, m: new THREE.Matrix4().compose(V(p.x, p.y + (wall ? 0.95 : 0.9), p.z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), road.at(s, pt).h + Math.PI), V(1, 1, 1)) }); }
      a = b;
    }
  }
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: { m: THREE.Matrix4; s: number }[], shadow = false) => {
    for (let a = 0; a < n; a += CH) {
      const l = list.filter(q => q.s >= a && q.s < a + CH); if (!l.length) continue;
      const m = new THREE.InstancedMesh(geo, mat, l.length); l.forEach((q, i) => m.setMatrixAt(i, q.m)); m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); add(m, a + CH / 2);
    }
  };
  inst(new THREE.CylinderGeometry(0.057, 0.057, 0.95, 8), postMat, posts, true);
  const disc = new THREE.CircleGeometry(0.05, 12);
  inst(disc, reflWhite, caps.filter(c => c.left)); inst(disc, reflOrange, caps.filter(c => !c.left));

  // ---------------------------------------------------------------- terrain
  {
    const step = 6, nx = Math.ceil((terrain.maxX - terrain.minX) / step), nz = Math.ceil((terrain.maxZ - terrain.minZ) / step), tile = 28;
    const hs = new Float32Array((nx + 1) * (nz + 1)), sh = new Float32Array(hs.length);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = terrain.minX + i * step, z = terrain.minZ + j * step, q = terrain.near(x, z);
      // keep the coarse grid under the fine verge
      hs[j * (nx + 1) + i] = terrain.height(x, z) - (q.dist < 16 ? 1.6 * smoothstep(16, 11, q.dist) + 0.5 * smoothstep(16, 14, q.dist) : 0);
      sh[j * (nx + 1) + i] = 0.55 + fbm(x * 0.02, z * 0.02, 3) * 0.7;
    }
    for (let tj = 0; tj < nz; tj += tile) for (let ti = 0; ti < nx; ti += tile) {
      const q = new Quads(), iw = Math.min(tile, nx - ti), jw = Math.min(tile, nz - tj);
      for (let j = 0; j <= jw; j++) for (let i = 0; i <= iw; i++) { const k = (tj + j) * (nx + 1) + ti + i, x = terrain.minX + (ti + i) * step, z = terrain.minZ + (tj + j) * step; q.vert(x, hs[k], z, x * 0.16, z * 0.16, sh[k]); }
      for (let j = 0; j < jw; j++) for (let i = 0; i < iw; i++) { const k = j * (iw + 1) + i; q.quad(k, k + iw + 1, k + iw + 2, k + 1); }
      const m = new THREE.Mesh(q.build(true), groundMat); m.receiveShadow = true; group.add(m);
    }
  }

  // ---------------------------------------------------------------- cedars and undergrowth
  const branch = T.cedarBranch(), barkTex = T.bark(); barkTex.repeat.set(1, 6);
  const leafMat = new THREE.MeshStandardMaterial({ map: branch, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, color: 0xb9c4ac });
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 0.95 });
  chain(leafMat, 'sway', sh => {
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      transformed.x += sin(uTime * 1.1 + instanceMatrix[3].x + position.y * .4) * .012 * position.y * .35;
      #endif`);
  });
  const crown = (cards: number, seed: number, from: number, H: number, wide = 0.5) => {
    const q = new Quads(), g = mulberry(seed);
    for (let i = 0; i < cards; i++) {
      const f = i / cards, y = from + (H - from) * f, len = (3.5 * (1 - f) ** 0.75 + 0.5) * (0.8 + g() * 0.4), a = i * 2.399 + g() * 0.5, droop = 0.18 + 0.32 * (1 - f), w = len * wide;
      const cx = Math.cos(a), cz = Math.sin(a), tx = -cz, tz = cx, roll = (g() - 0.5) * 1.5;
      const at = (l: number, s: number): [number, number, number] => [cx * l + tx * s * Math.cos(roll), y - l * droop + s * Math.sin(roll), cz * l + tz * s * Math.cos(roll)];
      const v = [at(0, -w), at(len, -w), at(len, w), at(0, w)].map((c, k) => q.vert(c[0], c[1], c[2], [0, 1, 1, 0][k], [0, 0, 1, 1][k]));
      q.quad(v[0], v[1], v[2], v[3]);
    }
    const geo = q.build();
    // soft normals: outward and up, so the crown shades as a volume
    const pos = geo.attributes.position, nor = geo.attributes.normal;
    for (let i = 0; i < pos.count; i++) { const l = Math.hypot(pos.getX(i), pos.getZ(i)) + 0.4; const v = V(pos.getX(i) / l, 0.55, pos.getZ(i) / l).normalize(); nor.setXYZ(i, v.x, v.y, v.z); }
    return geo;
  };
  const H = 21;
  const trunk = new THREE.CylinderGeometry(0.06, 0.34, H, 9, 5); trunk.translate(0, H / 2 - 0.6, 0);
  { const pos = trunk.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i), k = 1 + 0.55 * Math.exp(-(y + 0.6) * 1.1); pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k); } }
  const crowns = [crown(64, 11, 6.5, H), crown(58, 12, 8, H), crown(70, 13, 4.6, H)], fine = [crown(190, 21, 6.5, H, 0.27), crown(170, 22, 8, H, 0.27), crown(210, 23, 4.6, H, 0.27)], farCrown = crown(20, 14, 4, H);
  const cells = new Map<string, { m: THREE.Matrix4; kind: number; d: number; i: number }[]>();
  const spot = V(), quat = new THREE.Quaternion(), up = V(0, 1, 0);
  for (let z = terrain.minZ + 8; z < terrain.maxZ - 8; z += 5.4) for (let x = terrain.minX + 8; x < terrain.maxX - 8; x += 5.4) {
    const px = x + (r() - 0.5) * 4.2, pz = z + (r() - 0.5) * 4.2, q = terrain.near(px, pz);
    if (q.dist < 6.4 || q.dist > 215 || q.dist > 30 && terrain.gap(px, pz) < 9) continue;
    const dens = fbm(px * 0.012 + 5, pz * 0.012, 3), vista = (px < 20 && q.dist < 60 && fbm(px * 0.008, pz * 0.006 + 50, 2) > 0.56);
    if (r() > (q.dist < 40 ? 0.9 : 0.62) * smoothstep(0.24, 0.5, dens) || vista) continue;
    const tags = road.tags.filter(t => ['summit', 'layby', 'vending'].includes(t.tag)); if (tags.some(t => q.i >= t.from && q.i <= t.to) && q.dist < 13) continue;
    const s = 0.72 + r() * 0.6; spot.set(px, terrain.height(px, pz) - 0.3, pz); quat.setFromAxisAngle(up, r() * 6.3);
    const key = `${Math.floor(px / 70)},${Math.floor(pz / 70)}`; const list = cells.get(key) ?? []; if (!list.length) cells.set(key, list);
    list.push({ m: new THREE.Matrix4().compose(spot, quat, V(s * (0.85 + r() * 0.4), s, s * (0.85 + r() * 0.4))), kind: Math.floor(r() * 3), d: q.dist, i: q.i });
  }
  let trees = 0;
  for (const list of cells.values()) {
    trees += list.length;
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, l: typeof list, shadow: boolean) => { if (!l.length) return; const m = new THREE.InstancedMesh(geo, mat, l.length); l.forEach((q, i) => m.setMatrixAt(i, q.m)); m.computeBoundingSphere(); m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m; };
    const near = list.filter(q => q.d < 45), far = list.filter(q => q.d >= 45);
    put(trunk, barkMat, near, true); for (const k of [0, 1, 2]) { put(fine[k], leafMat, near.filter(q => q.kind === k && q.d < 17), true); put(crowns[k], leafMat, near.filter(q => q.kind === k && q.d >= 17), true); }
    put(farCrown, leafMat, far, false);
  }
  {
    const fernTex = T.fern(), mat = new THREE.MeshStandardMaterial({ map: fernTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, color: 0xa8b894 });
    const g1 = new THREE.PlaneGeometry(1.3, 0.95); g1.translate(0, 0.38, 0); const g2 = g1.clone().rotateY(1.05), g3 = g1.clone().rotateY(2.1); const geo = mergeGeometries([g1, g2, g3])!;
    { const nor = geo.attributes.normal; for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0); }
    const list: { m: THREE.Matrix4; s: number }[] = [];
    for (let s = 2; s < n - 2; s += 0.42) {
      const side = r() > 0.5 ? 1 : -1, wall = terrain.edge[side > 0 ? 0 : 1][Math.round(s)] === 'wall'; if (fbm(s * 0.05, side * 9, 2) < 0.4) continue;
      const w = road.at(s, pt).halfWidth, off = wall ? 1.25 + r() * 1.4 : 0.85 + r() * 3.2; road.place(s, side * (w + off), p);
      const f = (off - 0.58) / 10.4, end = terrain.height(p.x, p.z) - p.y; const y = wall ? p.y + 2.35 + (end - 2.35) * smoothstep(0, 1, f * 0.9) : p.y + end * smoothstep(0, 1, f);
      list.push({ s, m: new THREE.Matrix4().compose(V(p.x, y - 0.08, p.z), new THREE.Quaternion().setFromAxisAngle(up, r() * 6.3), V(1, 1, 1).multiplyScalar(0.6 + r() * 0.9)) });
    }
    inst(geo, mat, list);
  }

  // ---------------------------------------------------------------- roadside furniture
  const placeObj = (o: THREE.Object3D, s: number, d: number, yaw = 0, y = 0) => { road.place(s, d, p); o.position.set(p.x, p.y + y, p.z); o.rotation.y = road.at(s, pt).h + yaw; add(o, s); return o; };
  const plate = (w: number, h: number, map: THREE.Texture, k = 2.2) => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), retro(new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.5, roughness: 0.5 }), k)); m.rotation.y = Math.PI; g.add(m); return g; };
  const poleAt = (g: THREE.Group, h: number, rad = 0.038, mat: THREE.Material = postMat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, h, 8), mat); m.position.set(0, h / 2, 0.05); m.castShadow = true; g.add(m); };
  const curveSign = (left: boolean, kind: 'curve' | 'hairpin' | 'winding') => T.sign(256, 256, (g) => {
    g.translate(128, 128); g.rotate(Math.PI / 4); g.fillStyle = '#111'; g.beginPath(); g.roundRect(-88, -88, 176, 176, 14); g.fill(); g.fillStyle = '#f2b705'; g.beginPath(); g.roundRect(-82, -82, 164, 164, 10); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 5; g.beginPath(); g.roundRect(-73, -73, 146, 146, 7); g.stroke(); g.rotate(-Math.PI / 4);
    if (left) g.scale(1, 1); else g.scale(-1, 1);
    g.lineWidth = 17; g.lineCap = 'butt'; g.lineJoin = 'round'; g.beginPath();
    if (kind === 'curve') { g.moveTo(22, 62); g.lineTo(22, 6); g.quadraticCurveTo(22, -24, -14, -30); } else if (kind === 'hairpin') { g.moveTo(26, 62); g.lineTo(26, -18); g.arc(-3, -18, 29, 0, Math.PI, true); g.lineTo(-32, 8); } else { g.moveTo(16, 66); g.lineTo(16, 34); g.quadraticCurveTo(16, 18, 0, 10); g.quadraticCurveTo(-18, 0, -14, -14); g.quadraticCurveTo(-10, -26, 4, -30); }
    g.stroke(); g.fillStyle = '#111'; g.beginPath(); if (kind === 'curve') { g.moveTo(-10, -52); g.lineTo(-10, -8); g.lineTo(-46, -34); } else if (kind === 'hairpin') { g.moveTo(-54, 4); g.lineTo(-10, 4); g.lineTo(-32, 40); } else { g.moveTo(0, -52); g.lineTo(0, -8); g.lineTo(34, -34); } g.fill();
  });
  const warn = { cl: curveSign(true, 'curve'), cr: curveSign(false, 'curve'), hl: curveSign(true, 'hairpin'), hr: curveSign(false, 'hairpin') };
  const signPost = (s: number, map: THREE.Texture, size = 0.95, extra?: THREE.Texture) => { const g = new THREE.Group(); poleAt(g, 2.7); const m = plate(size, size, map); m.position.y = 2.35; g.add(m); if (extra) { const e = plate(0.75, 0.3, extra, 1.6); e.position.y = 1.7; g.add(e); } placeObj(g, s, road.at(s, pt).halfWidth + 1.0, 0.08); };
  const chevron = (left: boolean) => T.sign(256, 192, (g, w, h) => { g.fillStyle = '#c81e14'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; if (!left) { g.translate(w, 0); g.scale(-1, 1); } for (const o of [20, 128]) { g.beginPath(); g.moveTo(o + 70, 14); g.lineTo(o + 106, 14); g.lineTo(o + 46, h / 2); g.lineTo(o + 106, h - 14); g.lineTo(o + 70, h - 14); g.lineTo(o + 6, h / 2); g.fill(); } });
  const chev = { l: chevron(true), r: chevron(false) };
  const mirror = (s: number, d: number, yaw: number) => {
    const g = new THREE.Group(); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.9, 10), orange); post.position.y = 1.45; post.castShadow = true; g.add(post);
    for (const [a, y] of [[0.35, 2.75], [-0.35, 2.75]]) { const h = new THREE.Group(); const rim = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.035, 8, 32), orange), back = new THREE.Mesh(new THREE.SphereGeometry(0.41, 24, 8, 0, 6.3, 0, 0.9), orange); back.rotation.x = Math.PI / 2; back.scale.set(1.2, 0.5, 1.2); back.position.z = -0.12; const glass = new THREE.Mesh(new THREE.SphereGeometry(1.0, 24, 12, 0, 6.3, 0, 0.41), new THREE.MeshStandardMaterial({ color: 0x9fb0bd, metalness: 1, roughness: 0.04, envMapIntensity: 1.6 })); glass.rotation.x = Math.PI / 2; glass.position.z = -0.93; h.add(rim, back, glass); h.position.set(a * 1.25, y + 0.1, 0.1); h.rotation.set(0.1, a * 1.5, 0); g.add(h); }
    placeObj(g, s, d, yaw);
  };
  for (const h of road.hairpins) {
    const out = h.left ? -1 : 1; // outside of the bend
    const num = T.sign(256, 256, (g) => { g.fillStyle = '#0d5a34'; g.beginPath(); g.roundRect(4, 4, 248, 248, 18); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); g.roundRect(15, 15, 226, 226, 12); g.stroke(); g.fillStyle = '#fff'; g.font = `700 34px ${T.JP}`; g.fillText('黒杉ヘアピン', 128, 54); g.font = '900 140px Arial, sans-serif'; g.fillText(String(h.number), 128, 150); });
    const g = new THREE.Group(); poleAt(g, 2.5); const np = plate(1.0, 1.0, num); np.position.y = 2.1; g.add(np); placeObj(g, h.from - 9, road.at(h.from, pt).halfWidth + 1.0, 0.1);
    const adv = T.sign(256, 96, (q, w, hh) => { q.fillStyle = '#fff'; q.fillRect(0, 0, w, hh); q.strokeStyle = '#1a2a6b'; q.lineWidth = 6; q.strokeRect(5, 5, w - 10, hh - 10); q.fillStyle = '#1a2a6b'; q.font = `900 48px ${T.JP}`; q.fillText('この先60m', w / 2, hh / 2 + 2); });
    signPost(h.from - 62, h.left ? warn.hl : warn.hr, 0.95, adv);
    for (let k = 0; k < 6; k++) { const s = h.from + (h.to - h.from) * (0.06 + k * 0.155); const c = plate(0.85, 0.62, h.left ? chev.l : chev.r, 1.7); poleAt(c as THREE.Group, 1.0); c.children[0].position.y = 1.32; placeObj(c, s, out * (road.at(s, pt).halfWidth + 1.05), (h.left ? 0.5 : -0.5)); }
    mirror(h.s + 1, out * (road.at(h.s, pt).halfWidth + 1.25), Math.PI + (h.left ? 1.57 : -1.57) + 0);
    // sodium lamp over the apex
    const L = new THREE.Group(); poleAt(L, 7.2, 0.075, pole); const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 2.1, 8), pole); arm.rotation.z = Math.PI / 2; arm.position.set(-out * 1.0, 7.1, 0.05); L.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.13, 0.26), dark); head.position.set(-out * 2.0, 7.08, 0.05); L.add(head);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.52, 0.16).multiplyScalar(9) })); bulb.position.set(-out * 2.0, 7.0, 0.05); L.add(bulb);
    const w = road.at(h.s, pt).halfWidth; placeObj(L, h.s - 7, out * (w + 1.4));
    road.place(h.s - 7, out * (w - 0.6), p); lamps.push({ pos: V(p.x, p.y + 6.8, p.z), color: new THREE.Color(1, 0.56, 0.2), power: 210, range: 48 });
  }
  // medium bends get a single warning diamond
  { let acc = 0, from = 0; for (let i = 0; i < n; i++) { const k = road.k[i]; if (Math.abs(k) > 0.007) { if (!acc) from = i; acc += k; } else { if (Math.abs(acc) > 0.5 && Math.abs(acc) < 2.2 && from > 60) signPost(from - 42, acc > 0 ? warn.cl : warn.cr); acc = 0; } } }

  // Utility poles and drooping wires along the uphill side
  {
    let last: THREE.Vector3[] | null = null; const wires: number[] = [];
    for (let s = 20; s < n - 10; s += 34) {
      const w = road.at(s, pt).halfWidth, g = new THREE.Group(); const d = w + 2.2;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 9.5, 10), pole); base.position.y = 4.3; base.castShadow = true; g.add(base);
      for (const y of [8.6, 7.9]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.08), postMat); arm.position.y = y; g.add(arm); }
      const stripes = T.sign(64, 256, (q, a, b) => { q.fillStyle = '#e8b400'; q.fillRect(0, 0, a, b); q.fillStyle = '#111'; for (let i = -2; i < 8; i++) { q.beginPath(); q.moveTo(0, i * 48); q.lineTo(a, i * 48 - 32); q.lineTo(a, i * 48 - 8); q.lineTo(0, i * 48 + 24); q.fill(); } });
      const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.16, 1.3, 12, 1, true), retro(new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }), 0.7)); guard.position.y = 1.05; g.add(guard);
      if (Math.round(s / 34) % 5 === 2) { const box = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.75, 14), pole); box.position.set(0.32, 6.9, 0); g.add(box); }
      placeObj(g, s, d);
      const now = [[-0.65, 8.65], [0, 8.65], [0.65, 8.65], [0.4, 6.4]].map(([o, y]) => { road.place(s, d + o, p); return V(p.x, p.y + y, p.z); });
      if (last) for (let w2 = 0; w2 < 4; w2++) for (let k = 0; k < 10; k++) for (const f of [k / 10, (k + 1) / 10]) { const a = last[w2], b = now[w2]; wires.push(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f - Math.sin(f * Math.PI) * 0.75, a.z + (b.z - a.z) * f); }
      last = now;
      if (Math.round(s / 34) % 7 === 4 && !road.hairpins.some(h => Math.abs(h.s - s) < 60)) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 6), postMat); arm.rotation.z = 1.35; arm.position.set(-0.75, 5.6, 0); g.add(arm);
        const tube = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.75, 0.95, 1).multiplyScalar(6) })); tube.position.set(-1.45, 5.72, 0); g.add(tube);
        road.place(s, d - 1.45, p); lamps.push({ pos: V(p.x, p.y + 5.5, p.z), color: new THREE.Color(0.72, 0.92, 1), power: 75, range: 30, flicker: r() > 0.6 ? 1 : 0 });
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)); group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x05070a })));
  }

  // Torii and stone lanterns at the shrine
  {
    const s = tag('shrine').from + 34, g = new THREE.Group(), vermilion = retro(new THREE.MeshStandardMaterial({ color: 0xb5301c, roughness: 0.55 }), 0.16, false);
    const cyl = (rad: number, h: number, x: number, y: number, z = 0, m: THREE.Material = vermilion) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.9, rad, h, 16), m); c.position.set(x, y, z); c.castShadow = true; g.add(c); return c; };
    cyl(0.2, 4.6, -1.9, 2.3).rotation.z = -0.03; cyl(0.2, 4.6, 1.9, 2.3).rotation.z = 0.03; cyl(0.27, 0.5, -1.96, 0.25, 0, dark); cyl(0.27, 0.5, 1.96, 0.25, 0, dark);
    const beam = (w: number, h: number, d: number, y: number, m: THREE.Material, bend = 0) => { const b = new THREE.BoxGeometry(w, h, d, 14, 1, 1), q = b.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) + (q.getX(i) / (w / 2)) ** 2 * bend); b.computeVertexNormals(); const o = new THREE.Mesh(b, m); o.position.y = y; o.castShadow = true; g.add(o); };
    beam(5.0, 0.26, 0.24, 3.75, vermilion); beam(5.9, 0.3, 0.36, 4.62, vermilion, 0.22); beam(6.2, 0.13, 0.5, 4.83, dark, 0.24); beam(0.34, 0.62, 0.12, 4.2, dark);
    const shrineName = T.sign(96, 192, (q, w, h) => { q.fillStyle = '#1a1410'; q.fillRect(0, 0, w, h); q.strokeStyle = '#c9a24a'; q.lineWidth = 6; q.strokeRect(5, 5, w - 10, h - 10); q.fillStyle = '#e8c66a'; q.font = `900 44px ${T.JP}`; [...'黒杉社'].forEach((c, i) => q.fillText(c, w / 2, 42 + i * 54)); });
    const pl = plate(0.32, 0.62, shrineName, 0.8); pl.position.set(0, 4.2, -0.08); g.add(pl);
    placeObj(g, s, road.at(s, pt).halfWidth + 4.6, -0.95, 0.2);
    for (const o of [-9, 9]) { const l = new THREE.Group(); const st = new THREE.MeshStandardMaterial({ color: 0x77796f, roughness: 0.95 }); for (const [w, h, y] of [[0.6, 0.18, 0.09], [0.26, 0.9, 0.6], [0.55, 0.12, 1.1], [0.82, 0.16, 1.62], [0.3, 0.16, 1.76]]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.45, w * 0.5, h, 6), st); b.position.y = y; b.castShadow = true; l.add(b); } const f = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.36, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.6, 0.22).multiplyScalar(4) })); f.position.y = 1.35; l.add(f); placeObj(l, s + o, road.at(s + o, pt).halfWidth + 1.9); road.place(s + o, road.at(s + o, pt).halfWidth + 1.4, p); lamps.push({ pos: V(p.x, p.y + 1.6, p.z), color: new THREE.Color(1, 0.55, 0.2), power: 16, range: 15, flicker: 0 }); }
  }

  // Vending machines: summit rest stop and the finish
  const vending = (s: number, d: number, yaw: number, hue: number) => {
    const g = new THREE.Group();
    [0, 1, 2].forEach(k => {
      const base = ['#d11f2f', '#1b57c4', '#e9e9e4'][(k + hue) % 3];
      const face = T.sign(256, 460, (q, w, h) => {
        q.fillStyle = base; q.fillRect(0, 0, w, h); q.fillStyle = '#f4f8ff'; q.fillRect(16, 56, w - 32, 214); const R = mulberry(k + 40 + hue);
        for (let y = 0; y < 3; y++) for (let x = 0; x < 8; x++) { const cx = 32 + x * 27.5, cy = 66 + y * 70; q.fillStyle = `hsl(${R() * 360},${60 + R() * 30}%,${35 + R() * 30}%)`; q.beginPath(); q.roundRect(cx - 9, cy, 18, 42, 5); q.fill(); q.fillStyle = 'rgba(255,255,255,.7)'; q.fillRect(cx - 6, cy + 14, 12, 10); q.fillStyle = y === 2 ? '#d33' : '#27c'; q.fillRect(cx - 10, cy + 48, 20, 8); }
        q.fillStyle = '#fff'; q.font = `900 32px ${T.JP}`; q.fillText(['おいしい水', 'つめた〜い', 'あったか〜い'][(k + hue) % 3], w / 2, 30);
        q.fillStyle = '#15171a'; q.fillRect(30, 372, 150, 56); q.fillStyle = '#ddd'; q.fillRect(196, 290, 34, 70); q.fillStyle = '#4f8'; q.fillRect(200, 298, 26, 10);
      });
      const side = new THREE.MeshStandardMaterial({ color: new THREE.Color(base).multiplyScalar(0.6), roughness: 0.5 });
      const lit = new THREE.MeshStandardMaterial({ map: face, emissiveMap: face, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.35 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.83, 0.72), [side, side, side, side, lit, side]); b.position.set((k - 1) * 1.08, 0.95, 0); b.castShadow = true; g.add(b);
    });
    placeObj(g, s, d, yaw);
    road.place(s, d - Math.sign(d) * 1.8, p); lamps.push({ pos: V(p.x, p.y + 1.5, p.z), color: new THREE.Color(0.85, 0.93, 1), power: 42, range: 18 });
  };
  const slab = (from: number, to: number, side: number, depth: number) => { const m = new THREE.Mesh(sweep(road, from, to, 2, 1 / 8, s => { const w = road.at(s, pt).halfWidth, f = Math.min(1, Math.min(s - from, to - s) / 10); const row: [number, number, number][] = [[side * (w + 0.1), 0.03, 0], [side * (w + 0.6 + depth * f), 0.06, depth / 8]]; return side > 0 ? row : row.reverse(); }).build(), roadMat); m.receiveShadow = true; add(m, (from + to) / 2); };
  slab(20, 90, 1, 6); vending(52, road.at(52, pt).halfWidth + 5.4, Math.PI / 2 + Math.PI, 0);
  const vend = tag('vending'); slab(vend.from + 10, vend.from + 80, 1, 6); vending(vend.from + 44, road.at(vend.from + 44, pt).halfWidth + 5.4, Math.PI * 1.5, 1);
  const lay = tag('layby'); slab(lay.from + 8, lay.to - 6, 1, 4.2);

  // Pass name board, summit gate and finish gantry
  const big = T.sign(1024, 384, (g, w, h) => { g.fillStyle = '#0b3f8f'; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 26); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.roundRect(20, 20, w - 40, h - 40, 18); g.stroke(); g.fillStyle = '#fff'; g.font = `900 170px ${T.JP}`; g.fillText('黒 杉 峠', w / 2, 146); g.font = '700 58px Arial, sans-serif'; g.fillText('Kurosugi Pass', w / 2, 268); g.font = `700 42px ${T.JP}`; g.fillText('標高 262m', w / 2, 326); });
  { const g = new THREE.Group(); const b = plate(4, 1.5, big); b.position.y = 5.4; for (const x of [-1.7, 1.7]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6.2, 10), postMat); m.position.set(x, 3.1, 0.12); g.add(m); } g.add(b); placeObj(g, 128, road.at(128, pt).halfWidth + 3.0, 0.12); }
  const finishLight: THREE.Mesh[] = [];
  const startS = lay.to + 14, finishS = tag('finish').from + 72;
  const gantry = (s: number, label: string, sub: string, color: string) => {
    const t = T.sign(1024, 192, (g, w, h) => { g.fillStyle = '#0a0c10'; g.fillRect(0, 0, w, h); g.fillStyle = color; g.font = `900 104px ${T.JP}`; g.fillText(label, w * 0.32, h / 2 + 4); g.fillStyle = '#fff'; g.font = '900 78px Arial, sans-serif'; g.fillText(sub, w * 0.72, h / 2 + 4); });
    const g = new THREE.Group(), w = road.at(s, pt).halfWidth;
    for (const x of [-1, 1]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 5.4, 10), postMat); m.position.set(x * (w + 1.2), 2.7, 0); m.castShadow = true; g.add(m); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w * 2 + 2.4, 0.16, 0.16), postMat); bar.position.y = 5.3; g.add(bar);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.86), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.6, 1.6, 1.6) })); face.rotation.y = Math.PI; face.position.set(0, 4.75, -0.1); g.add(face); finishLight.push(face);
    placeObj(g, s, 0); road.place(s - 1.5, 0, p); lamps.push({ pos: V(p.x, p.y + 4.4, p.z), color: new THREE.Color(1, 0.85, 0.65), power: 26, range: 16 });
  };
  gantry(finishS, 'ゴール', 'FINISH', '#ffb020');
  const len = finishS - startS;
  console.info(`world: ${trees} trees, ${chunks.length} road chunks, race ${len} m`);
  return { group, road, terrain, lamps, chunks, laybyS: (lay.from + lay.to) / 2, startS, finishS, splits: [0.25, 0.5, 0.75].map(f => Math.round(startS + len * f)), finishLight, flora: { trunk, crowns, far: farCrown, leaf: leafMat, bark: barkMat, ground: groundMat } };
}
