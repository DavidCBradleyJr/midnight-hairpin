import * as THREE from 'three';
import { shared } from './shared';

const P = new THREE.Vector3(), N = new THREE.Vector3(), E = new THREE.Vector3(), A = new THREE.Vector3(), Q = new THREE.Quaternion(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
/** Draws the lit parts of the scene (layer 1) upside down, for wet asphalt to pick up. */
export class WetMirror {
  private rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter }); private cam = new THREE.PerspectiveCamera(); scale = 0.5; on = true;
  constructor() { this.cam.layers.set(1); this.cam.matrixAutoUpdate = false; shared.uRefl.value = this.rt.texture; }
  resize(w: number, h: number) { this.rt.setSize(Math.max(2, Math.round(w * this.scale)), Math.max(2, Math.round(h * this.scale))); }
  /** `at` is a point on the road under the car and `up` the road's normal there. */
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, from: THREE.PerspectiveCamera, at: THREE.Vector3, up: THREE.Vector3) {
    shared.uReflOn.value = this.on ? 1 : 0; if (!this.on) return; const c = this.cam; N.copy(up).normalize(); from.matrixWorld.decompose(P, Q, A); const flip = (v: THREE.Vector3) => v.addScaledVector(N, -2 * v.dot(N));
    if (E.copy(P).sub(at).dot(N) < 0.05) { shared.uReflOn.value = 0; return; }
    const fwd = flip(new THREE.Vector3(0, 0, -1).applyQuaternion(Q)), top = flip(new THREE.Vector3(0, 1, 0).applyQuaternion(Q)); c.position.copy(flip(E.copy(P).sub(at))).add(at); c.up.copy(top); c.lookAt(E.copy(c.position).add(fwd)); c.updateMatrix(); c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.projectionMatrix.copy(from.projectionMatrix);
    // where a point on the road lands in the mirrored picture
    shared.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // cut away everything below the road
    plane.setFromNormalAndCoplanarPoint(N, at).applyMatrix4(c.matrixWorldInverse); clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant); const m = c.projectionMatrix; q.x = (Math.sign(clip.x) + m.elements[8]) / m.elements[0]; q.y = (Math.sign(clip.y) + m.elements[9]) / m.elements[5]; q.z = -1; q.w = (1 + m.elements[10]) / m.elements[14]; clip.multiplyScalar(2 / clip.dot(q)); m.elements[2] = clip.x; m.elements[6] = clip.y; m.elements[10] = clip.z + 1 - 0.002; m.elements[14] = clip.w; c.projectionMatrixInverse.copy(m).invert();
    const auto = r.shadowMap.autoUpdate, was = r.getRenderTarget(); r.shadowMap.autoUpdate = false; shared.uReflOn.value = 0; r.setRenderTarget(this.rt); r.clear(); r.render(scene, c); r.setRenderTarget(was); r.shadowMap.autoUpdate = auto; shared.uReflOn.value = 1;
  }
}
