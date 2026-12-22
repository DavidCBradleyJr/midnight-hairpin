import * as THREE from 'three';
import { mulberry, fbm } from '../world/rng';
import type { Terrain } from '../world/terrain';

/** Night sky, moon, distant ridges and the city far below. */
export function buildSky(terrain: Terrain | null = null) {
  const group = new THREE.Group();
  const uniforms = { uDawn: { value: 0 }, uTime: { value: 0 }, uCity: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 d; uniform float uDawn, uTime, uCity;
      float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ vec3 v = normalize(d); float up = max(v.y, 0.);
        vec3 c = mix(vec3(.012,.02,.042), vec3(.0022,.0042,.013), pow(up, .45));
        float city = exp(-pow(max(0., v.y + .02) * 7., 1.)) * mix(smoothstep(.1, -.9, v.x), 1., uCity); c += mix(vec3(.085,.043,.021), vec3(.05,.034,.034), uCity) * city;
        vec3 m = normalize(vec3(-.55,.42,.72)); float md = dot(v, m); 
        c += vec3(.75,.8,.9) * smoothstep(.99965,.99975, md) * (.75 + .25 * n(v * 160.)) * 2.4; c += vec3(.045,.06,.09) * pow(max(md,0.), 90.) + vec3(.012,.017,.028) * pow(max(md,0.), 9.);
        float cl = n(v * vec3(3.,9.,3.) + uTime * .004) * .6 + n(v * vec3(7.,20.,7.)) * .4; cl = smoothstep(.45,.85, cl) * smoothstep(.0,.25, v.y);
        vec3 cell = floor(v * 210.); float st = h(cell); vec3 f = fract(v * 210.) - .5; float star = smoothstep(.9965, 1., st) * smoothstep(.42,.0, length(f)) * (.7 + .3 * sin(uTime * 2. + st * 9e3));
        c += vec3(.75,.85,1.) * star * 1.5 * (1. - cl) * smoothstep(0.02,.2, v.y);
        c = mix(c, c * .5 + vec3(.012,.016,.027) + vec3(.05,.06,.08) * pow(max(md,0.), 12.), cl * .8);
        c += uDawn * mix(vec3(.55,.24,.15), vec3(.05,.09,.2), pow(up, .4));
        gl_FragColor = vec4(c, 1.); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 24), mat); dome.frustumCulled = false; dome.renderOrder = -10; group.add(dome); dome.layers.enable(1); if (!terrain) return { group, dome, uniforms };

  const cx = (terrain.minX + terrain.maxX) / 2, cz = (terrain.minZ + terrain.maxZ) / 2;
  // ridgelines
  for (let k = 0; k < 3; k++) {
    const p: number[] = [], idx: number[] = [], N = 180, R = 1500 + k * 700;
    for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, east = Math.max(0, -Math.cos(a)); const h = (70 + 330 * fbm(Math.cos(a) * 3 + k * 9 + 20, Math.sin(a) * 3 + 20, 5) + k * 60) * (1 - 0.72 * east ** 0.6); p.push(cx + Math.cos(a) * R, -500, cz + Math.sin(a) * R, cx + Math.cos(a) * R, h + 60, cz + Math.sin(a) * R); if (i < N) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx);
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.0042 + k * 0.0025, 0.0065 + k * 0.0034, 0.0125 + k * 0.006), side: THREE.DoubleSide, fog: false })));
  }
  // city lights on the plain, laid out on loose street grids
  const r = mulberry(99), pos: number[] = [], col: number[] = [], size: number[] = [];
  const add = (x: number, z: number, c: [number, number, number], s: number) => { pos.push(x, -120 + r() * 14, z); col.push(...c); size.push(s); };
  for (let i = 0; i < 9000; i++) {
    const dist = 1150 + 3600 * Math.pow(r(), 0.8), a = Math.PI + (r() + r() - 1) * 1.15; let x = cx + Math.cos(a) * dist, z = cz + Math.sin(a) * dist;
    const d = fbm(x * 0.0011 + 8, z * 0.0011, 3); if (d < 0.42 + r() * 0.15) continue;
    if (r() < 0.65) { const g = 64; if (r() < 0.5) x = Math.round(x / g) * g; else z = Math.round(z / g) * g; }
    const t = r(); add(x, z, t < 0.6 ? [1, 0.55, 0.22] : t < 0.85 ? [0.9, 0.93, 1] : t < 0.93 ? [0.3, 0.8, 1] : [1, 0.22, 0.2], 1 + r() * r() * 5);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...uniforms, uScale: { value: 1 } }, vertexShader: 'attribute vec3 color; attribute float size; varying vec3 c; uniform float uTime, uScale; void main(){ vec4 p = modelViewMatrix * vec4(position,1.); float tw = .8 + .2 * sin(uTime * 3. + position.x); c = color * tw * (.5 + size * .22); gl_PointSize = clamp(size * 2600. / -p.z, 1.2, 5.) * uScale; gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec3 c; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(c * smoothstep(.5,.05,d) * 1.6, 1.); }' }));
  pts.frustumCulled = false; group.add(pts);
  return { group, dome, uniforms };
}
/** Small environment used for paint, glass and wet-road reflections. */
export function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene(); s.background = new THREE.Color(0.006, 0.009, 0.018);
  const box = (x: number, y: number, z: number, w: number, h: number, c: THREE.Color) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(-10, 0.8, 0, 26, 1.1, new THREE.Color(0.5, 0.26, 0.12)); box(-6, 5, 8, 3, 3, new THREE.Color(0.9, 1.1, 1.5)); box(0, 9, 0, 14, 14, new THREE.Color(0.02, 0.03, 0.055)); box(9, 1, -4, 14, 1.5, new THREE.Color(0.03, 0.05, 0.08));
  const floor = new THREE.Mesh(new THREE.CircleGeometry(20, 24), new THREE.MeshBasicMaterial({ color: 0x030405 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -1; s.add(floor);
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(s, 0.02).texture; pm.dispose(); return t;
}
