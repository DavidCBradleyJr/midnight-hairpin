/** Pure input maths: no DOM, fully unit-tested. */
export interface AxisMap { device: string; axis: number; from: number; to: number; dead?: number }     // raw `from` = 0, raw `to` = 1
export interface SteerMap { device: string; axis: number; left: number; center: number; right: number; dead?: number }
export interface ButtonMap { device: string; button: number }
export type Action = 'shiftUp' | 'shiftDown' | 'handbrake' | 'highBeam' | 'camera' | 'lookLeft' | 'lookRight' | 'pause' | 'radioNext' | 'radioPrev' | 'wipers' | 'reset' | 'transmission' | 'confirm' | 'ffbOff' | 'horn' | 'map'
  | 'gear1' | 'gear2' | 'gear3' | 'gear4' | 'gear5' | 'gear6' | 'gearR';
export interface WheelProfile {
  version: 1; name: string; steer: SteerMap;
  throttle?: AxisMap; brake?: AxisMap; clutch?: AxisMap; handbrake?: AxisMap;
  buttons: Partial<Record<Action, ButtonMap>>;
  rotation: number;        // degrees lock to lock that the wheel base is set to
}
export interface DeviceState { id: string; name: string; axes: number[]; buttons: number[] }

export function mapAxis(raw: number, m: AxisMap): number {
  const span = m.to - m.from; if (Math.abs(span) < 1e-4) return 0;
  const v = (raw - m.from) / span, dead = m.dead ?? 0.03;
  return Math.max(0, Math.min(1, (v - dead) / (1 - 2 * dead)));
}
export function mapSteer(raw: number, m: SteerMap): number {
  const toRight = m.right - m.center, toLeft = m.left - m.center, d = raw - m.center;
  let v = 0;
  if (Math.abs(toRight) > 1e-4 && d * toRight > 0) v = d / toRight; else if (Math.abs(toLeft) > 1e-4 && d * toLeft > 0) v = -d / toLeft;
  const dead = m.dead ?? 0; const a = Math.abs(v);
  return a <= dead ? 0 : Math.sign(v) * Math.min(1, (a - dead) / (1 - dead));
}
/** Wheel rim angle to road-wheel request, matched 1:1 to the car's own steering ratio. */
export function rimToRoad(steer: number, rotation: number, ratio: number, maxAngle: number): number {
  const rim = steer * rotation / 2 * Math.PI / 180;
  return Math.max(-1, Math.min(1, rim / ratio / maxAngle));
}
/** The axis that moved most against a baseline, across every device. Never assumes an axis order. */
export function biggestMove(base: DeviceState[], now: DeviceState[], threshold = 0.25, skip: { device: string; axis: number }[] = []): { device: string; axis: number; from: number; to: number } | null {
  let best: { device: string; axis: number; from: number; to: number } | null = null, size = threshold;
  for (const d of now) {
    const b = base.find(q => q.id === d.id); if (!b) continue;
    d.axes.forEach((v, i) => { if (skip.some(k => k.device === d.id && k.axis === i)) return; const m = Math.abs(v - (b.axes[i] ?? 0)); if (m > size) { size = m; best = { device: d.id, axis: i, from: b.axes[i] ?? 0, to: v }; } });
    // Pedals exposed as analogue buttons
    d.buttons.forEach((v, i) => { if (v > 0 && v < 1) { const m = Math.abs(v - (b.buttons[i] ?? 0)); if (m > size && !skip.some(k => k.device === d.id && k.axis === 100 + i)) { size = m; best = { device: d.id, axis: 100 + i, from: b.buttons[i] ?? 0, to: v }; } } });
  }
  return best;
}
export function readAxis(d: DeviceState | undefined, axis: number): number | null {
  if (!d) return null; const v = axis >= 100 ? d.buttons[axis - 100] : d.axes[axis]; return v === undefined ? null : v;
}
export function pressedButton(base: DeviceState[], now: DeviceState[]): ButtonMap | null {
  for (const d of now) { const b = base.find(q => q.id === d.id); for (let i = 0; i < d.buttons.length; i++) if (d.buttons[i] > 0.6 && (b?.buttons[i] ?? 0) < 0.4) return { device: d.id, button: i }; }
  return null;
}
/** Two pedals sharing one axis rest in the middle and move opposite ways. */
export const isCombined = (a?: AxisMap, b?: AxisMap) => !!a && !!b && a.device === b.device && a.axis === b.axis && Math.sign(a.to - a.from) !== Math.sign(b.to - b.from);

/** Keyboard/pad/touch steering: a held key asks for as much turn as the tires have, not more. `slip` is + when the car is sliding to its left. */
export function assistedLimit(speed: number, peakAngle: number, wheelbase: number, maxAngle: number, slip: number, side = 0): number {
  const grip = 9.4 / Math.max(16, speed * speed) * wheelbase; // Ackermann angle at the grip limit
  const catching = Math.max(0, -slip * side); // steering into a slide needs, and gets, more lock
  const loose = Math.max(0, slip * side - 0.09); // and holding the key into one that has started asks for less
  return Math.min(1, Math.max(0.01, grip + peakAngle * 0.3 + catching * 1.1 - loose) / maxAngle);
}
export function slew(value: number, target: number, rise: number, fall: number, dt: number): number {
  const rate = Math.abs(target) > Math.abs(value) && value * target >= 0 ? rise : fall, d = target - value;
  return Math.abs(d) <= rate * dt ? target : value + Math.sign(d) * rate * dt;
}

/**
 * Learns one pedal from "press it all the way, then let go".
 * Waiting for the release gives the true rest value even when a browser reports 0 until an axis first moves.
 */
export class PedalCapture {
  private seen = new Map<string, { first: number; cur: number; min: number; max: number; tMin: number; tMax: number; still: number; began: number }>();
  best: { device: string; axis: number; travel: number } | null = null;
  constructor(private readonly skip: { device: string; axis: number }[] = []) {}
  feed(devs: DeviceState[], t: number): AxisMap | null {
    this.best = null; let map: AxisMap | null = null;
    for (const d of devs) {
      const read = [...d.axes.map((v, i) => [i, v] as const), ...d.buttons.map((v, i) => [100 + i, v] as const)];
      for (const [axis, v] of read) {
        if (this.skip.some(k => k.device === d.id && k.axis === axis)) continue;
        const key = d.id + '|' + axis; let q = this.seen.get(key);
        if (!q) { this.seen.set(key, q = { first: v, cur: v, min: v, max: v, tMin: -1, tMax: -1, still: t, began: -1 }); continue; }
        if (Math.abs(v - q.cur) > 0.03) { q.cur = v; q.still = t; if (q.began < 0) q.began = t; }
        if (v < q.min) { q.min = v; q.tMin = t; } if (v > q.max) { q.max = v; q.tMax = t; }
        const travel = q.max - q.min; if (travel < 0.25 || travel <= (this.best?.travel ?? 0)) continue;
        this.best = { device: d.id, axis, travel }; map = null;
        const toMax = q.max - q.cur > q.cur - q.min, to = toMax ? q.max : q.min, when = toMax ? q.tMax : q.tMin;
        // The far end has to have been visited during the press, and the pedal has to have come back and settled.
        if (when >= 0 && Math.abs(to - q.cur) > travel * 0.6 - 1e-6 && t - q.still > 450 && Math.abs(to - q.cur) > 0.25) map = { device: d.id, axis, from: q.cur, to };
      }
    }
    return map;
  }
}
