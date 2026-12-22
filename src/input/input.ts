import { mapAxis, mapSteer, rimToRoad, readAxis, assistedLimit, slew, type Action, type DeviceState, type WheelProfile } from './calibration';
import type { Vehicle } from '../physics/vehicle';

export type Source = 'keyboard' | 'gamepad' | 'wheel' | 'touch';
export type KeyAction = Action | 'left' | 'right' | 'throttle' | 'brake' | 'clutch';
export const DEFAULT_KEYS: Record<string, KeyAction> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'throttle', KeyW: 'throttle', ArrowDown: 'brake', KeyS: 'brake',
  Space: 'handbrake', KeyE: 'shiftUp', ShiftLeft: 'shiftUp', KeyQ: 'shiftDown', ControlLeft: 'shiftDown', KeyC: 'clutch', KeyF: 'highBeam', KeyV: 'camera', KeyZ: 'lookLeft', KeyX: 'lookRight',
  Escape: 'pause', KeyP: 'pause', BracketRight: 'radioNext', BracketLeft: 'radioPrev', KeyR: 'reset', KeyT: 'transmission', KeyO: 'wipers', Enter: 'confirm', F9: 'ffbOff', KeyH: 'horn', KeyM: 'map', Tab: 'map',
};
export const DEFAULT_PAD: Partial<Record<Action, number>> = { shiftUp: 5, shiftDown: 4, handbrake: 0, highBeam: 3, camera: 11, reset: 8, pause: 9, radioNext: 15, radioPrev: 14, wipers: 13, transmission: 12, confirm: 0, horn: 10, map: 2 };
const store = 'midnight-hairpin.input.v1';

export class Input {
  source: Source = 'keyboard';
  keys: Record<string, KeyAction>; pad: Partial<Record<Action, number>>; profiles: WheelProfile[] = [];
  steer = 0; throttle = 0; brake = 0; clutch = 0; handbrake = 0; look = 0; lookY = 0;
  /** True rim angle (radians, right +) when a real wheel is driving. */
  rim: number | null = null;
  hGear: number | null = null;
  touch = { steer: 0, throttle: 0, brake: 0, active: false };
  private down = new Set<string>(); private kSteer = 0; private kThr = 0; private kBrk = 0; private prev = new Map<string, boolean>();
  private handlers: ((a: Action) => void)[] = []; private last = new Map<string, DeviceState>(); onSource: (s: Source) => void = () => {};
  private rawPrev = new Map<string, number[]>();
  capture: ((code: string) => void) | null = null;

  constructor(target: Window | null = typeof window === 'undefined' ? null : window) {
    this.keys = { ...DEFAULT_KEYS }; this.pad = { ...DEFAULT_PAD };
    try { const s = JSON.parse(localStorage.getItem(store) ?? '{}'); if (s.keys) this.keys = s.keys; if (s.pad) this.pad = s.pad; if (Array.isArray(s.profiles)) this.profiles = s.profiles.filter((p: any) => p?.version === 1 && p.steer); } catch { /* storage blocked or damaged: use defaults */ }
    target?.addEventListener('keydown', e => {
      if (this.capture) { e.preventDefault(); const c = this.capture; this.capture = null; c(e.code); return; }
      if ((e.target as HTMLElement)?.matches?.('input,select,textarea')) return;
      const a = this.keys[e.code]; if (!a) return; if (!e.metaKey && !e.altKey) e.preventDefault(); if (e.repeat) return;
      this.down.add(e.code); this.use('keyboard'); this.fire(a);
    });
    target?.addEventListener('keyup', e => this.down.delete(e.code));
    target?.addEventListener('blur', () => this.down.clear());
  }
  save() { try { localStorage.setItem(store, JSON.stringify({ keys: this.keys, pad: this.pad, profiles: this.profiles })); } catch { /* private mode */ } }
  on(fn: (a: Action) => void) { this.handlers.push(fn); }
  private fire(a: KeyAction) { if (['left', 'right', 'throttle', 'brake', 'clutch'].includes(a)) return; for (const h of this.handlers) h(a as Action); }
  private use(s: Source) { if (s !== this.source) { this.source = s; this.onSource(s); } }
  held(a: KeyAction) { for (const c of this.down) if (this.keys[c] === a) return true; return this.prev.get('p:' + a) || this.prev.get('w:' + a) || false; }

  static devices(): DeviceState[] {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    const seen = new Map<string, number>();
    return [...navigator.getGamepads()].filter((g): g is Gamepad => !!g && g.connected).map(g => { const n = seen.get(g.id) ?? 0; seen.set(g.id, n + 1); return { id: n ? `${g.id}#${n}` : g.id, name: g.id, axes: [...g.axes], buttons: g.buttons.map(b => b.value) }; });
  }
  /** The saved profile whose steering device is plugged in. */
  profileFor(devs: DeviceState[]) { return this.profiles.find(p => devs.some(d => d.id === p.steer.device)); }
  private edge(key: string, now: boolean, a: Action) { const was = this.prev.get(key) ?? false; this.prev.set(key, now); if (now && !was) this.fire(a); return now && !was; }

