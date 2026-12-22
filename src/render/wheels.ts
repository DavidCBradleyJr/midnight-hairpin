import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** How a car's wheels look. The size comes from its body. */
export interface WheelStyle { spokes: number; /** Rim colour. */ color: number; /** 0 to 1: how much of the face is open. */ open: number }
type Ring = [number, number, number]; // share of the radius, metres out from the middle of the wheel, colour

/** A round, straight solid of revolution about the axle (x), coloured ring by ring. */
function turned(rings: Ring[], radius: number, segments = 48) {
  const g = new THREE.LatheGeometry(rings.map(([r, x]) => new THREE.Vector2(Math.max(1e-4, r) * radius, x)), segments), n = g.attributes.position.count, c = new Float32Array(n * 3), t = new THREE.Color();
  for (let i = 0; i < n; i++) t.setHex(rings[i % rings.length][2]).toArray(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g.rotateZ(-Math.PI / 2);
}
/** Outer half of the tyre's width, in metres. The face of the wheel is this far out from its middle. */
export const HALF = 0.12;
/** How far out a wheel's face can sit and still be level with the bodywork: the widest point of the arch over it. */
export function archEdge(body: THREE.BufferGeometry, z: number, radius: number) {
  const p = body.attributes.position; let edge = 0;
  for (let i = 0; i < p.count; i++) { const dy = p.getY(i) - radius, r = Math.hypot(p.getZ(i) - z, dy); if (r > radius && r < radius * 1.35 && dy > radius * 0.5) edge = Math.max(edge, Math.abs(p.getX(i))); }
  return edge;
}
/** 0 while the spokes can be told apart, 1 once they turn too fast for that and the eye sees a disc. */
export const blurAt = (omega: number) => { const t = Math.min(1, Math.max(0, (Math.abs(omega) - 13) / 11)); return t * t * (3 - 2 * t); };

/** One wheel in three parts: what never seems to move, the spokes, and the spokes as a blur. */
export function wheelParts(radius: number, { spokes, color, open }: WheelStyle) {
  const dark = 0x0b0c0d, H = HALF, lip = new THREE.Color(color).lerp(new THREE.Color(0xb9b6b0), 0.35).getHex();
  const tire = turned([[0.7, -H, dark], [0.93, -H, dark], [0.985, -H + 0.015, dark], [1, -H + 0.035, dark], [1, H - 0.035, dark], [0.985, H - 0.013, 0x0e0f11], [0.93, H - 0.001, 0x131416], [0.84, H, 0x101113], [0.74, H - 0.006, dark], [0.725, H - 0.004, lip], [0.7, H - 0.007, lip], [0.685, H - 0.02, color], [0.665, H - 0.075, 0x121314], [0.5, H - 0.085, 0x3a3c3f], [0.2, H - 0.085, 0x3a3c3f], [0.18, H - 0.07, 0x101112], [0, H - 0.07, 0x101112]], radius);
  // spokes: a disc with one window cut between each pair
  const face = new THREE.Shape().absarc(0, 0, radius * 0.69, 0, Math.PI * 2, false), step = Math.PI * 2 / spokes, half = step * open / 2;
  for (let i = 0; i < spokes; i++) { const a = (i + 0.5) * step, w = new THREE.Path(), r0 = radius * 0.24, r1 = radius * 0.63, k = Math.min(half * 0.55, 0.3); w.absarc(0, 0, r1, a - half, a + half, false); w.absarc(0, 0, r0, a + k, a - k, true); w.closePath(); face.holes.push(w); }
  const plate = new THREE.ExtrudeGeometry(face, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.006, bevelOffset: -0.006, bevelSegments: 2, curveSegments: 8 }); plate.deleteAttribute('uv');
  plate.translate(0, 0, H - 0.052);
  plate.rotateY(Math.PI / 2); const tint = new Float32Array(plate.attributes.position.count * 3), c = new THREE.Color(color); for (let i = 0; i < tint.length; i += 3) c.toArray(tint, i); plate.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const cap = turned([[0.15, H - 0.05, color], [0.14, H - 0.032, color], [0.06, H - 0.028, 0x17181a], [0, H - 0.028, 0x17181a]], radius, 24);
  const loose = (g: THREE.BufferGeometry) => g.index ? g.toNonIndexed() : g, rim = mergeGeometries([loose(plate), loose(cap)])!;
  const mix = (k: number) => new THREE.Color(dark).lerp(new THREE.Color(color), k).getHex(), solid = (1 - open) * 0.8;
  const blur = turned([[0.69, H - 0.026, color], [0.63, H - 0.03, mix(0.9)], [0.6, H - 0.031, mix(solid)], [0.4, H - 0.036, mix(solid + 0.1)], [0.25, H - 0.042, mix(solid + 0.3)], [0.22, H - 0.043, mix(0.95)], [0.15, H - 0.034, color], [0.13, H - 0.03, mix(0.7)], [0, H - 0.028, mix(0.3)]], radius);
  return { tire, rim, blur };
}
/** The materials of one car's four wheels, and how blurred they are. */
export class WheelLook {
  readonly tire = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15, side: THREE.DoubleSide });
  readonly rim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.65 });
  readonly blur = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide, depthWrite: false });
  private t = 0; private shown = 1; private meshes: { rim: THREE.Mesh; blur: THREE.Mesh }[] = [];
  /** A wheel to hang on an axle; `side` is 1 on the left and -1 on the right. */
  make(parts: ReturnType<typeof wheelParts>, side: number) { const g = new THREE.Group(), tire = new THREE.Mesh(parts.tire, this.tire), rim = new THREE.Mesh(parts.rim, this.rim), blur = new THREE.Mesh(parts.blur, this.blur); tire.castShadow = true; blur.renderOrder = 1; g.add(tire, rim, blur); if (side < 0) g.rotation.y = Math.PI; this.meshes.push({ rim, blur }); this.apply(); return g; }
  /** Call every frame with how fast the wheels turn, in radians a second. */
  turn(omega: number) { const t = blurAt(omega); if (t !== this.t) { this.t = t; this.apply(); } }
  fade(v: number) { this.shown = v; this.apply(); }
  private apply() {
    const { t, shown: v } = this; for (const [m, o] of [[this.tire, v], [this.rim, v * (1 - t)], [this.blur, v * t]] as const) { const clear = o < 0.99; if (m.transparent !== clear) { m.transparent = clear; m.needsUpdate = true; } m.opacity = o; }
    this.tire.depthWrite = v > 0.4; this.rim.depthWrite = v * (1 - t) > 0.4; for (const m of this.meshes) { m.rim.visible = t < 0.99; m.blur.visible = t > 0.01; }
  }
}
