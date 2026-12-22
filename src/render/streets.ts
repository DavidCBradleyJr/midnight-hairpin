import * as THREE from 'three';
import { asphalt } from './textures';
import { chain, addWorld, shared, REFLECT } from './shared';
import { stopWord } from './cityart';

/** Wet asphalt shared by every road surface: albedo, puddles, reflections. `paint` returns markings in `mk` and pool light in `pool`. */
let maps: ReturnType<typeof asphalt> | null = null;
export const asphaltMaps = () => maps ??= asphalt();
const HEAD = `
  uniform sampler2D tAsphalt, tWet, tWord; uniform float uWet; varying vec2 vPave; float gPud = 0., gMk = 0., gWalk = 0.; vec3 gPool = vec3(0.), gBase = vec3(0.);
  float h21(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }
  float band(float x, float c, float w){ float a = fwidth(x) + 1e-4; return smoothstep(w * .5 + a, w * .5 - a, abs(x - c)) * min(1., w / a * .8 + .2); }
  float box01(float x, float a, float b){ float f = fwidth(x) + 1e-4; return smoothstep(a - f, a + f, x) * (1. - smoothstep(b - f, b + f, x)); }
  float lampE(float dx, float dt, float h){ float d2 = dx * dx + dt * dt, k = h * h + d2; return h * h * h / (k * sqrt(k)); }
  vec3 lampCol(float w){ return mix(vec3(.80, .92, 1.08), vec3(1.15, .66, .28), w); }`;
