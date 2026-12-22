import * as THREE from 'three';
import type { Race } from '../game/course';
import { newPoint } from '../world/road';
import { sign, JP } from './textures';

/** What the organisers put out for a street race: lit arrows at the turns and an arch at the line. */
export class CourseMarks {
  readonly group = new THREE.Group(); private arrows: THREE.InstancedMesh; private arch = new THREE.Group(); private mat: THREE.ShaderMaterial;
  constructor() {
    this.mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { t: { value: 0 } }, vertexShader: 'varying vec2 u; varying float k; void main(){ u = uv; k = instanceMatrix[3].x + instanceMatrix[3].z; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 u; varying float k; uniform float t; void main(){ vec2 q = u * vec2(3., 1.); float c = floor(q.x), x = fract(q.x), y = abs(q.y - .5) * 1.5; float a = smoothstep(.17, .11, abs(x - .72 + y * .62)) * step(.08, u.y) * step(u.y, .92); vec2 g = fract(u * vec2(48., 16.)) - .5; float led = smoothstep(.5, .25, length(g)); float run = .25 + .95 * step(.55, fract(t * 1.6 - c / 3.)); gl_FragColor = vec4(vec3(.012) + vec3(1., .5, .06) * a * led * run * 3.4, 1.); }' });
    this.arrows = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.6, 1.2), this.mat, 60); this.arrows.count = 0; this.arrows.frustumCulled = false; this.arrows.layers.enable(1); this.group.add(this.arrows, this.arch); this.arch.visible = false;
    const post = new THREE.MeshStandardMaterial({ color: 0x9da2a4, metalness: 0.5, roughness: 0.45 }), t = sign(1024, 192, (g, w, h) => { g.fillStyle = '#0a0c10'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffb020'; g.font = `900 104px ${JP}`; g.fillText('ゴール', w * 0.32, h / 2 + 4); g.fillStyle = '#fff'; g.font = '900 78px Arial, sans-serif'; g.fillText('FINISH', w * 0.72, h / 2 + 4); }); this.face = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.5), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.7, 1.7, 1.7) })); this.face.rotation.y = Math.PI; this.face.position.set(0, 5.7, -0.14); this.face.layers.enable(1);
    this.legs = [1, -1].map(() => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 6.6, 10), post); m.position.y = 3.3; return m; }); this.bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 0.2), post); this.bar.position.y = 6.55; this.arch.add(this.face, this.bar, ...this.legs);
  }
  private face: THREE.Mesh; private bar: THREE.Mesh; private legs: THREE.Mesh[];
  show(r: Race) {
    const p = newPoint(), v = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(); let n = 0; for (const t of r.turns) for (const [ds, back] of [[-4, 0], [6, 0.5], [16, 0.95]] as const) { const s = t.s + ds; r.road.at(s, p); const side = t.left ? -1 : 1, h = p.h, w = p.halfWidth; r.road.place(s, side * (w + 3.2), v); Q.setFromAxisAngle(U, h + Math.PI - side * back * 0.5); if (n < 60) this.arrows.setMatrixAt(n++, M.compose(v.setY(v.y + 1.35), Q, S.set(t.left ? -1 : 1, 1, 1))); }
    this.arrows.count = n; this.arrows.instanceMatrix.needsUpdate = true; this.arch.visible = r.way?.kind !== 'pass'; r.road.at(r.finish, p); this.arch.position.set(p.x, p.y, p.z); this.arch.rotation.y = p.h; const w = r.street ? 9.2 : p.halfWidth + (r.way?.kind === 'express' ? 1 : 0.9); this.legs[0].position.x = w; this.legs[1].position.x = -w; this.bar.scale.x = w * 2;
  }
  hide() { this.arrows.count = 0; this.arch.visible = false; }
  update(t: number) { this.mat.uniforms.t.value = t; }
}
