import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from './fixtures/r3-descriptor.json';
import { ForceGate, SAFETY, WheelForce, recognise } from '../src/input/ffb';
import { U, collect, field, find, getBits, selector } from '../src/input/hid';

/** A stand-in wheel: records what it is sent and keeps the torque a real one would be producing. */
class FakeWheel {
  opened = false; collections = (fixture as any).collections; productName = 'Fake'; vendorId = 0x346e; productId = 5; sent: { id: number; data: Uint8Array }[] = []; fail = false; dead = false;
  magnitude = 0; playing = false; until = 0; peak = 0; out = collect(this.collections, 'outputReports'); feat = collect(this.collections, 'featureReports');
  async open() { this.opened = true; } async close() { this.opened = false; this.playing = false; }
  async sendReport(id: number, data: Uint8Array) {
    if (this.fail) throw new Error('write failed'); this.sent.push({ id, data }); const L = (recognise(this.collections) as any).layout;
    if (id === L.constant.id) { const f = field(L.constant, U.Magnitude)!; let v = getBits(data, f.offset, f.size); if (v >= 2 ** (f.size - 1)) v -= 2 ** f.size; this.magnitude = v / f.max; }
    if (id === L.op.id) { const f = field(L.op, U.OpStart)!; this.playing = getBits(data, f.offset, f.size) === selector(f, U.OpStart); this.until = Date.now() + SAFETY.effectMs; }
    this.peak = Math.max(this.peak, Math.abs(this.torque));
  }
  async sendFeatureReport() {}
  async receiveFeatureReport(id: number) { const r = this.feat.get(id)!, d = new Uint8Array(Math.ceil(r.bits / 8)); const b = field(r, U.EffectBlock)!, s = field(r, U.LoadSuccess)!; const put = (o: number, n: number, v: number) => { for (let i = 0; i < n; i++) if (v >> i & 1) d[(o + i) >> 3] |= 1 << ((o + i) & 7); }; put(b.offset, b.size, 1); put(s.offset, s.size, s.array ? selector(s, U.LoadSuccess) : 1); return new DataView(d.buffer); }
  get torque() { return this.playing && Date.now() < this.until ? this.magnitude : 0; }
}
class FakeHid { listeners: Record<string, (e: any) => void> = {}; constructor(public list: any[]) {} addEventListener(n: string, f: any) { this.listeners[n] = f; } async requestDevice() { return this.list; } }
const ready = async () => { const dev = new FakeWheel(), hid = new FakeHid([dev]), f = new WheelForce(hid, () => Date.now(), true); const p = f.connect(); await vi.advanceTimersByTimeAsync(200); expect(await p).toBe(true); return { dev, hid, f }; };
const drive = async (f: WheelForce, v: number, ms: number) => { for (let t = 0; t < ms; t += 16) { f.gate.request(v, Date.now()); await vi.advanceTimersByTimeAsync(16); } };

