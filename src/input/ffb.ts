import { collect, encode, field, find, getBits, selector, U, type Report } from './hid';

/** Hard limits. The user's strength setting scales inside these; nothing can exceed them. */
export const SAFETY = { firstStrength: 0.2, maxStrength: 0.8, slewPerSecond: 9, effectMs: 120, staleMs: 90 };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Every requested force passes through here. Pure and clock-driven so it can be tested with a fake device.
 * Output is zero unless: enabled by the player, armed by the game, and refreshed within staleMs.
 */
export class ForceGate {
  enabled = false; strength = SAFETY.firstStrength; reverse = false; everEnabled = false;
  private armed = false; private want = 0; private out = 0; private stamp = -Infinity; private clock = -Infinity;
  enable() { if (!this.everEnabled) { this.strength = SAFETY.firstStrength; this.everEnabled = true; } this.enabled = true; this.out = 0; this.want = 0; }
  kill() { this.enabled = false; this.zero(); }
  zero() { this.want = 0; this.out = 0; this.armed = false; }
  /** Called every frame while the car is being driven. +1 = push the rim right. */
  request(force: number, now: number) { this.armed = true; this.want = Number.isFinite(force) ? clamp(force, -1, 1) : 0; this.stamp = now; }
  setStrength(v: number) { this.strength = clamp(Number.isFinite(v) ? v : 0, 0, SAFETY.maxStrength); }
  output(now: number): number {
    const dt = Number.isFinite(this.clock) ? clamp((now - this.clock) / 1000, 0, 0.012) : 0; this.clock = now;
    if (!this.enabled || !this.armed || now - this.stamp > SAFETY.staleMs) { this.out = 0; return 0; }
    const target = clamp(this.want * this.strength, -SAFETY.maxStrength, SAFETY.maxStrength) * (this.reverse ? -1 : 1), step = SAFETY.slewPerSecond * SAFETY.maxStrength * dt;
    this.out += clamp(target - this.out, -step, step); return this.out;
  }
}

/** Only the direction is remembered. Force always starts off, at the first-time strength. */
const revKey = 'midnight-hairpin.ffb-reverse';
export function saveReverse(v: boolean) { try { localStorage.setItem(revKey, v ? '1' : '0'); } catch { /* storage blocked */ } }
function loadReverse() { try { return localStorage.getItem(revKey) === '1'; } catch { return false; } }

export interface Layout { set: Report; constant: Report; op: Report; control: Report; gain?: Report; free?: Report; create: Report; load: Report; envelope?: Report }
/** Accept a device only if its own descriptor contains the complete standard set we need. */
export function recognise(collections: readonly any[] | undefined): { layout: Layout } | { reason: string } {
  const out = collect(collections, 'outputReports'), feat = collect(collections, 'featureReports');
  const need = (name: string, r: Report | undefined): Report => { if (!r) throw new Error(`its descriptor has no ${name} report`); return r; };
  try {
    const set = need('Set Effect', find(out, U.EffectBlock, U.Constant, U.Duration, U.Gain, U.DirectionEnable));
    const constant = need('Constant Force', find(out, U.EffectBlock, U.Magnitude));
    const op = need('Effect Operation', find(out, U.EffectBlock, U.OpStart, U.OpStop, U.LoopCount));
    const control = need('Device Control', find(out, U.EnableActuators, U.DisableActuators, U.StopAll, U.DeviceReset));
    const create = need('Create Effect', find(feat, U.Constant)), load = need('Block Load', find(feat, U.EffectBlock, U.LoadSuccess));
    const mag = field(constant, U.Magnitude)!; if (mag.min >= 0 || mag.max <= 0 || mag.size < 8) throw new Error('its force range is not signed');
    if (!field(set, U.Constant)!.array || !field(op, U.OpStart)!.array) throw new Error('its effect selectors use an unknown format');
    const free = [...out.values()].find(r => r.id !== op.id && r.fields.length === 1 && r.fields[0].usage === U.EffectBlock);
    return { layout: { set, constant, op, control, create, load, gain: find(out, U.DeviceGain), free } };
  } catch (e) { return { reason: (e as Error).message }; }
}

