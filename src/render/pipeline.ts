import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// A lamp millimetres from a surface can overflow half floats and turn bloom into noise.
THREE.ShaderChunk.opaque_fragment += '\n{ float mhL = max(max(gl_FragColor.r, gl_FragColor.g), max(gl_FragColor.b, 1.)); gl_FragColor.rgb *= min(1. + log2(mhL) * .75, 6.) / mhL; }';
export type Quality = 'low' | 'medium' | 'high';
export const QUALITY: Record<Quality, { scale: number; samples: number; bloom: boolean; shadow: number; lamps: number; mirror: number; view: number; wet: number; reach: number; detail: number; traffic: number }> = {
  low: { scale: 0.75, samples: 0, bloom: true, shadow: 0, lamps: 3, mirror: 256, view: 330, wet: 0.25, reach: 650, detail: 170, traffic: 20 },
  medium: { scale: 1, samples: 2, bloom: true, shadow: 1024, lamps: 4, mirror: 384, view: 520, wet: 0.35, reach: 900, detail: 260, traffic: 32 },
  high: { scale: 1, samples: 4, bloom: true, shadow: 2048, lamps: 6, mirror: 640, view: 900, wet: 0.5, reach: 1150, detail: 330, traffic: 44 },
};
const Grade = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uExposure: { value: 1.3 }, uSpeed: { value: 0 }, uFade: { value: 1 }, uGrain: { value: 0.03 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uExposure, uSpeed, uFade, uGrain; uniform vec2 uRes; varying vec2 vUv;
    vec3 aces(vec3 x){ const mat3 a = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777), b = mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); x = a * x; x = (x * (x + .0245786) - .000090537) / (x * (.983729 * x + .4329510) + .238081); return clamp(b * x, 0., 1.); }
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){ vec2 c = vUv - .5; float r2 = dot(c, c); vec2 ab = c * r2 * (.004 + .010 * uSpeed);
      vec3 col = vec3(texture2D(tDiffuse, vUv + ab).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ab).b);
      col *= uExposure; 
      float l = dot(col, vec3(.2126,.7152,.0722));
      col = mix(col, col * vec3(.86,1.0,1.17), 1. - smoothstep(.0,.35,l));   // cool shadows
      col = mix(vec3(l), col, 1.12);
      col = aces(col); col = pow(col, vec3(1. / 2.2));
      col = col * (1. - .4 * smoothstep(.12,.62,r2)) ;
      col += (h(vUv * uRes + fract(uTime) * 61.) - .5) * uGrain * (1. - .5 * l);
      gl_FragColor = vec4(col * uFade, 1.); }`,
};
export class Pipeline {
  readonly renderer: THREE.WebGLRenderer; composer!: EffectComposer; bloom!: UnrealBloomPass; grade!: ShaderPass; private rp!: RenderPass;
  quality: Quality = 'high'; dynamicScale = 1; private slow = 0; private fast = 0; autoScale = true; frameMs = 16;
  constructor(readonly canvas: HTMLCanvasElement, readonly scene: THREE.Scene, public camera: THREE.PerspectiveCamera) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.NoToneMapping; this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.info.autoReset = false;
    this.configure('high');
  }
  get q() { return QUALITY[this.quality]; }
  configure(q: Quality) {
    this.quality = q; this.composer?.dispose();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.q.samples });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(this.rp = new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.75, 0.85); this.bloom.enabled = this.q.bloom; this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(Grade); this.grade.renderToScreen = true; this.composer.addPass(this.grade);
    this.resize();
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const pr = Math.min(devicePixelRatio, 1.5) * this.q.scale * this.dynamicScale;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.grade.uniforms.uRes.value.set(w * pr, h * pr); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  /** Keeps the frame rate by trading resolution first. */
  adapt(ms: number) {
    this.frameMs += (ms - this.frameMs) * 0.05;
    if (!this.autoScale || ms > 200) return;
    if (this.frameMs > 19.5) { this.slow += ms; this.fast = 0; } else if (this.frameMs < 14) { this.fast += ms; this.slow = 0; } else this.slow = this.fast = 0;
    if (this.slow > 1500 && this.dynamicScale > 0.55) { this.dynamicScale = Math.max(0.55, this.dynamicScale - 0.1); this.slow = 0; this.resize(); }
    if (this.fast > 8000 && this.dynamicScale < 1) { this.dynamicScale = Math.min(1, this.dynamicScale + 0.1); this.fast = 0; this.resize(); }
  }
  render(camera: THREE.PerspectiveCamera, dt: number, speed: number) {
    this.rp.camera = camera; const u = this.grade.uniforms; u.uTime.value += dt; u.uSpeed.value = speed; this.renderer.info.reset(); this.composer.render(dt);
  }
}
