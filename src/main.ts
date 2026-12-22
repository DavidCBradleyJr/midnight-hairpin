import * as THREE from 'three';
import { Road, newPoint, type RoadPoint } from './world/road';
import { buildWorld, type World } from './world/build';
import * as C from './world/city';
import { form } from './game/form';
import { Surface, type Mover } from './world/surface';
import { Traffic, type Agent } from './world/traffic';
import { CityView } from './render/cityview';
import { TrafficView } from './render/trafficview';
import { WetMirror } from './render/mirror';
import { Ride } from './render/ride';
import { buildSky, buildEnvironment } from './render/sky';
import { Pipeline, type Quality } from './render/pipeline';
import { buildExterior, type Exterior } from './render/exterior';
import { Cockpit } from './render/cockpit';
import { beamCookie } from './render/textures';
import { shared } from './render/shared';
import { kurosugi } from './data/kurosugi';
import { kaze } from './data/cars';
import { mochi, rivals, rivalById, type Rival, type Line as Says } from './data/rivals';
import { Vehicle, STEP } from './physics/vehicle';
import { Driver, Line } from './physics/driver';
import { Input } from './input/input';
import { WheelForce, steeringForce } from './input/ffb';
import { Sound } from './audio/audio';
import { fmt, Timer } from './game/race';
import { buildRace, crossing, toRoad, type Race } from './game/course';
import { Unit, setOn, mind, moverOf, type Minder } from './game/unit';
import { route as directions, type Step } from './game/nav';
import { payout, tuned, type Payout } from './game/economy';
import * as Save from './game/save';
import { Ui } from './ui/ui';
import { pins, type Pin } from './ui/map';
import { fitBody } from './render/carbody';
import { CourseMarks } from './render/marks';

type Mode = 'title' | 'cruise' | 'grid' | 'race' | 'after' | 'paused';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), damp = THREE.MathUtils.damp, clamp = THREE.MathUtils.clamp, near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const params = new URLSearchParams(location.search), BASE = import.meta.env.BASE_URL, CALM = { corner: 0.62, brake: 5, cut: 0.4, lift: 0.3, wander: 0, late: 0 };
/** Where a rival waits, and how far their course is. */
export interface Meet { x: number; y: number; z: number; h: number; stop: C.Station; length: number }
export interface Result { pay: Payout; won: boolean; time: number; rival: number; best: boolean }
interface Lamp { key: string; x: number; y: number; z: number; color: THREE.Color; power: number; range: number; flicker?: number }
const CROWD = [0xd8dade, 0x0d6f5c, 0xc2185b, 0x23272e, 0xe0a010, 0x3a57d0, 0xf2f0ea];
const COLD = new THREE.Color(0.8, 0.92, 1.08), WARM = new THREE.Color(1.15, 0.66, 0.28);

class Game {
  save = Save.load(); mode: Mode = 'title'; private resume: Mode = 'cruise';
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(62, 1, 0.045, 16000); cine = new THREE.PerspectiveCamera(42, 1, 0.1, 16000);
  pipe: Pipeline; world!: World; city!: CityView; sky!: ReturnType<typeof buildSky>; traffic = new Traffic(); trafficView = new TrafficView(); mirror = new WetMirror(); marks = new CourseMarks();
  surface = new Surface(); car: Vehicle; auto: Driver | null = null; ext!: Exterior; cockpit!: Cockpit;
  input = new Input(); sound = new Sound(BASE); force = new WheelForce(); ui: Ui;
  rig = new THREE.Group(); private body = new THREE.Group(); private rides = new Map<string, Ride>(); private lampFar = 0;
  private head!: THREE.SpotLight; private rivalHead!: THREE.SpotLight; private pool: THREE.PointLight[] = []; private cookies!: [THREE.Texture, THREE.Texture];
  private mirrorRt!: THREE.WebGLRenderTarget; private mirrorCam = new THREE.PerspectiveCamera(36, 3.4, 0.3, 520); private frame = 0; private rain!: THREE.LineSegments;
  /** Rivals: where they wait, who is beside you, and the race you are in. */
  meets = new Map<string, Meet>(); foe: Rival | null = null; units: Unit[] = []; race: Race | null = null; raceLine: Step[] = []; prog: RoadPoint = newPoint(); private races = new Map<string, Race>(); private escort = false; private lost = 0;
  timer: Timer | null = null; private contacts = 0; private touching = 0; private count = 0; private countShown = -1; private afterClock = 0; result: Result | null = null;
  /** Directions to somewhere on the map. */
  goto: { x: number; z: number; name: string } | null = null; route: Step[] | null = null; private routeAt = 0; private routeCheck = 0; pins: Pin[] = []; private look = 0;
  view: 'cockpit' | 'chase' = 'cockpit'; private acc = 0; private last = 0; private beam = 0; private highHeld = false; private headAt = V(); private headYaw = 0; private headPitch = 0; private shake = 0; private ffbMem = { last: 0, damp: 0 }; clock = 0; private cineShot = 0; private cineClock = 0; private challenged = false; private target: number | null = null; private targetRival = 'mochi'; private spoke = new Set<string>(); wheelVisual = 0; manual = false; private spin = [0, 0, 0, 0]; private envMap!: THREE.Texture; private up = V(0, 1, 0); private lamps: Lamp[] = []; private passed = new WeakSet<Agent>(); private tStep = 0;

  constructor() {
    this.pipe = new Pipeline(document.getElementById('view') as HTMLCanvasElement, this.scene, this.camera);
    this.car = new Vehicle(tuned(kaze, this.save.parts), this.surface); this.car.wet = this.wetness;
    this.ui = new Ui(this); const t = Number(params.get('beat')), r = params.get('race'); if (t > 20 && t < 1000) { this.target = t; if (r && rivalById.has(r)) this.targetRival = r; }
  }
  get rainOn() { return this.save.settings.rain === 'on'; }
  get wetness() { return this.rainOn ? 0.8 : 0.45; }
  /** A time someone sent you, for one rival's course. */
  get goal() { return this.target && (!this.foe || this.foe.id === this.targetRival) ? this.target : null; }
  get goalRival() { return rivalById.get(this.targetRival)!; }
  unlocked(r: Rival) { return r.after.every(id => this.save.wins[id]); }

