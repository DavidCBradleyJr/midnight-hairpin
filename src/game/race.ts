/** Race timing. Crossing times are interpolated inside the physics step, so they do not depend on frame rate. */
export class Timer {
  time = 0; running = false; done = false; readonly splits: number[] = []; private last: number;
  constructor(readonly start: number, readonly marks: number[], readonly finish: number, position: number) { this.last = position; }
  /** Returns the index of a split passed in this step, 'finish', or null. */
  step(position: number, dt: number): number | 'finish' | null {
    const from = this.last; this.last = position; if (this.done) return null;
    if (!this.running) { this.time = 0; return null; }
    const frac = (mark: number) => Math.max(0, Math.min(1, (mark - from) / Math.max(1e-9, position - from)));
    if (from < this.finish && position >= this.finish) { this.time += dt * frac(this.finish); this.done = true; this.running = false; return 'finish'; }
    this.time += dt; const next = this.splits.length;
    if (next < this.marks.length && from < this.marks[next] && position >= this.marks[next]) { this.splits.push(this.time - dt * (1 - frac(this.marks[next]))); return next; }
    return null;
  }
}
/** Time at every metre, recorded from a run: the source of live deltas and saved ghosts. */
export class Trace {
  readonly t: number[] = []; constructor(readonly from: number) {}
  push(position: number, time: number) { const i = Math.floor(position - this.from); if (i < 0) return; while (this.t.length <= i) this.t.push(time); }
  at(position: number): number | null { const q = position - this.from, i = Math.floor(q); if (i < 0 || i >= this.t.length) return null; const a = this.t[i], b = this.t[Math.min(this.t.length - 1, i + 1)]; return a + (b - a) * (q - i); }
}
export const fmt = (t: number) => { if (!Number.isFinite(t)) return '-:--.---'; const ms = Math.round(t * 1000), m = Math.floor(ms / 60000); return `${m}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`; };
export const delta = (d: number) => `${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
