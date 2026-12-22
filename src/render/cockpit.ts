import { Grips } from './grips';
import * as THREE from 'three';
import { loadModel, part } from './carbody';
import { chain } from './shared';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Vehicle } from '../physics/vehicle';
import { canvas, tex, sign, JP } from './textures';
import { mulberry } from '../world/rng';

export interface RadioView { on: boolean; station: string; title: string; artist: string; bands: Float32Array; volume: number; freq: string }
export interface CockpitOptions { gaugeColor: string; needle: number; trim: number; seatY: number; seatZ: number }
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp, damp = THREE.MathUtils.damp;

interface Gauge { needle: THREE.Object3D; a0: number; a1: number; min: number; max: number; value: number; vel: number; peak?: THREE.Object3D; peakValue?: number; peakHold?: number }
const DX = -0.355; // driver's centre line (right-hand drive; +x is left)

/** The whole cabin. Origin: ground, mid-wheelbase; +z forward, +x left. */
export class Cockpit {
  readonly group = new THREE.Group();
  readonly eye = V(DX, 1.145, -0.1);
  private wheel = new THREE.Group(); private hands: THREE.Group[] = []; private arms: THREE.Mesh[] = [];
  private shifter = new THREE.Group(); private pedals: THREE.Object3D[] = [];
  private gauges: Record<string, Gauge> = {};
  private faceMats: THREE.MeshStandardMaterial[] = []; private needleMats: THREE.MeshBasicMaterial[] = [];
  private radioCtx: CanvasRenderingContext2D; private radioTex: THREE.CanvasTexture; private knob!: THREE.Object3D; private scroll = 0; private radioClock = 0;
  private charm = new THREE.Group(); private charmA = { x: 0, vx: 0, z: 0, vz: 0 };
  private reach = 0; private lever = V(); private wipers: THREE.Object3D[] = []; private wipe = 0; wiperOn = false;
  readonly mirrorMats: THREE.ShaderMaterial[] = []; readonly glass: THREE.ShaderMaterial;
  private lamps: Record<string, THREE.MeshBasicMaterial> = {};
  readonly hood: THREE.Mesh; private hoodPaint: THREE.MeshPhysicalMaterial;
  private glow: THREE.PointLight;

