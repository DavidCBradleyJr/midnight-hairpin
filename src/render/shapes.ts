import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Simple shapes with a colour and a glow baked in, so many of them can share one material. */
export const colored = (g: THREE.BufferGeometry, c: number, glowing = 0) => { const n = g.attributes.position.count, a = new Float32Array(n * 4), k = new THREE.Color(c); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b, glowing], i * 4); g.setAttribute('tint', new THREE.BufferAttribute(a, 4)); if (g.index) { const u = g.toNonIndexed(); return u; } return g; };
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, e = 0) => colored(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, e), tube = (r0: number, r1: number, h: number, x: number, y: number, z: number, c: number, seg = 8, e = 0) => colored(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), c, e), join = (...g: THREE.BufferGeometry[]) => mergeGeometries(g)!;
