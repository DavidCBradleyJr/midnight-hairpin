// Turns raw generated cars into game parts: a body, a light body for distance and one wheel, all in metres.
// node tools/build-cars.mjs <folder of raw files> [name]   (raw files are <folder>/dl-<name>/model.glb)
import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { meshopt, textureCompress, weld, prune, simplifyPrimitive } from '@gltf-transform/functions'; import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'; import sharp from 'sharp'; import { writeFileSync } from 'node:fs';
const [dir, only] = process.argv.slice(2); await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
// back: the raw car faces -x. whole: keep the wheels in the body (traffic). base: wheelbase, r: tyre radius, in metres. blank: [half width, y0, y1, z0, z1] boxes in metres whose texture is replaced by the car's own black trim, so no emblem or plate text survives.
// feet: [front z, y, rear z, y] of the tyre contact in the raw model, for one that sits nose down; rear: rear tyre radius. blue: paint in the raw colour is blue, so it is turned to light grey and the game can respray it. fill: like blank, but covered with plain paint.
const CARS = {
  kaze: { out: 'kaze', base: 2.525, r: 0.347, rear: 0.38, feet: [0.3, 0, -0.287, 0.0426], near: 0.42, far: 0.07, tex: 2048, blue: true, fill: [[0.07, 0.38, 0.49, 1.5, 3], [0.05, 0.77, 0.87, -3, -1.6], [0.27, 0.33, 0.56, -3, -1.6]], blank: [] },
  hayate2: { out: 'hayate', back: true, base: 2.525, r: 0.337, near: 0.42, far: 0.07, tex: 2048, blank: [[0.09, 0.62, 0.86, -3, -1.9]] },
  mochi2: { out: 'mochi', base: 2.1, r: 0.321, near: 0.36, far: 0.07, tex: 2048, blank: [] },
  hatch: { out: 'hatch', base: 2.4, r: 0.37, near: 0.34, far: 0.07, tex: 2048, blank: [[0.17, 0.66, 0.98, -3, -1.7], [0.06, 0.62, 0.76, 1.7, 3]] },
  velvet: { out: 'mid', base: 2.62, r: 0.372, near: 0.34, far: 0.07, tex: 2048, blank: [[0.06, 0.38, 0.47, 1.6, 3], [0.1, 0.6, 0.95, -3, -1.9]] },
  taxi: { out: 'taxi', base: 2.68, r: 0.34, near: 1, far: 0.16, tex: 1024, whole: true, blank: [[0.09, 0.72, 0.89, 1.7, 3]] },
  truck: { out: 'truck', base: 2.6, r: 0.355, near: 1, far: 0.16, tex: 1024, whole: true, blank: [[0.11, 0.95, 1.15, 1, 4]] },
};
for (const [name, C] of Object.entries(CARS)) {
  if (only && only !== name) continue;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder }), raw = await io.read(`${dir}/dl-${name}/model.glb`);
  const node = raw.getRoot().listNodes().find(n => n.getMesh()), M = node.getWorldMatrix(), prim = node.getMesh().listPrimitives()[0], f = C.back ? -1 : 1;
  const pull = (a, dir) => { const o = []; for (let i = 0; i < a.getCount(); i++) { const v = a.getElement(i, []), w = [0, 1, 2].map(k => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + (dir ? 0 : M[12 + k])); const l = dir ? Math.hypot(...w) : 1; o.push([-w[2] * f / l, w[1] / l, w[0] * f / l]); } return o; }; // x left, y up, z forward
  const P = pull(prim.getAttribute('POSITION')), N = pull(prim.getAttribute('NORMAL'), true), T = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices().getArray();
  if (C.feet) { const [zf, yf, zr, yr] = C.feet, t = Math.atan2(yf - yr, zf - zr), c = Math.cos(-t), n = Math.sin(-t); for (const a of [P, N]) for (const p of a) [p[1], p[2]] = [p[1] * c + p[2] * n, p[2] * c - p[1] * n]; }
  let y0 = Infinity, side = 0; for (const p of P) { y0 = Math.min(y0, p[1]); side = Math.max(side, Math.abs(p[0])); }
  // The tyre contact patches give the axles; the radius is measured by eye from the side view.
  const foot = P.filter(p => p[1] < y0 + 0.006 && Math.abs(p[0]) > side * 0.55).map(p => p[2]).sort((a, b) => a - b), gap = foot.reduce((b, z, i) => i && z - foot[i - 1] > b[0] ? [z - foot[i - 1], i] : b, [0, 0])[1];
  const mid = a => (a[0] + a.at(-1)) / 2, axles = C.feet ? [C.feet[0], C.feet[2]] : [mid(foot.slice(gap)), mid(foot.slice(0, gap))], S = C.base / (axles[0] - axles[1]);
  const place = p => [p[0] * S, (p[1] - y0) * S, (p[2] - (axles[0] + axles[1]) / 2) * S], Q = P.map(place), Rm = [C.r, C.rear ?? C.r]; const hz = C.base / 2;
  const inner = side * S * 0.6, w = [[], []], body = [];
  for (let i = 0; i < I.length; i += 3) { const t = [I[i], I[i + 1], I[i + 2]]; let k = -1; if (!C.whole) for (const a of [0, 1]) if (t.every(j => Math.abs(Q[j][0]) > inner && Math.hypot(Q[j][2] - (a ? -hz : hz), Q[j][1] - Rm[a]) < Rm[a] * 1.03)) k = a; if (k < 0) body.push(...t); else if (k === 0 && Q[t[0]][0] > 0) w[0].push(...t); }
  if (C.blue) { const g = prim.getMaterial().getBaseColorTexture(), { data, info } = await sharp(g.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 3) { const [r, gr, b] = [data[i], data[i + 1], data[i + 2]], hi = Math.max(r, gr, b), sat = (b - r) / Math.max(1, hi), k = Math.min(1, Math.max(0, (sat - 0.28) / 0.2)) * Math.min(1, Math.max(0, (b - 28) / 22)); if (k <= 0) continue; const v = Math.min(225, 95 + b * 1.15); for (const [j, c] of [r, gr, b].entries()) data[i + j] = c + (v - c) * k; } g.setImage(await sharp(data, { raw: info }).png().toBuffer()).setMimeType('image/png'); }
  const img = await sharp(prim.getMaterial().getBaseColorTexture().getImage()).removeAlpha().resize(1024, 1024).raw().toBuffer(), lum = (u, v) => { const q = (Math.floor(((v % 1) + 1) % 1 * 1023) * 1024 + Math.floor(((u % 1) + 1) % 1 * 1023)) * 3; return Math.max(img[q], img[q + 1], img[q + 2]); };
  let plain = body[0], best = 1e9; for (let q = 0; q < body.length; q += 60) { const [u, v] = T.getElement(body[q], []); let m = 0; for (let a = -6; a <= 6; a += 3) for (let b = -6; b <= 6; b += 3) m = Math.max(m, lum(u + a / 1024, v + b / 1024)); if (m < best) { best = m; plain = body[q]; } }
  const pu = T.getElement(plain, []), coat = body.find((i, q) => { if (q % 30 || !C.fill) return false; const [u, v] = T.getElement(i, []); let lo = 255; for (let a = -9; a <= 9; a += 3) for (let b = -9; b <= 9; b += 3) lo = Math.min(lo, lum(u + a / 1024, v + b / 1024)); return lo > 150; }), cu = coat === undefined ? pu : T.getElement(coat, []), inBox = (p, l) => l?.some(b => Math.abs(p[0]) <= b[0] && p[1] > b[1] && p[1] < b[2] && p[2] > b[3] && p[2] < b[4]), hide = (p) => C.blank.some(b => Math.abs(p[0]) <= b[0] && p[1] > b[1] && p[1] < b[2] && p[2] > b[3] && p[2] < b[4]);
  const xs = C.whole ? [0, 0] : w[0].map(i => Q[i][0]), hub = [(Math.min(...xs) + Math.max(...xs)) / 2, Rm[0], hz];
  console.log(name, { radius: Rm.map(v => +v.toFixed(3)), wheel: w[0].length / 3, body: body.length / 3, hubX: +hub[0].toFixed(3), length: +(Math.max(...Q.map(p => p[2]).slice(0, 1e5)) - Math.min(...Q.map(p => p[2]).slice(0, 1e5))).toFixed(2), half: +(side * S).toFixed(2), top: +Math.max(...Q.slice(0, 1e5).map(p => p[1])).toFixed(2) });
  if (C.feet) { const z = (y0, y1) => Q.filter(p => Math.abs(p[0]) < 0.2 && p[1] > y0 && p[1] < y1).map(p => p[2]); console.log('  plate z', Math.min(...z(0.4, 0.5)).toFixed(3), 'nose', Math.max(...z(0.2, 0.35)).toFixed(3)); }
  const doc = new Document(), buf = doc.createBuffer(), mat = doc.createMaterial('coat').setRoughnessFactor(1).setMetallicFactor(1), m0 = prim.getMaterial();
  for (const [k, g] of [['BaseColor', m0.getBaseColorTexture()], ['Normal', m0.getNormalTexture()], ['MetallicRoughness', m0.getMetallicRoughnessTexture()]]) if (g) mat[`set${k}Texture`](doc.createTexture(k).setImage(g.getImage()).setMimeType(g.getMimeType()));
  const scene = doc.createScene(), make = (part, tris, at) => {
    const map = new Map(), p = [], n = [], t = [], ix = []; for (let q = 0; q < tris.length; q += 3) { const h = part === 'wheel' ? 0 : [0, 1, 2].some(k => hide(Q[tris[q + k]])) ? 1 : [0, 1, 2].some(k => inBox(Q[tris[q + k]], C.fill)) ? 2 : 0; for (let k = 0; k < 3; k++) { const i = tris[q + k], id = h ? -i - 1 - (h - 1) * 1e7 : i; let j = map.get(id); if (j === undefined) { j = map.size; map.set(id, j); p.push(...at(Q[i])); n.push(...N[i]); t.push(...(h === 1 ? pu : h === 2 ? cu : T.getElement(i, []))); } ix.push(j); } }
    const acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf), q = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint32Array(ix))).setAttribute('POSITION', acc('VEC3', new Float32Array(p))).setAttribute('NORMAL', acc('VEC3', new Float32Array(n))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(t)));
    scene.addChild(doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(q))); };
  make('body', body, p => p); make('body-far', body, p => p); if (!C.whole) make('wheel', w[0], p => p.map((v, k) => v - hub[k]));
  await doc.transform(weld());
  for (const [part, ratio, error] of [['body', C.near, 0.0008], ['body-far', C.far, 0.008], ['wheel', C.near === 1 ? 1 : 0.3, 0.004]]) if (ratio < 1 && !(C.whole && part === 'wheel')) { const q = doc.getRoot().listMeshes().find(m => m.getName() === part).listPrimitives()[0]; simplifyPrimitive(q, { simplifier: MeshoptSimplifier, ratio, error }); console.log(' ', part, q.getIndices().getCount() / 3); }
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 80, resize: [C.tex, C.tex] }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const bin = await io.writeBinary(doc); writeFileSync(`public/models/${C.out}.glb`, bin); console.log(' ', (bin.length / 1e6).toFixed(2), 'MB');
}
