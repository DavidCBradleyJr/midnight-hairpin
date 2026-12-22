import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Exterior } from './exterior';
import { chain } from './shared';
import { HALF, WheelLook, archEdge, wheelParts, type WheelStyle } from './wheels';

/** A lamp on the body, found by position: centre x (mirrored), y, radius x, radius y, and slant. */
type Lamp = [number, number, number, number, number?];
export interface BodyDef { file: string; repaint: boolean; wheelZ: number; radius: number; wheel: WheelStyle; plate: [number, number]; front: number; rear: number; head: Lamp[]; tail: Lamp[]; /** Thin lamps right across the car: half width, height, half thickness, and for the rear a black panel behind it (half height). */ bars?: { head: [number, number, number]; tail: [number, number, number, number] } }
export const BODIES = {
  kaze: { file: 'kaze', repaint: true, wheelZ: 1.2625, radius: 0.347, wheel: { spokes: 6, color: 0x4a4d52, open: 0.7 }, plate: [0.45, -2.155], front: 1.6, rear: -1.7, head: [[0.42, 0.255, 0.11, 0.034]], tail: [], bars: { head: [0.62, 0.325, 0.009], tail: [0.8, 0.675, 0.016, 0.095] } },
  hayate: { file: 'hayate', repaint: true, wheelZ: 1.2625, radius: 0.337, wheel: { spokes: 7, color: 0x6a5642, open: 0.68 }, plate: [0.4, -2.2], front: 1.6, rear: -1.7, head: [[0.72, 0.335, 0.15, 0.022, -0.35]], tail: [[0.66, 0.68, 0.055, 0.055], [0.475, 0.68, 0.055, 0.055]] },
  mochi: { file: 'mochi', repaint: false, wheelZ: 1.05, radius: 0.321, wheel: { spokes: 8, color: 0xd8dade, open: 0.58 }, plate: [0.6, -1.62], front: 1.2, rear: -1.3, head: [[0.54, 0.65, 0.092, 0.092], [0.34, 0.56, 0.065, 0.065]], tail: [[0.64, 0.74, 0.1, 0.12]] },
  hatch: { file: 'hatch', repaint: true, wheelZ: 1.2, radius: 0.37, wheel: { spokes: 6, color: 0x3a3c40, open: 0.64 }, plate: [0.72, -2.02], front: 1.6, rear: -1.6, head: [[0.575, 0.69, 0.14, 0.06]], tail: [[0.53, 0.8, 0.25, 0.05]] },
  mid: { file: 'mid', repaint: true, wheelZ: 1.31, radius: 0.372, wheel: { spokes: 10, color: 0x7d838b, open: 0.7 }, plate: [0.5, -2.2], front: 1.6, rear: -1.7, head: [[0.63, 0.35, 0.05, 0.05], [0.63, 0.23, 0.045, 0.045]], tail: [[0.63, 0.73, 0.15, 0.035, 0.2]] },
} satisfies Record<string, BodyDef>;
const f4 = (v: number) => v.toFixed(4);
export type BodyId = keyof typeof BODIES;

export const lampGlsl = `
  float lampAt(vec3 p, vec4 l, float slant){ vec2 q = vec2(abs(p.x) - l.x, p.y - l.y); q.y -= q.x * slant; q /= l.zw; return smoothstep(1.12, .82, dot(q, q)); }`;
const vec = (l: Lamp | undefined) => l ? `vec4(${[l[0], l[1], l[2], l[3]].map(v => v.toFixed(4)).join(',')}), ${(l[4] ?? 0).toFixed(3)}` : 'vec4(9.,9.,1.,1.), 0.';
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const files = new Map<string, Promise<THREE.Group>>();
export const loadModel = (base: string, file: string) => { let p = files.get(file); if (!p) files.set(file, p = loader.loadAsync(`${base}models/${file}.glb`).then(g => { g.scene.updateMatrixWorld(true); return g.scene as unknown as THREE.Group; })); return p; };
/** One named part of a model with its integer packing undone, so shader positions are plain metres. */
const parts = new WeakMap<THREE.Group, Map<string, { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial }>>();
export function part(scene: THREE.Group, name: string): { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial } | null {
  const kept = parts.get(scene) ?? parts.set(scene, new Map()).get(scene)!, had = kept.get(name); if (had) return had;
  const o = scene.getObjectByName(name); if (!o) return null; const m = (o as THREE.Mesh).isMesh ? o as THREE.Mesh : o.children[0] as THREE.Mesh, g = new THREE.BufferGeometry(); g.setIndex(m.geometry.index);
  for (const [n, a] of Object.entries(m.geometry.attributes)) { const v = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) v[i * a.itemSize + k] = a.getComponent(i, k); g.setAttribute(n, new THREE.BufferAttribute(v, a.itemSize)); }
  const made = { geo: g.applyMatrix4(m.matrixWorld), mat: m.material as THREE.MeshStandardMaterial }; kept.set(name, made); return made;
}