export function pave(m: THREE.MeshStandardMaterial, key: string, decl: string, vert: string, body: string) {
  const a = asphaltMaps(); chain(m, key, sh => {
    Object.assign(sh.uniforms, { tAsphalt: { value: a.map }, tWet: { value: a.roughnessMap }, tWord: word, uWet: shared.uWet, uRefl: shared.uRefl, uReflM: shared.uReflM, uReflOn: shared.uReflOn }); addWorld(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec2 vPave; ${decl.replace(/VARY/g, 'varying').replace(/ATTR ([^;]+);/g, 'attribute $1;')}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${vert}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>${HEAD}\n${REFLECT}\n${decl.replace(/VARY/g, 'varying').replace(/ATTR ([^;]+);/g, '')}`)
      .replace('#include <map_fragment>', `{ vec3 a1 = texture2D(tAsphalt, vPave * .125).rgb, a2 = texture2D(tAsphalt, vPave * .021 + .3).rgb; gBase = a1 * (.5 + a2 / .17 * .5) * mix(1., .55, uWet);
        ${body}
        diffuseColor.rgb = mix(gBase, vec3(.44, .455, .44) * (.55 + .45 * vn(vPave * 9.)), clamp(gMk, 0., 1.)); }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = 1.; { vec4 a = texture2D(tWet, vPave * .125), b = texture2D(tWet, vPave * .027 + .17); float level = uWet * 1.5 - .42; gPud = smoothstep(.18, .75, (a.r * .55 + b.r * .75) * .8 + level * .55) * step(.02, uWet) * (1. - gWalk * .55); roughnessFactor = clamp(mix(mix(a.g + .25, a.g * .62 + .1, clamp(uWet * 1.7, 0., 1.)) + gMk * .1, .06, gPud), .05, 1.); }`)
      .replace('#include <normal_fragment_maps>', `{ vec2 e = vec2(.03, 0.); float n0 = vn(vPave * 42.), nx = vn(vPave * 42. + vec2(.6, 0.)) - n0, nz = vn(vPave * 42. + vec2(0., .6)) - n0; float fade = (1. - gPud) * .16 / (1. + dot(fwidth(vPave), vec2(30.))); normal = normalize(normal + mat3(viewMatrix) * vec3(nx, 0., nz) * fade); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { gPool = gPool / (1. + gPool * .42) * (1. - gMk * .3); totalEmissiveRadiance += diffuseColor.rgb * gPool; float ct = clamp(dot(normal, normalize(vViewPosition)), 0., 1.), F = .035 + .965 * pow(1. - ct, 5.); float wetK = mix(.32 * uWet + .06, 1., gPud);
          totalEmissiveRadiance += wetMirror(mhWorld, vec3(vn(vPave * 2.1) - .5, 0., vn(vPave * 2.3 + 7.) - .5) * (1. - gPud * .8), mix(.85, .1, gPud), h21(gl_FragCoord.xy)) * F * wetK * (1. - gMk * .3); }`);
  }); return m;
}
const word = { value: null as THREE.Texture | null };

/** Ground of a city chunk: streets, kerbs, crossings and lamp light from four distances per block. */
export function streetMaterial() {
  word.value ??= stopWord(); const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.5 });
  return pave(m, 'street', 'ATTR vec4 aA; ATTR vec4 aW; ATTR vec4 aC; ATTR float aWarm; VARY vec4 vA; VARY vec4 vW; VARY vec4 vC; VARY float vWarm;', 'vA = aA; vW = aW; vC = aC; vWarm = aWarm; vPave = aC.zw;', `
    vec4 e = mix(vA - vW, vec4(99.), step(vW, vec4(.01))); float hu = min(e.x, e.y), hv = min(e.z, e.w); bool lo = e.x < e.y, dn = e.z < e.w;
    vec2 q = 5. - vec2(hu, hv); float rd = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 5.;
    float wu = lo ? vW.x : vW.y, wv = dn ? vW.z : vW.w, near = hu < hv ? wu : wv, walk = near > 9. ? 4.6 : near > 5. ? 3.4 : 1.1, aa = fwidth(rd) + .01, road = smoothstep(-aa, aa, rd);
    float type = vC.x; vec3 slab = vec3(.105, .105, .1) * (.75 + .5 * vn(vPave * 1.7)); vec2 tq = fract(vPave / .6); slab *= .82 + .18 * smoothstep(.0, .05, min(tq.x, tq.y)) ; float inw = -rd - walk;
    if (near > 5.) { float tact = box01(-rd, 1.1, 1.45); slab = mix(slab, vec3(.34, .24, .03), tact * .8); }
    vec3 yard = type < .5 ? vec3(.05, .05, .052) : type < 1.5 ? vec3(.018, .032, .012) * (.6 + vn(vPave * 3.) * .9) : gBase; if (type > 1.5) { road = 1.; gMk = max(gMk, box01(abs(fract(vPave.x / 2.7) - .5) * 2.7, 1.27, 1.35) * step(5., abs(mod(vPave.y, 17.) - 8.5)) * .8); }
    vec3 off = mix(slab, yard, smoothstep(-.05, .05, inw)); float curb = box01(-rd, 0., .2); off = mix(off, vec3(.2, .2, .19), curb); gWalk = 1. - road; if (type > .5 && type < 1.5) gWalk = 1.;
    // paint
    if (rd > 0. && type < 1.9) { bool onU = hu < 0., onV = hv < 0.; if (onU != onV) { float c = onU ? (lo ? vA.x : vA.y) : (dn ? vA.z : vA.w), w = onU ? wu : wv, t = onU ? vC.w : vC.z, g = onU ? hv : hu, w2 = onU ? wv : wu; bool cross2 = g < 60.;
        bool come = onU ? (lo ? !dn : dn) : (dn ? lo : !lo); // this half of the street drives toward the nearest crossing
        float along = max(g, 0.); if (w > 5.) { float lane = (w - .7) / (w > 9. ? 3. : 2.), big = step(5., w2);
            float free = smoothstep(7.4, 7.6, along * big + 20. * (1. - big)); gMk += (box01(c, .1, .24) * vec3(1.).x) * free; float yel = box01(c, .1, .24) * free;
            for (int i = 1; i < 3; i++) if (float(i) * lane < w - 1.) gMk += band(c, float(i) * lane, .14) * mix(1., step(.5, fract(t / 12.)), step(28., along) ) * free * (float(i) * lane < w - 1. ? 1. : 0.); gMk += band(c, w - .5, .14) * free * .9;
            if (cross2 && big > .5) { gMk += box01(g, 1.4, 4.9) * step(.5, fract(c / .92 + .25)) * step(c, w - .3); if (come) gMk += box01(g, 6.6, 7.05) * step(.3, c); }
            gBase = mix(gBase, vec3(.5, .33, .03), yel); gMk -= yel; }
          else { gMk += band(c, w - .38, .1) * .75; if (cross2 && w2 > 5. && come) { gMk += box01(g, 1.2, 1.6) * step(.1, c); vec2 s = vec2((c - 1.45) / 1.5 + .5, (g - 2.4) / 4.6); if (s.x > 0. && s.x < 1. && s.y > 0. && s.y < 1.) { float mir = (onU ? (lo ? 1. : 0.) : (dn ? 0. : 1.)); gMk += texture2D(tWord, vec2(mir > .5 ? 1. - s.x : s.x, s.y)).a * .9; } } }
          gMk *= .55 + .45 * smoothstep(.2, .55, vn(vPave * 1.3) * .6 + vn(vPave * 7.) * .4); } }
    gBase = mix(off, gBase, road);
    // light from the street lamps, computed instead of drawn
    for (int k = 0; k < 4; k++) { float w = k == 0 ? vW.x : k == 1 ? vW.y : k == 2 ? vW.z : vW.w; if (w < .01) continue; float c = k == 0 ? vA.x : k == 1 ? vA.y : k == 2 ? vA.z : vA.w; if (c > w + 26.) continue; bool u = k < 2; float t = u ? vC.w : vC.z, a = u ? vA.z : vA.x, b = u ? vA.w : vA.y, wa = u ? vW.z : vW.x, wb = u ? vW.w : vW.y, H = w > 5. ? 8.6 : 5.2, P = w > 5. ? 3.3 : 2.2; float t0 = floor(t / 32.) * 32. + 16.;
      for (int j = -1; j < 2; j++) { float tl = t0 + float(j) * 32., da = a + tl - t, db = b - tl + t; if ((da > 0. && da < wa + .5) || (db > 0. && db < wb + .5)) continue; float arm = w > 5. ? w - 1.6 : w + .1; float s = (w > 5. || k == 0 || k == 2) ? lampE(c - arm, tl - t, H) : 0.; if (w > 5. || k == 1 || k == 3) s += lampE(c + arm, tl - t, H); gPool += lampCol(vWarm) * s * P * smoothstep(w + 26., w + 10., c); } }
    if (type > .5 && type < 1.5) gPool *= .6; gPool += vC.y * mix(vec3(.16, .05, .12), vec3(.04, .1, .17), vn(vPave * .045)) * (.35 + .65 * smoothstep(14., 0., -rd + 2.)); gPool += lampCol(vWarm) * .03;`);
}
/** Expressway decks, ramps and mountain roads. aR = lateral d, distance s, half width, kind (0 deck, 1 ramp, 2 hill). */
export function deckMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.5 });
  return pave(m, 'deck', 'ATTR vec4 aR; ATTR vec2 aL; VARY vec4 vR; VARY vec2 vL;', 'vR = aR; vL = aL; vPave = aR.xy;', `
    float d = vR.x, s = vR.y, w = vR.z, ad = abs(d), wear = .6 + .4 * smoothstep(.2, .55, vn(vPave * vec2(1.3, .8)));
    if (vR.w < .5) { float inner = 1.15, lanes = w > 10. ? 3. : 2., lane = (w - inner - (w > 10. ? 1.2 : .7)) / lanes; gMk += band(ad, inner, .16) + band(ad, inner + lane * lanes, .18); for (int i = 1; i < 3; i++) if (float(i) < lanes) gMk += band(ad, inner + lane * float(i), .15) * step(.6, fract(s / 20.)); gBase = mix(gBase, vec3(.16), box01(mod(s, 40.), 0., .35)); gBase *= 1.12; }
    else if (vR.w < 1.5) { gMk += band(ad, w - .55, .16); gBase = mix(gBase, vec3(.2, .035, .02), step(.72, fract(s / 9.)) * step(ad, w - .8) * step(vL.y, .5) * .6); }
    else { gMk += band(ad, w - .3, .14); gBase = mix(gBase, vec3(.5, .3, .03), band(d, 0., .15)); }
    gMk *= wear; for (int j = -1; j < 2; j++) { float sl = floor(s / 40.) * 40. + 20. + float(j) * 40.; if (vL.x > .5) { gPool += lampCol(vL.y) * (vR.w < .5 ? (lampE(ad - 1.6, sl - s, 9.) + lampE(ad + 1.6, sl - s, 9.)) * 2.7 : lampE(d - w + .6, sl - s, 7.) * 2.5); } } gPool += vec3(.02, .024, .034);`);
}