describe('force gate', () => {
  it('starts off and first turns on at 20%, whatever was set before', () => { const g = new ForceGate(); g.request(1, 0); expect(g.output(10)).toBe(0); g.setStrength(1); g.enable(); expect(g.strength).toBe(0.2); });
  it('never passes the hard limit, and treats bad numbers as zero', () => { const g = new ForceGate(); g.enable(); g.setStrength(99); let m = 0; for (let t = 0; t < 2000; t += 8) { g.request(50, t); m = Math.max(m, Math.abs(g.output(t))); } expect(m).toBeLessThanOrEqual(SAFETY.maxStrength); for (const bad of [NaN, Infinity]) { const h = new ForceGate(); h.enable(); h.request(bad, 0); h.output(0); h.request(bad, 8); expect(h.output(8)).toBe(0); } });
  it('limits how fast force can change', () => { const g = new ForceGate(); g.enable(); g.setStrength(0.8); let last = 0; for (let t = 0; t < 1000; t += 8) { g.request(t % 200 < 100 ? 1 : -1, t); const v = g.output(t); expect(Math.abs(v - last)).toBeLessThanOrEqual(SAFETY.slewPerSecond * SAFETY.maxStrength * 0.008 + 1e-9); last = v; } });
  it('drops to zero when the game stops asking', () => { const g = new ForceGate(); g.enable(); for (let t = 0; t < 200; t += 8) { g.request(1, t); g.output(t); } expect(g.output(200)).toBeGreaterThan(0); expect(g.output(200 + SAFETY.staleMs + 1)).toBe(0); });
  it('reverses on request', () => { const run = (r: boolean) => { const g = new ForceGate(); g.enable(); g.reverse = r; let v = 0; for (let t = 0; t < 200; t += 8) { g.request(1, t); v = g.output(t); } return v; }; expect(run(true)).toBeCloseTo(-run(false)); });
});
describe('wheel connection, with a fake wheel built from the R3 descriptor', () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
  it('recognises the R3 layout and refuses an incomplete one with a reason', () => { expect('layout' in recognise(fixture.collections)).toBe(true); expect(recognise([])).toHaveProperty('reason'); const cut = structuredClone(fixture.collections) as any[]; const strip = (c: any) => { if (c.outputReports) c.outputReports = c.outputReports.filter((r: any) => r.reportId !== (find(collect(fixture.collections, 'outputReports'), U.EffectBlock, U.Magnitude)!).id); c.children?.forEach(strip); }; cut.forEach(strip); expect((recognise(cut) as any).reason).toContain('Constant Force'); });
  it('connecting produces no force, even if the game is already asking', async () => { const { dev, f } = await ready(); await drive(f, 1, 500); expect(dev.peak).toBe(0); });
  it('pushes the right way, within 20% at first', async () => { const { dev, f } = await ready(); f.gate.enable(); await drive(f, 1, 400); expect(dev.torque).toBeLessThan(0); expect(dev.peak).toBeGreaterThan(0.1); expect(dev.peak).toBeLessThanOrEqual(0.2 + 1e-3); });
  it('every effect is short: if the page freezes, force ends by itself', async () => { const { dev, f } = await ready(); f.gate.enable(); await drive(f, 1, 300); expect(dev.torque).not.toBe(0); vi.setSystemTime(Date.now() + SAFETY.effectMs + 1); expect(dev.torque).toBe(0); const L = (recognise(dev.collections) as any).layout, set = dev.sent.find(s => s.id === L.set.id)!, d = field(L.set, U.Duration)!; expect(getBits(set.data, d.offset, d.size)).toBe(SAFETY.effectMs); });
  it('stop is immediate, and the off key also disables', async () => { const { dev, f } = await ready(); f.gate.enable(); await drive(f, 1, 300); await f.stop(); expect(dev.magnitude).toBeCloseTo(0); expect(dev.playing).toBe(false); expect(f.gate.enabled).toBe(true); await f.stop(true); expect(f.gate.enabled).toBe(false); await drive(f, 1, 200); expect(dev.torque).toBeCloseTo(0); });
  it('a write error turns force off and closes the wheel', async () => { const { dev, f } = await ready(); f.gate.enable(); await drive(f, 1, 200); dev.fail = true; await drive(f, 1, 50); expect(f.state).toBe('error'); expect(f.gate.enabled).toBe(false); expect(dev.opened).toBe(false); });
  it('unplugging turns force off, and it stays off after reconnecting', async () => { const { dev, hid, f } = await ready(); f.gate.enable(); await drive(f, 1, 200); hid.listeners.disconnect({ device: dev }); expect(f.state).toBe('disconnected'); expect(f.gate.enabled).toBe(false); const p = f.connect(); await vi.advanceTimersByTimeAsync(200); await p; dev.peak = 0; await drive(f, 1, 200); expect(dev.peak).toBeLessThan(1e-3); });
  it('works without WebHID', async () => { const f = new WheelForce(undefined, () => 0, true); expect(f.state).toBe('unsupported'); expect(await f.connect()).toBe(false); });
});