export type FfbState = 'unsupported' | 'disconnected' | 'connecting' | 'ready' | 'error';
export class WheelForce {
  state: FfbState = 'disconnected'; message = ''; device: any = null; readonly gate = new ForceGate(); layout: Layout | null = null; lastOutput = 0;
  private block = 0; private playing = false; private busy = false; private timer: any = null; private gen = 0; onChange: () => void = () => {};
  constructor(private readonly hid: any = typeof navigator !== 'undefined' ? (navigator as any).hid : undefined, private readonly now: () => number = () => performance.now(), private readonly secure = typeof window === 'undefined' || window.isSecureContext) {
    this.gate.reverse = loadReverse();
    if (!this.hid || !this.secure) { this.state = 'unsupported'; this.message = 'Force feedback needs desktop Chrome or Edge over HTTPS or localhost. Everything else works without it.'; return; }
    this.hid.addEventListener?.('disconnect', (e: any) => { if (e.device === this.device) { this.gate.kill(); this.detach(); this.set('disconnected', 'Wheel disconnected. Force feedback is off.'); } });
  }
  private set(s: FfbState, m = '') { this.state = s; this.message = m; this.onChange(); }
  private detach() { this.gen++; clearInterval(this.timer); this.timer = null; this.device = null; this.block = 0; this.playing = false; this.layout = null; this.lastOutput = 0; }