/** Swaps the built-in shell for a modelled, tuned body. The built-in one stays if the file cannot load. */
export async function fitBody(base: string, ext: Exterior, id: BodyId, paint: number): Promise<boolean> {
  try {
    const def: BodyDef = BODIES[id], scene = await loadModel(base, def.file), body = part(scene, 'body')!, far = part(scene, 'body-far')!;
    const u = { uPaint: { value: new THREE.Color(paint) }, uBrake: { value: 0 }, uHead: { value: 1 } }, src = body.mat.clone(); src.color.setScalar(0.5);
    const coat = new THREE.MeshPhysicalMaterial({ map: src.map, normalMap: src.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.5 });
    chain(coat, 'coat' + id, sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCar; varying vec3 vCarN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position; vCarN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vCar; varying vec3 vCarN; uniform vec3 uPaint; uniform float uBrake, uHead;${lampGlsl}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          ${def.repaint ? `{ vec3 b = diffuseColor.rgb; float lo = min(b.r, min(b.g, b.b)), hi = max(b.r, max(b.g, b.b)); float k = smoothstep(.3, .55, lo) * smoothstep(.3, .12, hi - lo); diffuseColor.rgb = mix(b, uPaint * (.55 + .45 * b), k); }` : ''}
          ${def.bars ? `if (vCar.z < ${f4(def.rear)}) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), smoothstep(${f4(def.bars.tail[3])}, ${f4(def.bars.tail[3] - 0.006)}, abs(vCar.y - ${f4(def.bars.tail[1])})));` : ''}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor, .2, 1.);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { float front = step(${def.front.toFixed(2)}, vCar.z) * step(.1, vCarN.z), back = step(vCar.z, ${def.rear.toFixed(2)}) * step(vCarN.z, -.1);
            float head = max(lampAt(vCar, ${vec(def.head[0])}), lampAt(vCar, ${vec(def.head[1])})), tail = max(lampAt(vCar, ${vec(def.tail[0])}), lampAt(vCar, ${vec(def.tail[1])}));
            ${def.bars ? `{ vec3 h = vec3(${def.bars.head.map(f4).join(',')}), t = vec3(${def.bars.tail.slice(0, 3).map(f4).join(',')}); head = max(head, .5 * step(abs(vCar.x), h.x) * smoothstep(h.z, h.z * .6, abs(vCar.y - h.y))); tail = max(tail, step(abs(vCar.x), t.x) * smoothstep(t.z, t.z * .6, abs(vCar.y - t.y))); }` : ''}
            totalEmissiveRadiance += vec3(1., .95, .84) * head * front * uHead * 5. + vec3(1., .035, .015) * tail * back * (.9 + uBrake * 6.); }`);
    });
    const lod = new THREE.LOD(), mk = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, coat); m.castShadow = m.receiveShadow = true; m.onBeforeRender = () => { u.uBrake.value = Math.max(0, ext.brake.emissiveIntensity - 0.9) / 6; }; return m; }; lod.addLevel(mk(body.geo), 0); lod.addLevel(mk(far.geo), 24);
    const keep = ext.body.children.find(o => (o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry && o.userData.plate); for (const o of [...ext.body.children]) if (o !== keep) o.visible = false;
    if (keep) { keep.position.set(0, def.plate[0], def.plate[1]); keep.renderOrder = 1; } ext.body.add(lod); ext.lod = lod;
    // The wheels in the model files are a little crooked and carry scraps of bodywork, which shows as soon as they turn. These are round, and level with the arch.
    const look = new WheelLook(), made = wheelParts(def.radius, def.wheel), edge = [def.wheelZ, -def.wheelZ].map(z => archEdge(body.geo, z, def.radius));
    ext.wheels.forEach((w, i) => { const side = i % 2 ? -1 : 1; w.position.set(side * (edge[i >> 1] - HALF), def.radius, i < 2 ? def.wheelZ : -def.wheelZ); const spin = w.getObjectByName('spin')!; spin.clear(); spin.add(look.make(made, side)); });
    const fade = ext.setOpacity; ext.setOpacity = function (v) { fade.call(this, v); look.fade(v); }; ext.roll = o => look.turn(o);
    ext.modelled = [coat]; ext.tint = c => u.uPaint.value.set(c); ext.lamps = u.uHead;
    return true;
  } catch (e) { console.info('Using the built-in car body', e); return false; }
}
