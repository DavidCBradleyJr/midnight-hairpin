import * as THREE from 'three';
import { Road, newPoint } from './world/road';
import { buildWorld, type World } from './world/build';
import { buildSky, buildEnvironment } from './render/sky';
import { Pipeline, type Quality } from './render/pipeline';
import { buildExterior, type Exterior } from './render/exterior';
import { Cockpit } from './render/cockpit';
import { beamCookie, glow } from './render/textures';
import { shared } from './render/shared';
import { kurosugi } from './data/kurosugi';
import { kaze, mochiKei } from './data/cars';
import { mochi } from './data/rivals';
import { Vehicle, STEP } from './physics/vehicle';
import { Driver, Line } from './physics/driver';
import { Input } from './input/input';
import { WheelForce, steeringForce } from './input/ffb';
import { Sound } from './audio/audio';
import { Timer, Trace, fmt } from './game/race';
import { payout, type Payout } from './game/economy';
import * as Save from './game/save';
import { Ui } from './ui/ui';
import { loadPlayerBody } from './render/playerbody';

type Mode = 'title' | 'cruise' | 'grid' | 'race' | 'after' | 'paused';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), damp = THREE.MathUtils.damp, clamp = THREE.MathUtils.clamp;
const params = new URLSearchParams(location.search);

class Game {
  save = Save.load(); mode: Mode = 'title'; private resume: Mode = 'cruise';
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(62, 1, 0.045, 5200); cine = new THREE.PerspectiveCamera(42, 1, 0.1, 5200);
  pipe: Pipeline; road = new Road(kurosugi); world!: World; sky!: ReturnType<typeof buildSky>;
  car: Vehicle; rivalCar: Vehicle; rival: Driver; auto: Driver; ext!: Exterior; rivalExt!: Exterior; cockpit!: Cockpit;
  input = new Input(); sound = new Sound(import.meta.env.BASE_URL); force = new WheelForce(); ui: Ui;
  rig = new THREE.Group(); rivalRig = new THREE.Group(); private body = new THREE.Group();
  private head!: THREE.SpotLight; private rivalHead!: THREE.SpotLight; private pool: THREE.PointLight[] = []; private cookies!: [THREE.Texture, THREE.Texture]; private flare: THREE.Sprite[] = [];
  private mirrorRt!: THREE.WebGLRenderTarget; private mirrorCam = new THREE.PerspectiveCamera(36, 3.4, 0.3, 700); private frame = 0; private rain!: THREE.LineSegments;
  timer: Timer | null = null; rivalTimer: Timer | null = null; rivalTrace: Trace | null = null; bestTrace: Trace | null = null; private contacts = 0; private touching = 0; private count = 0; private countShown = -1; private afterClock = 0; result: { pay: Payout; won: boolean; time: number; rival: number; best: boolean } | null = null;
  view: 'cockpit' | 'chase' = 'cockpit'; private acc = 0; private last = 0; private beam = 0; private highHeld = false; private headAt = V(); private headYaw = 0; private headPitch = 0; private shake = 0; private ffbMem = { last: 0, damp: 0 }; clock = 0; private cineShot = 0; private cineClock = 0; private challenged = false; private target: number | null = null; private spoke = new Set<string>(); wheelVisual = 0; manual = false; private spin = [0, 0, 0, 0]; private rspin = [0, 0, 0, 0]; private envMap!: THREE.Texture;

  constructor() {
    this.pipe = new Pipeline(document.getElementById('view') as HTMLCanvasElement, this.scene, this.camera);
    const wet = this.rainOn ? 0.8 : 0.45;
    this.car = new Vehicle(kaze, this.road); this.car.wet = wet; this.rivalCar = new Vehicle(mochiKei, this.road); this.rivalCar.wet = wet;
    this.auto = new Driver(this.car, new Line(this.road, { corner: 0.62, brake: 5, cut: 0.4, lift: 0.3, wander: 0, late: 0 }, kaze.halfWidth, 0.93), { corner: 0.62, brake: 5, cut: 0.4, lift: 0.3, wander: 0, late: 0 });
    this.rival = new Driver(this.rivalCar, new Line(this.road, mochi.style, mochiKei.halfWidth, mochi.mu), mochi.style, 1.7);
    this.ui = new Ui(this); const t = Number(params.get('beat')); if (t > 20 && t < 1000) this.target = t;
  }
  get rainOn() { return this.save.settings.rain === 'on'; }
  get goal() { return this.target; }

