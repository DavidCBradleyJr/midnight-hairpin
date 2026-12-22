/**
 * Two hands on a steering wheel. A hand holds one spot on the rim and turns with it exactly. When its arm would be
 * twisted too far it lets go, swings back and takes a new hold, while the other hand keeps hold: hand over hand.
 * Angles are radians round the wheel as the driver sees it, counter-clockwise from three o'clock. Hand 0 is the right.
 */
const HOME = [0.3, Math.PI - 0.3], REACH = 1.25, AHEAD = 0.6, LIMIT = 1.95;
interface Hand { /** Where on the rim it holds, when the wheel is straight. */ hold: number; /** 0 holding, up to 1 while moving. */ move: number; from: number; to: number; time: number }
export class Grips {
  private hands: Hand[] = HOME.map(h => ({ hold: h, move: 0, from: h, to: h, time: 0.2 })); private wheel = 0; private rate = 0; private calm = 0;
  update(dt: number, wheel: number) {
    if (dt <= 0) return; const d = wheel - this.wheel; this.wheel = wheel; this.rate += (d / dt - this.rate) * Math.min(1, dt * 20); const speed = Math.abs(this.rate); this.calm = Math.abs(wheel) < 0.5 && speed < 0.8 ? this.calm + dt : 0;
    for (const h of this.hands) if (h.move > 0) { h.move += dt / h.time; if (h.move >= 1) { h.hold = h.to + wheel; h.move = 0; } }
    const off = (i: number) => this.hands[i].hold - wheel - HOME[i];
    // a wheel spun faster than hands can follow slips through the palms
    this.hands.forEach((h, i) => { if (h.move > 0) return; const o = off(i); if (Math.abs(o) > LIMIT) h.hold -= o - Math.sign(o) * LIMIT; });
    if (this.hands.every(h => h.move === 0)) {
      // the arm that is twisted furthest goes first
      const i = Math.abs(off(0)) >= Math.abs(off(1)) ? 0 : 1, o = off(i);
      if (Math.abs(o) > REACH && speed > 0.05) this.take(i, HOME[i] + Math.sign(this.rate) * AHEAD, Math.max(0.11, Math.min(0.26, 0.5 / speed)));
      else if (this.calm > 0.25 && Math.abs(o) > 0.3) this.take(i, HOME[i] , 0.32);
    }
  }
  private take(i: number, to: number, time: number) { const h = this.hands[i]; h.from = h.hold - this.wheel; h.to = to; h.time = time; h.move = 1e-6; }
  /** Where hand i is now. */
  angle(i: number) { const h = this.hands[i]; if (h.move <= 0) return h.hold - this.wheel; const q = h.move * h.move * (3 - 2 * h.move); return h.from + (h.to - h.from) * q; }
  /** How far it is off the rim, 0 to 1. */
  lift(i: number) { const h = this.hands[i]; return h.move > 0 ? Math.sin(h.move * Math.PI) : 0; }
}
