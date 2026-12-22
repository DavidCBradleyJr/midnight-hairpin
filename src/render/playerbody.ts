import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Exterior } from './exterior';
import { chain } from './shared';

/** Swaps the built-in coupe shell for the modelled body. The built-in one stays if the file cannot load. */
export async function loadPlayerBody(base: string, ext: Exterior, paint: number): Promise<boolean> {
  try {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); const { scene } = await loader.loadAsync(`${base}models/hayate.glb`); scene.updateMatrixWorld(true);
    const part = (n: string) => { const o = scene.getObjectByName(n)!; const m = (o as THREE.Mesh).isMesh ? o as THREE.Mesh : o.children[0] as THREE.Mesh; return { geo: metres(m), mat: m.material as THREE.MeshStandardMaterial }; };
    const body = part('body'), far = part('body-far'), wheel = part('wheel');
    const u = { uPaint: { value: new THREE.Color(paint) }, uBrake: { value: 0 }, uHead: { value: 1 } };
    const src = body.mat, coat = new THREE.MeshPhysicalMaterial({ map: src.map, normalMap: src.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.5 });
    chain(coat, 'coat', sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCar; varying vec3 vCarN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position; vCarN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCar; varying vec3 vCarN; uniform vec3 uPaint; uniform float uBrake, uHead; float gGlass = 0.;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          { vec3 b = diffuseColor.rgb; float lo = min(b.r, min(b.g, b.b)), hi = max(b.r, max(b.g, b.b));
            // the windscreen carries painted-in reflections, so it is found by position instead
            gGlass = step(.02, vCar.z) * step(vCar.z, .76) * step(.875, vCar.y) * step(.3, vCarN.z) * step(abs(vCar.x), .72 - (vCar.y - .886) * .61);
            float k = smoothstep(.3, .55, lo) * smoothstep(.3, .12, hi - lo) * (1. - gGlass);
            diffuseColor.rgb = mix(b, uPaint * (.55 + .45 * b), k); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.006, .008, .011), gGlass); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(clamp(roughnessFactor, .22, 1.), .05, gGlass);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { vec3 t = texture2D(map, vMapUv).rgb; float ax = abs(vCar.x);
            float tail = step(vCar.z, -1.9) * smoothstep(.635, .65, vCar.y) * smoothstep(.765, .75, vCar.y) * smoothstep(.3, .33, ax) * smoothstep(.45, .3, min(t.g, t.b));
            float lamp = 0.; for (int i = 0; i < 2; i++) { vec2 q = vec2(ax - (i == 0 ? .44 : .66), vCar.y - .7); lamp = max(lamp, smoothstep(.06, .045, length(q))); }
            totalEmissiveRadiance += vec3(1., .035, .015) * tail * (.12 + lamp * (.9 + uBrake * 6.));
            float head = step(1.5, vCar.z) * step(.25, vCarN.z) * smoothstep(.535, .55, vCar.y) * smoothstep(.645, .63, vCar.y) * smoothstep(.36, .4, ax) * smoothstep(.76, .72, ax);
            totalEmissiveRadiance += vec3(1., .95, .84) * head * uHead * 5.; }`);
    });
    const lod = new THREE.LOD(), mk = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, coat); m.castShadow = m.receiveShadow = true; m.onBeforeRender = () => { u.uBrake.value = ext.brake.emissiveIntensity / 7; }; return m; }; lod.addLevel(mk(body.geo), 0); lod.addLevel(mk(far.geo), 26);
    const keep = ext.body.children.find(o => (o as THREE.Mesh).geometry instanceof THREE.PlaneGeometry); for (const o of [...ext.body.children]) if (o !== keep) o.visible = false;
    if (keep) { keep.position.set(0, 0.43, -2.268); keep.renderOrder = 1; } ext.body.add(lod);
    ext.wheels.forEach((w, i) => { const spin = w.getObjectByName('spin')!; spin.clear(); const m = new THREE.Mesh(wheel.geo, src); m.castShadow = true; if (i % 2) m.rotation.y = Math.PI; spin.add(m); });
    return true;
  } catch (e) { console.info('Using the built-in car body', e); return false; }
}
/** Undo the file's integer packing so shader positions are plain metres. */
function metres(m: THREE.Mesh) {
  const g = new THREE.BufferGeometry(); g.setIndex(m.geometry.index);
  for (const [n, a] of Object.entries(m.geometry.attributes)) { const v = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) v[i * a.itemSize + k] = a.getComponent(i, k); g.setAttribute(n, new THREE.BufferAttribute(v, a.itemSize)); }
  return g.applyMatrix4(m.matrixWorld);
}
