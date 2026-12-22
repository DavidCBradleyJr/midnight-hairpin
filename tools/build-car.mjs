// Turns the raw generated coupe into game parts: a body and one wheel, each pivoted correctly, plus a light version for distance.
// node tools/build-car.mjs <raw.glb> public/models/hayate.glb
import { Document, NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { meshopt, simplify, textureCompress, weld, prune } from '@gltf-transform/functions'; import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'; import sharp from 'sharp'; import { writeFileSync } from 'node:fs';
const [src, out] = process.argv.slice(2); await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder }), raw = await io.read(src);
const prim = raw.getRoot().listMeshes()[0].listPrimitives()[0], get = n => prim.getAttribute(n), P = get('POSITION'), N = get('NORMAL'), T = get('TEXCOORD_0'), I = prim.getIndices().getArray(), E = (a, i) => a.getElement(i, []);
// Connected pieces: the front wheels came out loose, the rear ones are fused to the body.
const key = new Map(), id = []; for (let i = 0; i < P.getCount(); i++) { const s = E(P, i).map(v => Math.round(v * 20000)).join(); if (!key.has(s)) key.set(s, key.size); id.push(key.get(s)); }
const par = [...Array(key.size).keys()], find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }; for (let i = 0; i < I.length; i += 3) { const a = find(id[I[i]]); par[find(id[I[i + 1]])] = a; par[find(id[I[i + 2]])] = a; }
const pieces = new Map(); for (let i = 0; i < I.length; i += 3) { const c = find(id[I[i]]); if (!pieces.has(c)) pieces.set(c, []); pieces.get(c).push(I[i], I[i + 1], I[i + 2]); }
const [hull, wa, wb] = [...pieces.values()].sort((a, b) => b.length - a.length), box = t => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const i of t) E(P, i).forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }); return { lo, hi }; };
const wheelTris = E(P, wa[0])[2] < 0 ? wa : wb, w = box(wheelTris), R = (w.hi[0] - w.lo[0]) / 2, front = (w.hi[0] + w.lo[0]) / 2, axleY = (w.hi[1] + w.lo[1]) / 2, axleZ = (w.hi[2] + w.lo[2]) / 2;
const foot = hull.map(i => E(P, i)).filter(p => p[0] < -0.15 && p[1] < 0.012 && Math.abs(p[2]) > 0.13).map(p => p[0]).sort((a, b) => a - b), rear = (foot[0] + foot.at(-1)) / 2;
const S = 2.525 / (front - rear), mid = (front + rear) / 2, drop = axleY * S - 0.312; console.log({ R: R * S, front, rear, scale: S, triangles: hull.length / 3 });
const near = (p, r) => Math.hypot(p[0] - rear, p[1] - axleY) < r && Math.abs(p[2]) > 0.128;
const body = []; for (let i = 0; i < hull.length; i += 3) { const t = [hull[i], hull[i + 1], hull[i + 2]]; if (!t.every(j => near(E(P, j), R * 1.025))) body.push(...t); }
// Emblems, plate text: point their texture coordinates at plain paint, so no lettering or badge survives.
let plain = 0, best = 9; for (const i of body) { const p = E(P, i), d = Math.hypot(p[0] - 0.3, p[2] - 0.05) + (p[1] < 0.17 ? 9 : 0); if (d < best) { best = d; plain = i; } } const pu = E(T, plain);
const mark = p => (p[0] > 0.44 && Math.abs(p[2]) < 0.016 && p[1] > 0.142) || (p[0] < -0.44 && Math.abs(p[2]) < 0.018 && p[1] > 0.172 && p[1] < 0.21) || (p[0] < -0.45 && Math.abs(p[2]) < 0.062 && p[1] > 0.088 && p[1] < 0.172);
const doc = new Document(), buf = doc.createBuffer(), mat = doc.createMaterial('coat').setRoughnessFactor(1).setMetallicFactor(1), m0 = prim.getMaterial();
for (const [k, g] of [['BaseColor', m0.getBaseColorTexture()], ['Normal', m0.getNormalTexture()], ['MetallicRoughness', m0.getMetallicRoughnessTexture()]]) mat[`set${k}Texture`](doc.createTexture(k).setImage(g.getImage()).setMimeType(g.getMimeType()));
const scene = doc.createScene(), make = (name, tris, place, turn) => {
  const map = new Map(), p = [], n = [], t = [], ix = []; for (let f = 0; f < tris.length; f += 3) { const hide = name !== 'wheel' && [0, 1, 2].some(q => mark(E(P, tris[f + q]))); for (let q = 0; q < 3; q++) { const i = tris[f + q], id = hide ? -i - 1 : i; let j = map.get(id); if (j === undefined) { j = map.size; map.set(id, j); p.push(...place(E(P, i))); n.push(...turn(E(N, i))); t.push(...(hide ? pu : E(T, i))); } ix.push(j); } }
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf); const q = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint32Array(ix))).setAttribute('POSITION', acc('VEC3', new Float32Array(p))).setAttribute('NORMAL', acc('VEC3', new Float32Array(n))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(t)));
  const mesh = doc.createMesh(name).addPrimitive(q); scene.addChild(doc.createNode(name).setMesh(mesh)); return mesh; };
// Game space: +z forward, +x left, origin on the ground midway between the axles.
const turn = v => [-v[2], v[1], v[0]], place = v => [-v[2] * S, v[1] * S - drop, (v[0] - mid) * S], k = 0.312 / R; const atHub = v => [-(v[2] - axleZ) * S, (v[1] - axleY) * k, (v[0] - front) * k];
make('body', body, place, turn); make('body-far', body, place, turn); make('wheel', wheelTris, atHub, turn);
const { simplifyPrimitive } = await import('@gltf-transform/functions'); await doc.transform(weld());
for (const [name, ratio, error] of [['body', 0.45, 0.0006], ['body-far', 0.08, 0.006], ['wheel', 0.3, 0.004]]) { const q = doc.getRoot().listMeshes().find(m => m.getName() === name).listPrimitives()[0]; simplifyPrimitive(q, { simplifier: MeshoptSimplifier, ratio, error }); console.log(name, q.getIndices().getCount() / 3); }
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 82, resize: [2048, 2048] }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
const bin = await io.registerExtensions(ALL_EXTENSIONS).writeBinary(doc); writeFileSync(out, bin); console.log((bin.length / 1e6).toFixed(2), 'MB');
