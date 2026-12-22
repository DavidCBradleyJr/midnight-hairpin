import { describe, expect, it } from 'vitest';
import { PedalCapture, assistedLimit, biggestMove, isCombined, mapAxis, mapSteer, pressedButton, rimToRoad, type DeviceState } from '../src/input/calibration';
const dev = (axes: number[], buttons: number[] = [], id = 'wheel'): DeviceState => ({ id, name: id, axes, buttons });
/** Plays a list of axis values at 100 Hz and returns the learned pedal. */
const play = (c: PedalCapture, frames: DeviceState[][], hold = 70) => { let t = 0; for (const f of frames) for (let i = 0; i < (f === frames.at(-1) ? hold : 5); i++) { const m = c.feed(f, t += 10); if (m) return m; } return null; };

describe('axis mapping', () => {
  it('handles normal, inverted and half-range pedals', () => { const m = (from: number, to: number) => ({ device: 'a', axis: 0, from, to, dead: 0.03 }); expect(mapAxis(-1, m(-1, 1))).toBe(0); expect(mapAxis(1, m(-1, 1))).toBe(1); expect(mapAxis(1, m(1, -1))).toBe(0); expect(mapAxis(-1, m(1, -1))).toBe(1); expect(mapAxis(-0.5, m(0, -1))).toBeCloseTo(0.5); expect(mapAxis(-0.97, m(-1, 1))).toBe(0); expect(mapAxis(5, m(0.2, 0.2))).toBe(0); });
  it('steers to the right as positive, either way round, off-centre included', () => { const s = { device: 'a', axis: 0, left: -1, center: 0.1, right: 1 }; expect(mapSteer(0.1, s)).toBe(0); expect(mapSteer(1, s)).toBe(1); expect(mapSteer(-1, s)).toBe(-1); const r = { device: 'a', axis: 0, left: 1, center: 0, right: -1 }; expect(mapSteer(-0.5, r)).toBeCloseTo(0.5); expect(mapSteer(0.02, { ...r, dead: 0.05 })).toBe(0); });
  it('matches the rim to the car, whatever the base rotation', () => { const max = 0.6, ratio = 14; const at = (rot: number, deg: number) => rimToRoad(deg / (rot / 2), rot, ratio, max); expect(at(900, 90)).toBeCloseTo(at(540, 90), 9); expect(at(900, 450)).toBeLessThanOrEqual(1); });
  it('keeps keyboard lock small at speed and full when parking', () => { expect(assistedLimit(2, 0.12, 2.5, 0.6, 0)).toBe(1); expect(assistedLimit(45, 0.12, 2.5, 0.6, 0)).toBeLessThan(0.3); });
  it('gives a held key more lock to catch a slide and less to feed one', () => { const at = (slip: number, side: number) => assistedLimit(30, 0.15, 2.5, 0.66, slip, side); expect(at(-0.3, 1)).toBeGreaterThan(at(0, 1) * 2); expect(at(0.3, 1)).toBeLessThan(at(0, 1)); expect(at(-0.3, -1)).toBeLessThan(at(0, -1)); });
});
describe('detection by movement', () => {
  it('picks the axis that moved, on the device that moved', () => { expect(biggestMove([dev([0, 0]), dev([0], [], 'pedals')], [dev([0.1, 0]), dev([0.8], [], 'pedals')])).toMatchObject({ device: 'pedals', axis: 0, to: 0.8 }); });
  it('learns a pedal that rests at -1', () => { expect(play(new PedalCapture(), [[dev([0, -1])], [dev([0, 0])], [dev([0, 1])], [dev([0, -1])]])).toEqual({ device: 'wheel', axis: 1, from: -1, to: 1 }); });
  it('learns an inverted pedal', () => { expect(play(new PedalCapture(), [[dev([1])], [dev([-1])], [dev([1])]])).toMatchObject({ from: 1, to: -1 }); });
  it('is not fooled by an axis that reads 0 until it first moves', () => { const c = new PedalCapture(); expect(play(c, [[dev([0])], [dev([1])]], 200)).toBeNull(); expect(play(c, [[dev([0.2])], [dev([-1])]])).toMatchObject({ from: -1, to: 1 }); });
  it('reads combined pedals as two halves of one axis', () => { const gas = play(new PedalCapture(), [[dev([0])], [dev([1])], [dev([0])]])!, brake = play(new PedalCapture(), [[dev([0])], [dev([-1])], [dev([0])]])!; expect(isCombined(gas, brake)).toBe(true); expect(mapAxis(1, brake)).toBe(0); expect(mapAxis(-1, brake)).toBe(1); });
  it('ignores jitter, and the steering axis', () => { expect(play(new PedalCapture(), [[dev([-1])], [dev([-0.98])], [dev([-1])]], 200)).toBeNull(); expect(play(new PedalCapture([{ device: 'wheel', axis: 0 }]), [[dev([0])], [dev([1])], [dev([0])]], 200)).toBeNull(); });
  it('sees a new press but not a button that was already held', () => { expect(pressedButton([dev([], [1, 0])], [dev([], [1, 0])])).toBeNull(); expect(pressedButton([dev([], [1, 0])], [dev([], [1, 1])])).toEqual({ device: 'wheel', button: 1 }); });
});