  async build(progress: (label: string) => void) {
    const tick = () => new Promise(r => setTimeout(r, 0)); progress('Laying asphalt'); await tick();
    this.scene.fog = new THREE.FogExp2(0x070b14, 0.0052); this.world = buildWorld(this.road); this.scene.add(this.world.group); progress('Lighting the city'); await tick();
    this.sky = buildSky(this.world.terrain); this.scene.add(this.sky.group); this.envMap = buildEnvironment(this.pipe.renderer); this.scene.environment = this.envMap; this.scene.environmentIntensity = 0.55;
    this.scene.add(new THREE.HemisphereLight(0x6d8ccc, 0x1a202a, 0.5)); const moon = new THREE.DirectionalLight(0x9db8ff, 0.62); moon.position.set(-55, 42, 72); this.scene.add(moon);
    for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0xffffff, 0, 40, 1.7); this.pool.push(l); this.scene.add(l); }
    progress('Fitting the gauges'); await tick();
    const paint = 0x1d3f9e;
    this.ext = buildExterior(kaze, 'coupe', paint, '30-17'); this.cockpit = new Cockpit({ gaugeColor: '#ffb765', needle: 0xff3a12, trim: 0x17181b, seatY: 0, seatZ: 0 }, paint);
    this.rig.add(this.ext.group, this.body); this.body.add(this.cockpit.group); this.scene.add(this.rig); this.rivalExt = buildExterior(mochiKei, 'kei', 0xf3ead8, '12-08'); this.rivalRig.add(this.rivalExt.group); this.scene.add(this.rivalRig);
    this.cookies = [beamCookie(false), beamCookie(true)];
    this.head = new THREE.SpotLight(0xfff1dc, 0, 220, 0.66, 0.25, 0.62); this.head.map = this.cookies[0]; this.head.castShadow = true; this.head.shadow.bias = -0.0012; this.head.shadow.normalBias = 0.03; this.head.shadow.camera.near = 0.6; this.head.shadow.camera.far = 110; this.rig.add(this.head, this.head.target); this.head.position.set(0, 0.66, 2.0);
    this.rivalHead = new THREE.SpotLight(0xffe9c8, 0, 90, 0.6, 0.3, 0.7); this.rivalHead.map = this.cookies[0]; this.rivalRig.add(this.rivalHead, this.rivalHead.target); this.rivalHead.position.set(0, 0.68, 1.6); this.rivalHead.target.position.set(0, 0.2, 14);
    const gt = glow(128, 2.6); for (const [x, y, z, c, s] of [[0.5, 0.67, 1.68, 0xfff0d0, 1.5], [-0.5, 0.67, 1.68, 0xfff0d0, 1.5], [0.61, 0.86, -1.74, 0xff2010, 0.8], [-0.61, 0.86, -1.74, 0xff2010, 0.8]] as const) { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 })); f.position.set(x, y, z); f.scale.setScalar(s); this.rivalRig.add(f); this.flare.push(f); }
    this.mirrorRt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    { const n = 2600, p = new Float32Array(n * 6), e = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const x = Math.random() * 36, y = Math.random() * 16, z = Math.random() * 36; p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1)); this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: shared.uTime, c: { value: V() }, v: { value: V() }, h: shared.uHeadPos, d: shared.uHeadDir }, vertexShader: 'attribute float e; uniform float t; uniform vec3 c, v, h, d; varying float a; void main(){ vec3 s = vec3(1.2,-15.,.6); vec3 q = position + s * t; vec3 b = vec3(36.,16.,36.); q = mod(q - c + b * .5, b) - b * .5 + c; q -= (s - v) * e * .022; vec3 L = q - h; float r = length(L); a = .028 + .5 * smoothstep(.75,.97,dot(L / r, d)) / (1. + r * r * .012); gl_Position = projectionMatrix * viewMatrix * vec4(q,1.); }', fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(vec3(.7,.8,1.) * a, 1.); }' })); this.rain.frustumCulled = false; this.scene.add(this.rain); }
    this.applySettings(); this.toTitle(); addEventListener('resize', () => this.resize());
    await loadPlayerBody(import.meta.env.BASE_URL, this.ext, paint);
    const off = () => { this.force.stop(); if (['cruise', 'grid', 'race'].includes(this.mode) && !this.manual) this.pause(); }; addEventListener('blur', off); document.addEventListener('visibilitychange', () => { if (document.hidden) off(); }); addEventListener('pagehide', () => void this.force.disconnect()); addEventListener('error', () => void this.force.stop()); addEventListener('unhandledrejection', () => void this.force.stop());
    this.input.on(a => this.action(a)); this.input.onSource = s => this.ui.source(s); addEventListener('gamepaddisconnected', () => { if (this.input.source !== 'keyboard' && ['cruise', 'grid', 'race'].includes(this.mode)) this.pause(); });
    void this.sound.radio.load(); progress('Warming the tires'); await tick(); this.pipe.renderer.compile(this.scene, this.camera);
  }
  applySettings() {
    const s = this.save.settings, q: Quality = s.quality === 'auto' ? (matchMedia('(pointer: coarse)').matches ? 'low' : 'high') : s.quality; if (this.pipe.quality !== q) this.pipe.configure(q); this.pipe.autoScale = s.quality === 'auto';
    const Q = this.pipe.q; this.head.castShadow = Q.shadow > 0; if (Q.shadow && this.head.shadow.mapSize.x !== Q.shadow) { this.head.shadow.mapSize.set(Q.shadow, Q.shadow); this.head.shadow.map?.dispose(); this.head.shadow.map = null; } this.mirrorRt.setSize(Q.mirror, Math.round(Q.mirror / 3.4));
    this.pool.forEach((l, i) => l.visible = i < Q.lamps); for (const c of [this.car]) { c.assists.abs = s.abs; c.assists.tc = s.tc; c.assists.stability = s.stability; c.assists.autoClutch = s.autoClutch; c.gearbox.mode = s.transmission; }
    this.sound.volume = s.volume; this.sound.radio.volume = s.music; const wet = this.rainOn ? 0.8 : 0.45; this.car.wet = this.rivalCar.wet = wet; this.cockpit.wiperOn = this.rainOn; this.resize(); Save.store(this.save);
  }
  resize() { this.pipe.resize(); const a = innerWidth / innerHeight; for (const c of [this.camera, this.cine]) { c.aspect = a; c.updateProjectionMatrix(); } }

  toTitle() { this.mode = 'title'; this.car.reset(130, 0, 14); this.rivalCar.reset(118, 0, 13); this.ui.title(); }
  /** One click: straight into a rolling car. */
  drive() { void this.sound.start(); this.sound.radio.index = clamp(this.save.settings.station, -1, 5); this.cut(() => { this.mode = 'cruise'; this.challenged = false; this.car.reset(96, 1.5, 15); this.parkRival(); this.view = 'cockpit'; this.ui.hud(); if (!this.save.settings.seen) this.ui.teach(); }); }
  private parkRival() { const s = this.world.laybyS; this.rivalCar.reset(s, 0, 0); this.rival.hold = true; }
  challenge() { if (this.mode !== 'cruise' || this.challenged) return; this.challenged = true; this.ui.prompt(''); this.say(this.save.wins.mochi ? 'again' : 'ready'); this.sound.tone(660, 0.12, 0.05); setTimeout(() => this.cut(() => this.grid()), this.manual ? 0 : 900); }
  grid() {
    const w = this.world; this.mode = 'grid'; this.car.reset(w.startS, 1.65, 0); this.rivalCar.reset(w.startS, -1.65, 0); this.rival.hold = true; this.count = 3.6; this.countShown = -1; this.result = null; this.contacts = 0; this.spoke.clear();
    this.timer = new Timer(w.startS, w.splits, w.finishS, w.startS); this.rivalTimer = new Timer(w.startS, w.splits, w.finishS, w.startS); this.rivalTrace = new Trace(w.startS); this.ui.hud(); this.ui.panel(null);
  }
  retry() { this.cut(() => this.grid()); }
  cruiseAgain() { this.cut(() => { this.mode = 'cruise'; this.challenged = false; this.timer = null; this.car.reset(96, 1.5, 12); this.parkRival(); this.ui.panel(null); this.ui.hud(); }); }
  private cut(fn: () => void) { if (this.manual) { fn(); return; } if (this.cutting) return; this.cutting = true; const u = this.pipe.grade.uniforms.uFade; const t0 = performance.now(); let done = false; const f = () => { const t = (performance.now() - t0) / 260; if (t < 1) u.value = 1 - t; else { if (!done) { done = true; this.cutting = false; fn(); if (document.hidden) this.pause(); } u.value = Math.min(1, t - 1); } if (t < 2) requestAnimationFrame(f); else u.value = 1; }; f(); }
  pause() { if (this.mode === 'paused' || this.mode === 'title' || this.cutting) return; this.resume = this.mode; this.mode = 'paused'; void this.force.stop(); this.sound.pause(true); this.ui.pause(); }
  unpause() { if (this.mode !== 'paused') return; this.mode = this.resume; this.sound.pause(false); void this.sound.ctx?.resume(); this.ui.panel(null); this.acc = 0; }
  private action(a: string) {
    if (a === 'ffbOff') { void this.force.stop(true); this.ui.toast('Force feedback is off.'); return; }
    if (this.mode === 'title') { if (a === 'confirm') this.drive(); return; }
    if (a === 'pause') { if (this.mode === 'paused') this.unpause(); else this.pause(); return; }
    if (this.mode === 'paused') return; const g = this.car.gearbox;
    if (a === 'shiftUp' || a === 'shiftDown') { if (g.mode === 'auto') { if (this.mode !== 'after') this.ui.toast('Automatic is on. Press T for manual.'); return; } if (g.mode === 'manual') a === 'shiftUp' ? g.shiftUp(this.car.drivenSpeed) : g.shiftDown(this.car.drivenSpeed); }
    if (a === 'highBeam') { this.beam = 1; this.highHeld = !this.highHeld; if (this.mode === 'cruise' && this.car.road.s > this.world.laybyS - 150) { this.highHeld = false; this.challenge(); } }
    if (a === 'camera') this.view = this.view === 'cockpit' ? 'chase' : 'cockpit';
    if (a === 'transmission') { const s = this.save.settings; s.transmission = s.transmission === 'auto' ? 'manual' : 'auto'; this.applySettings(); this.ui.toast(s.transmission === 'auto' ? 'Automatic' : 'Manual: E up, Q down, or your paddles'); }
    if (a === 'radioNext' || a === 'radioPrev') { this.sound.radio.tune(a === 'radioNext' ? 1 : -1); this.save.settings.station = this.sound.radio.index; Save.store(this.save); }
    if (a === 'wipers') this.cockpit.wiperOn = !this.cockpit.wiperOn;
    if (a === 'reset' && this.mode !== 'grid') { if (this.car.road.s > this.world.finishS + 30 && this.mode !== 'race') this.cruiseAgain(); else { this.car.reset(this.car.road.s, 0, 4); if (this.mode === 'race') this.contacts++; } }
    if (a === 'confirm' && this.mode === 'after' && this.result) this.retry();
  }
  say(k: keyof typeof mochi.lines, once = false) { if (once && this.spoke.has(k)) return; this.spoke.add(k); this.ui.speak(mochi.name, mochi.lines[k]); }

  // ------------------------------------------------------------------ simulation
  step(dt: number) {
    const { car, rivalCar } = this; if (this.mode === 'title') { this.auto.update(dt); car.step(dt); this.rival.hold = false; this.rival.limit = Math.max(4, car.u + (car.road.s - rivalCar.road.s - 13) * 0.6); this.rival.update(dt); rivalCar.step(dt); if (car.road.s > this.world.finishS) { car.reset(130, 0, 14); rivalCar.reset(118, 0, 13); } return; }
    this.rival.limit = Infinity; const i = this.input, c = car.controls; c.steer = i.steer; c.throttle = i.throttle; c.brake = i.brake; c.clutch = i.clutch; c.handbrake = i.handbrake;
    if (this.mode === 'grid') { c.brake = 1; c.handbrake = 1; if (car.gearbox.mode === 'auto') car.gearbox.gear = 1; }
    if (this.mode === 'after' && this.result) { c.throttle = Math.min(c.throttle, 0.4); if (car.road.s > this.world.finishS + 110) c.brake = 1; }
    if (car.gearbox.mode === 'hpattern' && i.hGear !== null && i.hGear !== car.gearbox.gear && !car.gearbox.shifting) car.gearbox.request(i.hGear, car.drivenSpeed);
    // Reverse from standstill in automatic
    if (car.gearbox.mode === 'auto' && this.mode !== 'grid') { if (car.gearbox.gear === -1) { const t = c.throttle; c.throttle = c.brake; c.brake = t; if (t > 0.3 && car.u > -0.8) car.gearbox.request(1, car.drivenSpeed); } else if (c.brake > 0.5 && c.throttle < 0.05 && Math.abs(car.u) < 0.35) { this.revHold += dt; if (this.revHold > 0.45) { car.gearbox.request(-1, car.drivenSpeed); this.revHold = 0; } } else this.revHold = 0; }
    car.step(dt); const racing = this.mode === 'race' || (this.mode === 'after' && !this.rivalTimer?.done);
    if (racing || this.mode === 'grid') { this.rival.hold = this.mode === 'grid'; if (this.rivalTimer?.done) { this.rivalCar.controls.throttle = 0; } this.rival.limit = this.rivalTimer?.done ? 9 : Infinity; this.rival.update(dt); rivalCar.step(dt); } else if (this.mode === 'after') { this.rival.limit = rivalCar.road.s > this.world.finishS + 60 ? 0 : 8; this.rival.update(dt); if (rivalCar.road.s > this.world.finishS + 60) rivalCar.controls.brake = 1; rivalCar.step(dt); }
    if (this.timer && (this.mode === 'race' || this.mode === 'after')) {
      const p = this.timer.step(car.road.s, dt), q = this.rivalTimer!.step(rivalCar.road.s, dt); this.rivalTrace!.push(rivalCar.road.s, this.rivalTimer!.time);
      if (typeof p === 'number') { const d = this.gap(); if (d !== null) { this.ui.split(d); this.say(d < 0 ? 'ahead' : 'behind', true); } }
      if (p === 'finish') this.finish(); else if (q === 'finish' && this.mode === 'race') this.ui.toast(`Mochi: ${fmt(this.rivalTimer!.time)}`);
      if (this.touching <= 0 && car.impact > 1.1) { this.contacts++; this.touching = 0.6; } this.touching -= dt;
    }
  }
  private revHold = 0; private crashed = 0; private cutting = false;
  /** Seconds behind (+) or ahead (-) of the rival at this point on the road. */
  gap(): number | null {
    if (!this.timer || !this.rivalTrace) return null; const s = this.car.road.s; const r = this.rivalTrace.at(s); if (r !== null) return this.timer.time - r;
    const ds = s - this.rivalCar.road.s; return -ds / Math.max(8, this.rivalCar.u); // rival has not got here yet
  }
  private finish() {
    // If the rival is still driving, let the physics finish their run now so the result is exact.
    const t = this.timer!.time, rt = this.rivalTimer!; let time = rt.time; if (!rt.done) { const ghost = new Vehicle(mochiKei, this.road); Object.assign(ghost, { x: this.rivalCar.x, z: this.rivalCar.z, yaw: this.rivalCar.yaw, u: this.rivalCar.u, v: this.rivalCar.v, r: this.rivalCar.r, rpm: this.rivalCar.rpm, boost: this.rivalCar.boost }); ghost.wet = this.rivalCar.wet; ghost.gearbox.gear = ghost.gearbox.target = this.rivalCar.gearbox.gear; ghost.wheels.forEach((w, i) => Object.assign(w, this.rivalCar.wheels[i])); ghost.track.locate(ghost.x, ghost.z, this.rivalCar.road.s, ghost.road); const d = new Driver(ghost, this.rival.line, mochi.style, 1.7), clock = new Timer(rt.start, [], rt.finish, ghost.road.s); clock.running = true; clock.time = time; for (let i = 0; i < 480 * 90 && !clock.done; i++) { d.update(STEP); ghost.step(STEP); clock.step(ghost.road.s, STEP); } time = clock.time; }
    const won = t < time, first = !this.save.wins.mochi, pay = payout('mochi', won, time - t, this.contacts, first), key = 'kurosugi'; const best = !this.save.best[key] || t < this.save.best[key]; if (best) this.save.best[key] = Math.round(t * 1000) / 1000;
    this.save.yen += pay.total; if (won) { this.save.wins.mochi = (this.save.wins.mochi ?? 0) + 1; this.save.rep += first ? 100 : 20; } else this.save.losses++; Save.store(this.save);
    this.result = { pay, won, time: t, rival: time, best }; this.mode = 'after'; this.afterClock = 0; this.sound.tone(won ? 880 : 330, 0.5, 0.05); this.say(won ? 'lose' : 'win'); this.ui.finished();
  }

  // ------------------------------------------------------------------ frame
  tick = (now: number) => { requestAnimationFrame(this.tick); if (this.manual) return; const ms = now - this.last; this.last = now; this.pipe.adapt(ms); this.advance(Math.min(0.1, ms / 1000)); this.draw(Math.min(0.1, ms / 1000)); };
  advance(dt: number) {
    this.input.update(dt, this.car); if (this.mode === 'paused') return; this.clock += dt;
    if (this.mode === 'grid') { this.count -= dt; const n = Math.ceil(this.count); if (n !== this.countShown && n <= 3 && n > 0) { this.countShown = n; this.ui.count(String(n)); this.sound.tone(440, 0.16, 0.09); } if (this.count <= 0) { this.mode = 'race'; this.timer!.running = this.rivalTimer!.running = true; this.ui.count('GO'); this.sound.tone(880, 0.4, 0.1); } }
    if (this.mode === 'cruise' && !this.challenged) { const near = this.car.road.s > this.world.laybyS - 150; if (near) { this.say('intro', true); this.ui.prompt('challenge'); } }
    if (this.mode === 'after') { this.afterClock += dt; if (this.afterClock > 2.4 && this.result) this.ui.results(this.result); }
    this.acc += dt; let n = 0; while (this.acc >= STEP && n++ < 60) { this.step(STEP); this.acc -= STEP; } if (n >= 60) this.acc = 0;
    // force feedback only while driving
    if (this.car.impact > 2.5) { this.crashed = 0.4; this.force.gate.zero(); } this.crashed -= dt;
    if (this.force.state === 'ready' && this.crashed <= 0 && ['cruise', 'race', 'grid'].includes(this.mode)) this.force.gate.request(steeringForce(this.car as any, this.ffbMem, dt), performance.now());
    const inside = this.view === 'cockpit' && this.mode !== 'title', r = this.rivalLocal(), s = Math.round(this.car.road.s); const e = this.world.terrain.edge; const walls = (e[0][s] === 'wall' ? 0.5 : 0) + (e[1][s] === 'wall' ? 0.5 : 0);
    if (this.mode === 'title') { this.car.blowOff = 0; } else this.sound.update(dt, this.car, { inside, rain: this.rainOn ? 1 : 0, tunnel: 0, walls }, { car: this.rivalCar, ...r, audible: this.mode === 'race' || this.mode === 'grid' || Math.hypot(r.x, r.z) < 60 });
    if (this.car.impact > 0.5) { this.shake = Math.min(1, this.shake + this.car.impact * 0.12); if (this.mode !== 'title') this.sound.bump(this.car.impact); } this.car.impact = 0; this.rivalCar.impact = 0; this.rivalCar.blowOff = 0;
  }
  private rivalLocal() { const v = tA.copy(this.rivalRig.position).sub(this.rig.position).applyQuaternion(tQ.copy(this.rig.quaternion).invert()); const rel = V(Math.sin(this.rivalCar.yaw) * this.rivalCar.u - Math.sin(this.car.yaw) * this.car.u, 0, Math.cos(this.rivalCar.yaw) * this.rivalCar.u - Math.cos(this.car.yaw) * this.car.u), d = tB.copy(this.rig.position).sub(this.rivalRig.position); const closing = rel.dot(d) / Math.max(1, d.length()); return { x: -v.x, y: v.y, z: -v.z, closing }; }
  /** Place a car rig on the road surface; `lead` extrapolates to the render time. */
  private pose(car: Vehicle, rig: THREE.Group, ext: Exterior, spin: number[], dt: number, lead: number) {
    const yaw = car.yaw + car.r * lead, x = car.x + (car.u * Math.sin(yaw) + car.v * Math.cos(yaw)) * lead, z = car.z + (car.u * Math.cos(yaw) - car.v * Math.sin(yaw)) * lead; const p = this.road.locate(x, z, car.road.s, pt);
    const gz = tA.set(Math.sin(p.h), p.grade, Math.cos(p.h)), gl = tB.set(Math.cos(p.h), -Math.tan(p.bank), -Math.sin(p.h)), up = tC.crossVectors(gz, gl).normalize(), f = tD.set(Math.sin(yaw), 0, Math.cos(yaw)); f.addScaledVector(up, -f.dot(up)).normalize(); const l = gl.crossVectors(up, f);
    rig.quaternion.setFromRotationMatrix(tM.makeBasis(l, up, f)); rig.position.set(x, p.y - Math.tan(p.bank) * p.d + 0.035 * (1 - Math.min(1, (p.d / p.halfWidth) ** 2)), z);
    ext.body.rotation.set(car.pitch * 1.25, 0, -car.roll * 1.25); ext.body.position.y = car.heave; ext.wheels.forEach((w, i) => { spin[i] = (spin[i] + car.wheels[i].omega * dt) % (Math.PI * 2); w.getObjectByName('spin')!.rotation.x = spin[i]; w.rotation.y = i < 2 ? car.steerAngle : 0; });
    ext.brake.emissiveIntensity = car.controls.brake > 0.05 ? 7 : 0.9;
  }
  draw(dt: number) {
    const { car, rivalCar, cockpit, input } = this, u = shared, lead = this.acc, paused = this.mode === 'paused'; const mode = paused ? this.resume : this.mode; if (paused) dt = 0; u.uTime.value += dt; u.uWet.value = car.wet; this.sky.uniforms.uTime.value += dt; this.frame++;
    this.pose(car, this.rig, this.ext, this.spin, dt, lead); this.pose(rivalCar, this.rivalRig, this.rivalExt, this.rspin, dt, lead);
    if (mode === 'cruise') { const s = this.world.laybyS; this.road.place(s, this.road.at(s, pt).halfWidth + 2.7, this.rivalRig.position as any); const blink = Math.sin(this.clock * 8) > 0; this.rivalExt.blink.color.setHex(blink ? 0xff8a10 : 0x2a1200).multiplyScalar(blink ? 5 : 1); } else this.rivalExt.blink.color.setHex(0x2a1200);
    const inside = mode !== 'title' && this.view === 'cockpit'; this.ext.group.visible = !inside; cockpit.group.visible = inside; this.body.rotation.set(car.pitch, 0, -car.roll); this.body.position.y = car.heave;
    // ghosting: solid until the cars overlap
    const apart = this.rig.position.distanceTo(this.rivalRig.position); this.rivalExt.setOpacity(mode === 'race' || mode === 'grid' || mode === 'after' ? clamp((apart - 1.9) / 3.2, 0.16, 1) : 1);
    // lights
    this.beam = Math.max(0, this.beam - dt * 2.2); const high = this.highHeld || this.beam > 0.45 || input.held('highBeam'); this.head.map = this.cookies[high ? 1 : 0]; this.head.intensity = (high ? 1000 : 680) * (mode === 'title' && this.cineShot % 4 === 0 ? 0.3 : 1); this.head.target.position.set(0, 0.66 - 0.35 + (car.pitch * -9), 14); this.head.target.updateMatrixWorld(); u.uHeadPos.value.set(0, 0.95, 1.6); this.rig.updateMatrixWorld(); this.rig.localToWorld(u.uHeadPos.value); u.uHeadDir.value.set(0, -0.015, 1).transformDirection(this.rig.matrixWorld); u.uHeadPower.value = high ? 1.35 : 1;
    this.rivalHead.intensity = apart < 160 ? (mode === 'title' ? 80 : 240) : 0; this.lampPool(dt);
    // eye
    const wheelTarget = input.rim !== null && mode !== 'title' ? input.rim : -car.steerAngle * car.spec.steering.ratio; this.wheelVisual = damp(this.wheelVisual, wheelTarget, 30, dt);
    const s = this.save.settings; const cam = mode === 'title' ? this.cine : this.camera;
    if (mode === 'title') this.cinema(dt); else if (this.view === 'cockpit') {
      const m = s.headMove * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1); this.shake = Math.max(0, this.shake - dt * 2.6);
      const buzz = Math.min(1, car.speed / 45) * 0.0011 + this.shake * 0.012; const n = (k: number) => (Math.sin(this.clock * 61 * k) + Math.sin(this.clock * 97 * k + 1)) * buzz * m;
      const bend = this.road.at(car.road.s + 9 + car.u * 0.55, pt).h - car.yaw; const look = clamp(Math.atan2(Math.sin(bend), Math.cos(bend)), -0.7, 0.7);
      this.headAt.x = damp(this.headAt.x, clamp(-car.ay * 0.0042, -0.05, 0.05) * m, 6, dt); this.headAt.z = damp(this.headAt.z, clamp(-car.ax * 0.0042, -0.045, 0.05) * m, 6, dt); this.headAt.y = damp(this.headAt.y, clamp(-car.heave * 0.5, -0.02, 0.02) * m, 12, dt);
      this.headYaw = damp(this.headYaw, look * 0.36 * m + input.look * -1.25, input.look ? 9 : 4, dt); this.headPitch = damp(this.headPitch, -car.ax * 0.0028 * m, 6, dt);
      this.camera.position.copy(cockpit.eye).add(this.headAt); this.camera.position.x += n(1); this.camera.position.y += s.seat * 0.06 + n(1.3); this.camera.position.x += Math.sin(this.headYaw) * 0.05; if (this.camera.parent !== this.body) this.body.add(this.camera);
      this.camera.rotation.set(-0.075 + this.headPitch, Math.PI + this.headYaw, car.roll * 0.45 * m - car.ay * 0.0016 * m, 'YXZ'); this.camera.fov = damp(this.camera.fov, s.fov + clamp((car.speed - 18) * 0.16, 0, 5) * m, 4, dt);
    } else { if (this.camera.parent !== this.scene) this.scene.add(this.camera); const back = tA.set(0, 1.7, -5.4).applyQuaternion(this.rig.quaternion).add(this.rig.position); this.camera.position.lerp(back, dt ? 1 - Math.exp(-dt * 9) : 1); if (this.camera.position.distanceTo(back) > 6) this.camera.position.copy(back); this.camera.up.set(0, 1, 0); this.camera.lookAt(tB.set(0, 0.95, 3).applyQuaternion(this.rig.quaternion).add(this.rig.position)); this.camera.fov = 58; }
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    if (inside) { const near = this.pool.reduce((a, l) => a + l.intensity / (20 + l.position.distanceToSquared(this.rig.position)), 0); const rd = this.sound.radio, air = rd.now(), st = rd.station; cockpit.update(dt, car, { wheelAngle: this.wheelVisual, rain: this.rainOn ? 1 : 0, highBeam: high, light: Math.min(1, near * 0.12), braking: car.controls.brake }, { on: !!st, station: st?.name ?? '', freq: st?.freq ?? '', title: air?.track.title ?? '', artist: air?.track.artist ?? '', bands: rd.bands, volume: rd.volume }); }
    const eye = tC.setFromMatrixPosition(cam.matrixWorld); this.sky.dome.position.copy(eye); this.rain.visible = this.rainOn; const ru = (this.rain.material as THREE.ShaderMaterial).uniforms; ru.c.value.copy(eye); ru.v.value.set(Math.sin(car.yaw) * car.u, 0, Math.cos(car.yaw) * car.u);
    const view = this.pipe.q.view; for (const c of this.world.chunks) c.object.visible = Math.abs(c.s - car.road.s) < view || c.object.position.lengthSq() > 0 && tD.copy(c.object.position).distanceTo(eye) < view * 0.6;
    if (inside && this.frame % 2 === 0 || this.manual && inside) this.mirrors(); this.pipe.render(cam, dt, clamp((car.speed - 20) / 35, 0, 1)); this.ui.frame(dt);
  }
  private mirrors() {
    const r = this.pipe.renderer, c = this.mirrorCam; if (c.parent !== this.body) { this.body.add(c); c.position.set(0, 1.12, -1.2); c.rotation.set(-0.045, 0, 0); } c.updateMatrixWorld(true); const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; this.cockpit.group.visible = false; const e = this.scene.environmentIntensity; r.setRenderTarget(this.mirrorRt); r.clear(); r.render(this.scene, c); r.setRenderTarget(null); this.scene.environmentIntensity = e; this.cockpit.group.visible = true; r.shadowMap.autoUpdate = auto; for (const m of this.cockpit.mirrorMats) m.uniforms.t.value = this.mirrorRt.texture;
  }
  private lampPool(dt: number) {
    const p = tA.set(0, 1, 9).applyQuaternion(this.rig.quaternion).add(this.rig.position), n = this.pipe.q.lamps; const best = this.world.lamps.map(l => ({ l, d: l.pos.distanceTo(p) - l.range * 0.4 })).sort((a, b) => a.d - b.d).slice(0, n);
    // keep assignments stable, fade changes so lights never pop
    for (const L of this.pool) { const cur = L.userData.lamp; if (cur && best.some(b => b.l === cur)) { const fl = cur.flicker && Math.sin(this.clock * 31 + cur.pos.x) * Math.sin(this.clock * 7.3) > 0.72 ? 0.15 : 1; L.intensity = damp(L.intensity, cur.power * fl, cur.flicker ? 30 : 5, dt || 0.016); } else { L.intensity = damp(L.intensity, 0, 9, dt || 0.016); if (L.intensity < 0.4 || !cur) { const nx = best.find(b => !this.pool.some(q => q.userData.lamp === b.l)); L.userData.lamp = nx?.l ?? null; if (nx) { L.position.copy(nx.l.pos); L.color.copy(nx.l.color); L.distance = nx.l.range; L.intensity = this.manual ? nx.l.power : 0.5; } } } }
  }
  private cinema(dt: number) {
    { const w = innerWidth, h = innerHeight; if (w > h * 1.2) this.cine.setViewOffset(w, h, -w * 0.17, 0, w, h); else this.cine.clearViewOffset(); } this.cineClock += dt; if (this.cineClock > 7.5) { this.cineClock = 0; this.cineShot++; this.cineAnchor = null; } const k = this.cineShot % 4, c = this.cine, R = this.rig; const at = (x: number, y: number, z: number, o: THREE.Vector3) => o.set(x, y, z).applyQuaternion(R.quaternion).add(R.position);
    if (k === 0) { at(3.3 - this.cineClock * 0.12, 0.62, 5.4 + this.cineClock * 0.1, c.position); c.lookAt(at(-0.1, 0.72, 0, tA)); c.fov = 40; } else if (k === 2) { at(-1.5, 0.95, -5.4, c.position); c.lookAt(at(0.2, 0.75, 8, tA)); c.fov = 46; } else { if (!this.cineAnchor) { const s = Math.min(this.road.length - 12, this.car.road.s + (k === 1 ? 46 : 60)); const a = V(); this.road.place(s, (this.road.at(s, pt).halfWidth - 0.4) * (this.road.k[Math.round(s)] > 0 ? -1 : 1), a); a.y += k === 1 ? 1.35 : 3.1; this.cineAnchor = a; } c.position.copy(this.cineAnchor); c.lookAt(at(0, 0.7, 0, tA)); c.fov = clamp(30 + 260 / Math.max(6, c.position.distanceTo(R.position)), 20, 58); if (c.position.distanceTo(R.position) > 70) this.cineClock = 99; }
  }
  private cineAnchor: THREE.Vector3 | null = null;
}
const pt = newPoint(), tA = V(), tB = V(), tC = V(), tD = V(), tQ = new THREE.Quaternion(), tM = new THREE.Matrix4();
export type { Game };

(async () => {
  let game: Game;
  try { game = new Game(); } catch (e) { document.getElementById('ui')!.innerHTML = '<div class="panel"><div class="card"><h2>This browser can’t draw the road</h2><p>Midnight Hairpin needs WebGL 2. Update your browser or turn on hardware acceleration, then reload.</p></div></div>'; throw e; }
  (window as any).__mh = game; game.ui.loading('Starting'); await game.build(l => game.ui.loading(l)); game.ui.title(); if (params.has('manual')) game.manual = true; else requestAnimationFrame(t => { (game as any).last = t; game.tick(t); });
  document.body.dataset.ready = '1';
})();
