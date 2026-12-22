import * as THREE from 'three';
/** Uniforms shared by every patched material. */
export const shared = {
  uHeadPos: { value: new THREE.Vector3() }, uHeadDir: { value: new THREE.Vector3(0, 0, 1) }, uHeadPower: { value: 1 },
  uTime: { value: 0 }, uWet: { value: 0.45 }, uFadeCenter: { value: new THREE.Vector3() },
  uRefl: { value: null as THREE.Texture | null }, uReflM: { value: new THREE.Matrix4() }, uReflOn: { value: 0 }, uClock: { value: 0 },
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

/** Wet-ground reflection of everything on layer 1, blurred along the ground the way rain-soaked asphalt smears light. */
export const REFLECT = `
  uniform sampler2D uRefl; uniform mat4 uReflM; uniform float uReflOn;
  vec3 wetMirror(vec3 world, vec3 n, float rough, float jitter){ vec4 q = uReflM * vec4(world, 1.); vec2 uv = q.xy / q.w + n.xz * .014; float len = (.006 + rough * .085); vec3 c = vec3(0.); float ws = 0.;
    for (int i = 0; i < 7; i++) { float f = (float(i) + jitter) / 7. * 2. - 1.; float w = exp(-f * f * 2.2); c += min(texture2D(uRefl, uv + vec2(f * .004 * rough, f * len)).rgb, vec3(9.)) * w; ws += w; } return c / ws * uReflOn; }`;
