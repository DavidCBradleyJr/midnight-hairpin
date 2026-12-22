import { form } from '../src/game/form';
import { rivals as everyone } from '../src/data/rivals';
import { describe, expect, it } from 'vitest';
import { Timer, Trace, fmt, delta } from '../src/game/race';
import { payout, buy, tuned, PARTS } from '../src/game/economy';
import { kaze } from '../src/data/cars';
import { exportCode, fresh, importCode, parseSave } from '../src/game/save';

describe('lap timing', () => {
  const run = (hz: number) => { const t = new Timer(0, [50, 75], 100, 0); t.running = true; const dt = 1 / hz; let x = 0; while (!t.done) { x += 23.7 * dt; t.step(x, dt); } return t; };
  it('does not depend on the step size', () => { for (const hz of [30, 144, 480]) { const t = run(hz); expect(t.time).toBeCloseTo(100 / 23.7, 6); expect(t.splits[0]).toBeCloseTo(50 / 23.7, 6); expect(t.splits[1]).toBeCloseTo(75 / 23.7, 6); } });
  it('does not run before the start or after the finish', () => { const t = new Timer(0, [], 10, 0); t.step(5, 1); expect(t.time).toBe(0); t.running = true; t.step(20, 1); const end = t.time; t.step(30, 1); expect(t.time).toBe(end); });
  it('counts a split once, even after rolling back over it', () => { const t = new Timer(0, [50], 100, 0); t.running = true; expect(t.step(51, 1)).toBe(0); t.step(49, 1); expect(t.step(52, 1)).toBeNull(); expect(t.splits).toHaveLength(1); });
  it('formats without 60-second or rounding artefacts', () => { expect(fmt(59.9996)).toBe('1:00.000'); expect(fmt(95.03)).toBe('1:35.030'); expect(fmt(NaN)).toBe('-:--.---'); expect(delta(-1.234)).toBe('−1.23'); });
  it('interpolates a trace', () => { const t = new Trace(100); for (let i = 0; i <= 10; i++) t.push(100 + i, i * 2); expect(t.at(104.5)).toBeCloseTo(9); expect(t.at(99)).toBeNull(); expect(t.at(200)).toBeNull(); });
});
describe('economy', () => {
  const prize = { purse: 60000, repeat: 30000 };
  it('pays the first win more than a repeat, and a loss still pays', () => { expect(payout(prize, true, 0, 1, true).total).toBe(60000); expect(payout(prize, true, 0, 1, false).total).toBe(30000); expect(payout(prize, false, 9, 0, true)).toEqual({ purse: 5000, clean: 0, margin: 0, total: 5000 }); });
  it('caps the margin bonus and never goes negative', () => { expect(payout(prize, true, 500, 0, true)).toEqual({ purse: 60000, clean: 10000, margin: 10000, total: 80000 }); expect(payout(prize, true, -3, 0, true).margin).toBe(0); });
});
describe('garage', () => {
  it('charges once per step, refuses what you cannot afford, and stops at the last step', () => { const s = { yen: 100000, parts: {} as Record<string, number> }; expect(buy(s, 'tires')).toBeNull(); expect(s).toEqual({ yen: 50000, parts: { tires: 1 } }); expect(buy(s, 'tires')).toContain('80,000'); expect(s.yen).toBe(50000); s.yen = 1e6; buy(s, 'tires'); const left = s.yen; expect(buy(s, 'tires')).not.toBeNull(); expect(s.yen).toBe(left); });
  it('affords a first part after one win', () => { const cheapest = Math.min(...Object.values(PARTS).map(p => p.steps[0].cost)); expect(payout(prize, true, 0, 1, true).total).toBeGreaterThanOrEqual(cheapest); });
  it('never touches the stock car and ignores nonsense in a save', () => { const before = JSON.stringify(kaze), t = tuned(kaze, { engine: 99, tires: -4, weight: 1 }); expect(JSON.stringify(kaze)).toBe(before); expect(t.turbo.maxBoost).toBeGreaterThan(kaze.turbo.maxBoost); expect(t.tires.muFront).toBe(kaze.tires.muFront); expect(t.mass).toBeLessThan(kaze.mass); });
  const prize = { purse: 60000, repeat: 30000 };
});
describe('saves', () => {
  it('keeps progress from before the city existed', () => { const s = parseSave(JSON.stringify({ version: 1, yen: 60000, rep: 100, wins: { mochi: 1 }, losses: 0, best: { kurosugi: 101.2 }, settings: {} })); expect(s.yen).toBe(60000); expect(s.best.kurosugi).toBe(101.2); expect(s.found.garage).toBe(1); expect(s.parts).toEqual({}); });
  it('survives damage field by field', () => { expect(parseSave('{oops')).toEqual(fresh()); expect(parseSave('null')).toEqual(fresh()); const s = parseSave(JSON.stringify({ version: 1, yen: -5, rep: 'x', wins: { mochi: 2, bad: 'x' }, best: null, settings: { fov: 9999, abs: 'no', quality: 'ultra', volume: 0.3 } })); expect(s.yen).toBe(0); expect(s.rep).toBe(0); expect(s.wins).toEqual({ mochi: 2 }); expect(s.settings.fov).toBe(95); expect(s.settings.abs).toBe(true); expect(s.settings.quality).toBe('auto'); expect(s.settings.volume).toBe(0.3); });
  it('round-trips an export code and rejects a bad one', () => { const s = fresh(); s.yen = 75000; s.wins.mochi = 1; expect(importCode(exportCode(s))).toEqual(s); expect(importCode('MH1.abc')).toBeNull(); expect(importCode('hello')).toBeNull(); expect(importCode(exportCode({ ...s, version: 9 } as any))).toBeNull(); });
});
describe('how good a rival is tonight', () => {
  it('goes up with wins, your parts and the setting, and never past what they can hold', () => { for (const r of everyone) { const a = form(r, 0, {}, 'relaxed'), b = form(r, 0, {}, 'normal'), c = form(r, 3, { engine: 3, tires: 2, brakes: 2, suspension: 2, weight: 2 }, 'fast'); expect(a.style.corner).toBeLessThan(b.style.corner); expect(b.style.corner).toBeLessThan(c.style.corner); expect(c.style.corner).toBeLessThanOrEqual(0.84); expect(c.car.turbo.maxBoost).toBeGreaterThanOrEqual(b.car.turbo.maxBoost); expect(r.style.corner).toBe(b.style.corner); } });
});