  /** Must be called from a click. Sends no force: only reset, allocate, zero magnitude. */
  async connect(): Promise<boolean> {
    if (this.state === 'unsupported' || this.state === 'connecting' || this.state === 'ready') return this.state === 'ready';
    this.set('connecting'); this.gate.kill();
    try {
      const picked: any[] = await this.hid.requestDevice({ filters: [{ vendorId: 0x346e }, { usagePage: 0x0f }] });
      if (!picked?.length) { this.set('disconnected', 'No wheel was chosen.'); return false; }
      let why = ''; let device: any = null, layout: Layout | null = null;
      for (const d of picked) { const r = recognise(d.collections); if ('layout' in r) { device = d; layout = r.layout; break; } why = r.reason; }
      if (!device || !layout) { this.set('error', `Force feedback stays off: ${why}. Steering, pedals and buttons still work.`); return false; }
      this.device = device; this.layout = layout; const L = layout;
      if (!device.opened) await device.open();
      await this.control(U.DeviceReset); await wait(60); await this.control(U.StopAll);
      const type = field(L.create, U.Constant)!;
      await device.sendFeatureReport(L.create.id, encode(L.create, type.array ? [[U.Constant, 'select']] : [[U.Constant, 1]]));
      this.block = await this.loaded();
      await device.sendReport(L.set.id, this.effect());
      await this.magnitude(0);
      if (L.gain) await device.sendReport(L.gain.id, encode(L.gain, [[U.DeviceGain, field(L.gain, U.DeviceGain)!.max]]));
      await this.control(U.EnableActuators);
      this.set('ready', 'Connected. No force is being sent until you turn it on.');
      this.timer = setInterval(() => void this.pump(), 8);
      return true;
    } catch (e) { const d = this.device; this.detach(); try { await d?.close(); } catch { /* already gone */ } this.set('error', `Force feedback stays off: ${(e as Error).message}`); return false; }
  }
  private control(usage: number) {
    const L = this.layout!, f = field(L.control, usage)!;
    return this.device.sendReport(L.control.id, encode(L.control, [f.array ? [usage, 'select'] : [usage, 1]]));
  }
  private async loaded(): Promise<number> {
    const L = this.layout!, fb = field(L.load, U.EffectBlock)!, fs = field(L.load, U.LoadSuccess)!; const bytes = Math.ceil(L.load.bits / 8);
    for (let i = 0; i < 3; i++) {
      const v: DataView = await this.device.receiveFeatureReport(L.load.id); let d = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      if (d.length > bytes || (d.length === bytes + 1 && d[0] === L.load.id)) d = d.subarray(1);
      const block = getBits(d, fb.offset, fb.size), status = getBits(d, fs.offset, fs.size);
      if (status === (fs.array ? selector(fs, U.LoadSuccess) : 1) && block >= Math.max(1, fb.min) && block <= fb.max) return block; await wait(20);
    }
    throw new Error('the wheel would not reserve an effect. Close other games that use it and reconnect');
  }
  private effect() {
    const L = this.layout!.set, v: [number, number | 'select'][] = [[U.EffectBlock, this.block], [U.Constant, 'select'], [U.Duration, SAFETY.effectMs], [U.Gain, field(L, U.Gain)!.max], [U.DirectionEnable, 1]];
    if (field(L, U.TriggerButton)) v.push([U.TriggerButton, 0]);
    if (field(L, U.Ordinal1)) v.push([U.Ordinal1, field(L, U.Ordinal1)!.max / 4]); // 90 degrees: along the steering axis
    return encode(L, v);
  }
  /** + = push the rim right. HID direction names where the force comes FROM, hence the sign. */
  private magnitude(force: number) {
    const L = this.layout!.constant, f = field(L, U.Magnitude)!; const m = -clamp(force, -SAFETY.maxStrength, SAFETY.maxStrength) * f.max;
    return this.device.sendReport(L.id, encode(L, [[U.EffectBlock, this.block], [U.Magnitude, Math.trunc(m) || 0]]));
  }
  private operate(start: boolean) { const L = this.layout!.op; return this.device.sendReport(L.id, encode(L, [[U.EffectBlock, this.block], [start ? U.OpStart : U.OpStop, 'select'], [U.LoopCount, start ? 1 : 0]])); }
  async pump() {
    if (this.busy || this.state !== 'ready' || !this.device) return; this.busy = true; const gen = this.gen;
    try {
      const v = this.gate.output(this.now()); this.lastOutput = v;
      if (v === 0) { if (this.playing) { this.playing = false; await this.magnitude(0); await this.operate(false); } }
      else { await this.magnitude(v); if (gen !== this.gen) return; if (!this.gate.enabled) { await this.magnitude(0); return; } this.playing = true; await this.operate(true); }
    } catch (e) { if (gen === this.gen) { this.gate.kill(); const d = this.device; this.detach(); try { await d?.close(); } catch { /* gone */ } this.set('error', `Force feedback stopped: ${(e as Error).message}`); } }
    finally { this.busy = false; }
  }
  /** Instant off: also used for pause, menus, lost focus and errors. */
  async stop(disable = false) { if (disable) this.gate.kill(); else this.gate.zero(); this.lastOutput = 0; if (this.state === 'ready' && this.device && this.playing) { this.playing = false; try { await this.magnitude(0); await this.operate(false); } catch { /* effect expires on its own */ } } this.onChange(); }
  async disconnect() {
    const d = this.device, L = this.layout; this.gate.kill(); if (!d || !L) { this.detach(); if (this.state !== 'unsupported') this.set('disconnected'); return; } clearInterval(this.timer);
    try { await this.magnitude(0); await this.operate(false); if (L.free) await d.sendReport(L.free.id, encode(L.free, [[U.EffectBlock, this.block]])); await this.control(U.DisableActuators); await d.close(); } catch { /* unplugged */ }
    this.detach(); this.set('disconnected', 'Force feedback disconnected.');
  }
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Rim torque from the front tires. Returns -1..1, + = pushes the rim right. */
export function steeringForce(car: { wheels: { fy: number; load: number; sat: number; surface: number; compression: number }[]; u: number; r: number; ay: number; steerAngle: number; spec: { mass: number; tires: { muFront: number } } }, state: { last: number; damp: number }, dt: number): number {
  let mz = 0, load = 0;
  for (let i = 0; i < 2; i++) {
    const w = car.wheels[i], rho = Math.abs(w.sat);
    // Pneumatic trail collapses as the contact patch starts to slide: the rim goes light before grip is gone.
    const pneumatic = 0.034 * Math.max(0, 1 - rho / 1.15) ** 1.2, caster = 0.013;
    mz += w.fy * (pneumatic + caster); load += w.load;
  }
  const speedFade = Math.min(1, Math.abs(car.u) / 5);
  let f = mz / 58 * speedFade;                       // tyres pushing left (+fy) centre a left-steered wheel: rim goes right
  const rate = (car.steerAngle - state.last) / Math.max(1e-3, dt); state.last = car.steerAngle; state.damp += (rate - state.damp) * Math.min(1, dt * 30);
  f += state.damp * 0.055;                           // resist fast rim movement
  const diff = car.wheels[0].compression - car.wheels[1].compression; f += diff * 2.2 * speedFade * (1 + 3 * Math.max(car.wheels[0].surface, car.wheels[1].surface));
  return clamp(Math.tanh(f), -1, 1);
}
