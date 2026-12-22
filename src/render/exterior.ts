import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleSpec } from '../physics/spec';
import { smoothstep } from '../world/rng';
import { sign, JP } from './textures';

export interface Exterior {
  group: THREE.Group; body: THREE.Group; wheels: THREE.Group[]; // FL FR RL RR
  brake: THREE.MeshStandardMaterial; head: THREE.MeshBasicMaterial; paint: THREE.MeshPhysicalMaterial; blink: THREE.MeshBasicMaterial;
  lod?: THREE.LOD; modelled?: THREE.MeshStandardMaterial[]; tint?: (c: number) => void; lamps?: { value: number };
  /** How fast the wheels turn, so they can blur. */ roll?: (omega: number) => void;
  setOpacity(v: number): void;
}
type P = [number, number]; // z (forward), y

/** Average normals across nearly flat joints and keep the hard creases. */
const smooth = (g: THREE.BufferGeometry) => toCreasedNormals(g, 0.7);
/** Extrude a side profile, then pull in the greenhouse and round plan-view corners. */
function shell(profile: P[], width: number, opt: { belt: number; roof: number; tumble: number; nose: number; tail: number; zf: number; zr: number; bevel: number }) {
  const s = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - opt.bevel * 2, bevelEnabled: true, bevelSize: opt.bevel * 0.7, bevelThickness: opt.bevel, bevelSegments: 4, steps: 14, curveSegments: 6 });
  g.translate(0, 0, -(width - opt.bevel * 2) / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getX(i), y = p.getY(i); let x = p.getZ(i);
    x *= 1 - opt.tumble * smoothstep(opt.belt, opt.roof, y);
    const nose = smoothstep(opt.zf - opt.nose, opt.zf, z), tail = smoothstep(opt.zr + opt.tail, opt.zr, z);
    const f = Math.abs(x) / (width / 2);
    const bow = (f * f) * (nose * opt.nose * 0.42 - tail * opt.tail * 0.3);
    x *= 1 - 0.1 * nose * nose - 0.07 * tail * tail;
    p.setXYZ(i, x, y, z - bow);
  }
  // Swapping the axes above mirrors the solid, so turn every triangle back to face outward.
  for (let i = 0; i < p.count; i += 3) { const b = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)]; p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, b[0], b[1], b[2]); }
  g.deleteAttribute('uv'); return smooth(g);
}
export function makeWheel(radius: number, width: number, rimColor: number, spokes: number): THREE.Group {
  const g = new THREE.Group(), tire = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.82 }), rim = new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.85, roughness: 0.3 });
  const prof = [[0.68, -0.5], [0.93, -0.5], [1, -0.36], [1, 0.36], [0.93, 0.5], [0.68, 0.5]].map(([r, w]) => new THREE.Vector2(r * radius, w * width));
  const t = new THREE.Mesh(new THREE.LatheGeometry(prof, 36), tire); t.rotation.z = Math.PI / 2; t.castShadow = true; g.add(t);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.69, radius * 0.66, width * 0.96, 28, 1, true), new THREE.MeshStandardMaterial({ color: rimColor, metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide })); barrel.rotation.z = Math.PI / 2; g.add(barrel);
  for (const side of [1, -1]) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.67, radius * 0.035, 6, 32), rim); lip.rotation.y = Math.PI / 2; lip.position.x = side * width * 0.47; g.add(lip);
    for (let i = 0; i < spokes; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(width * 0.16, radius * 0.6, radius * 0.13), rim); const a = i / spokes * Math.PI * 2; sp.position.set(side * width * 0.36, Math.cos(a) * radius * 0.36, Math.sin(a) * radius * 0.36); sp.rotation.x = a; g.add(sp); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.15, radius * 0.17, width * 0.2, 16), rim); hub.rotation.z = Math.PI / 2; hub.position.x = side * width * 0.38; g.add(hub);
  }
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, 0.02, 24), new THREE.MeshStandardMaterial({ color: 0x6e7276, metalness: 0.9, roughness: 0.35 })); disc.rotation.z = Math.PI / 2; g.add(disc);
  return g;
}
export function buildExterior(spec: VehicleSpec, kind: 'coupe' | 'kei', color: number, plateText: string): Exterior {
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.25, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.6 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x05070a, metalness: 0.1, roughness: 0.04, clearcoat: 1, envMapIntensity: 2.2 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.55 }), chrome = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 1, roughness: 0.16 });
  const brake = new THREE.MeshStandardMaterial({ color: 0x3a0505, emissive: 0xff1408, emissiveIntensity: 0.9, roughness: 0.25 });
  const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.96, 0.86).multiplyScalar(5) }), blink = new THREE.MeshBasicMaterial({ color: 0x3a1800 });
  const W = spec.halfWidth * 2, R = spec.tireRadius, mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; body.add(o); return o; };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z);
  const fz = spec.wheelbase / 2, rz = -fz;
  const arch = (z: number, r: number, y0: number): P[] => Array.from({ length: 11 }, (_, i) => { const a = Math.PI * (1 - i / 10); return [z - Math.cos(a) * -r * 1, Math.max(y0, R + Math.sin(a) * r)] as P; });
  const archF = arch(fz, R + 0.055, 0.2), archR = arch(rz, R + 0.055, 0.2);
  if (kind === 'kei') {
    const zf = 1.62, zr = -1.62;
    const prof: P[] = [[zr, 0.24], ...archR, ...archF, [zf - 0.03, 0.22], [zf, 0.42], [zf - 0.02, 0.72], [zf - 0.16, 0.86], [zf - 0.56, 0.98], [zf - 1.16, 1.58], [zf - 1.5, 1.665], [zr + 0.25, 1.65], [zr + 0.05, 1.52], [zr - 0.0, 0.95], [zr - 0.02, 0.5]];
    mesh(shell(prof, W, { belt: 0.95, roof: 1.66, tumble: 0.12, nose: 0.35, tail: 0.25, zf, zr, bevel: 0.07 }), paint);
    const gp: P[] = [[zr + 0.12, 1.0], [zf - 0.62, 1.0], [zf - 1.17, 1.53], [zr + 0.2, 1.55]];
    mesh(shell(gp, W + 0.012, { belt: 0.95, roof: 1.66, tumble: 0.12, nose: 0.01, tail: 0.01, zf: 9, zr: -9, bevel: 0.03 }), glass);
    for (const z of [0.18, -0.72]) box(W * 0.985, 0.6, 0.07, paint, 0, 1.27, z).scale.x = 0.97;
    const ws = mesh(new THREE.PlaneGeometry(W * 0.8, 0.76), glass, 0, 1.275, zf - 0.84); ws.rotation.x = -0.79; ws.position.z += 0.02; ws.position.y += 0.02;
    const rw = mesh(new THREE.PlaneGeometry(W * 0.78, 0.46), glass, 0, 1.27, zr - 0.035); rw.rotation.y = Math.PI; rw.rotation.x = 0.06;
    for (const s of [1, -1]) {
      const l = mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.05, 24), head, s * 0.5, 0.67, zf + 0.0); l.rotation.x = Math.PI / 2; const ring = mesh(new THREE.TorusGeometry(0.12, 0.016, 8, 28), chrome, s * 0.5, 0.67, zf + 0.02);
      box(0.14, 0.07, 0.03, blink, s * 0.5, 0.49, zf + 0.01); box(0.12, 0.42, 0.05, brake, s * 0.61, 0.86, zr - 0.03); box(0.1, 0.08, 0.04, blink, s * 0.61, 0.6, zr - 0.03);
      box(0.15, 0.13, 0.08, paint, s * (W / 2 + 0.1), 1.02, 0.72);
      for (const z of [fz, rz]) { const f = mesh(new THREE.TorusGeometry(R + 0.055, 0.03, 8, 20, Math.PI), trim, s * (W / 2 - 0.015), R, z); f.rotation.y = Math.PI / 2; }
    }
    box(0.7, 0.13, 0.03, trim, 0, 0.6, zf + 0.012); box(0.9, 0.14, 0.03, trim, 0, 0.33, zf + 0.01); box(W * 0.94, 0.12, 0.09, trim, 0, 0.32, zr - 0.02);
    // Mochi's shop livery and roof lamp
    const shop = sign(1024, 256, (g, w, h) => { g.fillStyle = '#f6a5b8'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff8f0'; g.font = `900 130px ${JP}`; g.fillText('もちもち便', w * 0.55, h * 0.45); g.font = `700 44px ${JP}`; g.fillText('深夜配達 24時', w * 0.55, h * 0.83); g.beginPath(); g.ellipse(120, 135, 74, 58, 0, 0, 7); g.fill(); g.fillStyle = '#5a2a35'; for (const x of [98, 142]) { g.beginPath(); g.arc(x, 128, 7, 0, 7); g.fill(); } g.lineWidth = 5; g.strokeStyle = '#5a2a35'; g.beginPath(); g.arc(120, 140, 13, 0.3, 2.8); g.stroke(); });
    for (const s of [1, -1]) { const m = mesh(new THREE.PlaneGeometry(1.5, 0.375), new THREE.MeshStandardMaterial({ map: shop, roughness: 0.4 }), s * (W / 2 + 0.006), 0.73, -0.05); m.rotation.y = s * Math.PI / 2; }
    const back = mesh(new THREE.PlaneGeometry(0.9, 0.225), new THREE.MeshStandardMaterial({ map: shop, roughness: 0.4 }), 0, 0.86, zr - 0.065); back.rotation.y = Math.PI;
    const lampTex = sign(256, 96, (g, w, h) => { g.fillStyle = '#fff3e2'; g.fillRect(0, 0, w, h); g.fillStyle = '#d6335c'; g.font = `900 60px ${JP}`; g.fillText('もち', w / 2, h / 2 + 3); });
    const lm = new THREE.MeshBasicMaterial({ map: lampTex, color: new THREE.Color(1.5, 1.4, 1.3) }); box(0.46, 0.17, 0.16, lm, 0, 1.78, 0.05);
  } else {
    const zf = 2.1, zr = -2.12;
    const prof: P[] = [[zr + 0.05, 0.3], ...archR, [0, 0.17], ...archF, [zf - 0.05, 0.17], [zf, 0.36], [zf - 0.02, 0.58], [zf - 0.12, 0.66], [zf - 0.7, 0.79], [zf - 1.3, 0.86], [zf - 2.05, 1.23], [zf - 2.45, 1.275], [zf - 2.9, 1.22], [zr + 0.62, 0.95], [zr + 0.12, 0.93], [zr, 0.86], [zr - 0.02, 0.5]];
    mesh(shell(prof, W, { belt: 0.88, roof: 1.28, tumble: 0.24, nose: 0.5, tail: 0.35, zf, zr, bevel: 0.1 }), paint);
    const gp: P[] = [[zr + 0.75, 0.96], [zf - 1.42, 0.9], [zf - 2.08, 1.2], [zf - 2.45, 1.235], [zf - 2.85, 1.19]];
    mesh(shell(gp, W + 0.014, { belt: 0.88, roof: 1.28, tumble: 0.24, nose: 0.01, tail: 0.01, zf: 9, zr: -9, bevel: 0.03 }), glass);
    for (const s of [1, -1]) {
      box(0.42, 0.075, 0.05, head, s * 0.56, 0.565, zf - 0.07); box(0.16, 0.06, 0.04, blink, s * 0.7, 0.4, zf - 0.09);
      for (const x of [0.4, 0.62]) { const l = mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.05, 24), brake, s * x, 0.74, zr - 0.02); l.rotation.x = Math.PI / 2; }
      box(0.16, 0.11, 0.1, paint, s * (W / 2 + 0.08), 0.95, 0.62); box(0.05, 0.22, 0.12, paint, s * 0.55, 1.0, zr + 0.2);
    }
    box(W * 0.84, 0.2, 0.02, trim, 0, 0.74, zr - 0.012); box(1.05, 0.2, 0.05, trim, 0, 0.32, zf - 0.03); box(W * 0.86, 0.035, 0.26, paint, 0, 1.12, zr + 0.18);
    const ex = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 20, 1, true), chrome, -0.5, 0.27, zr - 0.02); ex.rotation.x = Math.PI / 2; (ex.material as THREE.Material).side = THREE.DoubleSide;
  }
  const plate = sign(330, 165, (g, w, h) => { g.fillStyle = kind === 'kei' ? '#f3c614' : '#eef0ea'; g.beginPath(); g.roundRect(0, 0, w, h, 12); g.fill(); g.fillStyle = kind === 'kei' ? '#111' : '#0b5a34'; g.font = `700 38px ${JP}`; g.fillText('黒杉 58', w / 2, 32); g.font = '900 88px Arial'; g.fillText(plateText, w / 2 + 14, 106); g.font = `700 40px ${JP}`; g.fillText('も', 24, 104); });
  const pm = new THREE.MeshStandardMaterial({ map: plate, emissive: 0xffffff, emissiveMap: plate, emissiveIntensity: 0.12 }); const zB = kind === 'kei' ? -1.72 : -2.17; const pl = mesh(new THREE.PlaneGeometry(0.33, 0.165), pm, 0, kind === 'kei' ? 0.5 : 0.52, zB); pl.rotation.y = Math.PI; pl.userData.plate = true;
  const wheels = [[1, fz, spec.trackFront], [-1, fz, spec.trackFront], [1, rz, spec.trackRear], [-1, rz, spec.trackRear]].map(([s, z, t]) => { const g = new THREE.Group(), w = makeWheel(R, kind === 'kei' ? 0.155 : 0.215, kind === 'kei' ? 0xe8e4da : 0x7a5a38, kind === 'kei' ? 8 : 6); w.name = 'spin'; g.add(w); g.position.set(s * t / 2, R, z); group.add(g); return g; });
  const mats = new Set<THREE.Material>(); group.traverse(o => { if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) mats.add(m); });
  return { group, body, wheels, brake, head, paint, blink, setOpacity(this: Exterior, v) { for (const m of [...mats, ...this.modelled ?? []]) { m.transparent = v < 0.99; m.opacity = v; m.depthWrite = v > 0.4; } } };
}