  async build(progress: (label: string, f: number) => void) {
    this.loadingNow = true;
    const tick = () => new Promise(r => setTimeout(r, 0)); progress('Laying the mountain road', 0.08); await tick();
    this.scene.fog = new THREE.FogExp2(0x070b14, 0.0014); const o = C.PASS_ORIGIN, lift = 215 - kurosugi.startHeight, a = o.h * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    this.world = buildWorld(new Road(kurosugi), (x, z) => { const y = C.land(o.x + x * ca + z * sa, o.z - x * sa + z * ca); return { y: y - lift, gap: C.hillGap }; }); const g = this.world.group; g.position.set(o.x, lift, o.z); g.rotation.y = a; g.updateMatrixWorld(true); this.scene.add(g); progress('Raising the city', 0.3); await tick();
    this.city = new CityView(this.world.flora); this.scene.add(this.city.root, this.trafficView.group, this.marks.group); progress('Switching on the lights', 0.4); await tick();
    this.sky = buildSky(); this.scene.add(this.sky.group); this.envMap = buildEnvironment(this.pipe.renderer); this.scene.environment = this.envMap; this.scene.environmentIntensity = 0.55;
    const hemi = new THREE.HemisphereLight(0x6d8ccc, 0x1a202a, 0.5), moon = new THREE.DirectionalLight(0x9db8ff, 0.62); moon.position.set(-55, 42, 72); this.scene.add(hemi, moon);
    for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0xffffff, 0, 40, 1.7); this.pool.push(l); this.scene.add(l); }
    this.meeting(); progress('Fitting the gauges', 0.5); await tick();
    const paint = this.save.paint; this.ext = buildExterior(kaze, 'coupe', paint, '30-17'); this.cockpit = new Cockpit({ gaugeColor: '#ffb765', needle: 0xff3a12, trim: 0x17181b, seatY: 0, seatZ: 0 }, paint);
    this.rig.add(this.ext.group, this.body); this.body.add(this.cockpit.group); this.scene.add(this.rig); this.cookies = [beamCookie(false), beamCookie(true)];
    this.head = new THREE.SpotLight(0xfff1dc, 0, 220, 0.66, 0.25, 0.62); this.head.map = this.cookies[0]; this.head.castShadow = true; this.head.shadow.bias = -0.0012; this.head.shadow.normalBias = 0.03; this.head.shadow.camera.near = 0.6; this.head.shadow.camera.far = 110; this.rig.add(this.head, this.head.target); this.head.position.set(0, 0.66, 2.0);
    this.rivalHead = new THREE.SpotLight(0xffe9c8, 0, 90, 0.6, 0.3, 0.7); this.rivalHead.map = this.cookies[0]; this.scene.add(this.rivalHead, this.rivalHead.target);
    for (const l of [hemi, moon, ...this.pool, this.head, this.rivalHead]) l.layers.enable(1);
    this.mirrorRt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    { const n = 2600, p = new Float32Array(n * 6), e = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const x = Math.random() * 36, y = Math.random() * 16, z = Math.random() * 36; p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1)); this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: shared.uTime, c: { value: V() }, v: { value: V() }, h: shared.uHeadPos, d: shared.uHeadDir }, vertexShader: 'attribute float e; uniform float t; uniform vec3 c, v, h, d; varying float a; void main(){ vec3 s = vec3(1.2,-15.,.6); vec3 q = position + s * t; vec3 b = vec3(36.,16.,36.); q = mod(q - c + b * .5, b) - b * .5 + c; q -= (s - v) * e * .022; vec3 L = q - h; float r = length(L); a = .028 + .5 * smoothstep(.75,.97,dot(L / r, d)) / (1. + r * r * .012); gl_Position = projectionMatrix * viewMatrix * vec4(q,1.); }', fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(vec3(.7,.8,1.) * a, 1.); }' })); this.rain.frustumCulled = false; this.rain.renderOrder = 6; this.scene.add(this.rain); }
    for (const id of ['shiomi', 'akatsuki']) { const r = { ...rivalById.get(id)!, plate: id === 'shiomi' ? '03-27' : '58-12' }, ride = new Ride(BASE, r, 0); ride.rig.visible = false; this.scene.add(ride.rig); this.crowd.push({ ride, at: null }); }
    this.applySettings(); this.toTitle(); addEventListener('resize', () => this.resize()); this.resize();
    await Promise.all([fitBody(BASE, this.ext, 'kaze', paint), this.cockpit.fitHands(BASE), this.trafficView.load(BASE), this.ride(rivalById.get('akatsuki')!, 0).ready, this.ride(mochi, 0).ready, ...rivals.map(r => this.ride(r, 0).ready), ...this.crowd.map(q => q.ride.ready)]); this.ext.group.traverse(q => q.layers.enable(1));
    const off = () => { this.force.stop(); if (['cruise', 'grid', 'race'].includes(this.mode) && !this.manual) this.pause(); }; addEventListener('blur', off); document.addEventListener('visibilitychange', () => { if (document.hidden) off(); }); addEventListener('pagehide', () => void this.force.disconnect()); addEventListener('error', () => void this.force.stop()); addEventListener('unhandledrejection', () => void this.force.stop());
    this.input.on(q => this.action(q)); this.input.onSource = s => this.ui.source(s); addEventListener('gamepaddisconnected', () => { if (this.input.source !== 'keyboard' && ['cruise', 'grid', 'race'].includes(this.mode)) this.pause(); });
    void this.sound.radio.load(); progress('Warming the tires', 0.6); await tick(); if (!this.manual) await this.pipe.renderer.compileAsync(this.scene, this.camera).catch(() => {}); await this.settleSlowly(f => progress('Waking the neighbours', 0.65 + f * 0.35)); this.loadingNow = false;
  }
  applySettings() {
    const s = this.save.settings, q: Quality = s.quality === 'auto' ? (matchMedia('(pointer: coarse)').matches ? 'low' : 'high') : s.quality; if (this.pipe.quality !== q) this.pipe.configure(q); this.pipe.autoScale = s.quality === 'auto';
    const Q = this.pipe.q; this.head.castShadow = Q.shadow > 0; if (Q.shadow && this.head.shadow.mapSize.x !== Q.shadow) { this.head.shadow.mapSize.set(Q.shadow, Q.shadow); this.head.shadow.map?.dispose(); this.head.shadow.map = null; } this.mirrorRt.setSize(Q.mirror, Math.round(Q.mirror / 3.4)); this.mirror.on = Q.wet > 0; this.mirror.scale = Q.wet; this.city.reach = Q.reach; this.city.detail = Q.detail; this.traffic.max = Q.traffic;
    this.pool.forEach((l, i) => l.visible = i < Q.lamps); const a = this.car.assists; a.abs = s.abs; a.tc = s.tc; a.stability = s.stability; a.autoClutch = s.autoClutch; this.car.gearbox.mode = s.transmission;
    this.sound.volume = s.volume; this.sound.radio.volume = s.music; this.car.wet = this.wetness; for (const u of this.units) u.car.wet = this.wetness; this.cockpit.wiperOn = this.rainOn; this.resize(); Save.store(this.save);
  }
  /** Bolts the bought parts and paint onto the car. */
  refit() { this.car.spec = tuned(kaze, this.save.parts); this.ext.tint?.(this.save.paint); this.ext.paint.color.set(this.save.paint); this.cockpit.repaint(this.save.paint); Save.store(this.save); }
  resize() { this.pipe.resize(); const a = innerWidth / innerHeight; for (const c of [this.camera, this.cine]) { c.aspect = a; c.updateProjectionMatrix(); } const v = this.pipe.renderer.getDrawingBufferSize(new THREE.Vector2()); this.mirror.resize(v.x, v.y); }

  // ------------------------------------------------------------------ rivals and places
  raceOf(r: Rival): Race { let q = this.races.get(r.id); if (!q) { const w = this.world; q = buildRace(r.course, { start: w.startS, finish: w.finishS, splits: w.splits }); this.races.set(r.id, q); } return q; }
  private meeting() {
    for (const r of rivals) { const q = this.raceOf(r), st = C.stations.find(t => t.rival === r.id)!, p = st.at(12.5, 53); this.meets.set(r.id, { x: p.x, y: p.y, z: p.z, h: p.h + 0.35, stop: st, length: q.finish - q.start }); }
    this.pins = pins(this);
  }
  private ride(r: Rival, i: number) { const k = r.id + i; let q = this.rides.get(k); if (!q) { q = new Ride(BASE, r, i); q.rig.visible = false; this.rides.set(k, q); this.scene.add(q.rig); } return q; }
  private bring(r: Rival) { const n = r.paints.length > 1 ? 2 : 1; for (const q of this.rides.values()) q.rig.visible = false; this.foe = r; this.units = Array.from({ length: n }, (_, i) => new Unit(form(r, this.save.wins[r.id] ?? 0, this.save.parts, this.save.settings.rivals), i)); this.units.forEach((u, i) => { u.car.wet = this.wetness; const q = this.ride(r, i); q.rig.visible = true; q.ext.setOpacity(1); }); this.sound.opponent(r.car.engine.cylinders, r.car.engine.cylinders === 3 ? 0.62 : r.body === 'hatch' ? 0.8 : 1); }
  private send() { this.gather(null); this.foe = null; this.units = []; for (const q of this.rides.values()) q.rig.visible = false; this.escort = false; }
  /** The nearest rival waits at the roadside with the hazards on. */
  private wait(r: Rival) { this.bring(r); this.escort = false; const m = this.meets.get(r.id)!; this.units.forEach((u, i) => { const p = m.stop.at(12.5, 53 + i * 5.2); u.surface.drop(p.x, p.z, p.y); u.car.placeAt(p.x, p.z, p.h + 0.35, 0); }); this.gather(m.stop); this.challenged = false; this.spoke.clear(); this.ui.prompt(''); }
  /** Two more tuned cars in the bays beside whoever you came to race. */
  private gather(s: C.Station | null) { this.crowd.forEach((c, i) => { c.ride.rig.visible = !!s; c.at = null; if (!s) return; const p = s.at(12.8 + i * 0.4, 65.5 + i * 5), h = p.h + 0.35 - i * 0.12; c.at = { x: p.x, y: p.y, z: p.z, h, len: 2.15, half: 0.92, vx: 0, vz: 0, bumped: 0, pushX: 0, pushZ: 0 }; const tint = CROWD[(C.stations.indexOf(s) * 2 + i) % CROWD.length]; c.ride.ext.tint?.(tint); c.ride.rig.position.set(p.x, p.y, p.z); c.ride.rig.rotation.set(0, h, 0); }); }
  private crowd: { ride: Ride; at: Mover | null }[] = [];
  /** Mochi drives ahead of you the first time, so there is someone to race within half a minute. */
  private follow() {
    this.bring(mochi); const st = this.meets.get('mochi')!.stop, e = st.at(-3.6, 26), h = st.at(6, 44), k = st.at(11.5, 53), step = (p: { x: number; y: number; z: number }): Step => ({ x: p.x, y: p.y, z: p.z, w: 6 }); const lane: Step[] = []; const g0 = C.toGrid(this.car.x, this.car.z), g1 = C.toGrid(e.x, e.z); for (let f = 0; f < 0.97; f += 0.1) { const p = C.toWorld(C.line(4, 0) + 3.4, g0.v + (g1.v - g0.v) * f); lane.push({ x: p.x, z: p.z, y: C.rawLand(p.x, p.z), w: 6 }); }
    const road = toRoad([...lane, step(e), step(h), step(k)]), race: Race = { road, start: 0, finish: road.length - 2, splits: [], way: null, side: 0, turns: [], street: true }, u = this.units[0]; for (let i = 0; i < road.n; i++) road.halfWidth[i] = 1.6; u.enter(race); setOn(u.car, race, 46, 0, 12); u.driver.limit = 12; u.driver.end = Infinity; this.escort = true; this.challenged = false; }
  setGoal(x: number, z: number, name: string) { this.goto = { x, z, name }; this.reroute(); }
  clearGoal() { this.goto = this.route = null; }
  private reroute() { const g = this.goto; if (!g) return; const way = this.surface.way, r = this.car.road, back = way && Math.cos(this.car.yaw - way.road.at(r.s, pt).h) < 0; const y = C.places.find(p => p.way && near(p, g) < 5) ? C.land(g.x, g.z) : C.rawLand(g.x, g.z); this.route = directions({ x: this.car.x, z: this.car.z, y: this.surface.y }, { x: g.x, z: g.z, y }, way, back ? -1 : 1); this.routeAt = 0; }
  /** Fast travel: rolling, a little way short of the spot. */
  travel(p?: Pin) {
    if (!p) return; const m = this.meets.get(p.id), stop = m?.stop ?? C.stations.find(q => q.id === p.id);
    this.cut(() => { this.endRace(); this.clearGoal(); this.traffic.clear(); this.mode = 'cruise'; this.ui.hud(); if (stop) { const r = rivalById.get(stop.rival)!, a = stop.at(8, 24), b = stop.at(10.5, 50); if (this.unlocked(r)) this.wait(r); else this.send(); this.surface.drop(a.x, a.z, a.y); this.car.placeAt(a.x, a.z, Math.atan2(b.x - a.x, b.z - a.z), 5); } else { const place = C.places.find(q => q.id === p.id); if (place?.way) { const w = C.wayById.get(place.way)!; w.road.at(place.s!, pt); this.surface.set(w, place.s!); this.car.placeAt(pt.x + Math.cos(pt.h) * 1.8, pt.z - Math.sin(pt.h) * 1.8, pt.h, 8); } else this.street(p.x, p.z, place?.h ?? 0, 9); } this.settle(); this.say(stop && this.foe ? 'intro' : null, true); }, { title: stop?.name ?? p.name, ja: stop?.ja ?? p.ja });
  }
  private street(x: number, z: number, h: number, speed: number) { this.surface.drop(x, z, -1e9); this.surface.way = null; const l = this.surface.lane(x, z, h); this.surface.drop(l.x, l.z, l.y); this.car.placeAt(l.x, l.z, l.h, speed); }
  /** Build everything around a new spot before the picture comes back. */
  private settle() { if (this.loadingNow) { this.unsettled = true; return; } const c = this.car; this.city.update(c.x, c.z, this.surface.y, 1e9); this.populate(); }
  private populate() { const c = this.car; this.traffic.fill({ x: c.x, z: c.z, y: this.surface.y, speed: c.u, h: c.yaw }, this.surface.way); if (this.race) { const q = this.race; this.traffic.agents = this.traffic.agents.filter(a => { const p = q.road.locate(a.x, a.z, q.start + 60, pt); return !(near(p, a) < 14 && p.s < q.start + 170); }); } }
  private loadingNow = false; private unsettled = false;
  /** The same, a few milliseconds at a time, so the loading screen keeps moving. */
  private async settleSlowly(report: (f: number) => void) {
    const c = this.car, rest = () => new Promise<void>(r => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); }); this.unsettled = false; const x = () => c.x + Math.sin(c.yaw) * c.u * 2, z = () => c.z + Math.cos(c.yaw) * c.u * 2;
    this.city.update(x(), z(), this.surface.y, 0); const all = Math.max(1, this.city.pending); while (this.city.pending) { this.city.update(x(), z(), this.surface.y, 9); report(0.85 * (1 - this.city.pending / all)); await rest(); }
    await Promise.race([Promise.all([...this.rides.values(), ...this.crowd.map(q => q.ride)].map(q => q.ready)), new Promise(r => setTimeout(r, 6000))]); this.populate(); report(0.9); await rest();
    // shaders and textures for the new place, before anyone sees it
    if (this.manual) return; this.draw(1 / 60); report(0.97); await rest(); this.draw(1 / 60); report(1); await rest();
  }

  // ------------------------------------------------------------------ flow
  toTitle() {
    this.send(); this.race = null; this.timer = null; this.mode = 'title'; const road = toRoad(directions(crossing(4, -8), crossing(-12, 28), null, 1, true), 'title'), race: Race = { road, start: 40, finish: road.length - 60, splits: [], way: null, side: 0, turns: [], street: true }; this.titleRace = race; for (let i = 0; i < road.n; i++) road.halfWidth[i] = 6; const line = new Line(road, CALM, kaze.halfWidth, 0.93); for (let i = 0; i < road.n; i++) line.v[i] = Math.min(line.v[i], 24); this.auto = new Driver(this.car, line, CALM); const clear = (p: { x: number; z: number }) => [...this.traffic.agents, this.car, ...this.units.map(u => u.car)].filter(q => near(q, p) < 7).length < 2; this.traffLimit = Infinity; this.auto.recover = (p, d) => { if (clear(p)) setOn(this.car, race, p.s, d, 8); };
    this.bring(rivalById.get('akatsuki')!); this.units[0].enter(race); { const u = this.units[0], put = u.driver.recover!; u.driver.recover = (p, d) => { if (clear(p)) put(p, d); }; } setOn(this.car, race, 190, 1.6, 17); setOn(this.units[0].car, race, 176, 1.6, 17); this.settle(); this.ui.title();
  }
  private titleRace!: Race;
  /** One click: straight into a rolling car, downtown. */
  drive() {
    void this.sound.start(); this.sound.radio.index = clamp(this.save.settings.station, -1, 5);
    this.cut(() => { this.send(); this.cine.clearViewOffset(); this.mode = 'cruise'; this.auto = null; this.challenged = false; this.clearGoal(); this.traffic.clear(); const p = C.toWorld(C.line(4, 0), -700), a = C.axes(C.line(4, 0), -700); this.street(p.x, p.z, Math.atan2(a.vx, a.vz), 15); this.view = 'cockpit'; this.settle(); this.ui.hud(); if (!this.save.wins.mochi) this.follow(); else if (this.target && this.unlocked(this.goalRival)) this.setGoal(this.meets.get(this.targetRival)!.x, this.meets.get(this.targetRival)!.z, this.goalRival.name); if (!this.save.settings.seen) this.ui.teach(); });
  }
  challenge() { if (this.mode !== 'cruise' || this.challenged || !this.foe) return; this.challenged = true; this.ui.prompt(''); this.say(this.save.wins[this.foe.id] ? 'again' : 'ready'); this.sound.tone(660, 0.12, 0.05); const r = this.foe; setTimeout(() => this.cut(() => this.grid(r), this.stage(r)), this.manual ? 0 : 900); }
  grid(r: Rival = this.foe ?? mochi) {
    const q = this.race = this.raceOf(r); this.bring(r); this.escort = false; this.mode = 'grid'; this.result = null; this.contacts = 0; this.count = 3.6; this.countShown = -1; this.spoke.clear(); this.clearGoal(); this.lost = 0;
    setOn(this.car, q, q.start, q.side, 0); let line: Line | null = null; this.units.forEach((u, i) => { line = u.enter(q); setOn(u.car, q, q.start - i * 9, -q.side, 0); u.driver.hold = true; }); void line; q.road.locate(this.car.x, this.car.z, -1, this.prog); this.timer = new Timer(q.start, q.splits, q.finish, q.start);
    this.raceLine = []; for (let s = q.start; s <= q.finish; s += 12) { q.road.at(s, pt); this.raceLine.push({ x: pt.x, y: pt.y, z: pt.z }); } this.marks.show(q); this.settle(); this.ui.hud(); this.ui.panel(null);
  }
  retry() { const r = this.foe ?? mochi; this.cut(() => this.grid(r), this.stage(r)); }
  private stage(r: Rival) { return { title: r.place, ja: r.course.on === 'way' ? C.wayById.get(r.course.way)!.ja : C.HUBS.find(h => r.place.includes(h.name))?.ja }; }
  private endRace() { this.race = null; this.timer = null; this.result = null; this.raceLine = []; this.marks.hide(); this.challenged = false; this.ui.panel(null); }
  /** Leave the race and keep driving from where you are. */
  cruiseAgain() { this.cut(() => { const c = this.car, dead = this.race; this.endRace(); this.send(); this.mode = 'cruise'; if (dead) { const l = this.surface.lane(c.x, c.z, c.yaw); this.surface.set(l.way, l.s, l.y); c.placeAt(l.x, l.z, l.h, 9); } this.settle(); this.ui.hud(); }); }
  toGarage() { this.travel(this.pins.find(p => p.id === 'garage')); }
  /** Change of scene behind a loading screen. */
  private cut(fn: () => void, where: { title: string; ja?: string } = { title: 'Tsukimori', ja: '月守' }) { if (this.manual) { fn(); return; } if (this.cutting) return; void this.change(fn, where); }
  private async change(fn: () => void, where: { title: string; ja?: string }) {
    this.cutting = true; void this.force.gate.zero(); const t0 = performance.now(), after = (ms: number) => new Promise(r => setTimeout(r, ms)); this.ui.load(where.title, where.ja); await after(190); this.loadingNow = true; this.unsettled = false;
    try { fn(); if (this.unsettled) await this.settleSlowly(f => this.ui.loaded(f)); } finally { await after(Math.max(0, 650 - (performance.now() - t0))); this.loadingNow = false; this.cutting = false; this.acc = 0; this.last = performance.now(); this.ui.load(null); if (document.hidden) this.pause(); }
  }
  pause() { if (this.mode === 'paused' || this.mode === 'title' || this.cutting) return; this.resume = this.mode; this.mode = 'paused'; void this.force.stop(); this.sound.pause(true); this.ui.pause(); }
  unpause() { if (this.mode !== 'paused') return; this.mode = this.resume; this.sound.pause(false); void this.sound.ctx?.resume(); this.ui.panel(null); this.acc = 0; }
  private action(a: string) {
    if (a === 'ffbOff') { void this.force.stop(true); this.ui.toast('Force feedback is off.'); return; }
    if (this.mode === 'title') { if (a === 'confirm') this.drive(); return; }
    if (a === 'pause') { if (this.mode === 'paused') this.unpause(); else this.pause(); return; }
    if (a === 'map') { if (this.mode === 'paused') { if (this.ui.mapOpen) this.unpause(); } else if (this.mode === 'cruise') { this.pause(); if ((this.mode as Mode) === 'paused') this.ui.map(); } return; }
    if (this.mode === 'paused') return; const g = this.car.gearbox;
    if (a === 'shiftUp' || a === 'shiftDown') { if (g.mode === 'auto') { if (this.mode !== 'after') this.ui.toast('Automatic is on. Press T for manual.'); return; } if (g.mode === 'manual') a === 'shiftUp' ? g.shiftUp(this.car.drivenSpeed) : g.shiftDown(this.car.drivenSpeed); }
    if (a === 'highBeam') { this.beam = 1; this.highHeld = !this.highHeld; if (this.mode === 'cruise' && this.facing()) { this.highHeld = false; this.challenge(); } }
    if (a === 'camera') this.view = this.view === 'cockpit' ? 'chase' : 'cockpit';
    if (a === 'transmission') { const s = this.save.settings; s.transmission = s.transmission === 'auto' ? 'manual' : 'auto'; this.applySettings(); this.ui.toast(s.transmission === 'auto' ? 'Automatic' : 'Manual: E up, Q down, or your paddles'); }
    if (a === 'radioNext' || a === 'radioPrev') { this.sound.radio.tune(a === 'radioNext' ? 1 : -1); this.save.settings.station = this.sound.radio.index; Save.store(this.save); }
    if (a === 'wipers') this.cockpit.wiperOn = !this.cockpit.wiperOn;
    if (a === 'reset' && this.mode !== 'grid') this.rescue();
    if (a === 'confirm' && this.mode === 'after' && this.result) this.retry();
  }
  rescue() { const c = this.car; if (this.mode === 'race' && this.race) { setOn(c, this.race, clamp(this.prog.s, this.race.start, this.race.finish - 5), 0, 4); this.contacts++; return; } const l = this.surface.lane(c.x, c.z, c.yaw); this.surface.set(l.way, l.s, l.y); c.placeAt(l.x, l.z, l.h, 3); }
  /** A rival close enough to answer a flash of the lights. */
  private facing() { return !!this.foe && this.units.length > 0 && near(this.units[0].car, this.car) < (this.escort ? 260 : 48); }
  say(k: Says | null, once = false) { if (!k || !this.foe || (once && this.spoke.has(k))) return; this.spoke.add(k); const n = this.foe.lines[k]; this.ui.speak(this.foe.name, n); }

  // ------------------------------------------------------------------ simulation
  step(dt: number) {
    const { car } = this; if (this.mode === 'title') { const u = this.units[0], a = this.auto!; a.limit = this.traffLimit; a.update(dt); car.step(dt); if (u) { u.driver.hold = false; u.driver.limit = Math.min(u.jam, Math.max(0, car.u + (a.on.s - u.driver.on.s - 13) * 0.6)); u.driver.update(dt); u.car.step(dt); } if (a.on.s > this.titleRace.finish) { this.toTitle(); } return; }
    const i = this.input, c = car.controls; c.steer = i.steer; c.throttle = i.throttle; c.brake = i.brake; c.clutch = i.clutch; c.handbrake = i.handbrake;
    if (this.mode === 'grid') { c.brake = 1; c.handbrake = 1; if (car.gearbox.mode === 'auto') car.gearbox.gear = 1; }
    if (this.mode === 'after' && this.result) { c.throttle = Math.min(c.throttle, 0.4); if (this.race && this.prog.s > this.race.finish + 60) c.brake = 1; }
    if (car.gearbox.mode === 'hpattern' && i.hGear !== null && i.hGear !== car.gearbox.gear && !car.gearbox.shifting) car.gearbox.request(i.hGear, car.drivenSpeed);
    // Reverse from standstill in automatic
    if (car.gearbox.mode === 'auto' && this.mode !== 'grid') { if (car.gearbox.gear === -1) { const t = c.throttle; c.throttle = c.brake; c.brake = t; if (t > 0.3 && car.u > -0.8) car.gearbox.request(1, car.drivenSpeed); } else if (c.brake > 0.5 && c.throttle < 0.05 && Math.abs(car.u) < 0.35) { this.revHold += dt; if (this.revHold > 0.45) { car.gearbox.request(-1, car.drivenSpeed); this.revHold = 0; } } else this.revHold = 0; }
    car.step(dt); const R = this.race;
    if (this.mode === 'cruise' && this.escort) { const u = this.units[0]; u.driver.update(dt); u.car.step(dt); }
    if (R && this.mode !== 'cruise') for (const u of this.units) { const over = u.timer!.done, far = u.driver.on.s > R.finish + 60; u.driver.hold = this.mode === 'grid'; u.driver.limit = over ? (far ? 0 : 9) : Math.min(u.jam, this.mode === 'grid' ? 0 : Infinity); u.driver.update(dt); if (over && far) u.car.controls.brake = 1; u.car.step(dt); }
    if (R && this.timer) {
      R.road.locate(car.x, car.z, this.prog.s, this.prog); if (this.mode === 'race' || this.mode === 'after') {
        const p = this.timer.step(this.prog.s, dt); for (const u of this.units) { const q = u.timer!.step(u.driver.on.s, dt); u.trace!.push(u.driver.on.s, u.timer!.time); if (q === 'finish' && this.mode === 'race') this.ui.toast(`${this.foe!.name}: ${fmt(u.timer!.time)}`); }
        if (typeof p === 'number') { const d = this.gap(); if (d !== null) { this.ui.split(d); this.say(d < 0 ? 'ahead' : 'behind', true); } }
        if (p === 'finish') this.finish(); if (this.touching <= 0 && car.impact > 1.1) { this.contacts++; this.touching = 0.6; } this.touching -= dt;
      }
    }
  }
  private revHold = 0; private crashed = 0; private cutting = false; private traffLimit = Infinity; private seen: Minder['seen'] = [];
  /** Seconds behind (+) or ahead (-) of the leading rival at this point on the road. */
  gap(): number | null {
    if (!this.timer) return null; let worst: number | null = null; const s = this.prog.s; for (const u of this.units) { const r = u.trace!.at(s), d = r !== null ? this.timer.time - r : -(s - u.driver.on.s) / Math.max(8, u.car.u); if (worst === null || d > worst) worst = d; } return worst;
  }
  private finish() {
    // If a rival is still driving, let the physics finish their run now so the result is exact.
    const R = this.race!, r = this.foe!, t = this.timer!.time; let rival = Infinity; for (const u of this.units) { let time = u.timer!.time; if (!u.timer!.done) { const surf = new Surface(), ghost = new Vehicle(r.car, surf), c = u.car; surf.set(u.surface.way, u.surface.hint, u.surface.y); Object.assign(ghost, { x: c.x, z: c.z, yaw: c.yaw, u: c.u, v: c.v, r: c.r, rpm: c.rpm, boost: c.boost }); ghost.wet = c.wet; ghost.gearbox.gear = ghost.gearbox.target = c.gearbox.gear; ghost.wheels.forEach((w, i) => Object.assign(w, c.wheels[i])); surf.locate(ghost.x, ghost.z, 0, ghost.road); const d = new Driver(ghost, u.driver.line, u.driver.style, u.driver.seed), clock = new Timer(R.start, [], R.finish, u.driver.on.s); Object.assign(d.on, u.driver.on); clock.running = true; clock.time = time; for (let i = 0; i < 480 * 60 && !clock.done; i++) { d.update(STEP); ghost.step(STEP); clock.step(d.on.s, STEP); } time = clock.time; } rival = Math.min(rival, time); }
    const won = t < rival, first = !this.save.wins[r.id], pay = payout(r, won, rival - t, this.contacts, first), key = r.id === 'mochi' ? 'kurosugi' : r.id; const best = !this.save.best[key] || t < this.save.best[key]; if (best) this.save.best[key] = Math.round(t * 1000) / 1000;
    this.save.yen += pay.total; if (won) { this.save.wins[r.id] = (this.save.wins[r.id] ?? 0) + 1; this.save.rep += first ? r.rep : Math.round(r.rep / 5); } else this.save.losses++; this.pins = pins(this); Save.store(this.save);
    this.result = { pay, won, time: t, rival, best }; this.mode = 'after'; this.afterClock = 0; this.sound.tone(won ? 880 : 330, 0.5, 0.05); this.say(won ? 'lose' : 'win'); this.ui.finished();
  }

  // ------------------------------------------------------------------ frame
  tick = (now: number) => { requestAnimationFrame(this.tick); if (this.manual || this.loadingNow) { this.last = now; return; } const ms = now - this.last; this.last = now; this.pipe.adapt(ms); this.advance(Math.min(0.1, ms / 1000)); this.draw(Math.min(0.1, ms / 1000)); };
  advance(dt: number) {
    this.input.update(dt, this.car); if (this.mode === 'paused') return; this.clock += dt;
    if (this.mode === 'grid') { this.count -= dt; const n = Math.ceil(this.count); if (n !== this.countShown && n <= 3 && n > 0) { this.countShown = n; this.ui.count(String(n)); this.sound.tone(440, 0.16, 0.09); } if (this.count <= 0) { this.mode = 'race'; this.timer!.running = true; for (const u of this.units) u.timer!.running = true; this.ui.count('GO'); this.sound.tone(880, 0.4, 0.1); } }
    if (this.mode === 'after') { this.afterClock += dt; if (this.afterClock > 2.4 && this.result) this.ui.results(this.result); }
    this.around(dt); this.acc += dt; let n = 0; while (this.acc >= STEP && n++ < 60) { this.step(STEP); this.acc -= STEP; } if (n >= 60) this.acc = 0;
    // force feedback only while driving
    if (this.car.impact > 2.5) { this.crashed = 0.4; this.force.gate.zero(); } this.crashed -= dt;
    if (this.force.state === 'ready' && this.crashed <= 0 && ['cruise', 'race', 'grid'].includes(this.mode)) this.force.gate.request(steeringForce(this.car as any, this.ffbMem, dt), performance.now());
    const inside = this.view === 'cockpit' && this.mode !== 'title', u = this.units[0], w = this.surface.way; let walls = w ? (w.kind === 'pass' ? 0 : w.kind === 'hill' ? 0.15 : 0.5) : 0.35; if (w?.kind === 'pass') { const e = this.world.terrain.edge, s = Math.round(this.car.road.s); walls = (e[0][s] === 'wall' ? 0.5 : 0) + (e[1][s] === 'wall' ? 0.5 : 0); }
    if (this.mode === 'title') { this.car.blowOff = 0; } else { let r = null; if (u) { let k = u; if (this.units[1] && near(this.units[1].car, this.car) < near(u.car, this.car)) k = this.units[1]; const l = this.local(k); r = { car: k.car, ...l, audible: Math.hypot(l.x, l.z) < 140 }; } this.sound.update(dt, this.car, { inside, rain: this.rainOn ? 1 : 0, tunnel: 0, walls }, r); }
    if (this.car.impact > 0.5) { this.shake = Math.min(1, this.shake + this.car.impact * 0.12); if (this.mode !== 'title') this.sound.bump(this.car.impact); } this.car.impact = 0; for (const k of this.units) { k.car.impact = 0; k.car.blowOff = 0; }
  }
  /** Traffic, rivals and directions: everything that notices where you are. */
  private around(dt: number) {
    const c = this.car, me = { x: c.x, z: c.z, y: this.surface.y, speed: c.u, h: c.yaw }, R = this.race; const T = this.traffic, Q = this.pipe.q.traffic; T.max = R ? (R.way ? Math.min(Q, 7) : Math.min(Q, 13)) : Q; T.update(dt, me, this.surface.way, [me, ...this.units.map(u => ({ x: u.car.x, z: u.car.z, y: u.surface.y, speed: u.car.u, h: u.car.yaw }))]); shared.uClock.value = T.time;
    const parked = this.mode === 'cruise' ? [...this.units.map(u => u.mover), ...this.crowd.flatMap(q => q.at ?? [])] : []; this.surface.movers = [...T.agents, ...parked]; this.tStep -= dt; if (this.tStep <= 0) { this.tStep = 0.05; if (this.mode === 'title') { const mine = moverOf(c, this.surface.y); this.traffLimit = mind({ car: c, driver: this.auto!, surface: this.surface, seen: this.seen }, T.agents); for (const u of this.units) { u.surface.movers = T.agents; u.jam = u.mind([...T.agents, mine]); } } else for (const u of this.units) { if (this.mode === 'cruise' && !this.escort) continue; u.surface.movers = T.agents; if (this.escort) { const left = u.driver.line.road.length - 4 - u.driver.on.s; if (left < 1.5) { this.escort = false; u.car.placeAt(u.car.x, u.car.z, u.car.yaw, 0); u.car.controls.brake = 1; this.gather(this.meets.get('mochi')!.stop); continue; } u.driver.limit = Math.min(Math.sqrt(Math.max(0, 5 * left)), near(u.car, c) < 90 ? 15 : near(u.car, c) < 170 ? 11 : 6, u.mind(T.agents)); } else u.jam = u.mind(T.agents); } }
    for (const a of T.agents) { const d = Math.hypot(a.x - c.x, a.z - c.z); if (d < 5.5 && Math.abs(a.y - me.y) < 3) { if (!this.passed.has(a)) { this.passed.add(a); const rel = Math.hypot(a.vx - Math.sin(c.yaw) * c.u, a.vz - Math.cos(c.yaw) * c.u); if (rel > 7 && this.mode !== 'title') this.sound.whoosh(Math.sign((a.z - c.z) * Math.sin(c.yaw) - (a.x - c.x) * Math.cos(c.yaw)), rel); } } else if (d > 20) this.passed.delete(a); }
    if (this.mode === 'race' && R) { const d = Math.hypot(this.prog.x - c.x, this.prog.z - c.z); this.lost = d > 45 || (c.u < 1 && this.timer!.time > 6) ? this.lost + dt : 0; if (d > 45) { let bs = this.prog.s, m = 16; for (let s = bs; s < Math.min(R.finish - 20, bs + 350); s += 4) { const q = Math.hypot(R.road.x[s | 0] - c.x, R.road.z[s | 0] - c.z); if (q < m) { m = q; bs = s; } } if (m < 16) R.road.locate(c.x, c.z, bs, this.prog); } if (this.lost > 3) { this.lost = 0; this.ui.toast('Press R to get back on the course.'); } }
    if (this.mode !== 'cruise') return; this.look -= dt; if (this.look <= 0) { this.look = 0.5; this.discover(); }
    if (this.foe && !this.challenged) { const d = near(this.units[0].car, c); if (this.facing()) { if (this.escort ? this.clock > 9 || d < 40   : d < 44) { this.say('intro', true); this.ui.prompt('challenge'); } } else this.ui.prompt(''); }
    if (this.route && this.goto) { this.routeCheck -= dt; const p = this.route; let m = 1e9, k = this.routeAt; for (let i = Math.max(0, k - 2); i < Math.min(p.length - 1, k + 14); i++) { const a = p[i], b = p[i + 1], ex = b.x - a.x, ez = b.z - a.z, L = Math.max(1e-6, ex * ex + ez * ez), f = clamp(((c.x - a.x) * ex + (c.z - a.z) * ez) / L, 0, 1), d = Math.hypot(a.x + ex * f - c.x, a.z + ez * f - c.z); if (d < m) { m = d; k = i; } } this.routeAt = k; if (near(this.goto, c) < 45) { this.ui.toast(`You’ve arrived: ${this.goto.name}`); this.clearGoal(); } else if (m > 55 && this.routeCheck < 0) { this.routeCheck = 2.5; this.reroute(); } }
  }
  /** The next bend in the directions: which way, and how far. */
  nextTurn(): { left: boolean; metres: number; ramp: boolean } | null {
    if (this.race) { const t = this.race.turns.find(q => q.s > this.prog.s + 4); return t && t.s - this.prog.s < 420 ? { left: t.left, metres: t.s - this.prog.s, ramp: false } : null; }
    const p = this.route; if (!p) return null; let d = near(this.car, p[Math.min(p.length - 1, this.routeAt + 1)]); for (let i = this.routeAt + 1; i < p.length - 1; i++) { const a = p[i - 1], b = p[i], n = p[i + 1], ax = b.x - a.x, az = b.z - a.z, bx = n.x - b.x, bz = n.z - b.z, t = Math.atan2(az * bx - ax * bz, ax * bx + az * bz); if (Math.abs(t) > 0.6 && Math.hypot(ax, az) > 3 && Math.hypot(bx, bz) > 3) return { left: t > 0, metres: d, ramp: false }; if (n.w !== undefined && b.w === undefined) return { left: true, metres: d, ramp: true }; d += Math.hypot(bx, bz); if (d > 1500) return null; } return null;
  }
  private discover() {
    const c = this.car; let found = false; for (const p of this.pins) if (!p.ready && p.kind !== 'rival' && Math.hypot(p.x - c.x, p.z - c.z) < (p.kind === 'hub' ? 420 : 130)) { this.save.found[p.id] = 1; found = true; this.ui.toast(`${p.name} ${p.ja}. You can travel here from the map now.`, 5); } if (found) { this.pins = pins(this); Save.store(this.save); }
    const g = this.pins.find(p => p.id === 'garage')!; this.ui.garageNear(Math.hypot(g.x - c.x, g.z - c.z) < 62);
    if (this.escort) { if (near(this.units[0].car, c) > 700) this.send(); return; }
    let best: Rival | null = null, m = 620; for (const r of rivals) if (this.unlocked(r)) { const q = this.meets.get(r.id)!, d = near(q, c); if (d < m && Math.abs(q.y - this.surface.y) < 60) { m = d; best = r; } } if (best) { if (best !== this.foe) this.wait(best); } else if (this.foe && near(this.meets.get(this.foe.id)!, c) > 760) { this.send(); this.ui.prompt(''); }
  }
  private local(u: Unit) { const c = this.car, dx = u.car.x - c.x, dz = u.car.z - c.z, f = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw), l = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw), D = Math.max(1, Math.hypot(dx, dz)), rx = Math.sin(u.car.yaw) * u.car.u - Math.sin(c.yaw) * c.u, rz = Math.cos(u.car.yaw) * u.car.u - Math.cos(c.yaw) * c.u; return { x: -l, y: u.surface.y - this.surface.y, z: -f, closing: -(rx * dx + rz * dz) / D }; }
  /** Place a car rig on whatever it is driving on; `lead` extrapolates to the render time. */
  private pose(car: Vehicle, surface: Surface, rig: THREE.Group, ext: Exterior, spin: number[], dt: number, lead: number) {
    const yaw = car.yaw + car.r * lead, x = car.x + (car.u * Math.sin(yaw) + car.v * Math.cos(yaw)) * lead, z = car.z + (car.u * Math.cos(yaw) - car.v * Math.sin(yaw)) * lead; const p = surface.probe(x, z, pt), crown = surface.way?.kind === 'pass' ? 0.035 * (1 - Math.min(1, (p.d / p.halfWidth) ** 2)) : surface.way?.kind === 'ramp' ? 0.012 : 0;
    const gz = tA.set(Math.sin(p.h), p.grade, Math.cos(p.h)), gl = tB.set(Math.cos(p.h), -Math.tan(p.bank), -Math.sin(p.h)), up = tC.crossVectors(gz, gl).normalize(), f = tD.set(Math.sin(yaw), 0, Math.cos(yaw)); f.addScaledVector(up, -f.dot(up)).normalize(); const l = gl.crossVectors(up, f);
    rig.quaternion.setFromRotationMatrix(tM.makeBasis(l, up, f)); rig.position.set(x, p.y + crown, z);
    ext.body.rotation.set(car.pitch * 1.25, 0, -car.roll * 1.25); ext.body.position.y = car.heave; ext.wheels.forEach((w, i) => { spin[i] = (spin[i] + car.wheels[i].omega * dt) % (Math.PI * 2); w.getObjectByName('spin')!.rotation.x = spin[i]; w.rotation.y = i < 2 ? car.steerAngle : 0; }); ext.roll?.(car.u / car.spec.tireRadius);
    ext.brake.emissiveIntensity = car.controls.brake > 0.05 ? 7 : 0.9;
  }
  /** Direction of the road some way ahead, for the driver's eyes. */
  private bendAhead(m: number) { const c = this.car, R = this.race ?? (this.auto ? this.titleRace : null); if (R && Math.abs(this.prog.d) < 12) return R.road.at(this.prog.s + m, pt).h - c.yaw; const w = this.surface.way; if (w) { const s = c.road.s, h = w.road.at(s, pt).h, fwd = Math.cos(c.yaw - h) >= 0 ? 1 : -1; return w.road.at(s + m * fwd, pt).h + (fwd < 0 ? Math.PI : 0) - c.yaw; } return clamp(c.r * 0.9, -0.5, 0.5); }
  draw(dt: number) {
    const { car, cockpit, input } = this, u = shared, lead = this.acc, paused = this.mode === 'paused'; const mode = paused ? this.resume : this.mode; if (paused) dt = 0; u.uTime.value += dt; u.uWet.value = car.wet; this.sky.uniforms.uTime.value += dt; this.frame++;
    this.pose(car, this.surface, this.rig, this.ext, this.spin, dt, lead); const waiting = mode === 'cruise' && !this.escort, blink = Math.sin(this.clock * 8) > 0; let close = 1e9; const inside = mode !== 'title' && this.view === 'cockpit', cam = mode === 'title' ? this.cine : this.camera;
    for (const k of this.units) { const q = this.ride(k.rival, k.index); this.pose(k.car, k.surface, q.rig, q.ext, q.spin, waiting ? 0 : dt, waiting ? 0 : lead); q.ext.blink.color.setHex(waiting && blink ? 0xff8a10 : 0x2a1200).multiplyScalar(waiting && blink ? 5 : 1); if (waiting) q.ext.brake.emissiveIntensity = blink ? 8 : 0.9;
      const d = this.rig.position.distanceTo(q.rig.position); q.ext.setOpacity(mode === 'race' || mode === 'grid' || mode === 'after' ? clamp((d - 1.9) / 3.2, 0.16, 1) : 1); if (d < close) { close = d; const f = tA.set(0, 0.68, 2.0).applyQuaternion(q.rig.quaternion); this.rivalHead.position.copy(q.rig.position).add(f); this.rivalHead.target.position.copy(tA.set(0, 0.2, 14).applyQuaternion(q.rig.quaternion).add(q.rig.position)); this.rivalHead.target.updateMatrixWorld(); } }
    this.rivalHead.intensity = close < 160 ? (mode === 'title' ? 80 : 240) : 0; this.ext.group.visible = !inside; cockpit.group.visible = inside; this.body.rotation.set(car.pitch, 0, -car.roll); this.body.position.y = car.heave;
    // lights
    this.beam = Math.max(0, this.beam - dt * 2.2); const high = this.highHeld || this.beam > 0.45 || input.held('highBeam'); this.head.map = this.cookies[high ? 1 : 0]; this.head.intensity = (high ? 1000 : 680) * (mode === 'title' && this.cineShot % 4 === 0 ? 0.3 : 1); this.head.target.position.set(0, 0.66 - 0.35 + (car.pitch * -9), 14); this.head.target.updateMatrixWorld(); u.uHeadPos.value.set(0, 0.95, 1.6); this.rig.updateMatrixWorld(); this.rig.localToWorld(u.uHeadPos.value); u.uHeadDir.value.set(0, -0.015, 1).transformDirection(this.rig.matrixWorld); u.uHeadPower.value = high ? 1.35 : 1;
    this.lampPool(dt);
    // eye
    const wheelTarget = input.rim !== null && mode !== 'title' ? input.rim : -car.steerAngle * car.spec.steering.ratio; this.wheelVisual = damp(this.wheelVisual, wheelTarget, 30, dt); const s = this.save.settings;
    if (mode === 'title') this.cinema(dt); else if (this.view === 'cockpit') {
      const m = s.headMove * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1); this.shake = Math.max(0, this.shake - dt * 2.6);
      const buzz = Math.min(1, car.speed / 45) * 0.0011 + this.shake * 0.012; const n = (k: number) => (Math.sin(this.clock * 61 * k) + Math.sin(this.clock * 97 * k + 1)) * buzz * m;
      const bend = this.bendAhead(9 + car.u * 0.55); const look = clamp(Math.atan2(Math.sin(bend), Math.cos(bend)), -0.7, 0.7);
      this.headAt.x = damp(this.headAt.x, clamp(-car.ay * 0.0042, -0.05, 0.05) * m, 6, dt); this.headAt.z = damp(this.headAt.z, clamp(-car.ax * 0.0042, -0.045, 0.05) * m, 6, dt); this.headAt.y = damp(this.headAt.y, clamp(-car.heave * 0.5, -0.02, 0.02) * m, 12, dt);
      this.headYaw = damp(this.headYaw, look * 0.36 * m + input.look * -1.25, input.look ? 9 : 4, dt); this.headPitch = damp(this.headPitch, -car.ax * 0.0028 * m, 6, dt);
      this.camera.position.copy(cockpit.eye).add(this.headAt); this.camera.position.x += n(1); this.camera.position.y += s.seat * 0.06 + n(1.3); this.camera.position.x += Math.sin(this.headYaw) * 0.05; if (this.camera.parent !== this.body) this.body.add(this.camera);
      this.camera.rotation.set(-0.075 + this.headPitch, Math.PI + this.headYaw, car.roll * 0.45 * m - car.ay * 0.0016 * m, 'YXZ'); this.camera.fov = damp(this.camera.fov, s.fov + clamp((car.speed - 18) * 0.16, 0, 5) * m, 4, dt);
    } else { if (this.camera.parent !== this.scene) this.scene.add(this.camera); const back = tA.set(0, 1.7, -5.4).applyQuaternion(this.rig.quaternion).add(this.rig.position); this.camera.position.lerp(back, dt ? 1 - Math.exp(-dt * 9) : 1); if (this.camera.position.distanceTo(back) > 6) this.camera.position.copy(back); this.camera.up.set(0, 1, 0); this.camera.lookAt(tB.set(0, 0.95, 3).applyQuaternion(this.rig.quaternion).add(this.rig.position)); this.camera.fov = 58; }
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    if (inside) { const lit = this.pool.reduce((a, l) => a + l.intensity / (20 + l.position.distanceToSquared(this.rig.position)), 0); const rd = this.sound.radio, air = rd.now(), st = rd.station; cockpit.update(dt, car, { wheelAngle: this.wheelVisual, rain: this.rainOn ? 1 : 0, highBeam: high, light: Math.min(1, lit * 0.12), braking: car.controls.brake }, { on: !!st, station: st?.name ?? '', freq: st?.freq ?? '', title: air?.track.title ?? '', artist: air?.track.artist ?? '', bands: rd.bands, volume: rd.volume }); }
    const eye = tE.setFromMatrixPosition(cam.matrixWorld); this.sky.dome.position.copy(eye); this.rain.visible = this.rainOn; const ru = (this.rain.material as THREE.ShaderMaterial).uniforms; ru.c.value.copy(eye); ru.v.value.set(Math.sin(car.yaw) * car.u, 0, Math.cos(car.yaw) * car.u);
    // the country changes the air: hazy city, clear dark hills
    const hill = THREE.MathUtils.smoothstep(car.x, 7300, 8600); this.sky.uniforms.uCity.value = 1 - hill; const fog = this.scene.fog as THREE.FogExp2; fog.density = 0.00125 + hill * 0.0031 + (this.rainOn ? 0.0012 : 0); fog.color.setRGB(0.0105 - hill * 0.0085, 0.0098 - hill * 0.0065, 0.0165 - hill * 0.0095);
    this.scenery(eye); if (mode !== 'title' || !paused) this.city.update(car.x + Math.sin(car.yaw) * car.u * 2, car.z + Math.cos(car.yaw) * car.u * 2, this.rig.position.y, this.manual ? 1e9 : 2.2); this.trafficView.update(this.traffic.agents, eye, this.pipe.renderer.getDrawingBufferSize(tV).y); for (const k of this.units) this.ride(k.rival, k.index).glare(eye); this.marks.update(this.clock);
    if (inside && this.frame % 2 === 0 || this.manual && inside) this.mirrors(); this.up.lerp(tA.set(0, 1, 0).applyQuaternion(this.rig.quaternion), dt ? 0.2 : 1).normalize(); cockpit.group.visible = false; this.mirror.render(this.pipe.renderer, this.scene, cam, this.rig.position, this.up); cockpit.group.visible = inside;
    this.pipe.render(cam, dt, clamp((car.speed - 20) / 35, 0, 1)); this.ui.frame(dt);
  }
  private spots: { o: THREE.Object3D; x: number; z: number }[] | null = null;
  /** The pass is only drawn from the hills. */
  private scenery(eye: THREE.Vector3) {
    const g = this.world.group, r = C.passRoad, d = Math.hypot(eye.x - 9750, eye.z - 2756); g.visible = d < 2600; if (!g.visible) return; this.spots ??= this.world.chunks.map(c => { const i = clamp(Math.round(c.s), 0, r.n - 1); return { o: c.object, x: r.x[i], z: r.z[i] }; }); const v = this.pipe.q.view; for (const c of this.spots) c.o.visible = Math.hypot(c.x - eye.x, c.z - eye.z) < v;
  }
  private mirrors() {
    const r = this.pipe.renderer, c = this.mirrorCam; if (c.parent !== this.body) { this.body.add(c); c.position.set(0, 1.12, -1.2); c.rotation.set(-0.045, 0, 0); } c.updateMatrixWorld(true); const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; shared.uReflOn.value = 0; this.cockpit.group.visible = false; const e = this.scene.environmentIntensity; r.setRenderTarget(this.mirrorRt); r.clear(); r.render(this.scene, c); r.setRenderTarget(null); this.scene.environmentIntensity = e; this.cockpit.group.visible = true; r.shadowMap.autoUpdate = auto; for (const m of this.cockpit.mirrorMats) m.uniforms.t.value = this.mirrorRt.texture;
  }
  /** Lamps that could light the car right now. */
  private nearby(): Lamp[] {
    const c = this.car, w = this.surface.way, o: Lamp[] = []; if (Math.hypot(c.x - 9750, c.z - 2756) < 1500) { const g = this.world.group; for (const [i, l] of this.world.lamps.entries()) { const p = g.localToWorld(tB.copy(l.pos)); if (Math.hypot(p.x - c.x, p.z - c.z) < 90) o.push({ key: 'p' + i, x: p.x, y: p.y, z: p.z, color: l.color, power: l.power, range: l.range, flicker: l.flicker }); } }
    if (w?.kind !== 'pass' && w?.kind !== 'hill') for (const l of this.city.lampsNear(c.x, c.z, this.surface.y, !!w && (w.kind === 'express' || this.surface.y - C.rawLand(c.x, c.z) > 5))) o.push({ key: `${l.x.toFixed(0)},${l.z.toFixed(0)}`, x: l.x, y: l.y, z: l.z, color: new THREE.Color().lerpColors(COLD, WARM, l.warm), power: l.power, range: l.range }); return o;
  }
  private lampPool(dt: number) {
    if (this.frame % 5 === 0 || this.manual) this.lamps = this.nearby(); const p = tA.set(0, 1, 7).applyQuaternion(this.rig.quaternion).add(this.rig.position), n = this.pipe.q.lamps; const best = this.lamps.map(l => ({ l, d: Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) - l.range * 0.4 })).sort((a, b) => a.d - b.d).slice(0, n);
    // keep assignments stable, fade changes so lights never pop
    for (const L of this.pool) { const cur = L.userData.lamp as Lamp | null; if (cur && best.some(b => b.l.key === cur.key)) { const fl = cur.flicker && Math.sin(this.clock * 31 + cur.x) * Math.sin(this.clock * 7.3) > 0.72 ? 0.15 : 1; L.intensity = damp(L.intensity, cur.power * fl, cur.flicker ? 30 : 7, dt || 0.016); } else { L.intensity = damp(L.intensity, 0, 14, dt || 0.016); if (L.intensity < 1 || !cur) { const nx = best.find(b => !this.pool.some(q => (q.userData.lamp as Lamp | null)?.key === b.l.key)); L.userData.lamp = nx?.l ?? null; if (nx) { L.position.set(nx.l.x, nx.l.y, nx.l.z); L.color.copy(nx.l.color); L.distance = nx.l.range; L.intensity = this.manual ? nx.l.power : 0.5; } } } }
  }
  private cinema(dt: number) {
    { const w = innerWidth, h = innerHeight; if (w > h * 1.2) this.cine.setViewOffset(w, h, -w * (this.cineShot % 4 === 2 ? 0.27 : 0.21), 0, w, h); else this.cine.clearViewOffset(); } this.cineClock += dt; if (this.cineClock > 7.5) { this.cineClock = 0; this.cineShot++; this.cineAnchor = null; } const k = this.cineShot % 4, c = this.cine, R = this.rig, road = this.titleRace.road, s0 = this.auto?.on.s ?? 0; const at = (x: number, y: number, z: number, o: THREE.Vector3) => o.set(x, y, z).applyQuaternion(R.quaternion).add(R.position);
    if (k === 0) { at(3.3 - this.cineClock * 0.12, 0.62, 5.4 + this.cineClock * 0.1, c.position); c.lookAt(at(-0.1, 0.72, 0, tA)); c.fov = 40; } else if (k === 2) { at(-1.5, 0.95, -5.4, c.position); c.lookAt(at(0.2, 0.75, 8, tA)); c.fov = 46; } else { if (!this.cineAnchor) { const s = Math.min(road.length - 12, s0 + (k === 1 ? 70 : 90)); const a = V(); road.place(s, k === 1 ? 9 : -9.5, a); a.y += k === 1 ? 1.1 : 3.4; this.cineAnchor = a; } c.position.copy(this.cineAnchor); c.lookAt(at(0, 0.7, 0, tA)); c.fov = clamp(30 + 260 / Math.max(6, c.position.distanceTo(R.position)), 20, 58); if (c.position.distanceTo(R.position) > 105) this.cineClock = 99; }
  }
  private cineAnchor: THREE.Vector3 | null = null;
}
const pt = newPoint(), tA = V(), tB = V(), tC = V(), tD = V(), tE = V(), tV = new THREE.Vector2(), tM = new THREE.Matrix4();
export type { Game };

(async () => {
  let game: Game;
  try { game = new Game(); } catch (e) { document.getElementById('ui')!.innerHTML = '<div class="panel"><div class="card"><h2>This browser can’t draw the road</h2><p>Midnight Hairpin needs WebGL 2. Update your browser or turn on hardware acceleration, then reload.</p></div></div>'; throw e; }
  (window as any).__mh = game; game.manual = params.has('manual'); await game.build((l, f) => game.ui.loading(l, f)); game.ui.load(null); game.ui.title(); if (!game.manual) requestAnimationFrame(t => { (game as any).last = t; game.tick(t); });
  document.body.dataset.ready = '1';
})();