  repaint(c: number) { this.hoodPaint.color.set(c); }
  constructor(private readonly opt: CockpitOptions, paint: number) {
    const G = this.group, r = mulberry(8);
    // --- materials ---
    const [lc, lg] = canvas(256, 256); lg.fillStyle = '#808080'; lg.fillRect(0, 0, 256, 256); for (let i = 0; i < 9000; i++) { const v = 90 + r() * 90; lg.fillStyle = `rgb(${v},${v},${v})`; lg.fillRect(r() * 256, r() * 256, 2, 2); }
    const grain = tex(lc, false); grain.repeat.set(5, 5);
    const dashM = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.86, bumpMap: grain, bumpScale: 0.6 });
    const softM = new THREE.MeshStandardMaterial({ color: 0x22242a, roughness: 0.9, bumpMap: grain, bumpScale: 0.8 });
    const plasticM = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.45 });
    const metalM = new THREE.MeshStandardMaterial({ color: 0xa9adb2, metalness: 0.95, roughness: 0.28 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x2b1518, roughness: 1 });
    const headliner = new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 1 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, parent: THREE.Object3D = G) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); parent.add(o); return o; };
    const rbox = (w: number, h: number, d: number, rad: number) => new RoundedBoxGeometry(w, h, d, 3, rad);

    // --- dashboard: a lofted top that falls toward the glass, with a hood over the dials ---
    {
      const rows: [number, number][] = [[0.36, 0.55], [0.34, 0.7], [0.36, 0.815], [0.4, 0.862], [0.48, 0.884], [0.62, 0.89], [0.8, 0.878], [1.02, 0.86], [1.1, 0.8]];
      const N = 36, pos: number[] = [], uv: number[] = [], idx: number[] = [];
      rows.forEach(([z, y], j) => { for (let i = 0; i <= N; i++) { const x = (i / N - 0.5) * 1.5, k = Math.abs(x) / 0.75; const centre = Math.exp(-((x - 0.02) ** 2) / 0.02); const carve = 0.095 * Math.exp(-(((x - DX) / 0.2) ** 6)) * (j >= 2 && j <= 5 ? 1 : 0); pos.push(x, y - carve - k ** 6 * 0.02 + (j > 1 && j < 6 ? centre * 0.012 : 0), z + (j < 5 ? 0.085 * Math.exp(-(((x - 0.0) / 0.155) ** 6)) : 0) + k ** 4 * 0.05 - centre * (j < 3 ? 0.035 : 0)); uv.push(i / 6, j / 3); if (j && i < N) { const a = (j - 1) * (N + 1) + i; idx.push(a, a + N + 1, a + N + 2, a, a + N + 2, a + 1); } } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = dashM.clone(); m.side = THREE.DoubleSide; add(g, m, 0, 0, 0);
      const sh = new THREE.Shape(); sh.moveTo(-0.225, 0); sh.quadraticCurveTo(-0.225, 0.118, -0.12, 0.128); sh.quadraticCurveTo(0, 0.142, 0.12, 0.128); sh.quadraticCurveTo(0.225, 0.118, 0.225, 0); sh.lineTo(0.205, 0); sh.quadraticCurveTo(0.205, 0.102, 0.11, 0.112); sh.quadraticCurveTo(0, 0.124, -0.11, 0.112); sh.quadraticCurveTo(-0.205, 0.102, -0.205, 0); sh.closePath();
      add(new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.008, bevelSegments: 3, curveSegments: 14 }), softM, DX, 0.872, 0.47);
      add(new THREE.PlaneGeometry(0.43, 0.24), plasticM, DX, 0.88, 0.6, 0, Math.PI, 0);
    }
    // --- main cluster ---
    const col = opt.gaugeColor;
    this.gauges.tach = this.dial(DX + 0.0, 0.897, 0.56, 0.066, { min: 0, max: 9, major: 1, minor: 5, red: 7.4, label: 'x1000 r/min', title: '', a0: -215, a1: 35 }, col);
    this.gauges.speed = this.dial(DX - 0.126, 0.888, 0.565, 0.053, { min: 0, max: 180, major: 30, minor: 3, label: 'km/h', title: '', a0: -215, a1: 35, small: true }, col);
    this.gauges.fuel = this.dial(DX + 0.115, 0.92, 0.565, 0.031, { min: 0, max: 1, major: 0.5, minor: 2, label: 'F', title: '', a0: -160, a1: -20, small: true, text: ['E', '½', 'F'] }, col);
    this.gauges.water = this.dial(DX + 0.115, 0.855, 0.565, 0.031, { min: 0, max: 1, major: 0.5, minor: 2, label: 'TEMP', title: '', a0: -160, a1: -20, small: true, text: ['C', '', 'H'] }, col);
    // --- add-on gauges: boost on the right A-pillar, oil pair on the centre dash ---
    const pod = (x: number, y: number, z: number, ry: number, rx: number, rad: number, spec: any, parent = G) => {
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(rx, ry, 0, 'YXZ'); parent.add(g);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.13, rad * 0.95, rad * 1.5, 32, 1, false), plasticM); cup.rotation.x = Math.PI / 2; cup.position.z = rad * 0.78; g.add(cup);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(rad * 1.08, rad * 0.075, 10, 40), metalM); lip.position.z = -0.002; g.add(lip);
      return this.dial(0, 0, -0.001, rad, spec, col, g);
    };
    this.gauges.boost = pod(-0.64, 1.015, 0.46, -0.44, 0.16, 0.037, { min: -1, max: 1.5, major: 0.5, minor: 5, red: 1.1, label: 'x100kPa', title: 'BOOST', a0: -225, a1: 45, peak: true });
    this.gauges.oilT = pod(DX + 0.29, 0.957, 0.55, 0.4, 0.22, 0.033, { min: 50, max: 150, major: 25, minor: 5, red: 125, label: '°C', title: 'OIL TEMP', a0: -225, a1: 45, small: true });
    this.gauges.oilP = pod(DX + 0.378, 0.957, 0.53, 0.5, 0.22, 0.033, { min: 0, max: 10, major: 2, minor: 4, label: 'x100kPa', title: 'OIL PRESS', a0: -225, a1: 45, small: true });
    // warning lamps
    [['turn', DX + 0.066, 0.952, 0x20ff50], ['high', DX + 0.075, 0.94, 0x3070ff], ['shift', DX - 0.066, 0.955, 0xff2210]].forEach(([k, x, y, c]) => { const m = new THREE.MeshBasicMaterial({ color: 0x050505 }); m.userData.on = new THREE.Color(c as number).multiplyScalar(3); this.lamps[k as string] = m; const o = add(new THREE.CircleGeometry(0.0045, 12), m, x as number, y as number, 0.53, 0, Math.PI, 0); o.renderOrder = 2; });

    // --- centre stack ---
    const stack = new THREE.Group(); stack.position.set(0.0, 0.782, 0.425); stack.rotation.set(-0.3, Math.PI + 0.3, 0, 'YXZ'); G.add(stack); // faces the cabin, angled to the driver
    add(rbox(0.25, 0.32, 0.05, 0.012), softM, 0, -0.045, -0.028, 0, 0, 0, stack);
    for (const x of [-0.06, 0.06]) { add(rbox(0.105, 0.052, 0.012, 0.006), plasticM, x, -0.112, 0.0, 0, 0, 0, stack); for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.094, 0.003, 0.014), dashM, x, -0.128 + i * 0.011, 0.004, 0.5, 0, 0, stack); }
    // head unit
    add(rbox(0.19, 0.062, 0.02, 0.004), plasticM, 0, 0.072, 0.0, 0, 0, 0, stack);
    const [rc, rg] = canvas(512, 128); this.radioCtx = rg; this.radioTex = tex(rc, true, false, 8);
    add(new THREE.PlaneGeometry(0.108, 0.027), new THREE.MeshBasicMaterial({ map: this.radioTex, toneMapped: false }), 0.012, 0.083, 0.0108, 0, 0, 0, stack);
    const btn = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.5, emissive: new THREE.Color(col), emissiveIntensity: 0.12 });
    for (let i = 0; i < 6; i++) add(rbox(0.0148, 0.0095, 0.006, 0.0018), btn, -0.034 + i * 0.0184, 0.0575, 0.011, 0, 0, 0, stack);
    const nums = sign(384, 40, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = col; g.font = '700 26px Arial'; for (let i = 0; i < 6; i++) g.fillText(String(i + 1), 32 + i * 64, h / 2 + 1); });
    add(new THREE.PlaneGeometry(0.1105, 0.0085), new THREE.MeshBasicMaterial({ map: nums, transparent: true, color: 0x999999 }), 0.012, 0.0575, 0.0144, 0, 0, 0, stack);
    this.knob = new THREE.Group(); this.knob.position.set(-0.071, 0.072, 0.012); stack.add(this.knob);
    { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0175, 0.02, 28), metalM); k.rotation.x = Math.PI / 2; k.position.z = 0.008; this.knob.add(k); const mark = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.009, 0.001), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.6) })); mark.position.set(0, 0.011, 0.0185); this.knob.add(mark); }
    { const ring = add(new THREE.TorusGeometry(0.0195, 0.0011, 6, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.1) }), -0.071, 0.072, 0.0105, 0, 0, 0, stack); }
    // tape slot and climate knobs
    add(rbox(0.19, 0.042, 0.016, 0.004), plasticM, 0, 0.014, 0.0, 0, 0, 0, stack); add(new THREE.BoxGeometry(0.1, 0.0065, 0.004), new THREE.MeshBasicMaterial({ color: 0x000000 }), 0, 0.02, 0.0085, 0, 0, 0, stack);
    for (const x of [-0.065, 0, 0.065]) { const k = add(new THREE.CylinderGeometry(0.0175, 0.0195, 0.018, 24), plasticM, x, -0.05, 0.004, Math.PI / 2, 0, 0, stack); add(new THREE.BoxGeometry(0.002, 0.013, 0.002), new THREE.MeshBasicMaterial({ color: 0xb8b4a8 }), x + 0.005 * Math.sign(x), -0.045, 0.0135, 0, 0, -x * 6, stack); const ring = add(new THREE.TorusGeometry(0.0235, 0.0009, 5, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(0.5) }), x, -0.05, 0.0, 0, 0, 0, stack); }

    // --- console, shifter, handbrake ---
    add(rbox(0.23, 0.26, 0.85, 0.03), softM, 0.03, 0.36, -0.03); add(rbox(0.19, 0.03, 0.32, 0.012), plasticM, 0.03, 0.49, 0.12);
    this.shifter.position.set(0.03, 0.5, 0.13); G.add(this.shifter);
    { const boot = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.1, 18, 4, true), softM); boot.position.y = 0.045; this.shifter.add(boot); const st = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.15, 12), metalM); st.position.y = 0.12; this.shifter.add(st); const kn = new THREE.Mesh(new THREE.SphereGeometry(0.0255, 28, 20), new THREE.MeshPhysicalMaterial({ color: 0xe9e4d6, roughness: 0.25, clearcoat: 1 })); kn.position.y = 0.205; kn.name = 'knob'; this.shifter.add(kn); const pat = sign(128, 128, (g) => { g.clearRect(0, 0, 128, 128); g.strokeStyle = g.fillStyle = '#2a1a12'; g.lineWidth = 5; for (const x of [34, 64, 94]) { g.beginPath(); g.moveTo(x, 34); g.lineTo(x, x === 94 ? 94 : 94); g.stroke(); } g.beginPath(); g.moveTo(34, 64); g.lineTo(94, 64); g.stroke(); g.font = '700 20px Arial'; [['1', 34, 20], ['2', 34, 110], ['3', 64, 20], ['4', 64, 110], ['5', 94, 20], ['R', 94, 110]].forEach(([t, x, y]) => g.fillText(t as string, x as number, y as number)); }); const cap = new THREE.Mesh(new THREE.CircleGeometry(0.015, 20), new THREE.MeshStandardMaterial({ map: pat, transparent: true })); cap.rotation.set(-Math.PI / 2, 0, Math.PI); cap.position.y = 0.2312; this.shifter.add(cap); }
    { const hb = add(new THREE.CapsuleGeometry(0.014, 0.2, 6, 12), plasticM, -0.075, 0.5, -0.12, -1.25, 0, 0); hb.name = 'handbrake'; }

    // --- pillars, roof, doors, seats ---
    const bar = (a: THREE.Vector3, b: THREE.Vector3, w: number, d: number, m: THREE.Material) => { const l = a.distanceTo(b), o = new THREE.Mesh(rbox(w, d, l + 0.04, Math.min(w, d) * 0.35), m); o.position.copy(a).lerp(b, 0.5); o.lookAt(b); G.add(o); return o; };
    const A = (s: number) => [V(s * 0.735, 0.87, 0.98), V(s * 0.575, 1.318, 0.22)] as const;
    for (const s of [1, -1]) {
      const [b, t] = A(s); bar(b, t, 0.07, 0.05, headliner);
      bar(V(s * 0.575, 1.325, 0.24), V(s * 0.56, 1.31, -0.8), 0.07, 0.05, headliner); // cant rail
      bar(V(s * 0.72, 0.86, -0.42), V(s * 0.57, 1.31, -0.55), 0.12, 0.05, headliner);    // B pillar
      bar(V(s * 0.74, 0.865, 0.95), V(s * 0.735, 0.875, -0.5), 0.085, 0.06, dashM);       // sill
      add(rbox(0.05, 0.62, 1.5, 0.02), softM, s * 0.76, 0.55, 0.2); add(rbox(0.05, 0.05, 0.34, 0.02), plasticM, s * 0.715, 0.7, 0.12);
      add(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 28), plasticM, s * 0.732, 0.42, 0.52, 0, 0, Math.PI / 2);
    }
    bar(V(-0.575, 1.33, 0.22), V(0.575, 1.33, 0.22), 0.05, 0.06, headliner);
    const roof = add(new THREE.PlaneGeometry(1.2, 1.15, 8, 1), headliner, 0, 1.345, -0.35, Math.PI / 2, 0, 0);
    add(rbox(1.5, 0.05, 2.1, 0.02), new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 1 }), 0, 0.2, 0.1); add(new THREE.PlaneGeometry(1.5, 0.7), dashM, 0, 0.5, 1.08, 0, Math.PI, 0);
    for (const x of [DX, 0.4]) { const s = new THREE.Group(); s.position.set(x, 0.3, -0.42); s.add(new THREE.Mesh(rbox(0.46, 0.16, 0.5, 0.05), cloth)); const bk = new THREE.Mesh(rbox(0.46, 0.66, 0.13, 0.06), cloth); bk.position.set(0, 0.38, -0.3); bk.rotation.x = -0.24; s.add(bk); for (const q of [1, -1]) { const w = new THREE.Mesh(rbox(0.09, 0.6, 0.2, 0.04), cloth); w.position.set(q * 0.22, 0.38, -0.25); w.rotation.x = -0.24; s.add(w); } const hr = new THREE.Mesh(rbox(0.25, 0.18, 0.09, 0.04), cloth); hr.position.set(0, 0.76, -0.4); s.add(hr); if (x < 0) s.visible = false; G.add(s); }
    // sun visors
    for (const x of [DX, 0.33]) add(rbox(0.38, 0.13, 0.016, 0.006), headliner, x, 1.318, 0.14, 1.35, 0, 0);

    // --- pedals ---
    [[DX + 0.13, 0.055, 0.075], [DX + 0.01, 0.065, 0.08], [DX - 0.115, 0.05, 0.15]].forEach(([x, w, h]) => { const p = new THREE.Group(); p.position.set(x, 0.5, 0.86); const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.24, 0.014), plasticM); arm.position.y = -0.1; const pad = new THREE.Mesh(rbox(w, h, 0.012, 0.004), metalM); pad.position.set(0, -0.22, -0.02); pad.rotation.x = 0.35; p.add(arm, pad); G.add(p); this.pedals.push(p); });

    // --- steering wheel ---
    const tilt = new THREE.Group(); tilt.position.set(DX, 0.882, 0.265); tilt.rotation.set(-0.36, Math.PI, 0, 'YXZ'); G.add(tilt); tilt.add(this.wheel); // local +z faces the driver
    const rimM = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.72, bumpMap: grain, bumpScale: 1 });
    this.wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.176, 0.0135, 16, 72), rimM));
    { const mk = new THREE.Mesh(new THREE.TorusGeometry(0.176, 0.0139, 12, 6, 0.09), new THREE.MeshStandardMaterial({ color: 0xc9a018, roughness: 0.6 })); mk.rotation.z = Math.PI / 2 - 0.045; this.wheel.add(mk); }
    for (const a of [0, Math.PI, -Math.PI / 2]) { const sh = new THREE.Shape(); sh.moveTo(0.03, -0.022); sh.lineTo(0.164, -0.015); sh.lineTo(0.164, 0.015); sh.lineTo(0.03, 0.022); sh.closePath(); for (const x of [0.07, 0.1, 0.13]) { const h = new THREE.Path(); h.absarc(x, 0, 0.0085 - (x - 0.07) * 0.03, 0, 7); sh.holes.push(h); } const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelSize: 0.001, bevelThickness: 0.001, bevelSegments: 1 }), metalM); m.rotation.z = a; m.position.z = -0.016; this.wheel.add(m); }
    { const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.046, 0.03, 32), plasticM); hub.rotation.x = Math.PI / 2; hub.position.z = -0.008; this.wheel.add(hub); const horn = sign(128, 128, (g) => { g.fillStyle = '#101114'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#d8b04a'; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke(); g.fillStyle = '#e8c465'; g.font = `900 62px ${JP}`; g.fillText('燕', 64, 68); }); const hm = new THREE.Mesh(new THREE.CircleGeometry(0.03, 32), new THREE.MeshStandardMaterial({ map: horn, roughness: 0.35 })); hm.position.z = 0.0075; this.wheel.add(hm); const bolts = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.0016, 6, 32), metalM); bolts.position.z = 0.006; this.wheel.add(bolts); }
    { const col2 = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.05, 0.22, 20), dashM); col2.rotation.x = Math.PI / 2; col2.position.z = -0.14; tilt.add(col2); for (const s of [1, -1]) { const st = new THREE.Mesh(new THREE.CapsuleGeometry(0.0065, 0.11, 4, 10), plasticM); st.rotation.z = Math.PI / 2 - s * 0.12; st.position.set(s * 0.095, 0.012, -0.075); tilt.add(st); } }
    // --- hands: driving gloves on sleeves ---
    const glove = new THREE.MeshStandardMaterial({ color: 0x1d1d20, roughness: 0.78 }), palmM = new THREE.MeshStandardMaterial({ color: 0x8c2a22, roughness: 0.7 }), sleeve = new THREE.MeshStandardMaterial({ color: 0x20242e, roughness: 0.95 });
    for (const s of [1, -1]) {
      const h = new THREE.Group(); // origin on the rim; local +y along the rim (up), +x outward from the hub
      const cap = (rad: number, len: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, m: THREE.Material = glove) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(rad, len, 6, 12), m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); h.add(o); return o; };
      const back = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), glove); back.scale.set(0.03, 0.044, 0.02); back.position.set(0.031, -0.004, 0.012); back.rotation.y = 0.55; h.add(back);
      for (let i = 0; i < 4; i++) { const y = 0.031 - i * 0.0195, l = [0.024, 0.029, 0.027, 0.021][i]; cap(0.0092, l, 0.017, y, 0.0215, 0, 0, Math.PI / 2 - 0.06 * (i - 1.5)); cap(0.0087, l * 0.75, -0.0115, y, 0.0125, 0, -1.05, Math.PI / 2); cap(0.0082, 0.012, -0.017, y, -0.006, 0, -1.9, Math.PI / 2); const k = new THREE.Mesh(new THREE.SphereGeometry(0.0098, 10, 8), palmM); k.position.set(0.034, y, 0.025); h.add(k); }
      cap(0.0105, 0.036, 0.006, 0.05, 0.012, 0.35, 0, 0.45); // thumb
      const wr = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.03, 16), palmM); wr.position.set(0.055, -0.024, 0.002); wr.rotation.z = -1.1; h.add(wr);
      h.name = 'grip'; const holder = new THREE.Group(); holder.add(h); h.scale.x = s; h.scale.z = 1; h.scale.y = 1; tilt.add(holder); this.hands.push(holder);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.041, 1, 16), sleeve); arm.geometry.translate(0, 0.5, 0); arm.geometry.rotateX(Math.PI / 2); G.add(arm); this.arms.push(arm);
    }

    // --- mirrors: one rear render shared by all three glasses ---
    const mirrorMat = (u0: number, u1: number, v0: number, v1: number) => { const m = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, r: { value: new THREE.Vector4(u0, u1, v0, v1) } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: 'uniform sampler2D t; uniform vec4 r; varying vec2 u; void main(){ vec2 q = vec2(mix(r.x, r.y, 1. - u.x), mix(r.z, r.w, u.y)); vec3 c = texture2D(t, q).rgb * .85 * vec3(.92,.97,1.05); float e = min(min(u.x, 1.-u.x), min(u.y, 1.-u.y)); gl_FragColor = vec4(c * smoothstep(0., .03, e) + vec3(.002,.003,.005), 1.); }' }); this.mirrorMats.push(m); return m; };
    { const m = new THREE.Group(); m.position.set(0.0, 1.245, 0.33); m.rotation.set(-0.08, Math.PI + 0.42, 0, 'YXZ'); G.add(m); m.add(new THREE.Mesh(rbox(0.25, 0.066, 0.025, 0.012), plasticM)); const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.236, 0.054), mirrorMat(0.2, 0.8, 0.3, 0.76)); gl.position.z = 0.0132; m.add(gl); const st = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.07, 8), plasticM); st.position.set(0, 0.055, -0.012); m.add(st); this.charm.position.set(0, -0.03, 0.0); m.add(this.charm); }
    for (const s of [1, -1]) { const m = new THREE.Group(); m.position.set(s * 0.9, 0.95, 0.63); m.rotation.set(0, Math.PI - s * (s > 0 ? 0.52 : 0.3), 0, 'YXZ'); G.add(m); const shell = new THREE.Mesh(rbox(0.19, 0.125, 0.075, 0.03), new THREE.MeshPhysicalMaterial({ color: paint, clearcoat: 1, roughness: 0.4, metalness: 0.2 })); shell.position.z = -0.03; m.add(shell); const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.165, 0.1), s > 0 ? mirrorMat(0.62, 0.98, 0.26, 0.76) : mirrorMat(0.02, 0.38, 0.26, 0.76)); gl.position.z = 0.0085; m.add(gl); bar(V(s * 0.78, 0.92, 0.68), V(s * 0.85, 0.94, 0.66), 0.05, 0.03, plasticM); }
    // charm: a cream mochi-rabbit bell on a cord
    { const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.05, 5), new THREE.MeshStandardMaterial({ color: 0xc0202a })); cord.position.y = -0.025; const omamori = sign(96, 128, (g, w, h) => { g.fillStyle = '#b01a2a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e8c04a'; g.lineWidth = 5; g.strokeRect(6, 6, w - 12, h - 12); g.fillStyle = '#f2d060'; g.font = `900 34px ${JP}`; [...'安全'].forEach((c, i) => g.fillText(c, w / 2, 44 + i * 42)); }); const bag = new THREE.Mesh(rbox(0.021, 0.029, 0.006, 0.0025), new THREE.MeshStandardMaterial({ map: omamori, roughness: 0.8 })); bag.position.y = -0.064; this.charm.add(cord, bag); }

    // --- windscreen: rain, film and a faint dash reflection ---
    this.glass = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uRain: { value: 0 }, uTime: { value: 0 }, uWipe: { value: 0 }, uSpeed: { value: 0 }, uLight: { value: 0.2 }, uGlow: { value: new THREE.Color(col) } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec2 u; uniform float uRain, uTime, uWipe, uSpeed, uLight; uniform vec3 uGlow;
        vec3 h3(vec2 p){ vec3 q = vec3(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3)), dot(p,vec2(419.2,371.9))); return fract(sin(q) * 43758.5453); }
        vec2 drops(vec2 p, float n, float t){ vec2 g = p * vec2(n * 2.2, n), id = floor(g); vec3 r = h3(id); vec2 f = fract(g) - .5; f -= (r.xy - .5) * .6; float life = fract(r.z + t * (.12 + r.x * .2)); float s = .06 + .16 * r.y * r.y; float d = length(f * vec2(1., 1. - .25 * r.x)); float m = smoothstep(s, s * .6, d) * smoothstep(0., .1, life) * smoothstep(1., .55, life) * step(.45, r.z); return vec2(m, m * smoothstep(-.6, .9, dot(normalize(f + 1e-4), vec2(.35,.9)))); }
        void main(){
          vec2 p = u; float a = 0.; vec3 c = vec3(0.);
          // each wiper clears an arc; drops come back behind the blade
          vec2 q1 = vec2((u.x - .30) * 2.1, u.y + .06), q2 = vec2((u.x - .74) * 2.1, u.y + .06);
          float w1 = step(length(q1), .98) * step(.16, length(q1)), w2 = step(length(q2), .98) * step(.16, length(q2));
          float fresh = clamp(uWipe, 0., 1.); float wet = uRain * mix(1., .12 + .88 * fresh, max(w1, w2));
          vec2 k = drops(p + vec2(0., -uSpeed * .0), 16., uTime) + drops(p + 3.1, 30., uTime * 1.3) * .8 + drops(p + 7.7, 52., uTime * 1.7) * .6;
          k *= wet; a = k.x * .34; c = vec3(.35,.42,.5) * k.y * (uLight + .06);
          float film = (h3(floor(u * vec2(420., 260.))).x * .5 + .5) * .012 * (1. + uLight * 2.2); c += vec3(.8,.87,1.) * film * .35;
          float arc = smoothstep(.012, 0., abs(length(q1) - .97)) * .02 + smoothstep(.012, 0., abs(length(q2) - .97)) * .02; c += arc * uLight * vec3(.8,.9,1.) * .5;
          // cluster glow caught low in the glass
          c += uGlow * .018 * exp(-pow((u.x - .735) / .13, 2.) - pow((u.y - .2) / .085, 2.));
          gl_FragColor = vec4(c, a); }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    { const g = new THREE.BufferGeometry(); const [bl, tl] = A(1), [br, tr] = A(-1); const N = 10, p: number[] = [], uv: number[] = [], id: number[] = []; for (let j = 0; j <= 4; j++) for (let i = 0; i <= N; i++) { const u = i / N, v = j / 4, b = bl.clone().lerp(br, u), t = tl.clone().lerp(tr, u), q = b.lerp(t, v); q.z += Math.sin(u * Math.PI) * 0.09; p.push(q.x, q.y, q.z); uv.push(u, v); if (j && i < N) { const a = (j - 1) * (N + 1) + i; id.push(a, a + 1, a + N + 2, a, a + N + 2, a + N + 1); } } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(id); const m = new THREE.Mesh(g, this.glass); m.renderOrder = 20; G.add(m); }
    // wiper arms parked at the base
    for (const x of [0.29, -0.31]) { const w = new THREE.Group(); w.position.set(x, 0.865, 1.03); const tiltG = new THREE.Group(); tiltG.rotation.x = -1.04; w.add(tiltG); const pv = new THREE.Group(); tiltG.add(pv); const arm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.44, 0.008), plasticM); arm.position.y = 0.22; const blade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.4, 0.016), plasticM); blade.position.set(0, 0.3, -0.012); pv.add(arm, blade); G.add(w); this.wipers.push(pv); }

    // --- the bonnet seen through the glass ---
    this.hoodPaint = new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.5 });
    { const N = 28, M = 16, p: number[] = [], id: number[] = []; for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) { const u = (i / N - 0.5) * 2, v = j / M; const z = 1.05 + v * 1.0 - 0.13 * v * u * u, w = 0.78 - 0.05 * v; const bulge = 0.022 * Math.exp(-((Math.abs(u) - 0.42) ** 2) / 0.012) * (1 - v * 0.6) + 0.02 * Math.exp(-u * u / 0.06); p.push(u * w, 0.86 - 0.05 * v - 0.115 * v ** 2.6 - 0.05 * u ** 4 + bulge, z); if (j && i < N) { const a = (j - 1) * (N + 1) + i; id.push(a, a + N + 1, a + N + 2, a, a + N + 2, a + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals(); this.hoodPaint.side = THREE.DoubleSide; this.hood = new THREE.Mesh(g, this.hoodPaint); this.hood.receiveShadow = true; G.add(this.hood);
      for (const s of [1, -1]) for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.17, 0.004, 0.018), plasticM, s * 0.33, 0.871 - k * 0.0035, 1.33 + k * 0.045, 0.3, 0, -s * 0.05); }

    // the dials spill a little warm light on the column and hands
    this.glow = new THREE.PointLight(new THREE.Color(col), 0.16, 1.1, 1.5); this.glow.position.set(DX, 0.93, 0.44); G.add(this.glow);
    const fillL = new THREE.PointLight(0xa3b2dd, 0.72, 2.2, 1.4); fillL.position.set(0.15, 1.22, 0.12); G.add(fillL);
  }

  private dial(x: number, y: number, z: number, rad: number, s: any, color: string, parent: THREE.Object3D = this.group): Gauge {
    const S = 512, [c, g] = canvas(S, S), R = S / 2; const ang = (v: number) => (s.a0 + (s.a1 - s.a0) * (v - s.min) / (s.max - s.min)) * Math.PI / 180;
    g.fillStyle = '#040405'; g.fillRect(0, 0, S, S); g.translate(R, R); g.textAlign = 'center'; g.textBaseline = 'middle';
    const steps = Math.round((s.max - s.min) / s.major), N = steps * s.minor;
    for (let i = 0; i <= N; i++) { const v = s.min + (s.max - s.min) * i / N, a = ang(v), big = i % s.minor === 0, red = s.red !== undefined && v >= s.red - 1e-6; g.strokeStyle = red ? '#ff2a1a' : color; g.lineWidth = big ? 9 : 4; const o = R * 0.9, n = R * (big ? 0.76 : 0.82); g.beginPath(); g.moveTo(Math.cos(a) * o, Math.sin(a) * o); g.lineTo(Math.cos(a) * n, Math.sin(a) * n); g.stroke(); if (big) { const t = s.text ? s.text[i / s.minor] : String(Math.round(v * 10) / 10); g.fillStyle = red ? '#ff3a28' : color; g.font = `700 ${s.small ? 50 : 62}px "Arial Narrow",Arial,sans-serif`; g.fillText(t, Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6); } }
    if (s.red !== undefined) { g.strokeStyle = '#d3180c'; g.lineWidth = 13; g.beginPath(); g.arc(0, 0, R * 0.925, ang(s.red), ang(s.max)); g.stroke(); }
    g.fillStyle = color; g.font = '700 30px Arial'; g.fillText(s.label, 0, R * 0.34); if (s.title) { g.font = '900 38px Arial'; g.fillText(s.title, 0, R * 0.58); }
    const t = tex(c, true, false, 16), m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.95, roughness: 0.6 }); this.faceMats.push(m);
    const o = new THREE.Group(); o.position.set(x, y, z); o.rotation.y = Math.PI; parent.add(o); o.add(new THREE.Mesh(new THREE.CircleGeometry(rad, 48), m));
    const mk = (col: THREE.Color, w: number, l: number, h: number) => { const nm = new THREE.MeshBasicMaterial({ color: col }); this.needleMats.push(nm); const n = new THREE.Group(); const sh = new THREE.Shape(); sh.moveTo(-rad * 0.2, -w); sh.lineTo(rad * l, -w * 0.35); sh.lineTo(rad * l, w * 0.35); sh.lineTo(-rad * 0.2, w); const b = new THREE.Mesh(new THREE.ShapeGeometry(sh), nm); n.add(b); n.position.z = h; o.add(n); return n; };
    let peak; if (s.peak) peak = mk(new THREE.Color(1.6, 1.3, 0.3), rad * 0.018, 0.88, 0.0014);
    const needle = mk(new THREE.Color(this.opt.needle).multiplyScalar(2.2), rad * 0.036, 0.84, 0.0024);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.13, rad * 0.15, 0.004, 20), new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.4 })); cap.rotation.x = Math.PI / 2; cap.position.z = 0.003; o.add(cap);
    return { needle, a0: s.a0 * Math.PI / 180, a1: s.a1 * Math.PI / 180, min: s.min, max: s.max, value: s.min, vel: 0, peak, peakValue: s.min, peakHold: 0 };
  }
  private drive(g: Gauge, v: number, dt: number, stiff = 420) {
    // Needles have mass: a damped spring, with a slight overshoot.
    const n = Math.max(1, Math.ceil(dt / 0.004)); const h = dt / n; v = clamp(v, g.min, g.max); const range = g.max - g.min;
    for (let i = 0; i < n; i++) { g.vel += ((v - g.value) * stiff - g.vel * 2 * 0.72 * Math.sqrt(stiff)) * h; g.value += g.vel * h; }
    const a = g.a0 + (g.a1 - g.a0) * clamp((g.value - g.min) / range, -0.02, 1.03); g.needle.rotation.z = -a;
    if (g.peak) { if (g.value >= g.peakValue!) { g.peakValue = g.value; g.peakHold = 2.2; } else if ((g.peakHold! -= dt) < 0) g.peakValue = Math.max(g.value, g.peakValue! - dt * 1.4 * range * 0.4); g.peak.rotation.z = -(g.a0 + (g.a1 - g.a0) * clamp((g.peakValue! - g.min) / range, 0, 1)); }
  }
  /** Replaces the simple gloves with the modelled pair. The left hand is the right one mirrored. */
  async fitHands(base: string) {
    try {
      const m = part(await loadModel(base, 'hand'), 'hand')!; m.mat.roughness = 0.5; m.mat.metalness = 0; m.mat.roughnessMap = m.mat.metalnessMap = null; m.mat.envMapIntensity = 1.1;
      // tan leather driving gloves under a dark jacket sleeve: keep the folds and seams of the scan, replace its colours
      chain(m.mat, 'glove', sh => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHand = position;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHand; float gSleeve;').replace('#include <map_fragment>', `#include <map_fragment>
          { float l = dot(diffuseColor.rgb, vec3(.3, .55, .15)), k = smoothstep(.0, .3, l); gSleeve = smoothstep(.104, .108, dot(vHand, vec3(-.104, -.467, .878)));
            vec3 hide = mix(vec3(.115, .052, .022), vec3(.31, .155, .068), k); diffuseColor.rgb = mix(hide, mix(vec3(.006, .007, .01), vec3(.045, .05, .065), k), gSleeve); }`)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .9, gSleeve);');
      });
      for (const hand of this.hands) { const grip = hand.getObjectByName('grip')!; grip.clear(); const o = new THREE.Mesh(m.geo, m.mat); o.castShadow = o.receiveShadow = true; o.rotation.set(0.1, -0.42, 0, 'YXZ'); grip.add(o); }
      this.cuff.set(-0.019, -0.085, 0.16).applyEuler(new THREE.Euler(0.1, -0.42, 0, 'YXZ'));
    } catch (e) { console.info('Using the built-in gloves', e); }
  }
  private grips = new Grips();
  private cuff = new THREE.Vector3(0.056, -0.026, 0.006);
  setPaint(c: number) { this.hoodPaint.color.set(c); }

  update(dt: number, car: Vehicle, input: { wheelAngle: number; rain: number; highBeam: boolean; light: number; braking: number }, radio: RadioView) {
    dt = Math.min(dt, 0.05); const c = car.controls, g = this.gauges, e = car.spec.engine;
    // steering wheel and hands
    const wa = input.wheelAngle; // + right, radians at the rim
    this.wheel.rotation.z = -wa;
    const shifting = car.gearbox.sinceShift < 0.34; this.reach = damp(this.reach, shifting ? 1 : 0, shifting ? 22 : 9, dt);
    // gear lever follows the gate
    const gear = car.gearbox.shifting ? car.gearbox.target : car.gearbox.gear, lane = gear <= 0 ? 1 : Math.floor((gear - 1) / 2) - 1, row = gear === 0 ? 0 : gear < 0 ? -1 : gear % 2 === 1 ? 1 : -1;
    this.lever.x = damp(this.lever.x, lane * -0.12, 22, dt); this.lever.z = damp(this.lever.z, row * 0.17, 22, dt); this.shifter.rotation.set(this.lever.z, 0, this.lever.x);
    const tilt = this.wheel.parent!; tilt.updateMatrixWorld(); this.grips.update(dt, wa);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1; // local +x is the driver's right: hand 0 right, hand 1 left
      const base = this.grips.angle(i), hand = this.hands[i];
      const lx = Math.cos(base) * 0.176, ly = Math.sin(base) * 0.176;
      const up = this.grips.lift(i); hand.position.set(lx * (1 + up * 0.16), ly * (1 + up * 0.16), up * 0.045); hand.rotation.set(0, 0, s > 0 ? base : base - Math.PI);
      if (i === 1 && this.reach > 0.01) { // left hand goes to the lever
        const k = tilt.worldToLocal(this.shifter.localToWorld(tmpA.set(0, 0.205, 0))); const q = this.reach * this.reach * (3 - 2 * this.reach);
        hand.position.lerp(k, q); hand.position.z += Math.sin(q * Math.PI) * 0.05; hand.rotation.z = THREE.MathUtils.lerp(hand.rotation.z, 0.9, q); hand.rotation.x = -0.9 * q;
      }
      // forearm from the elbow to the wrist
      const elbow = tmpB.set(DX - s * 0.25, 0.6, -0.16), wrist = this.group.worldToLocal(hand.localToWorld(tmpC.set(s * this.cuff.x, this.cuff.y, this.cuff.z)));
      const arm = this.arms[i]; arm.position.copy(elbow); this.group.localToWorld(tmpD.copy(wrist)); arm.up.set(0, 1, 0); arm.lookAt(tmpD); arm.scale.z = elbow.distanceTo(wrist) + 0.01;
    }
    this.pedals[0].rotation.x = (this.reach > 0.3 && car.gearbox.mode !== 'auto' ? this.reach : c.clutch) * -0.32; this.pedals[1].rotation.x = -c.brake * 0.24; this.pedals[2].rotation.x = -car.throttleOpen * 0.34;
    // gauges
    this.drive(g.tach, car.rpm / 1000, dt, 900); this.drive(g.speed, car.wheels[0].omega * car.spec.tireRadius * 3.6, dt, 300);
    const vac = -0.72 * (1 - car.throttleOpen) * clamp(car.rpm / 1500, 0, 1); this.drive(g.boost, car.boost > 0.02 ? car.boost + vac * 0.4 : vac, dt, 700);
    this.drive(g.oilT, car.oilTemp, dt, 40); this.drive(g.oilP, car.oilPressure, dt, 200); this.drive(g.fuel, 0.72 + car.ax * -0.002, dt, 6); this.drive(g.water, 0.5, dt, 6);
    const lamp = (k: string, on: boolean) => { const m = this.lamps[k]; m.color.copy(on ? m.userData.on : OFF); };
    lamp('high', input.highBeam); lamp('shift', car.rpm > e.redline * 0.955); lamp('turn', false);
    // charm: a damped pendulum driven by the body's own acceleration
    const ch = this.charmA, k = 95, n = 4; for (let i = 0; i < n; i++) { const h = dt / n; ch.vx += (-k * Math.sin(ch.x) - car.ay * 7 - ch.vx * 1.5) * h; ch.x += ch.vx * h; ch.vz += (-k * Math.sin(ch.z) - car.ax * 7 - ch.vz * 1.5) * h; ch.z += ch.vz * h; } ch.x = clamp(ch.x, -1.1, 1.1); ch.z = clamp(ch.z, -0.9, 0.9); this.charm.rotation.set(-ch.z, 0, ch.x);
    // glass and wipers
    const gl = this.glass.uniforms; gl.uTime.value += dt; gl.uRain.value = damp(gl.uRain.value, input.rain, 1, dt); gl.uSpeed.value = car.speed; gl.uLight.value = input.light;
    if (this.wiperOn || this.wipe > 0.001) { this.wipe += dt / 1.25; if (this.wipe >= 1) this.wipe = this.wiperOn ? this.wipe - 1 : 0; }
    const sw = 0.5 - 0.5 * Math.cos(this.wipe * Math.PI * 2); this.wipers.forEach(w => w.rotation.z = 1.42 - sw * 1.75); gl.uWipe.value = this.wiperOn ? Math.abs(this.wipe - 0.5) * 1.1 : 1;
    this.knob.rotation.z = damp(this.knob.rotation.z, 2.3 - radio.volume * 4.6, 12, dt);
    this.radioClock += dt; if (this.radioClock > 1 / 24) { this.drawRadio(radio, this.radioClock); this.radioClock = 0; }
  }

  private drawRadio(r: RadioView, dt: number) {
    const g = this.radioCtx, W = 512, H = 128; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#010403'; g.fillRect(0, 0, W, H);
    const c = this.opt.gaugeColor;
    if (!r.on) { g.fillStyle = c; g.globalAlpha = 0.5; g.font = '900 44px monospace'; g.textAlign = 'left'; g.fillText('OFF', 18, 80); g.globalAlpha = 1; }
    else {
      g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = c; g.font = '900 34px monospace'; g.fillText(r.freq, 12, 38); g.font = '900 26px monospace'; g.fillText(r.station, 132, 36);
      const line = `${r.title} — ${r.artist}     `; g.font = `900 38px ${JP}`; const w = g.measureText(line).width; this.scroll = (this.scroll + dt * 62) % w; g.save(); g.beginPath(); g.rect(8, 44, 330, 80); g.clip(); g.fillText(line, 12 - this.scroll, 100); g.fillText(line, 12 - this.scroll + w, 100); g.restore();
      const N = r.bands.length, bw = 156 / N; for (let i = 0; i < N; i++) { const n = Math.round(r.bands[i] * 11); for (let j = 0; j < 11; j++) { g.globalAlpha = j < n ? 1 : 0.1; g.fillStyle = j > 8 ? '#ff4a2a' : c; g.fillRect(350 + i * bw, 116 - j * 10, bw - 3, 7); } } g.globalAlpha = 1;
    }
    // cut the picture into dots
    g.fillStyle = 'rgba(0,0,0,.62)'; for (let x = 0; x < W; x += 4) g.fillRect(x + 3, 0, 1, H); for (let y = 0; y < H; y += 4) g.fillRect(0, y + 3, W, 1);
    this.radioTex.needsUpdate = true;
  }
}
const OFF = new THREE.Color(0.012, 0.012, 0.012), tmpA = V(), tmpB = V(), tmpC = V(), tmpD = V();
