import * as THREE from 'three';
/** Uniforms shared by every patched material. */
export const shared = {
  uHeadPos: { value: new THREE.Vector3() }, uHeadDir: { value: new THREE.Vector3(0, 0, 1) }, uHeadPower: { value: 1 },
  uTime: { value: 0 }, uWet: { value: 0.45 }, uFadeCenter: { value: new THREE.Vector3() },
};
/** Retro-reflection: paint, signs and reflectors return headlight light straight to the driver. */
export function retro<T extends THREE.MeshStandardMaterial>(m: T, strength: number, useMap = true): T {
  chain(m, 'retro' + strength + useMap, sh => {
    sh.uniforms.uHeadPos = shared.uHeadPos; sh.uniforms.uHeadDir = shared.uHeadDir; sh.uniforms.uHeadPower = shared.uHeadPower;
    addWorld(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform float uHeadPower;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 L = mhWorld - uHeadPos; float dist = length(L); L /= max(dist, .01);
        float cone = smoothstep(.72, .985, dot(L, uHeadDir));
        float face = pow(clamp(abs(dot(normalize(cross(dFdx(mhWorld), dFdy(mhWorld))), L)), 0., 1.), .35);
        totalEmissiveRadiance += diffuseColor.rgb * cone * face * uHeadPower * ${strength.toFixed(2)} / (1. + dist * dist * .0016); }`);
  });
  return m;
}
export function addWorld(sh: any) {
  if (sh.vertexShader.includes('mhWorld')) return;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 mhWorld;')
    .replace('#include <fog_vertex>', `#include <fog_vertex>
      { vec4 wp = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      mhWorld = (modelMatrix * wp).xyz; }`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 mhWorld;');
}
export function chain(m: THREE.Material, key: string, fn: (sh: any) => void) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.bind(m);
  const old = (m as any)._chainKey ?? '';
  (m as any)._chainKey = old + '|' + key;
  m.onBeforeCompile = (sh, r) => { if (old) prev.call(m, sh, r); fn(sh); };
  m.customProgramCacheKey = () => (m as any)._chainKey;
}
