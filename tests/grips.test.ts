import { describe, expect, it } from 'vitest';
import { Grips } from '../src/render/grips';
const DT = 1 / 60;
describe('hands on the wheel', () => {
  it('turn exactly as far as the wheel for ordinary steering', () => { for (const dir of [1, -1]) { const g = new Grips(), a = [g.angle(0), g.angle(1)]; for (let w = 0; w < 1.2; w += 0.02) g.update(DT, w * dir); g.update(DT, 1.2 * dir); for (const i of [0, 1]) expect(g.angle(i) - a[i]).toBeCloseTo(-1.2 * dir, 3); } });
  it('always keep one hand holding, and a holding hand never slips at a normal pace', () => { const g = new Grips(); let w = 0; for (let k = 0; k < 900; k++) { const was = [0, 1].map(i => [g.angle(i), g.lift(i)]), n = 7 * Math.sin(k * DT * 0.7); g.update(DT, n); let held = 0; for (const i of [0, 1]) if (!g.lift(i)) { held++; if (!was[i][1]) expect(Math.abs(g.angle(i) - was[i][0] + (n - w))).toBeLessThan(0.02); } expect(held).toBeGreaterThan(0); w = n; } });
  it('stay within reach however fast the wheel spins, and come home when it is straight', () => { const g = new Grips(), home = [g.angle(0), g.angle(1)]; for (let k = 0; k < 400; k++) { g.update(DT, 9 * Math.sin(k * DT * 9)); for (const i of [0, 1]) expect(Math.abs(g.angle(i) - home[i])).toBeLessThan(2); } for (let k = 0; k < 180; k++) g.update(DT, 0); for (const i of [0, 1]) expect(Math.abs(g.angle(i) - home[i])).toBeLessThan(0.31); });
});
