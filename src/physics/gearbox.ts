import type { VehicleSpec } from './spec';

export type TransmissionMode = 'auto' | 'manual' | 'hpattern';

/** Gear -1 reverse, 0 neutral, 1.. forward. Owns shift timing and the automatic's decisions. */
export class Gearbox {
  gear = 1;
  target = 1;
  timer = 0;             // > 0 while the drive is interrupted
  sinceShift = 10;
  mode: TransmissionMode = 'auto';
  lastShift: 'up' | 'down' | null = null;
  constructor(readonly spec: VehicleSpec) {}

  get shifting() { return this.timer > 0; }
  get top() { return this.spec.gearbox.ratios.length; }
  ratio(gear = this.gear): number {
    const g = this.spec.gearbox;
    if (gear === 0) return 0;
    return (gear < 0 ? -g.reverse : g.ratios[gear - 1]) * g.final;
  }
  /** Engine rpm that `gear` would give at this driven-wheel speed (rad/s). */
  rpmIn(gear: number, wheelSpeed: number) { return Math.abs(wheelSpeed * this.ratio(gear)) * 9.5493; }

  request(gear: number, wheelSpeed: number): boolean {
    gear = Math.max(-1, Math.min(this.top, gear));
    if (gear === this.gear && !this.shifting) return false;
    if (this.shifting && gear === this.target) return false;
    // Refuse a downshift that would over-rev the engine, and reverse while rolling forward.
    if (gear > 0 && gear < this.gear && this.rpmIn(gear, wheelSpeed) > this.spec.engine.limiter * 1.03) return false;
    if (gear === -1 && wheelSpeed * this.spec.tireRadius > 2.5) return false;
    if (gear > 0 && wheelSpeed * this.spec.tireRadius < -2.5) return false;
    this.lastShift = gear > this.gear ? 'up' : 'down';
    this.target = gear;
    this.timer = this.spec.gearbox.shiftTime;
    this.sinceShift = 0;
    return true;
  }
  shiftUp(w: number) { return this.request((this.shifting ? this.target : this.gear) + 1, w); }
  shiftDown(w: number) { return this.request((this.shifting ? this.target : this.gear) - 1, w); }

  update(dt: number, wheelSpeed: number, throttle: number, brake: number, slip: number, cornering: number) {
    this.sinceShift += dt;
    if (this.timer > 0) {
      this.timer -= dt;
      if (this.timer <= 0) { this.timer = 0; this.gear = this.target; }
      return;
    }
    if (this.mode !== 'auto' || this.gear < 1) return;
    const e = this.spec.engine, rpm = this.rpmIn(this.gear, wheelSpeed);
    const up = e.redline * (0.62 + 0.36 * throttle);
    // Hold the gear through a corner or a slide; a mid-bend upshift unsettles the car.
    if (this.gear < this.top && rpm > up && this.sinceShift > 0.45 && slip < 0.25 && !(cornering > 0.75 && rpm < e.redline * 0.97)) {
      this.request(this.gear + 1, wheelSpeed); return;
    }
    if (this.gear > 1 && this.sinceShift > 0.35) {
      const below = this.rpmIn(this.gear - 1, wheelSpeed);
      const kick = e.redline * (brake > 0.2 ? 0.74 : throttle > 0.7 ? 0.66 : 0.42);
      if (below < kick) this.request(this.gear - 1, wheelSpeed);
    }
  }
}
