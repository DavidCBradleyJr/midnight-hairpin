import { describe, expect, it } from 'vitest';
import * as C from '../src/world/city';
import { Surface } from '../src/world/surface';
import { Traffic } from '../src/world/traffic';
import { route, lengthOf } from '../src/game/nav';
import { buildRace, crossing } from '../src/game/course';
import { Unit, setOn } from '../src/game/unit';
import { rivals } from '../src/data/rivals';
import { mulberry } from '../src/world/rng';
import { newPoint } from '../src/world/road';

const home = crossing(4, -8), pt = newPoint();
describe('courses', () => {
  for (const r of rivals.filter(q => q.course.on === 'city')) it(`${r.id} stays on the street to the finish`, () => { const q = buildRace(r.course); expect(q.finish - q.start).toBeGreaterThan(1500); for (let s = q.start; s <= q.finish; s += 4) expect(C.streetGap(q.road.x[Math.round(s)], q.road.z[Math.round(s)])).toBeLessThan(1); });
  it('every rival can be unlocked, starting from none beaten', () => { const won = new Set<string>(); for (let k = 0; k < rivals.length; k++) for (const r of rivals) if (r.after.every(id => won.has(id))) won.add(r.id); expect(won.size).toBe(rivals.length); });
  it('a street rival can finish the course alone without hitting anything', () => { const r = rivals.find(q => q.id === 'akatsuki')!, q = buildRace(r.course), u = new Unit(r, 0); u.enter(q); setOn(u.car, q, q.start, 0, 0); let t = 0, worst = 0; while (u.driver.on.s < q.finish && t < 120) { u.driver.update(1 / 480); u.car.step(1 / 480); worst = Math.max(worst, u.car.impact); t += 1 / 480; } expect(t).toBeLessThan(75); expect(worst).toBeLessThan(1); });
});
describe('directions', () => {
  it('reach every place in the city', () => { for (const p of C.places) { const s = route(home, { ...p, y: C.land(p.x, p.z) }, null, 1); expect(s.length, p.id).toBeGreaterThan(1); const e = s[s.length - 1]; expect(Math.hypot(e.x - p.x, e.z - p.z), p.id).toBeLessThan(90); } });
  it('are not silly', () => { for (const h of C.HUBS) { const p = C.toWorld(h.u, h.v), far = Math.abs(p.x - home.x) + Math.abs(p.z - home.z); if (far > 500) expect(lengthOf(route(home, { ...p, y: C.land(p.x, p.z) }, null, 1)), h.name).toBeLessThan(far * 1.7 + 800); } });
});
describe('levels', () => {
  const w = C.wayById.get('c1')!; let at = -1; for (let s = 50; s < w.road.length - 50 && at < 0; s += 10) { const p = w.road.at(s, pt); if (p.y - C.rawLand(p.x, p.z) > 7 && C.streetGap(p.x, p.z) < -3) at = s; }
  it('has a street crossing under the expressway', () => expect(at).toBeGreaterThan(0));
  it('a car on the deck stays up, a car below stays down', () => { const p = { ...w.road.at(at, pt) }, up = new Surface(), down = new Surface(), o = newPoint(); up.set(w, at); up.locate(p.x, p.z, 0, o); expect(o.y).toBeCloseTo(p.y, 0); down.drop(p.x, p.z, C.rawLand(p.x, p.z)); down.locate(p.x, p.z, 0, o); expect(o.y).toBeLessThan(p.y - 5); });
});
describe('traffic', () => {
  it('keeps to the street and out of each other for two minutes', () => {
    const T = new Traffic(mulberry(3)), me = { x: home.x, z: home.z, y: C.land(home.x, home.z), speed: 0, h: 0 }; T.max = 40; T.fill(me, null); let stacked = 0, seen = 0, off = 0; for (let i = 0; i < 120 * 30; i++) { T.update(1 / 30, me, null, []); if (i % 30) continue; for (const a of T.agents) { seen++; if (Math.abs(a.y - C.rawLand(a.x, a.z)) < 3 && C.streetGap(a.x, a.z) > 1) off++; for (const b of T.agents) if (a !== b && Math.abs(a.y - b.y) < 3 && Math.hypot(a.x - b.x, a.z - b.z) < 1.6) stacked++; } }
    expect(seen).toBeGreaterThan(2000); expect(off / seen).toBeLessThan(0.01); expect(stacked / seen).toBeLessThan(0.01);
  });
});
describe('gas stations and mini markets', () => {
  it('every rival waits at one of their own', () => { for (const r of rivals) expect(C.stations.filter(q => q.rival === r.id).length, r.id).toBe(1); });
  it('open onto a street, with room to park and drive in', () => { for (const q of C.stations) { const kerb = q.at(-5, 26), bay = q.at(12.5, 53); expect(C.streetGap(kerb.x, kerb.z), q.id).toBeLessThan(0); expect(C.streetGap(bay.x, bay.z), q.id).toBeGreaterThan(0); expect(C.places.some(p => p.id === q.id && Math.hypot(p.x - bay.x, p.z - bay.z) < 80), q.id).toBe(true); } });
});
describe('after the finish', () => {
  for (const r of rivals.filter(q => q.course.on === 'city')) it(`${r.id} stays on the street and comes to a stop`, () => { const q = buildRace(r.course), u = new Unit(r, 0); u.enter(q); setOn(u.car, q, q.finish - 60, 0, 40); let worst = -99; for (let i = 0; i < 480 * 15; i++) { u.driver.update(1 / 480); u.car.step(1 / 480); worst = Math.max(worst, C.streetGap(u.car.x, u.car.z)); } expect(worst).toBeLessThan(0.5); expect(u.car.u).toBeLessThan(1); });
});