  update(dt: number, car: Vehicle | null, devs = Input.devices()) {
    const prof = this.profileFor(devs), by = (id: string) => devs.find(d => d.id === id);
    // Whatever moved last is in charge.
    for (const d of devs) {
      const p = this.rawPrev.get(d.id), v = [...d.axes, ...d.buttons]; const moved = p ? v.some((q, i) => Math.abs(q - (p[i] ?? q)) > (i < d.axes.length ? 0.06 : 0.3)) : false;
      if (!p) this.rawPrev.set(d.id, v);
      if (moved) { this.rawPrev.set(d.id, v); const uses = prof && [prof.steer, prof.throttle, prof.brake, prof.clutch].some(m => m?.device === d.id); const std = !uses && (navigator.getGamepads?.() ?? []).some(g => g?.id === d.name && g.mapping === 'standard'); if (uses) this.use('wheel'); else if (std) this.use('gamepad'); }
    }
    const L = this.heldKey('left'), R = this.heldKey('right');
    this.rim = null; this.hGear = null; this.look = (this.held('lookRight') ? 1 : 0) - (this.held('lookLeft') ? 1 : 0); this.lookY = 0;
    const pad = this.source === 'gamepad' ? [...(navigator.getGamepads?.() ?? [])].find(q => q?.connected && q.mapping === 'standard')?.axes[0] ?? 0 : 0;
    const side = Math.sign(this.source === 'touch' ? this.touch.steer : this.source === 'gamepad' ? pad : (R ? 1 : 0) - (L ? 1 : 0));
    const limit = car ? assistedLimit(car.u, car.spec.tires.peakAngle, car.spec.wheelbase, car.spec.steering.maxAngle, car.slipAngle, side) : 1;
    let hb = this.heldKey('handbrake') ? 1 : 0;
    if (this.source === 'wheel' && prof) {
      const ax = (m: { device: string; axis: number }) => readAxis(by(m.device), m.axis);
      const s = ax(prof.steer); const v = s === null ? 0 : mapSteer(s, prof.steer);
      this.rim = v * prof.rotation / 2 * Math.PI / 180;
      this.steer = car ? rimToRoad(v, prof.rotation, car.spec.steering.ratio, car.spec.steering.maxAngle) : v;
      const ped = (m?: any) => { if (!m) return 0; const q = ax(m); return q === null ? 0 : mapAxis(q, m); };
      this.throttle = ped(prof.throttle); this.brake = ped(prof.brake); this.clutch = ped(prof.clutch); hb = Math.max(hb, ped(prof.handbrake));
      let anyGear = false, hasGears = false;
      for (const [a, b] of Object.entries(prof.buttons) as [Action, { device: string; button: number }][]) {
        const now = (by(b.device)?.buttons[b.button] ?? 0) > 0.5; this.edge('w:' + a, now, a);
        if (a.startsWith('gear')) { hasGears = true; if (now) { anyGear = true; this.hGear = a === 'gearR' ? -1 : Number(a.slice(4)); } }
        if (a === 'handbrake' && now) hb = 1;
      }
      if (hasGears && !anyGear) this.hGear = 0;
      if (prof.throttle && s === null) { this.throttle = 0; this.brake = 0.4; } // wheel unplugged mid-drive
    } else if (this.source === 'gamepad') {
      const g = [...(navigator.getGamepads?.() ?? [])].find(q => q?.connected && q.mapping === 'standard');
      if (g) {
        const x = g.axes[0] ?? 0, a = Math.max(0, Math.abs(x) - 0.09) / 0.91, t = Math.sign(x) * Math.pow(a, 1.45) * limit; this.kSteer = slew(this.kSteer, t, 4.2, 6, dt); this.steer = this.kSteer;
        this.throttle = g.buttons[7]?.value ?? 0; this.brake = g.buttons[6]?.value ?? 0; this.clutch = 0; const lx = g.axes[2] ?? 0; if (Math.abs(lx) > 0.25) this.look = lx; 
        for (const [act, b] of Object.entries(this.pad) as [Action, number][]) { const now = (g.buttons[b]?.value ?? 0) > 0.5; this.edge('p:' + act, now, act); if (act === 'handbrake' && now) hb = 1; }
      } else { this.throttle = 0; this.brake = 0; this.steer = 0; }
    } else if (this.source === 'touch') {
      const t = this.touch.steer * limit; this.kSteer = slew(this.kSteer, t, 4.5, 6, dt); this.steer = this.kSteer; this.throttle = this.touch.throttle; this.brake = this.touch.brake; this.clutch = 0;
    } else {
      const t = ((R ? 1 : 0) - (L ? 1 : 0)) * limit; const sp = car ? Math.min(1, car.u / 40) : 0;
      this.kSteer = slew(this.kSteer, t, 2.6 - sp * 1.2, 4.6 - sp * 1.2, dt); this.steer = this.kSteer;
      this.kThr = slew(this.kThr, this.heldKey('throttle') ? 1 : 0, 4.5, 9, dt); this.kBrk = slew(this.kBrk, this.heldKey('brake') ? 1 : 0, 4.2, 10, dt); this.throttle = this.kThr; this.brake = this.kBrk; this.clutch = this.heldKey('clutch') ? 1 : 0;
      for (const g of devs) if ((g as any)) for (const [act, b] of Object.entries(this.pad)) { if (g.buttons[b as number] === undefined) continue; this.prev.set('p:' + act, false); }
    }
    this.handbrake = hb;
  }
  private heldKey(a: KeyAction) { for (const c of this.down) if (this.keys[c] === a) return true; return false; }
  useTouch() { this.use('touch'); }
  tap(a: Action) { this.fire(a); }
}
