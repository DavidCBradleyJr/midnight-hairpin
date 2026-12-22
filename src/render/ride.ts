import * as THREE from 'three';
import { buildExterior, type Exterior } from './exterior';
import { BODIES, fitBody } from './carbody';
import { glow, underglow } from './textures';
import type { Rival } from '../data/rivals';

let gt: THREE.Texture | null = null, pool: THREE.Texture | null = null;
/** Everything you see of a rival's car: body, wheels, lamps and their glare. */
export class Ride {
  readonly rig = new THREE.Group(); readonly ext: Exterior; readonly spin = [0, 0, 0, 0]; private flares: THREE.Sprite[] = []; ready: Promise<boolean>;
  constructor(base: string, rival: Rival, index: number) {
    const paint = rival.paints[index % rival.paints.length], def = BODIES[rival.body]; gt ??= glow(128, 2.6); this.ext = buildExterior(rival.car, rival.body === 'mochi' ? 'kei' : 'coupe', paint, index ? rival.plate.replace(/.$/, String(index + 2)) : rival.plate); this.rig.add(this.ext.group);
    const h = def.head[0], t = def.tail[0]; for (const [x, y, z, c, s] of [[h[0], h[1], def.front + 0.45, 0xfff0d0, 1.5], [-h[0], h[1], def.front + 0.45, 0xfff0d0, 1.5], [t[0], t[1], def.rear - 0.55, 0xff2010, 0.8], [-t[0], t[1], def.rear - 0.55, 0xff2010, 0.8]] as const) { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 })); f.position.set(x, y, z); f.scale.setScalar(s); this.rig.add(f); this.flares.push(f); }
    if (rival.neon) { const w = rival.car.halfWidth * 2 + 1.9, l = rival.car.wheelbase + 3.4, under = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: pool ??= underglow(), color: new THREE.Color(rival.neon).multiplyScalar(1.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); under.position.y = 0.045; under.renderOrder = 2; this.rig.add(under); }
    const mark = () => this.rig.traverse(o => o.layers.enable(1)); mark(); this.ready = fitBody(base, this.ext, rival.body, paint).then(v => { mark(); return v; });
  }
  /** Lamps glare toward whoever is in front of them. */
  glare(eye: THREE.Vector3) { const f = V.set(0, 0, 1).applyQuaternion(this.rig.quaternion), d = D.copy(eye).sub(this.rig.position), l = Math.max(1, d.length()), k = d.dot(f) / l; this.flares.forEach((s, i) => { const v = i < 2 ? Math.max(0, k) : Math.max(0, -k); s.visible = v > 0.02; s.material.opacity = v * (i < 2 ? 0.8 : 0.3 + this.ext.brake.emissiveIntensity * 0.07); s.scale.setScalar((i < 2 ? 1.3 : 0.75) + Math.min(3, l * 0.01)); }); }
}
const V = new THREE.Vector3(), D = new THREE.Vector3();
